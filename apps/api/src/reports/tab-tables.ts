import type { RefundReason } from '../generated/prisma/enums';
import type { StockLevel } from '../inventory/stock-rules';
import type {
  CustomerCounts,
  CustomersReport,
} from './customers-report.service';
import type {
  OrderCounts,
  OrdersReport,
  RefundShown,
} from './orders-report.service';
import {
  BAR_WORDS,
  barColumns,
  barsWithEnds,
  type Column,
  indiaText,
  momentName,
  packSizeName,
  type ReportTable,
  tableOf,
} from './report-tables';
import { summaryTable } from './sales-tables';
import type {
  ShelfLifeBatch,
  StockPackSize,
  StockReport,
} from './stock-report.service';

// The tables of the Sales page's Customers, Orders and Stock tabs (part
// 15E, ADR 0048), as their downloads show them since part 15F. The best
// customers' names and emails are never among them (the owner's choice,
// 2026-11-27).

// A count of each bar, and of the period before's.
function countColumn<T>(name: string, pick: (item: T) => number): Column<T> {
  return { name, width: 12, shown: 'count', value: pick };
}

const CUSTOMER_FIGURES: readonly [keyof CustomerCounts, string][] = [
  ['customers', 'Customers'],
  ['newCustomers', 'New customers'],
  ['returningCustomers', 'Returning customers'],
  ['boughtAgain', 'Bought more than once'],
  ['accountsMade', 'Accounts made'],
];

export function customersTables(report: CustomersReport): ReportTable[] {
  type Bar = CustomersReport['series']['points'][number] & { end: string };
  const unit = BAR_WORDS[report.series.unit];
  return [
    summaryTable(
      CUSTOMER_FIGURES.map(([key, label]) => ({
        label,
        now: report.totals[key],
        before: report.previousTotals[key],
        none: '',
      })),
      'Customers',
      'Customers who paid in the period, beside the period before. Accounts made are never narrowed.',
    ),
    tableOf<Bar>({
      sheet: `Customers by ${unit}`,
      title: `Customers each ${unit}`,
      note: 'A customer counts once in each bar they paid in, new in the bar of their first payment ever. The period before is the same days, as many days earlier as the period is long.',
      columns: [
        ...barColumns<Bar>(report.series.unit),
        ...CUSTOMER_FIGURES.map(([key, label]) =>
          countColumn<Bar>(label, (bar) => bar[key]),
        ),
        ...CUSTOMER_FIGURES.map(([key, label]) =>
          countColumn<Bar>(
            `${label}, period before`,
            (bar) => bar.previous[key],
          ),
        ),
      ],
      items: barsWithEnds(report.series.points, report.period),
      empty: 'No bars in this period.',
    }),
  ];
}

const ORDER_FIGURES: readonly [keyof OrderCounts, string][] = [
  ['placed', 'Placed'],
  ['paid', 'Paid for'],
  ['waitingForPayment', 'Waiting for payment'],
  ['toPack', 'To pack'],
  ['toShip', 'Packed, for the courier'],
  ['onTheWay', 'On its way'],
  ['delivered', 'Delivered'],
  ['expired', 'Not paid in time'],
  ['cancelled', 'Cancelled'],
  ['customerCancelledUnpaid', 'Cancelled by the customer, before paying'],
  ['customerCancelledPaid', 'Cancelled by the customer, after paying'],
  ['staffCancelledUnpaid', 'Cancelled by a Super User, before paying'],
  ['staffCancelledPaid', 'Cancelled by a Super User, after paying'],
];

export const REFUND_STATUS_NAMES: Record<RefundShown, string> = {
  REQUESTED: 'Being sent to Razorpay',
  PENDING: 'On its way back',
  PROCESSED: 'Back with the customer',
  FAILED: 'Failed: give it back by hand',
  GIVEN_BACK: 'Given back by hand',
};

export const REFUND_REASON_NAMES: Record<RefundReason, string> = {
  ORDER_EXPIRED: 'Paid after the order expired, with its stock gone',
  ORDER_CANCELLED: 'Paid for an order already cancelled',
  ALREADY_PAID: 'A second payment for an order already paid',
  CANCELLED_BY_CUSTOMER: 'The customer cancelled the order',
  CANCELLED_BY_STAFF: 'A Super User cancelled the order',
  RETURNED: 'Packs the customer returned',
};

interface WaitingRow {
  what: string;
  count: number;
  rupees: number | null;
  since: Date | null;
}

interface RefundRow {
  name: string;
  refunds: number;
  rupees: number;
}

function refundTable(
  sheet: string,
  title: string,
  name: string,
  rows: RefundRow[],
): ReportTable {
  return tableOf<RefundRow>({
    sheet,
    title,
    note: 'Every refund asked for in the period, on its day in India, whatever its reason.',
    columns: [
      { name, width: 40, value: (row) => row.name },
      {
        name: 'Refunds',
        width: 10,
        shown: 'count',
        value: (row) => row.refunds,
        total: 'sum',
      },
      {
        name: 'Rupees',
        width: 12,
        shown: 'rupees',
        value: (row) => row.rupees,
        total: 'sum',
      },
    ],
    items: rows,
    empty: 'No refunds.',
  });
}

const readName = (at: Date) => `${momentName(at)} India time`;

export function ordersTables(report: OrdersReport): ReportTable[] {
  type Bar = OrdersReport['series']['points'][number] & { end: string };
  const unit = BAR_WORDS[report.series.unit];
  const { waiting } = report;
  const orders = (what: string, step: OrdersReport['waiting']['toPack']) => ({
    what,
    count: step.orders,
    rupees: null,
    since: step.since,
  });
  const refunds = (what: string, step: OrdersReport['waiting']['refunds']) => ({
    what,
    count: step.refunds,
    rupees: step.rupees,
    since: step.since,
  });
  const waitingRows: WaitingRow[] = [
    orders('Waiting for payment', waiting.payment),
    orders('To pack', waiting.toPack),
    orders('Packed, for the courier', waiting.toShip),
    orders('On its way', waiting.onTheWay),
    refunds('Refunds on their way', waiting.refunds),
    refunds('Refunds to give back by hand', waiting.failedRefunds),
  ];
  return [
    tableOf<WaitingRow>({
      sheet: 'Waiting now',
      title: 'Waiting now',
      note: `Now, whatever the period: read at ${readName(report.readAt)}. Since is when the oldest was placed, paid, packed, shipped or asked for.`,
      columns: [
        { name: 'Waiting', width: 30, value: (row) => row.what },
        countColumn<WaitingRow>('Orders or refunds', (row) => row.count),
        {
          name: 'Rupees',
          width: 12,
          shown: 'rupees',
          value: (row) => row.rupees,
        },
        {
          name: 'Oldest since (India)',
          width: 18,
          shown: 'moment',
          value: (row) => (row.since ? indiaText(row.since) : null),
        },
      ],
      items: waitingRows,
      empty: 'Nothing waits.',
    }),
    summaryTable(
      ORDER_FIGURES.map(([key, label]) => ({
        label,
        now: report.totals[key],
        before: report.previousTotals[key],
        none: '',
      })),
      'Orders placed in the period',
      'The orders placed in the period, on their day in India, by where each is now, beside those placed in the period before. Every order is at one step, so the steps add up to the orders placed.',
    ),
    tableOf<Bar>({
      sheet: `Orders by ${unit}`,
      title: `Orders placed each ${unit}`,
      note: 'Each bar’s orders by where each is now, and those placed on the same days of the period before.',
      columns: [
        ...barColumns<Bar>(report.series.unit),
        ...ORDER_FIGURES.map(([key, label]) =>
          countColumn<Bar>(label, (bar) => bar[key]),
        ),
        countColumn<Bar>('Placed, period before', (bar) => bar.previous.placed),
      ],
      items: barsWithEnds(report.series.points, report.period),
      empty: 'No bars in this period.',
    }),
    refundTable(
      'Refunds by status',
      'Refunds asked for in the period, by how each is now',
      'Status',
      report.refunds.byStatus.map((row) => ({
        name: REFUND_STATUS_NAMES[row.status],
        refunds: row.refunds,
        rupees: row.rupees,
      })),
    ),
    refundTable(
      'Refunds by reason',
      'Refunds asked for in the period, by why',
      'Reason',
      report.refunds.byReason.map((row) => ({
        name: REFUND_REASON_NAMES[row.reason],
        refunds: row.refunds,
        rupees: row.rupees,
      })),
    ),
  ];
}

const LEVEL_NAMES: Record<StockLevel, string> = {
  OUT: 'Out of stock',
  LOW: 'Low',
  OK: 'In stock',
};

// The packs a pack size sold a day over the period's days up to today.
export const soldADay = (size: StockPackSize, rateDays: number) =>
  rateDays > 0 ? Math.max(0, size.soldPacks) / rateDays : 0;

const sizeName = (item: { quantity: number; unit: StockPackSize['unit'] }) =>
  packSizeName(item.quantity, item.unit);

// The pack sizes on sale out of stock or low, those out first, as the
// Stock tab lists them to order more of.
export function shortOf(report: StockReport): StockPackSize[] {
  const short = report.packSizes.filter(
    (item) => item.onSale && item.level !== 'OK',
  );
  return [
    ...short.filter((item) => item.level === 'OUT'),
    ...short.filter((item) => item.level === 'LOW'),
  ];
}

export function shortTable(report: StockReport): ReportTable {
  return tableOf<StockPackSize>({
    sheet: 'Out of stock or low',
    title: 'Out of stock or low',
    note: 'The pack sizes on sale to order more of, those out of stock first. Days of cover is blank for a pack size that did not sell in the period.',
    columns: [
      { name: 'Product', width: 30, value: (item) => item.productName },
      { name: 'SKU', width: 14, value: (item) => item.sku },
      { name: 'Pack size', width: 14, value: sizeName },
      { name: 'Level', width: 12, value: (item) => LEVEL_NAMES[item.level] },
      countColumn<StockPackSize>('May be sold', (item) => item.sellable),
      countColumn<StockPackSize>('Low at', (item) => item.lowStockAt),
      countColumn<StockPackSize>(
        'Sold in the period',
        (item) => item.soldPacks,
      ),
      {
        name: 'Days of cover',
        width: 10,
        shown: 'count',
        value: (item) => item.daysOfCover,
      },
    ],
    items: shortOf(report),
    empty: 'Every pack size on sale has more than its low mark.',
  });
}

export function stockTables(report: StockReport): ReportTable[] {
  const { totals, rateDays } = report;
  const figures: [string, number][] = [
    ['Pack sizes on sale', totals.packSizes],
    ['Out of stock', totals.out],
    ['Low', totals.low],
    ['Packs that may be sold', totals.sellablePacks],
    ['What they fetch at today’s prices, with GST (₹)', totals.sellableRupees],
    ['Packs too near expiry to sell, of any pack size', totals.unsellablePacks],
    ['Days the rate of sale is taken over', rateDays],
  ];
  return [
    tableOf<[string, number]>({
      sheet: 'Summary',
      title: 'Stock now',
      note: `Read at ${readName(report.readAt)}. Of the pack sizes on sale: the pack size and its product both live.`,
      columns: [
        { name: 'Figure', width: 44, value: ([label]) => label },
        countColumn<[string, number]>('Now', ([, value]) => value),
      ],
      items: figures,
      empty: 'No figures.',
    }),
    tableOf<StockPackSize>({
      sheet: 'Pack sizes',
      title: 'Stock against sales, by pack size',
      note: 'Every pack size, on sale or not, the least cover first. Days of cover is blank for a pack size that did not sell in the period.',
      columns: [
        { name: 'Product', width: 30, value: (item) => item.productName },
        { name: 'SKU', width: 14, value: (item) => item.sku },
        { name: 'Pack size', width: 14, value: sizeName },
        {
          name: 'On sale',
          width: 8,
          value: (item) => (item.onSale ? 'Yes' : 'No'),
        },
        { name: 'Level', width: 12, value: (item) => LEVEL_NAMES[item.level] },
        countColumn<StockPackSize>('Low at', (item) => item.lowStockAt),
        countColumn<StockPackSize>('May be sold', (item) => item.sellable),
        countColumn<StockPackSize>(
          'Sold in the period',
          (item) => item.soldPacks,
        ),
        {
          name: 'Sold a day',
          width: 10,
          shown: 'decimal',
          value: (item) => soldADay(item, rateDays),
        },
        {
          name: 'Days of cover',
          width: 10,
          shown: 'count',
          value: (item) => item.daysOfCover,
        },
      ],
      items: report.packSizes,
      empty: 'No pack sizes.',
    }),
    tableOf<ShelfLifeBatch>({
      sheet: 'Running out of shelf life',
      title: 'Batches running out of shelf life',
      note: 'The batches still holding packs that stop selling within 90 days, or have: a batch may be sold until 6 months before it expires. Left over is at the period’s rate of sale, the batch that expires first selling first.',
      columns: [
        { name: 'Product', width: 30, value: (batch) => batch.productName },
        { name: 'SKU', width: 14, value: (batch) => batch.sku },
        { name: 'Pack size', width: 14, value: sizeName },
        { name: 'Batch', width: 14, value: (batch) => batch.batchNumber },
        {
          name: 'Expires',
          width: 12,
          shown: 'day',
          value: (batch) => batch.expiresOn,
        },
        {
          name: 'Stops selling',
          width: 12,
          shown: 'day',
          value: (batch) => batch.stopsSellingOn,
        },
        countColumn<ShelfLifeBatch>('Days left', (batch) => batch.daysLeft),
        {
          ...countColumn<ShelfLifeBatch>('Packs', (batch) => batch.packs),
          total: 'sum',
        },
        {
          ...countColumn<ShelfLifeBatch>(
            'Likely left over',
            (batch) => batch.leftOver,
          ),
          total: 'sum',
        },
      ],
      items: report.shelfLife,
      empty: 'No batch stops selling in the next 90 days.',
    }),
  ];
}
