import type {
  Content,
  ContentColumns,
  ContentStack,
  ContentTable,
  ContentText,
} from 'pdfmake/interfaces';
import type {
  CustomerCounts,
  CustomersReport,
} from './customers-report.service';
import type { OrderCounts, OrdersReport } from './orders-report.service';
import type { About } from './report-tables';
import type { SalesFilters } from './sales-report.service';
import type { StockPackSize, StockReport } from './stock-report.service';
import {
  customersPdf,
  customersPdfReport,
  ordersPdf,
  ordersPdfReport,
  stockPdf,
  stockPdfReport,
  waitedName,
} from './tab-pdf';

const ALL: SalesFilters = {
  product: null,
  category: null,
  brand: null,
  state: null,
  method: null,
};
const PERIOD = { from: '2026-11-11', to: '2026-11-12' };
const BEFORE = { from: '2026-11-09', to: '2026-11-10' };
const READ = new Date('2026-11-12T06:45:00.000Z');
const ABOUT: About = {
  title: 'Report',
  period: '11 Nov 2026 to 12 Nov 2026',
  comparedWith: '9 Nov 2026 to 10 Nov 2026',
  filters: ALL,
  asOf: { label: 'Read live', value: '12 Nov 2026, 12:15 India time' },
  preparedAt: READ,
  preparedBy: 'Ravi Kumar',
  notes: [],
};

// The text of anything on a page, a page number by what it points at.
function textOf(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content.map(textOf).join('');
  }
  if (content && typeof content === 'object') {
    if ('pageReference' in content) {
      return `[page of ${String(content.pageReference)}]`;
    }
    if ('text' in content) {
      return textOf((content as ContentText).text);
    }
    if ('stack' in content) {
      return textOf((content as ContentStack).stack);
    }
    if ('columns' in content) {
      return textOf((content as ContentColumns).columns);
    }
    if ('table' in content) {
      return textOf((content as ContentTable).table.body.flat());
    }
  }
  return '';
}

// A row of tiles' cells, gaps left out.
const tilesOf = (row: Content | undefined) =>
  ((row as ContentTable | undefined)?.table.body[0] ?? []).filter(
    (cell) => 'stack' in (cell as object),
  ) as ContentStack[];
const svgOf = (content: unknown): string =>
  ((content as ContentStack).stack[3] as { svg: string }).svg;

// How high each point of a chart's line is drawn, and of its dashed line
// for the period before.
function heightsOf(svg: string) {
  const heights = (stroke: string) =>
    (
      new RegExp(
        `<polyline points="([^"]+)" fill="none" stroke="${stroke}"`,
      ).exec(svg)?.[1] ?? ''
    )
      .split(' ')
      .map((point) => point.split(',')[1]);
  return { now: heights('#1f7a55'), before: heights('#7f8d82') };
}

function customerCounts(some: Partial<CustomerCounts> = {}): CustomerCounts {
  return {
    customers: 0,
    newCustomers: 0,
    returningCustomers: 0,
    boughtAgain: 0,
    accountsMade: 0,
    ...some,
  };
}

const CUSTOMERS: CustomersReport = {
  period: PERIOD,
  previousPeriod: BEFORE,
  filters: ALL,
  refreshedAt: READ,
  totals: customerCounts({
    customers: 7,
    newCustomers: 3,
    returningCustomers: 4,
    boughtAgain: 1,
    accountsMade: 5,
  }),
  previousTotals: customerCounts({ customers: 5, newCustomers: 4 }),
  series: {
    unit: 'day',
    points: [
      {
        start: '2026-11-11',
        ...customerCounts({ customers: 3 }),
        previous: customerCounts({ customers: 1 }),
      },
      {
        start: '2026-11-12',
        ...customerCounts({ customers: 4 }),
        previous: customerCounts({ customers: 4 }),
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

describe('customersPdfReport', () => {
  it('opens on the tiles, each beside the period before', () => {
    const { front } = customersPdfReport(CUSTOMERS, ABOUT);
    const [first, second] = [tilesOf(front[0]), tilesOf(front[1])];
    expect(first.map(textOf)).toEqual([
      'Customers7Up 40% from 5Paid for at least one order in the period.',
      'New customers3Down 25% from 4Paid for the first time.',
      'Returning customers4Up 4 from 0Had paid before.',
    ]);
    expect(second.map(textOf)).toEqual([
      'Bought more than once1Up 1 from 014% of the customers paid for more than one order in the period.',
      'Accounts made5Up 5 from 0Customers’ accounts made in the period, whether they paid or not.',
    ]);
    // The accounts over two places, as on the page.
    expect(second[1]).toMatchObject({ colSpan: 3 });
  });

  it('says accounts are never narrowed, when the report is', () => {
    const { front } = customersPdfReport(
      { ...CUSTOMERS, filters: { ...ALL, state: { state: 'Kerala' } } },
      ABOUT,
    );
    expect(textOf(tilesOf(front[1])[1])).toContain(
      'Never narrowed: an account has no products, state or way of paying.',
    );
  });

  it('charts the customers of each bar over the period before', () => {
    const { front } = customersPdfReport(CUSTOMERS, ABOUT);
    expect(textOf(front[2])).toContain('Customers each day');
    const svg = svgOf(front[2]);
    expect(svg).toContain('>11 Nov</text>');
    expect(svg).toMatch(/<polyline [^>]*stroke="#1f7a55"/);
    expect(svg).toMatch(/<polyline [^>]*stroke-dasharray/);
    // 3 and 4 customers over 1 and 4, on a scale of 0 to 4.
    expect(heightsOf(svg)).toEqual({ now: ['38', '6'], before: ['102', '6'] });
    const weeks = customersPdfReport(
      { ...CUSTOMERS, series: { ...CUSTOMERS.series, unit: 'week' } },
      ABOUT,
    );
    expect(textOf(weeks.front[2])).toContain('Customers each week');
  });

  it('says so, with no chart, when no one paid or made an account', () => {
    const quiet = customersPdfReport(
      { ...CUSTOMERS, totals: customerCounts() },
      ABOUT,
    );
    expect(textOf(quiet.front[2])).toBe(
      'No one paid for an order or made an account in this period.',
    );
    // Accounts alone are not quiet.
    const accounts = customersPdfReport(
      { ...CUSTOMERS, totals: customerCounts({ accountsMade: 1 }) },
      ABOUT,
    );
    expect(textOf(accounts.front[2])).toContain('Customers each day');
  });

  it('holds the bars in full, the tiles being the summary, and never a customer’s name or email', () => {
    const report = customersPdfReport(CUSTOMERS, ABOUT);
    expect(report.tables.map(({ table }) => table.title)).toEqual([
      'Customers each day',
    ]);
    const all = JSON.stringify(report);
    expect(all).not.toContain('Asha');
    expect(all).not.toContain('asha@example.com');
  });
});

describe('waitedName', () => {
  const at = new Date('2026-11-12T06:45:00.000Z');
  const ago = (minutes: number) => new Date(at.getTime() - minutes * 60_000);

  it('says how long, as a person does', () => {
    expect(waitedName(ago(0.5), at)).toBe('under a minute');
    // A clock a little ahead.
    expect(waitedName(ago(-2), at)).toBe('under a minute');
    expect(waitedName(ago(1), at)).toBe('1 minute');
    expect(waitedName(ago(59), at)).toBe('59 minutes');
    expect(waitedName(ago(60), at)).toBe('1 hour');
    expect(waitedName(ago(47 * 60 + 59), at)).toBe('47 hours');
    expect(waitedName(ago(48 * 60), at)).toBe('2 days');
  });
});

function orderCounts(some: Partial<OrderCounts> = {}): OrderCounts {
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

const ORDERS: OrdersReport = {
  period: PERIOD,
  previousPeriod: BEFORE,
  filters: ALL,
  readAt: READ,
  waiting: {
    payment: { orders: 1, since: new Date('2026-11-12T06:40:00.000Z') },
    toPack: { orders: 2, since: new Date('2026-11-10T04:00:00.000Z') },
    toShip: { orders: 0, since: null },
    onTheWay: { orders: 1, since: new Date('2026-11-12T05:45:00.000Z') },
    refunds: {
      refunds: 1,
      rupees: 498,
      since: new Date('2026-11-11T07:00:00.000Z'),
    },
    failedRefunds: { refunds: 0, rupees: 0, since: null },
  },
  totals: orderCounts({
    placed: 4,
    paid: 3,
    toPack: 2,
    delivered: 1,
    waitingForPayment: 1,
    cancelled: 1,
    staffCancelledPaid: 1,
  }),
  previousTotals: orderCounts({ placed: 2, paid: 2, delivered: 2 }),
  series: {
    unit: 'day',
    points: [
      {
        start: '2026-11-11',
        ...orderCounts({ placed: 1 }),
        previous: orderCounts({ placed: 2 }),
      },
      {
        start: '2026-11-12',
        ...orderCounts({ placed: 3 }),
        previous: orderCounts(),
      },
    ],
  },
  refunds: {
    byStatus: [
      { status: 'REQUESTED', refunds: 0, rupees: 0 },
      { status: 'PENDING', refunds: 1, rupees: 498 },
      { status: 'PROCESSED', refunds: 2, rupees: 945 },
      { status: 'FAILED', refunds: 0, rupees: 0 },
      { status: 'GIVEN_BACK', refunds: 0, rupees: 0 },
    ],
    byReason: [
      { reason: 'ORDER_EXPIRED', refunds: 0, rupees: 0 },
      { reason: 'ORDER_CANCELLED', refunds: 0, rupees: 0 },
      { reason: 'ALREADY_PAID', refunds: 1, rupees: 447 },
      { reason: 'CANCELLED_BY_CUSTOMER', refunds: 0, rupees: 0 },
      { reason: 'CANCELLED_BY_STAFF', refunds: 2, rupees: 996 },
    ],
  },
};

// The front's parts by their place: the waiting, the placed, the refunds.
function frontOf(report: OrdersReport) {
  const { front } = ordersPdfReport(report, ABOUT);
  return { front, texts: front.map(textOf) };
}

describe('ordersPdfReport, what waits now', () => {
  it('heads it with when the orders were read', () => {
    const { texts } = frontOf(ORDERS);
    expect(texts[0]).toBe('Waiting now');
    expect(texts[1]).toBe(
      'As the orders were when read, at 12 Nov 2026, 12:15 India time, whatever the period.',
    );
    const narrowed = frontOf({
      ...ORDERS,
      filters: { ...ALL, brand: { brandId: 'b1', name: 'Jiva' } },
    });
    expect(narrowed.texts[1]).toContain(
      ' Narrowed as the rest of the report is.',
    );
  });

  it('gives each step its count and how long the oldest has waited', () => {
    const { front } = frontOf(ORDERS);
    expect(tilesOf(front[2]).map(textOf)).toEqual([
      'To pack2The oldest was paid for 2 days earlier, on 10 Nov 2026, 09:30.',
      'Packed, for the courier0Nothing waits for the courier.',
      'On its way1The oldest went to the courier 1 hour earlier, on 12 Nov 2026, 11:15.',
    ]);
    expect(tilesOf(front[3]).map(textOf)).toEqual([
      'Waiting for payment1The oldest was placed 5 minutes earlier, on 12 Nov 2026, 12:10.',
      'Refunds on their way1₹498 in all. The oldest was asked for 23 hours earlier, on 11 Nov 2026, 12:30.',
      'Refunds to give back by hand0None failed.',
    ]);
    expect(textOf(front[4])).toBe(
      'Each with its amount and when the oldest began: “Waiting now”, page [page of waiting]',
    );
  });

  it('says when nothing waits at a step', () => {
    const none = { orders: 0, since: null };
    const { front } = frontOf({
      ...ORDERS,
      waiting: {
        ...ORDERS.waiting,
        payment: none,
        toPack: none,
        onTheWay: none,
        refunds: { refunds: 0, rupees: 0, since: null },
      },
    });
    expect(textOf(front[2])).toContain('Nothing to pack.');
    expect(textOf(front[2])).toContain('Nothing is with a courier.');
    expect(textOf(front[3])).toContain('No order waits for payment.');
    expect(textOf(front[3])).toContain('None on its way.');
  });

  it('marks refunds to give back by hand in red', () => {
    const { front } = frontOf({
      ...ORDERS,
      waiting: {
        ...ORDERS.waiting,
        failedRefunds: {
          refunds: 2,
          rupees: 896,
          since: new Date('2026-11-11T07:00:00.000Z'),
        },
      },
    });
    const failed = tilesOf(front[3])[2];
    expect(textOf(failed)).toContain(
      '₹896 in all. Razorpay could not give these back: a Super User must, by hand.',
    );
    const note = failed?.stack.at(-1) as ContentColumns;
    expect(note.columns[1]).toMatchObject({ color: '#b42318' });
  });
});

describe('ordersPdfReport, the orders placed', () => {
  it('keeps the heading with the first tiles, each beside the period before', () => {
    const { front } = frontOf(ORDERS);
    const head = front[5] as ContentStack;
    expect(head.unbreakable).toBe(true);
    expect(textOf(head.stack[0])).toBe('Placed in the period');
    expect(textOf(head.stack[1])).toBe(
      'The orders placed in the period, as each is now, beside those placed in the period before.',
    );
    expect(tilesOf(head.stack[2]).map(textOf)).toEqual([
      'Placed4Up 100% from 2Paid for or not.',
      'Paid for3Up 50% from 275% of those placed.',
      'Delivered1Down 50% from 225% of those placed, so far.',
    ]);
    const second = tilesOf(front[6]);
    expect(second.map(textOf)).toEqual([
      'Cancelled1Up 1 from 025% of those placed.',
      'Not paid in time0Same as before, 0Each held its stock for 15 minutes, then gave it back.',
    ]);
    // More cancelled is worse.
    const change = ((second[0] as ContentStack).stack as ContentText[]).find(
      (item) => item.style === 'tileChange',
    );
    expect(change).toMatchObject({ color: '#b42318' });
    expect(second[1]).toMatchObject({ colSpan: 3 });
  });

  it('says only those paid one way count, when narrowed to it', () => {
    const { front } = frontOf({
      ...ORDERS,
      filters: { ...ALL, method: { method: 'UPI' } },
    });
    expect(textOf(front[5])).toContain(
      'Only those paid this way: an order not paid for has no way yet.',
    );
  });

  it('charts the orders placed each bar, then where they are and who cancelled', () => {
    const { front, texts } = frontOf(ORDERS);
    expect(texts[7]).toContain('Orders placed each day');
    expect(svgOf(front[7])).toContain('>12 Nov</text>');
    // 1 and 3 placed over 2 and none, on a scale of 0 to 3.
    expect(heightsOf(svgOf(front[7]))).toEqual({
      now: ['91.33', '6'],
      before: ['48.67', '134'],
    });
    const [where, cancelled] = (front[8] as ContentColumns).columns.map(textOf);
    expect(where).toBe(
      'Where they are nowEach order placed in the period, at its step now.Waiting for payment1 orderTo pack2 ordersDelivered1 orderCancelled1 order',
    );
    expect(cancelled).toBe(
      'Cancelled, by whomAfter paying, the payment went back in full.A Super User, after paying1 order',
    );
    expect(texts[9]).toBe(
      'Each step beside the period before: “Orders placed in the period”, page [page of placed]',
    );
  });

  it('says so when no order was placed in either period', () => {
    const { front, texts } = frontOf({
      ...ORDERS,
      totals: orderCounts(),
      previousTotals: orderCounts(),
    });
    expect(texts[5]).toContain(
      'No order was placed in this period or the one before.',
    );
    expect((front[5] as ContentStack).unbreakable).toBe(true);
    expect(texts[6]).toContain('Refunds asked for');
  });

  it('still shows a period with none placed beside one with some', () => {
    const { texts } = frontOf({ ...ORDERS, totals: orderCounts() });
    expect(texts[7]).toContain('Orders placed each day');
  });
});

describe('ordersPdfReport, the refunds', () => {
  it('counts them, then lists their amounts by how each is now and by why', () => {
    const { front } = frontOf(ORDERS);
    const refunds = front.at(-1) as ContentStack;
    expect(refunds.unbreakable).toBe(true);
    expect(textOf(refunds.stack[0])).toBe('Refunds asked for');
    const count = refunds.stack[2] as ContentText;
    expect(textOf(count)).toBe('3 refunds, ₹1,443 in all');
    expect((count.text as ContentText[])[0]).toMatchObject({ bold: true });
    const [status, reason] = (refunds.stack[3] as ContentColumns).columns.map(
      textOf,
    );
    expect(status).toBe(
      'By how each is nowOn its way back₹498Back with the customer₹945Each with its count: page [page of refundStatus]',
    );
    expect(reason).toBe(
      'By whyA second payment for an order already paid₹447A Super User cancelled the order₹996Each with its count: page [page of refundReason]',
    );
  });

  it('says so when none was asked for', () => {
    const none = ORDERS.refunds.byStatus.map((row) => ({
      ...row,
      refunds: 0,
      rupees: 0,
    }));
    const { front } = frontOf({
      ...ORDERS,
      refunds: { byStatus: none, byReason: [] },
    });
    expect(textOf(front.at(-1))).toContain(
      'No refund was asked for in this period.',
    );
  });

  it('holds every table in full, those pointed at by their page', () => {
    const { tables } = ordersPdfReport(ORDERS, ABOUT);
    expect(tables.map(({ table, id }) => [table.title, id])).toEqual([
      ['Waiting now', 'waiting'],
      ['Orders placed in the period', 'placed'],
      ['Orders placed each day', undefined],
      ['Refunds asked for in the period, by how each is now', 'refundStatus'],
      ['Refunds asked for in the period, by why', 'refundReason'],
    ]);
  });
});

const SIZE: StockPackSize = {
  variantId: 'v1',
  productId: 'p1',
  productName: 'Ashwagandha Capsules',
  sku: 'ASH-60',
  quantity: 60,
  unit: 'CAPSULES',
  onSale: true,
  sellable: 8,
  lowStockAt: 10,
  level: 'LOW',
  soldPacks: 3,
  daysOfCover: 66,
};
const BATCH: StockReport['shelfLife'][number] = {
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
};
const STOCK: StockReport = {
  period: PERIOD,
  filters: ALL,
  readAt: READ,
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
    { ...SIZE, variantId: 'v3', sku: 'ASH-30', quantity: 30, daysOfCover: 4 },
    SIZE,
    // On sale, with stock, not sold in the period.
    { ...SIZE, variantId: 'v4', level: 'OK', daysOfCover: null },
    // Not on sale.
    { ...SIZE, variantId: 'v5', onSale: false, daysOfCover: 2 },
    { ...SIZE, variantId: 'v6', onSale: false, daysOfCover: null },
    { ...SIZE, variantId: 'v2', sellable: 0, level: 'OUT', daysOfCover: 0 },
    { ...SIZE, variantId: 'v7', sellable: 0, level: 'OUT', daysOfCover: null },
  ],
  shelfLife: [BATCH],
};

describe('stockPdfReport', () => {
  it('opens on the stock now, what to put right in red', () => {
    const { front } = stockPdfReport(STOCK, ABOUT);
    const [first, second] = [tilesOf(front[0]), tilesOf(front[1])];
    expect(first.map(textOf)).toEqual([
      'Out of stock1Pack sizes on sale with nothing that may be sold.',
      'Low1At their own low mark or below.',
      'Packs that may be sold8In 2 pack sizes on sale.',
    ]);
    expect(second.map(textOf)).toEqual([
      'Worth₹3,592At today’s prices, GST included.',
      'Too near expiry to sell5Packs in batches with less than 6 months left: write them off or send them back.',
    ]);
    expect(second[1]).toMatchObject({ colSpan: 3 });
    const red = (tile: ContentStack | undefined) =>
      'columns' in ((tile as ContentStack).stack.at(-1) as object);
    expect([first[0], first[1], second[0], second[1]].map(red)).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });

  it('says all is well when nothing is out or too near expiry', () => {
    const { front } = stockPdfReport(
      { ...STOCK, totals: { ...STOCK.totals, out: 0, unsellablePacks: 0 } },
      ABOUT,
    );
    expect(textOf(tilesOf(front[0])[0])).toBe(
      'Out of stock0Every pack size on sale has stock.',
    );
    expect(textOf(tilesOf(front[1])[1])).toBe(
      'Too near expiry to sell0No pack on the shelf is too near its expiry.',
    );
    const out = tilesOf(front[0])[0] as ContentStack;
    expect('columns' in (out.stack.at(-1) as object)).toBe(false);
  });

  it('lists the days of cover of what is on sale and sold, the shortest first', () => {
    const { front } = stockPdfReport(STOCK, ABOUT);
    expect(textOf(front[2])).toBe(
      'Days of cover' +
        'How long the packs that may be sold last at the period’s rate of sale, over its 12 days to today, the shortest 10 first. 1 pack size on sale with stock did not sell in the period.' +
        'Ashwagandha Capsules, 30 capsules4 days' +
        'Ashwagandha Capsules, 60 capsules66 days' +
        'Every pack size: “Stock against sales, by pack size”, page [page of packSizes]',
    );
    const many = stockPdfReport(
      {
        ...STOCK,
        packSizes: Array.from({ length: 12 }, (_, i) => ({
          ...SIZE,
          variantId: `v${i}`,
          quantity: i + 1,
          daysOfCover: i,
        })),
      },
      ABOUT,
    );
    const rows = ((many.front[2] as ContentStack).stack[2] as ContentTable)
      .table.body;
    expect(rows).toHaveLength(10);
  });

  it('says why nothing is listed, with no days to today', () => {
    const { front } = stockPdfReport(
      { ...STOCK, rateDays: 0, packSizes: [] },
      ABOUT,
    );
    expect(textOf(front[2])).toContain(
      'The period has no days to today yet, so nothing has sold in it.',
    );
    const sold = stockPdfReport({ ...STOCK, packSizes: [] }, ABOUT);
    expect(textOf(sold.front[2])).toContain(
      'Nothing on sale sold in this period.',
    );
    expect(textOf(sold.front[2])).not.toContain('did not sell');
  });

  it('counts what to order more of, pointing at its table', () => {
    const { front } = stockPdfReport(STOCK, ABOUT);
    expect(textOf(front[4])).toBe(
      'Out of stock or low' +
        '1 pack size on sale out of stock and 1 low: order more of them.' +
        'Each one: “Out of stock or low”, page [page of short]',
    );
    const none = stockPdfReport(
      { ...STOCK, packSizes: [{ ...SIZE, level: 'OK' }] },
      ABOUT,
    );
    expect(textOf(none.front[4])).toBe(
      'Out of stock or lowEvery pack size on sale has more than its low mark.',
    );
  });

  it('counts the batches running out of shelf life, and what will be left', () => {
    const { front } = stockPdfReport(STOCK, ABOUT);
    expect(textOf(front[5])).toBe(
      'Running out of shelf life' +
        '1 batch stops selling within 90 days, or has, with 8 packs in it: a batch stops selling 6 months before it expires. At the period’s rate, about 1 pack will be left over.' +
        'Each batch: “Batches running out of shelf life”, page [page of shelfLife]',
    );
    const two = stockPdfReport(
      {
        ...STOCK,
        shelfLife: [
          { ...BATCH, leftOver: 0 },
          { ...BATCH, batchId: 'b2', packs: 1, leftOver: 0 },
        ],
      },
      ABOUT,
    );
    expect(textOf(two.front[5])).toContain(
      '2 batches stop selling within 90 days, or have, with 9 packs in them:',
    );
    expect(textOf(two.front[5])).toContain(
      'At the period’s rate, all will be sold first.',
    );
    const none = stockPdfReport({ ...STOCK, shelfLife: [] }, ABOUT);
    expect(textOf(none.front[5])).toBe(
      'Running out of shelf lifeNo batch stops selling in the next 90 days.',
    );
  });

  it('holds what to order more of, then every pack size and batch', () => {
    const { tables } = stockPdfReport(STOCK, ABOUT);
    expect(tables.map(({ table, id }) => [table.title, id])).toEqual([
      ['Out of stock or low', 'short'],
      ['Stock against sales, by pack size', 'packSizes'],
      ['Batches running out of shelf life', 'shelfLife'],
    ]);
  });
});

describe('the tab PDFs', () => {
  it('are made as PDFs', async () => {
    for (const file of await Promise.all([
      customersPdf(CUSTOMERS, ABOUT),
      ordersPdf(ORDERS, ABOUT),
      stockPdf(STOCK, ABOUT),
    ])) {
      expect(file.subarray(0, 5).toString()).toBe('%PDF-');
    }
  });
});
