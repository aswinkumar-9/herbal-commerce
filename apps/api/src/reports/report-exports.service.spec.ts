import { BadRequestException } from '@nestjs/common';
import JSZip from 'jszip';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { CustomersReportService } from './customers-report.service';
import type { OrdersReportService } from './orders-report.service';
import { ReportExportsService, TOO_MANY_LINES } from './report-exports.service';
import type {
  RegisterLine,
  SalesReport,
  SalesReportService,
} from './sales-report.service';
import type { StockReportService } from './stock-report.service';

const NOTHING = {
  salesRupees: 0,
  gstRupees: 0,
  deliveryRupees: 0,
  paidRupees: 0,
  orders: 0,
  averageOrderRupees: null,
  refundedOrders: 0,
  refundedRupees: 0,
  newCustomers: 0,
  returningCustomers: 0,
};
const ALL = {
  product: null,
  category: null,
  brand: null,
  state: null,
  method: null,
};
const REPORT = {
  period: { from: '2026-11-20', to: '2026-11-21' },
  filters: ALL,
  previousPeriod: { from: '2026-11-18', to: '2026-11-19' },
  refreshedAt: null,
  totals: { ...NOTHING, salesRupees: 427, orders: 1 },
  previousTotals: NOTHING,
  series: { unit: 'day', points: [] },
  products: [],
  categories: [],
  brands: [],
  states: [],
  methods: [],
} as unknown as SalesReport;
const LINE: RegisterLine = {
  at: '2026-11-20 10:15:00',
  kind: 'SALE',
  reference: 'A000000001',
  state: 'Kerala',
  method: 'UPI',
  product: {
    name: 'Tulsi Tea, "fresh"',
    sku: 'TUL-100',
    categoryName: 'Herbal Teas',
    subcategoryName: null,
    brandName: null,
    gstRate: 5,
  },
  packs: 1,
  priceRupees: 427,
  gstRupees: 21,
  totalRupees: 448,
};
const CONTEXT = { actorId: 'staff-2', ip: '203.0.113.7', requestId: 'req-1' };
const PERIOD = { from: '2026-11-20', to: '2026-11-21' };
const XLSX = { ...PERIOD, format: 'xlsx' as const };
const CSV = { ...PERIOD, format: 'csv' as const };
const PDF = { ...PERIOD, format: 'pdf' as const };
const NOW = new Date('2026-11-21T06:45:00.000Z');

const NO_DETAIL = {
  products: [],
  categories: [],
  subcategories: [],
  brands: [],
  states: [],
  methods: [],
};

const COUNTS = {
  customers: 0,
  newCustomers: 0,
  returningCustomers: 0,
  boughtAgain: 0,
  accountsMade: 0,
};
const CUSTOMERS = {
  period: PERIOD,
  previousPeriod: REPORT.previousPeriod,
  filters: ALL,
  refreshedAt: new Date('2026-11-21T06:40:00.000Z'),
  totals: { ...COUNTS, customers: 1, newCustomers: 1 },
  previousTotals: COUNTS,
  series: { unit: 'day', points: [] },
  topCustomers: [
    {
      userId: 'u1',
      name: 'Asha Rao',
      email: 'asha@example.com',
      orders: 1,
      salesRupees: 427,
    },
  ],
};
const NO_ORDERS = {
  placed: 0,
  paid: 0,
  waitingForPayment: 0,
  toPack: 0,
  toShip: 0,
  onTheWay: 0,
  delivered: 0,
  expired: 0,
  cancelled: 0,
  customerCancelledUnpaid: 0,
  customerCancelledPaid: 0,
  staffCancelledUnpaid: 0,
  staffCancelledPaid: 0,
};
const WAITING = { orders: 0, since: null };
const NO_REFUNDS = { refunds: 0, rupees: 0, since: null };
const ORDERS = {
  period: PERIOD,
  previousPeriod: REPORT.previousPeriod,
  filters: ALL,
  readAt: NOW,
  waiting: {
    payment: WAITING,
    toPack: WAITING,
    toShip: WAITING,
    onTheWay: WAITING,
    refunds: NO_REFUNDS,
    failedRefunds: NO_REFUNDS,
  },
  totals: {},
  previousTotals: {},
  series: { unit: 'day', points: [] },
  refunds: { byStatus: [], byReason: [] },
};
const STOCK = {
  period: PERIOD,
  filters: { ...ALL, state: { state: 'Kerala' } },
  readAt: NOW,
  rateDays: 2,
  totals: {
    packSizes: 0,
    out: 0,
    low: 0,
    sellablePacks: 0,
    sellableRupees: 0,
    unsellablePacks: 0,
  },
  packSizes: [],
  shelfLife: [],
};

function setup(
  found: unknown = {
    report: REPORT,
    days: [],
    detail: NO_DETAIL,
    register: [LINE],
  },
) {
  const reports = { forExport: jest.fn().mockResolvedValue(found) };
  const customersReport = {
    customers: jest.fn().mockResolvedValue(CUSTOMERS),
  };
  const ordersReport = { orders: jest.fn().mockResolvedValue(ORDERS) };
  const stockReport = { stock: jest.fn().mockResolvedValue(STOCK) };
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({ fullName: 'Ravi Kumar' }),
    },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const exports = new ReportExportsService(
    reports as unknown as SalesReportService,
    customersReport as unknown as CustomersReportService,
    ordersReport as unknown as OrdersReportService,
    stockReport as unknown as StockReportService,
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
  );
  return {
    exports,
    reports,
    customersReport,
    ordersReport,
    stockReport,
    prisma,
    audit,
  };
}

// Every file in a zip, by name.
async function filesOf(file: Buffer): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(file);
  const files: Record<string, string> = {};
  for (const name of Object.keys(zip.files)) {
    files[name] = (await zip.file(name)?.async('string')) ?? '';
  }
  return files;
}

describe('ReportExportsService.sales', () => {
  it('makes the Excel file, named for its period, and writes who took it to the audit log', async () => {
    const { exports, reports, prisma, audit } = setup();

    const { fileName, type, file } = await exports.sales(
      { ...XLSX, productId: 'p1', categoryId: undefined },
      CONTEXT,
    );
    expect(reports.forExport).toHaveBeenCalledWith({
      ...XLSX,
      productId: 'p1',
      categoryId: undefined,
    });
    expect(fileName).toBe(
      'herbal-commerce-sales-2026-11-20-to-2026-11-21.xlsx',
    );
    expect(type).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    // An .xlsx is a zip.
    expect(file.subarray(0, 2).toString()).toBe('PK');
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'staff-2' },
      select: { fullName: true },
    });
    expect(audit.record).toHaveBeenCalledWith(prisma, {
      ...CONTEXT,
      action: 'report.sales_exported',
      targetType: 'report',
      after: {
        format: 'xlsx',
        from: '2026-11-20',
        to: '2026-11-21',
        productId: 'p1',
        registerLines: 1,
      },
    });
  });

  it('writes a state and a way of paying it was narrowed to', async () => {
    const { exports, audit } = setup();

    await exports.sales(
      { ...XLSX, state: 'Kerala', method: 'NOT_RECORDED' },
      CONTEXT,
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        after: {
          format: 'xlsx',
          from: '2026-11-20',
          to: '2026-11-21',
          state: 'Kerala',
          method: 'NOT_RECORDED',
          registerLines: 1,
        },
      }),
    );
  });

  it.each([XLSX, CSV, PDF])(
    'refuses a period with too many lines for one file, as $format, and writes nothing',
    async (query) => {
      const { exports, audit } = setup(null);

      const refused = exports.sales(query, CONTEXT);
      await expect(refused).rejects.toBeInstanceOf(BadRequestException);
      await expect(refused).rejects.toThrow(TOO_MANY_LINES);
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('makes the PDF, named for its period, and writes its file type to the audit log', async () => {
    const { exports, audit, prisma } = setup();

    const { fileName, type, file } = await exports.sales(PDF, CONTEXT, NOW);
    expect(fileName).toBe('herbal-commerce-sales-2026-11-20-to-2026-11-21.pdf');
    expect(type).toBe('application/pdf');
    expect(file.subarray(0, 5).toString()).toBe('%PDF-');
    // Its title, and Poppins in it.
    const text = file.toString('latin1');
    expect(text).toContain('(Sales report, 20 Nov 2026 to 21 Nov 2026)');
    expect(text).toContain('Poppins-Regular');
    expect(audit.record).toHaveBeenCalledWith(prisma, {
      ...CONTEXT,
      action: 'report.sales_exported',
      targetType: 'report',
      after: {
        format: 'pdf',
        from: '2026-11-20',
        to: '2026-11-21',
        registerLines: 1,
      },
    });
  });

  it('says how many lines are too many, the Indian way', () => {
    expect(TOO_MANY_LINES).toBe(
      'More than 1,00,000 lines were sold or refunded in this period: download a shorter one',
    );
  });

  it('makes the CSV files in a zip: a note, the summary, each day, each grouping and the register', async () => {
    const { exports, audit, prisma } = setup();

    const { fileName, type, file } = await exports.sales(CSV, CONTEXT, NOW);
    expect(fileName).toBe('herbal-commerce-sales-2026-11-20-to-2026-11-21.zip');
    expect(type).toBe('application/zip');
    const files = await filesOf(file);
    expect(Object.keys(files)).toEqual([
      '00-about.txt',
      '01-summary.csv',
      '02-sales-by-day.csv',
      '03-products.csv',
      '04-pack-sizes.csv',
      '05-categories.csv',
      '06-subcategories.csv',
      '07-brands.csv',
      '08-states.csv',
      '09-payment-methods.csv',
      '10-sales-register.csv',
    ]);
    const about = files['00-about.txt'] ?? '';
    expect(about).toContain('Sales report · Herbal Commerce');
    expect(about).toContain('Period: 20 Nov 2026 to 21 Nov 2026');
    expect(about).toContain('Compared with: 18 Nov 2026 to 19 Nov 2026');
    expect(about).toContain('Narrowed to: All sales');
    expect(about).toContain('Figures as of: not yet worked out');
    expect(about).toContain(
      'Prepared: 21 Nov 2026, 12:15 India time, by Ravi Kumar',
    );
    expect(about).toContain('Each .csv file is one table');
    expect(files['01-summary.csv']).toContain(
      '﻿Figure,This period,Period before,Change,Change (%)\r\n"Sales (without GST, less refunds)",427,0,427,New\r\n',
    );
    // A figure that has none says why.
    expect(files['01-summary.csv']).toContain(
      '"Average order (without GST, before refunds)",No orders,No orders,,\r\n',
    );
    expect(files['10-sales-register.csv']).toContain(
      '2026-11-20 10:15,Sale,A000000001,"Tulsi Tea, ""fresh""",TUL-100,Herbal Teas,,No brand,Kerala,UPI,1,427,5,21,448\r\n',
    );
    expect(audit.record).toHaveBeenCalledWith(prisma, {
      ...CONTEXT,
      action: 'report.sales_exported',
      targetType: 'report',
      after: {
        format: 'csv',
        from: '2026-11-20',
        to: '2026-11-21',
        registerLines: 1,
      },
    });
  });

  it('names the preparer as a Super User when the account is gone', async () => {
    const { exports, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue(null);

    const { file } = await exports.sales(CSV, CONTEXT, NOW);
    expect((await filesOf(file))['00-about.txt']).toContain(
      'India time, by a Super User',
    );
  });
});

describe('ReportExportsService, the tabs', () => {
  it('makes the customers report as CSV files, without the best customers’ names or emails', async () => {
    const { exports, customersReport, audit, prisma } = setup();

    const query = { ...CSV, unit: 'day' as const };
    const { fileName, type, file } = await exports.customers(
      query,
      CONTEXT,
      NOW,
    );
    expect(customersReport.customers).toHaveBeenCalledWith(query);
    expect(fileName).toBe(
      'herbal-commerce-customers-2026-11-20-to-2026-11-21.zip',
    );
    expect(type).toBe('application/zip');
    const files = await filesOf(file);
    expect(Object.keys(files)).toEqual([
      '00-about.txt',
      '01-summary.csv',
      '02-customers-by-day.csv',
    ]);
    expect(files['00-about.txt']).toContain(
      'Figures as of: 21 Nov 2026, 12:10 India time',
    );
    expect(files['00-about.txt']).toContain(
      'Customers’ names and emails are not in this download',
    );
    const text = Object.values(files).join('\n');
    expect(text).not.toContain('Asha');
    expect(text).not.toContain('asha@example.com');
    expect(audit.record).toHaveBeenCalledWith(prisma, {
      ...CONTEXT,
      action: 'report.customers_exported',
      targetType: 'report',
      after: { format: 'csv', from: '2026-11-20', to: '2026-11-21' },
    });
  });

  it('makes the orders report as CSV files, read live', async () => {
    const { exports, ordersReport, audit } = setup();

    const { fileName, file } = await exports.orders(
      { ...CSV, brandId: 'b1' },
      CONTEXT,
      NOW,
    );
    expect(ordersReport.orders).toHaveBeenCalledWith(
      { ...CSV, brandId: 'b1' },
      NOW,
    );
    expect(fileName).toBe(
      'herbal-commerce-orders-2026-11-20-to-2026-11-21.zip',
    );
    const files = await filesOf(file);
    expect(Object.keys(files)).toEqual([
      '00-about.txt',
      '01-waiting-now.csv',
      '02-summary.csv',
      '03-orders-by-day.csv',
      '04-refunds-by-status.csv',
      '05-refunds-by-reason.csv',
    ]);
    expect(files['00-about.txt']).toContain(
      'Read live: 21 Nov 2026, 12:15 India time',
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'report.orders_exported',
        after: {
          format: 'csv',
          from: '2026-11-20',
          to: '2026-11-21',
          brandId: 'b1',
        },
      }),
    );
  });

  it('makes the stock report as CSV files, saying a state never narrows it', async () => {
    const { exports, stockReport, audit } = setup();

    const query = { ...CSV, state: 'Kerala' as const };
    const { fileName, file } = await exports.stock(query, CONTEXT, NOW);
    expect(stockReport.stock).toHaveBeenCalledWith(query, NOW);
    expect(fileName).toBe(
      'herbal-commerce-stock-2026-11-20-to-2026-11-21-narrowed.zip',
    );
    const files = await filesOf(file);
    expect(Object.keys(files)).toEqual([
      '00-about.txt',
      '01-summary.csv',
      '02-pack-sizes.csv',
      '03-running-out-of-shelf-life.csv',
    ]);
    const about = files['00-about.txt'] ?? '';
    expect(about).toContain(
      'Period: 20 Nov 2026 to 21 Nov 2026, for the rate of sale over its 2 days up to today',
    );
    expect(about).not.toContain('Compared with');
    expect(about).toContain('Narrowed to: State: Kerala');
    expect(about).toContain(
      'A state or a way of paying never narrows the stock',
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'report.stock_exported',
        after: {
          format: 'csv',
          from: '2026-11-20',
          to: '2026-11-21',
          state: 'Kerala',
        },
      }),
    );
  });

  it('says nothing of places when the stock is not narrowed by one', async () => {
    const { exports, stockReport } = setup();
    stockReport.stock.mockResolvedValue({ ...STOCK, filters: ALL });

    const { fileName, file } = await exports.stock(CSV, CONTEXT, NOW);
    expect(fileName).toBe('herbal-commerce-stock-2026-11-20-to-2026-11-21.zip');
    expect((await filesOf(file))['00-about.txt']).not.toContain(
      'never narrows',
    );
  });

  it.each([
    ['customers', 'Customers report', ''],
    ['orders', 'Orders report', ''],
    ['stock', 'Stock report', '-narrowed'],
  ] as const)(
    'makes the %s report as a PDF, named for its period, audited',
    async (name, title, narrowed) => {
      const { exports, ordersReport, audit, prisma } = setup();
      ordersReport.orders.mockResolvedValue({
        ...ORDERS,
        totals: NO_ORDERS,
        previousTotals: NO_ORDERS,
      });

      const { fileName, type, file } = await exports[name](PDF, CONTEXT, NOW);
      expect(fileName).toBe(
        `herbal-commerce-${name}-2026-11-20-to-2026-11-21${narrowed}.pdf`,
      );
      expect(type).toBe('application/pdf');
      expect(file.subarray(0, 5).toString()).toBe('%PDF-');
      expect(file.toString('latin1')).toContain(
        `(${title}, 20 Nov 2026 to 21 Nov 2026`,
      );
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        ...CONTEXT,
        action: `report.${name}_exported`,
        targetType: 'report',
        after: {
          format: 'pdf',
          from: '2026-11-20',
          to: '2026-11-21',
        },
      });
    },
  );
});
