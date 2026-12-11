import { z } from 'zod';
import { apiDownload, apiRequest } from '../api/client';
import { PACK_UNITS } from '../catalog/catalog-api';
import { REFUND_REASONS, REFUND_STATUSES } from '../orders/orders-api';
import { STOCK_LEVELS } from '../stock/stock-api';
import { filterParams } from './sales-filters';
import type { SalesFilter } from './sales-filters';
import type { Period, Unit } from './sales-periods';
import { UNITS } from './sales-periods';

// A period's sales, for Super Users only (part 15D, ADR 0047), compared
// with the period of the same length just before. Read from the daily
// summaries, rebuilt every 5 minutes: refreshedAt says when they last were.

const SALES = '/v1/staff/reports/sales';
const CUSTOMERS = '/v1/staff/reports/customers';
const ORDERS = '/v1/staff/reports/orders';
const STOCK = '/v1/staff/reports/stock';
const REPORTS = '/v1/staff/reports';
export const XLSX_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const rupees = z.int();
const count = z.int().nonnegative();
const period = z.object({ from: z.iso.date(), to: z.iso.date() });

const totalsSchema = z.object({
  // What the products sold for, without the GST in their prices, less what
  // was refunded: below 0 when more went back than was sold.
  salesRupees: rupees,
  gstRupees: rupees,
  // None for some products only: delivery is charged on a whole order.
  deliveryRupees: rupees.nullable(),
  // What customers paid, less what went back.
  paidRupees: rupees,
  orders: count,
  // An order's products without GST, on average, before any refund. None
  // without orders.
  averageOrderRupees: rupees.nullable(),
  refundedOrders: count,
  refundedRupees: count,
  // Customers who paid for the first time ever in the period, and those
  // who had paid before it.
  newCustomers: count,
  returningCustomers: count,
});
export type SalesTotals = z.infer<typeof totalsSchema>;

export const PAYMENT_METHODS = [
  'UPI',
  'CARD',
  'NETBANKING',
  'WALLET',
  'EMI',
  'PAY_LATER',
  'OTHER',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

const named = z.string().nullable();

const reportSchema = z.object({
  period,
  // What the report was narrowed to, named as the catalog names it now,
  // else as it last sold.
  filters: z.object({
    product: z.object({ productId: z.string(), name: named }).nullable(),
    category: z
      .object({ categoryId: z.string(), name: named, parentName: named })
      .nullable(),
    brand: z.object({ brandId: z.string(), name: named }).nullable(),
    // Since part 15E; an API from before sends neither.
    state: z.object({ state: z.string() }).nullable().default(null),
    method: z
      .object({ method: z.enum(PAYMENT_METHODS).nullable() })
      .nullable()
      .default(null),
  }),
  previousPeriod: period,
  refreshedAt: z.iso.datetime().nullable(),
  totals: totalsSchema,
  previousTotals: totalsSchema,
  // Every day, week or month of the period, in order, those with nothing
  // too.
  series: z.object({
    unit: z.enum(UNITS),
    points: z.array(
      z.object({
        start: z.iso.date(),
        salesRupees: rupees,
        orders: count,
        // The same days of the period before (part 15E).
        previous: z
          .object({ salesRupees: rupees, orders: count })
          .default({ salesRupees: 0, orders: 0 }),
      }),
    ),
  }),
  // Each day, for a calendar: none for a period over 366 days (part 15E).
  calendar: z
    .array(z.object({ day: z.iso.date(), salesRupees: rupees, orders: count }))
    .nullable()
    .default(null),
  // The best 10. No ID: a product sold before part 15C whose pack size
  // was deleted.
  products: z.array(
    z.object({
      productId: z.string().nullable(),
      name: z.string(),
      salesRupees: rupees,
      packs: z.int(),
    }),
  ),
  // No ID: not recorded, for those same old lines.
  categories: z.array(
    z.object({
      categoryId: z.string().nullable(),
      name: z.string().nullable(),
      salesRupees: rupees,
      subcategories: z.array(
        z.object({
          categoryId: z.string(),
          name: z.string(),
          salesRupees: rupees,
        }),
      ),
    }),
  ),
  // The best 10. No ID: no brand, or not recorded (recorded false).
  brands: z.array(
    z.object({
      brandId: z.string().nullable(),
      name: z.string().nullable(),
      recorded: z.boolean(),
      salesRupees: rupees,
    }),
  ),
  states: z.array(
    z.object({ state: z.string(), salesRupees: rupees, orders: count }),
  ),
  // No method: not recorded, for payments made before part 15C.
  methods: z.array(
    z.object({
      method: z.enum(PAYMENT_METHODS).nullable(),
      salesRupees: rupees,
      orders: count,
    }),
  ),
});
export type SalesReport = z.infer<typeof reportSchema>;

export function getSalesReport(
  { from, to }: Period,
  filter: SalesFilter,
  unit: Unit | undefined,
  signal?: AbortSignal,
): Promise<SalesReport> {
  const search = new URLSearchParams({
    from,
    to,
    ...filterParams(filter),
    ...(unit ? { unit } : {}),
  });
  return apiRequest(`${SALES}?${search.toString()}`, {
    schema: reportSchema,
    signal,
  });
}

// The reports as files: the sales report as an Excel file (part 15D), and
// since part 15F every report as a PDF or as CSV files in a zip.
export type ReportName = 'sales' | 'customers' | 'orders' | 'stock';
export type FileFormat = 'pdf' | 'xlsx' | 'csv';
const FILE_TYPES: Record<FileFormat, string> = {
  pdf: 'application/pdf',
  xlsx: XLSX_TYPE,
  csv: 'application/zip',
};

// A report as a file, for the same period, filters and chart bars as the
// page. The API writes each download to the audit log.
export function downloadReport(
  report: ReportName,
  format: FileFormat,
  { from, to }: Period,
  filter: SalesFilter,
  unit?: Unit,
): Promise<{ file: Blob; fileName: string }> {
  const search = new URLSearchParams({
    from,
    to,
    ...filterParams(filter),
    ...(unit ? { unit } : {}),
    format,
  });
  return apiDownload(
    `${REPORTS}/${report}/export?${search.toString()}`,
    FILE_TYPES[format],
  );
}

// A period's customers (part 15E): who paid, new or returning, who paid for
// more than one order, and the accounts made, never narrowed.
const countsSchema = z.object({
  customers: count,
  newCustomers: count,
  returningCustomers: count,
  boughtAgain: count,
  accountsMade: count,
});
export type CustomerCounts = z.infer<typeof countsSchema>;

const customersSchema = z.object({
  period,
  previousPeriod: period,
  refreshedAt: z.iso.datetime().nullable(),
  totals: countsSchema,
  previousTotals: countsSchema,
  series: z.object({
    unit: z.enum(UNITS),
    points: z.array(
      countsSchema.extend({ start: z.iso.date(), previous: countsSchema }),
    ),
  }),
  // For the page only: downloads never name customers.
  topCustomers: z.array(
    z.object({
      userId: z.string(),
      // Empty for a customer who erased their account (part 17B): what
      // they bought still counts.
      name: z.string().nullable(),
      email: z.string().nullable(),
      orders: count,
      salesRupees: rupees,
    }),
  ),
});
export type CustomersReport = z.infer<typeof customersSchema>;

export function getCustomersReport(
  { from, to }: Period,
  filter: SalesFilter,
  unit: Unit | undefined,
  signal?: AbortSignal,
): Promise<CustomersReport> {
  const search = new URLSearchParams({
    from,
    to,
    ...filterParams(filter),
    ...(unit ? { unit } : {}),
  });
  return apiRequest(`${CUSTOMERS}?${search.toString()}`, {
    schema: customersSchema,
    signal,
  });
}

// A period's orders (part 15E), read live: those placed in it by where each
// is now, and who cancelled those cancelled.
const orderCountsSchema = z.object({
  placed: count,
  paid: count,
  waitingForPayment: count,
  toPack: count,
  toShip: count,
  onTheWay: count,
  delivered: count,
  expired: count,
  cancelled: count,
  customerCancelledUnpaid: count,
  customerCancelledPaid: count,
  staffCancelledUnpaid: count,
  staffCancelledPaid: count,
});
export type OrderCounts = z.infer<typeof orderCountsSchema>;

const waitingSchema = z.object({
  orders: count,
  since: z.iso.datetime().nullable(),
});
const owedSchema = z.object({
  refunds: count,
  rupees: count,
  since: z.iso.datetime().nullable(),
});
const refundCount = { refunds: count, rupees: count };

const ordersSchema = z.object({
  period,
  previousPeriod: period,
  readAt: z.iso.datetime(),
  // Now, whatever the period.
  waiting: z.object({
    payment: waitingSchema,
    toPack: waitingSchema,
    toShip: waitingSchema,
    onTheWay: waitingSchema,
    refunds: owedSchema,
    failedRefunds: owedSchema,
  }),
  totals: orderCountsSchema,
  previousTotals: orderCountsSchema,
  series: z.object({
    unit: z.enum(UNITS),
    points: z.array(
      orderCountsSchema.extend({
        start: z.iso.date(),
        previous: orderCountsSchema,
      }),
    ),
  }),
  // The refunds asked for in the period, whatever their reason.
  refunds: z.object({
    byStatus: z.array(
      z.object({
        status: z.enum([...REFUND_STATUSES, 'GIVEN_BACK']),
        ...refundCount,
      }),
    ),
    byReason: z.array(
      z.object({ reason: z.enum(REFUND_REASONS), ...refundCount }),
    ),
  }),
});
export type OrdersReport = z.infer<typeof ordersSchema>;

export function getOrdersReport(
  { from, to }: Period,
  filter: SalesFilter,
  unit: Unit | undefined,
  signal?: AbortSignal,
): Promise<OrdersReport> {
  const search = new URLSearchParams({
    from,
    to,
    ...filterParams(filter),
    ...(unit ? { unit } : {}),
  });
  return apiRequest(`${ORDERS}?${search.toString()}`, {
    schema: ordersSchema,
    signal,
  });
}

// The stock now (part 15E), read live, beside how fast each pack size sold
// in the period.
const stockSchema = z.object({
  period,
  readAt: z.iso.datetime(),
  // The period's days up to today, the rate of sale is taken over.
  rateDays: count,
  totals: z.object({
    packSizes: count,
    out: count,
    low: count,
    sellablePacks: count,
    sellableRupees: count,
    unsellablePacks: count,
  }),
  packSizes: z.array(
    z.object({
      variantId: z.string(),
      productId: z.string(),
      productName: z.string(),
      sku: z.string(),
      quantity: count,
      unit: z.enum(PACK_UNITS),
      onSale: z.boolean(),
      sellable: count,
      lowStockAt: count,
      level: z.enum(STOCK_LEVELS),
      // Less what cancelled orders gave back: below 0 at times.
      soldPacks: z.int(),
      daysOfCover: count.nullable(),
    }),
  ),
  shelfLife: z.array(
    z.object({
      batchId: z.string(),
      variantId: z.string(),
      productName: z.string(),
      sku: z.string(),
      quantity: count,
      unit: z.enum(PACK_UNITS),
      batchNumber: z.string(),
      expiresOn: z.iso.date(),
      stopsSellingOn: z.iso.date(),
      packs: count,
      // 0 or less once it has stopped selling.
      daysLeft: z.int(),
      leftOver: count,
    }),
  ),
});
export type StockReport = z.infer<typeof stockSchema>;

export function getStockReport(
  { from, to }: Period,
  filter: SalesFilter,
  signal?: AbortSignal,
): Promise<StockReport> {
  const search = new URLSearchParams({ from, to, ...filterParams(filter) });
  return apiRequest(`${STOCK}?${search.toString()}`, {
    schema: stockSchema,
    signal,
  });
}
