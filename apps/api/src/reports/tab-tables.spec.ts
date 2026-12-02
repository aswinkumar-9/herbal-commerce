import type {
  CustomerCounts,
  CustomersReport,
} from './customers-report.service';
import type { OrderCounts, OrdersReport } from './orders-report.service';
import type { ReportTable } from './report-tables';
import type { SalesFilters } from './sales-report.service';
import type { StockReport } from './stock-report.service';
import { RefundReason } from '../generated/prisma/enums';
import {
  customersTables,
  ordersTables,
  REFUND_REASON_NAMES,
  shortOf,
  shortTable,
  soldADay,
  stockTables,
} from './tab-tables';

const ALL: SalesFilters = {
  product: null,
  category: null,
  brand: null,
  state: null,
  method: null,
};
const PERIOD = { from: '2026-11-01', to: '2026-11-12' };
const BEFORE = { from: '2026-10-20', to: '2026-10-31' };

const names = (table: ReportTable) => table.columns.map((c) => c.name);

function customers(some: Partial<CustomerCounts> = {}): CustomerCounts {
  return {
    customers: 0,
    newCustomers: 0,
    returningCustomers: 0,
    boughtAgain: 0,
    accountsMade: 0,
    ...some,
  };
}

describe('customersTables', () => {
  const report: CustomersReport = {
    period: PERIOD,
    previousPeriod: BEFORE,
    filters: ALL,
    refreshedAt: new Date('2026-11-12T06:40:00.000Z'),
    totals: customers({
      customers: 3,
      newCustomers: 1,
      returningCustomers: 2,
      boughtAgain: 1,
      accountsMade: 2,
    }),
    previousTotals: customers({
      customers: 2,
      newCustomers: 2,
      accountsMade: 0,
    }),
    series: {
      unit: 'week',
      points: [
        {
          start: '2026-11-01',
          ...customers({ customers: 1 }),
          previous: customers(),
        },
        {
          start: '2026-11-02',
          ...customers({ customers: 2, newCustomers: 1 }),
          previous: customers({ customers: 1 }),
        },
        {
          start: '2026-11-09',
          ...customers(),
          previous: customers({ accountsMade: 3 }),
        },
      ],
    },
    topCustomers: [
      {
        userId: 'u1',
        name: 'Asha Rao',
        email: 'asha@example.com',
        orders: 2,
        salesRupees: 1284,
      },
    ],
  };

  it('sums up the customers beside the period before', () => {
    const [summary] = customersTables(report);
    expect(summary?.sheet).toBe('Summary');
    expect(summary?.rows).toEqual([
      ['Customers', 3, 2, 1, 0.5],
      ['New customers', 1, 2, -1, -0.5],
      ['Returning customers', 2, 0, 2, 'New'],
      ['Bought more than once', 1, 0, 1, 'New'],
      ['Accounts made', 2, 0, 2, 'New'],
    ]);
  });

  it('gives each bar its first and last day, the last ending with the period', () => {
    const [, bars] = customersTables(report);
    expect(bars?.sheet).toBe('Customers by week');
    expect(names(bars as ReportTable)).toEqual([
      'From',
      'To',
      'Customers',
      'New customers',
      'Returning customers',
      'Bought more than once',
      'Accounts made',
      'Customers, period before',
      'New customers, period before',
      'Returning customers, period before',
      'Bought more than once, period before',
      'Accounts made, period before',
    ]);
    expect(bars?.rows).toEqual([
      ['2026-11-01', '2026-11-01', 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      ['2026-11-02', '2026-11-08', 2, 1, 0, 0, 0, 1, 0, 0, 0, 0],
      ['2026-11-09', '2026-11-12', 0, 0, 0, 0, 0, 0, 0, 0, 0, 3],
    ]);
  });

  it('names a financial year as such', () => {
    const [, bars] = customersTables({
      ...report,
      series: { unit: 'year', points: [] },
    });
    expect(bars?.sheet).toBe('Customers by financial year');
  });

  it('never holds the best customers’ names or emails', () => {
    const text = JSON.stringify(customersTables(report));
    expect(text).not.toContain('Asha');
    expect(text).not.toContain('asha@example.com');
    expect(text).not.toContain('1284');
  });
});

function orders(some: Partial<OrderCounts> = {}): OrderCounts {
  return {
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
    ...some,
  };
}

describe('ordersTables', () => {
  const report: OrdersReport = {
    period: PERIOD,
    previousPeriod: BEFORE,
    filters: ALL,
    readAt: new Date('2026-11-12T06:45:00.000Z'),
    waiting: {
      payment: { orders: 1, since: new Date('2026-11-12T06:40:00.000Z') },
      toPack: { orders: 2, since: new Date('2026-11-10T04:00:00.000Z') },
      toShip: { orders: 0, since: null },
      onTheWay: { orders: 1, since: new Date('2026-11-09T18:29:00.000Z') },
      refunds: {
        refunds: 1,
        rupees: 498,
        since: new Date('2026-11-11T07:00:00.000Z'),
      },
      failedRefunds: { refunds: 0, rupees: 0, since: null },
    },
    totals: orders({
      placed: 4,
      paid: 3,
      toPack: 2,
      cancelled: 1,
      staffCancelledPaid: 1,
      waitingForPayment: 1,
    }),
    previousTotals: orders({ placed: 2, delivered: 2, paid: 2 }),
    series: {
      unit: 'day',
      points: [
        {
          start: '2026-11-11',
          ...orders({ placed: 1, waitingForPayment: 1 }),
          previous: orders({ placed: 2 }),
        },
        {
          start: '2026-11-12',
          ...orders({ placed: 3, paid: 3 }),
          previous: orders(),
        },
      ],
    },
    refunds: {
      byStatus: [
        { status: 'PROCESSED', refunds: 2, rupees: 945 },
        { status: 'PENDING', refunds: 0, rupees: 0 },
        { status: 'REQUESTED', refunds: 1, rupees: 498 },
        { status: 'FAILED', refunds: 0, rupees: 0 },
        { status: 'GIVEN_BACK', refunds: 1, rupees: 498 },
      ],
      byReason: [
        { reason: 'CANCELLED_BY_CUSTOMER', refunds: 1, rupees: 498 },
        { reason: 'CANCELLED_BY_STAFF', refunds: 1, rupees: 498 },
        { reason: 'ORDER_EXPIRED', refunds: 0, rupees: 0 },
        { reason: 'ORDER_CANCELLED', refunds: 1, rupees: 498 },
        { reason: 'ALREADY_PAID', refunds: 1, rupees: 447 },
      ],
    },
  };
  const [waiting, summary, bars, byStatus, byReason] = ordersTables(report);

  it('lists what waits now, each since the oldest, in India’s time', () => {
    expect(waiting?.sheet).toBe('Waiting now');
    expect(waiting?.note).toContain('read at 12 Nov 2026, 12:15 India time');
    expect(waiting?.rows).toEqual([
      ['Waiting for payment', 1, null, '2026-11-12 12:10:00'],
      ['To pack', 2, null, '2026-11-10 09:30:00'],
      ['Packed, for the courier', 0, null, null],
      // 23:59 in India: still the 9th.
      ['On its way', 1, null, '2026-11-09 23:59:00'],
      ['Refunds on their way', 1, 498, '2026-11-11 12:30:00'],
      ['Refunds to give back by hand', 0, 0, null],
    ]);
  });

  it('sums up the orders placed by where each is now, and who cancelled', () => {
    expect(summary?.rows.map((row) => row.slice(0, 3))).toEqual([
      ['Placed', 4, 2],
      ['Paid for', 3, 2],
      ['Waiting for payment', 1, 0],
      ['To pack', 2, 0],
      ['Packed, for the courier', 0, 0],
      ['On its way', 0, 0],
      ['Delivered', 0, 2],
      ['Not paid in time', 0, 0],
      ['Cancelled', 1, 0],
      ['Cancelled by the customer, before paying', 0, 0],
      ['Cancelled by the customer, after paying', 0, 0],
      ['Cancelled by a Super User, before paying', 0, 0],
      ['Cancelled by a Super User, after paying', 1, 0],
    ]);
  });

  it('gives each bar every step and the orders placed in the period before', () => {
    expect(bars?.sheet).toBe('Orders by day');
    // A day's bar is one day: one column for it.
    expect(names(bars as ReportTable)).toHaveLength(1 + 13 + 1);
    expect(names(bars as ReportTable)[0]).toBe('Day');
    expect(names(bars as ReportTable).at(-1)).toBe('Placed, period before');
    expect(bars?.rows).toEqual([
      ['2026-11-11', 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
      ['2026-11-12', 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ]);
  });

  it('names the refunds by status and by reason, in the report’s order', () => {
    expect(byStatus?.rows).toEqual([
      ['Back with the customer', 2, 945],
      ['On its way back', 0, 0],
      ['Being sent to Razorpay', 1, 498],
      ['Failed: give it back by hand', 0, 0],
      ['Given back by hand', 1, 498],
    ]);
    expect(byReason?.rows.map((row) => row[0])).toEqual([
      'The customer cancelled the order',
      'A Super User cancelled the order',
      'Paid after the order expired, with its stock gone',
      'Paid for an order already cancelled',
      'A second payment for an order already paid',
    ]);
  });
});

describe('stockTables', () => {
  const size = {
    variantId: 'v1',
    productId: 'p1',
    productName: 'Ashwagandha Capsules',
    sku: 'ASH-60',
    quantity: 60,
    unit: 'CAPSULES' as const,
    onSale: true,
    sellable: 8,
    lowStockAt: 10,
    level: 'LOW' as const,
    soldPacks: 3,
    daysOfCover: 66,
  };
  const report: StockReport = {
    period: PERIOD,
    filters: ALL,
    readAt: new Date('2026-11-12T06:45:00.000Z'),
    rateDays: 12,
    totals: {
      packSizes: 2,
      out: 1,
      low: 1,
      sellablePacks: 8,
      sellableRupees: 3592,
      unsellablePacks: 5,
    },
    packSizes: [
      size,
      {
        ...size,
        variantId: 'v2',
        productName: 'Neem Soap',
        sku: 'NEEM-1',
        quantity: 1,
        unit: 'PIECES',
        onSale: false,
        sellable: 0,
        level: 'OUT',
        soldPacks: -2,
        daysOfCover: null,
      },
    ],
    shelfLife: [
      {
        batchId: 'b1',
        variantId: 'v1',
        productName: 'Ashwagandha Capsules',
        sku: 'ASH-60',
        quantity: 60,
        unit: 'CAPSULES',
        batchNumber: 'AS1',
        expiresOn: '2027-06-10',
        stopsSellingOn: '2026-12-10',
        packs: 8,
        daysLeft: 28,
        leftOver: 1,
      },
    ],
  };
  const [summary, sizes, shelfLife] = stockTables(report);

  it('sums up the stock now', () => {
    expect(summary?.rows).toEqual([
      ['Pack sizes on sale', 2],
      ['Out of stock', 1],
      ['Low', 1],
      ['Packs that may be sold', 8],
      ['What they fetch at today’s prices, with GST (₹)', 3592],
      ['Packs too near expiry to sell, of any pack size', 5],
      ['Days the rate of sale is taken over', 12],
    ]);
    expect(summary?.note).toContain('Read at 12 Nov 2026, 12:15 India time');
  });

  it('lists the pack sizes on sale out of stock or low, those out first', () => {
    const out = {
      ...size,
      variantId: 'v3',
      productName: 'Tulsi Tea',
      sku: 'TUL-100',
      sellable: 0,
      level: 'OUT' as const,
      daysOfCover: null,
    };
    const fine = { ...size, variantId: 'v4', level: 'OK' as const };
    const short = { ...report, packSizes: [...report.packSizes, out, fine] };
    // Neem Soap is out, but not on sale.
    expect(shortOf(short).map((item) => item.variantId)).toEqual(['v3', 'v1']);
    const table = shortTable(short);
    expect(names(table)).toEqual([
      'Product',
      'SKU',
      'Pack size',
      'Level',
      'May be sold',
      'Low at',
      'Sold in the period',
      'Days of cover',
    ]);
    expect(table.rows).toEqual([
      ['Tulsi Tea', 'TUL-100', '60 capsules', 'Out of stock', 0, 10, 3, null],
      ['Ashwagandha Capsules', 'ASH-60', '60 capsules', 'Low', 8, 10, 3, 66],
    ]);
    expect(shortTable({ ...report, packSizes: [fine] })).toMatchObject({
      rows: [],
      empty: 'Every pack size on sale has more than its low mark.',
    });
  });

  it('lists every pack size with its level, its rate and its cover', () => {
    expect(names(sizes as ReportTable)).toEqual([
      'Product',
      'SKU',
      'Pack size',
      'On sale',
      'Level',
      'Low at',
      'May be sold',
      'Sold in the period',
      'Sold a day',
      'Days of cover',
    ]);
    expect(sizes?.rows).toEqual([
      [
        'Ashwagandha Capsules',
        'ASH-60',
        '60 capsules',
        'Yes',
        'Low',
        10,
        8,
        3,
        0.25,
        66,
      ],
      [
        'Neem Soap',
        'NEEM-1',
        '1 piece',
        'No',
        'Out of stock',
        10,
        0,
        -2,
        0,
        null,
      ],
    ]);
  });

  it('takes no rate over no days', () => {
    expect(soldADay(size, 0)).toBe(0);
    expect(soldADay(size, 12)).toBe(0.25);
  });

  it('lists the batches running out of shelf life', () => {
    expect(shelfLife?.rows).toEqual([
      [
        'Ashwagandha Capsules',
        'ASH-60',
        '60 capsules',
        'AS1',
        '2027-06-10',
        '2026-12-10',
        28,
        8,
        1,
      ],
    ]);
    expect(shelfLife?.empty).toBe(
      'No batch stops selling in the next 90 days.',
    );
  });
});

describe('REFUND_REASON_NAMES', () => {
  it("names every reason a refund can have, a return's among them", () => {
    for (const reason of Object.values(RefundReason)) {
      expect(REFUND_REASON_NAMES[reason]).toMatch(/^[A-Z].{5,}$/);
    }
    expect(REFUND_REASON_NAMES.RETURNED).toBe('Packs the customer returned');
  });
});
