import type { Content } from 'pdfmake/interfaces';
import type {
  CustomerCounts,
  CustomersReport,
} from './customers-report.service';
import type { OrderCounts, OrdersReport } from './orders-report.service';
import {
  barList,
  type ChartBar,
  changeFrom,
  chartKey,
  counted,
  heading,
  lineChart,
  type ListItem,
  type PdfFigure,
  type PdfReport,
  type PdfTile,
  pointer,
  quietNote,
  reportPdf,
  runs,
  shareName,
  signedCount,
  signedRupees,
  tiles,
  UPRIGHT_WIDTH,
  words,
} from './report-pdf';
import {
  type About,
  BAR_WORDS,
  isFiltered,
  momentName,
  packSizeName,
} from './report-tables';
import { barLabel } from './sales-pdf';
import type { StockReport } from './stock-report.service';
import {
  customersTables,
  ordersTables,
  REFUND_REASON_NAMES,
  REFUND_STATUS_NAMES,
  shortOf,
  shortTable,
  stockTables,
} from './tab-tables';

// The customers, orders and stock reports as PDFs (part 15F), laid out
// like the Sales page's tabs: their tiles, beside the period before where
// they have one, their charts and lists, then every table in full. The best
// customers' names and emails are never in them (the owner's choice,
// 2026-11-27).

const HALF = (UPRIGHT_WIDTH - 16) / 2;

const note = (text: string): Content => ({
  text: words(text),
  style: 'note',
  margin: [0, -3, 0, 8],
});

// A line pointing at a table's page.
const pointing = (text: string, id: string): Content => ({
  stack: [pointer(text, id)],
  margin: [0, 0, 0, 8],
});

// Counts over time beside the period before, with what they are.
const chart = (title: string, says: string, bars: ChartBar[]): Content => ({
  stack: [heading(title), note(says), chartKey('line'), lineChart(bars)],
  unbreakable: true,
  margin: [0, 0, 0, 12],
});

// Two lists side by side.
const pair = (left: Content, right: Content): Content => ({
  columns: [
    { width: HALF, stack: [left] },
    { width: HALF, stack: [right] },
  ],
  columnGap: 16,
  margin: [0, 0, 0, 12],
});

// A heading kept with what follows it.
const kept = (...items: Content[]): Content => ({
  stack: items,
  unbreakable: true,
});

// Something counted over time: the chart's points, each bar beside the
// same days of the period before.
function countPoints<T>(
  points: readonly (T & { start: string; previous: T })[],
  unit: CustomersReport['series']['unit'],
  pick: (counts: T) => number,
) {
  return points.map((point) => ({
    label: barLabel(point.start, unit),
    value: pick(point),
    before: pick(point.previous),
  }));
}

// A count beside the period before's.
function countFigure<T>(
  now: T,
  before: T,
  pick: (counts: T) => number,
  figure: Omit<PdfFigure, 'value' | 'change'>,
): PdfFigure {
  return {
    ...figure,
    value: signedCount(pick(now)),
    change: changeFrom(pick(now), pick(before), signedCount),
  };
}

export function customersPdfReport(
  report: CustomersReport,
  about: About,
): PdfReport {
  const { totals: now, previousTotals: before } = report;
  const figure = (
    key: keyof CustomerCounts,
    label: string,
    says: string,
  ): PdfFigure =>
    countFigure(now, before, (counts) => counts[key], { label, note: says });
  const unit = BAR_WORDS[report.series.unit];
  const quiet = now.customers === 0 && now.accountsMade === 0;
  const front: Content[] = [
    ...tiles([
      [
        {
          figures: [
            figure(
              'customers',
              'Customers',
              'Paid for at least one order in the period.',
            ),
          ],
        },
        {
          figures: [
            figure('newCustomers', 'New customers', 'Paid for the first time.'),
          ],
        },
        {
          figures: [
            figure(
              'returningCustomers',
              'Returning customers',
              'Had paid before.',
            ),
          ],
        },
      ],
      [
        {
          figures: [
            figure(
              'boughtAgain',
              'Bought more than once',
              `${shareName(now.boughtAgain, now.customers)} of the customers paid for more than one order in the period.`,
            ),
          ],
        },
        {
          wide: true,
          figures: [
            figure(
              'accountsMade',
              'Accounts made',
              isFiltered(report.filters)
                ? 'Customers’ accounts made in the period. Never narrowed: an account has no products, state or way of paying.'
                : 'Customers’ accounts made in the period, whether they paid or not.',
            ),
          ],
        },
      ],
    ]),
    quiet
      ? quietNote('No one paid for an order or made an account in this period.')
      : chart(
          `Customers each ${unit}`,
          'A customer counts once a bar, new in the bar of their first payment ever.',
          countPoints(
            report.series.points,
            report.series.unit,
            (counts) => counts.customers,
          ),
        ),
  ];
  // The summary is the tiles: only the bars, in full.
  return {
    about,
    front,
    tables: customersTables(report)
      .slice(1)
      .map((table) => ({ table })),
  };
}

// How long something had waited when the orders were read, as a person
// says it: "40 minutes", "3 hours", "2 days".
export function waitedName(since: Date, at: Date): string {
  // A clock a little ahead says under a minute too.
  const minutes = Math.floor((at.getTime() - since.getTime()) / 60_000);
  if (minutes < 1) {
    return 'under a minute';
  }
  if (minutes < 60) {
    return counted(minutes, 'minute', 'minutes');
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    return counted(hours, 'hour', 'hours');
  }
  return counted(Math.floor(hours / 24), 'day', 'days');
}

// Where an order can be now, and who cancelled it, as the page orders them.
const STEPS: [keyof OrderCounts, string][] = [
  ['waitingForPayment', 'Waiting for payment'],
  ['toPack', 'To pack'],
  ['toShip', 'Packed, for the courier'],
  ['onTheWay', 'On its way'],
  ['delivered', 'Delivered'],
  ['cancelled', 'Cancelled'],
  ['expired', 'Not paid in time'],
];
const CANCELLERS: [keyof OrderCounts, string][] = [
  ['customerCancelledUnpaid', 'The customer, before paying'],
  ['customerCancelledPaid', 'The customer, after paying'],
  ['staffCancelledUnpaid', 'A Super User, before paying'],
  ['staffCancelledPaid', 'A Super User, after paying'],
];

// The parts with some orders in them.
const partsOf = (
  counts: OrderCounts,
  steps: readonly [keyof OrderCounts, string][],
): ListItem[] =>
  steps
    .filter(([key]) => counts[key] > 0)
    .map(([key, name]) => ({ name, value: counts[key] }));

const orders = (value: number) => counted(value, 'order', 'orders');
const refundsWord = (value: number) => counted(value, 'refund', 'refunds');

function waitingNow(report: OrdersReport): Content[] {
  const { waiting, readAt } = report;
  const oldest = (since: Date | null, what: string, none: string) =>
    since
      ? `The oldest ${what} ${waitedName(since, readAt)} earlier, on ${momentName(since)}.`
      : none;
  const step = (
    label: string,
    { orders, since }: OrdersReport['waiting']['toPack'],
    what: string,
    none: string,
  ): PdfTile => ({
    figures: [
      {
        label,
        value: signedCount(orders),
        change: null,
        note: oldest(since, what, none),
      },
    ],
  });
  const { refunds, failedRefunds } = waiting;
  return [
    heading('Waiting now'),
    note(
      `As the orders were when read, at ${momentName(readAt)} India time, whatever the period.${
        isFiltered(report.filters)
          ? ' Narrowed as the rest of the report is.'
          : ''
      }`,
    ),
    ...tiles([
      [
        step('To pack', waiting.toPack, 'was paid for', 'Nothing to pack.'),
        step(
          'Packed, for the courier',
          waiting.toShip,
          'was packed',
          'Nothing waits for the courier.',
        ),
        step(
          'On its way',
          waiting.onTheWay,
          'went to the courier',
          'Nothing is with a courier.',
        ),
      ],
      [
        step(
          'Waiting for payment',
          waiting.payment,
          'was placed',
          'No order waits for payment.',
        ),
        {
          figures: [
            {
              label: 'Refunds on their way',
              value: signedCount(refunds.refunds),
              change: null,
              note: refunds.since
                ? `${signedRupees(refunds.rupees)} in all. ${oldest(refunds.since, 'was asked for', '')}`
                : 'None on its way.',
            },
          ],
        },
        {
          figures: [
            {
              label: 'Refunds to give back by hand',
              value: signedCount(failedRefunds.refunds),
              change: null,
              note: failedRefunds.since
                ? `${signedRupees(failedRefunds.rupees)} in all. Razorpay could not give these back: a Super User must, by hand.`
                : 'None failed.',
              alert: failedRefunds.refunds > 0,
            },
          ],
        },
      ],
    ]),
    pointing(
      'Each with its amount and when the oldest began: “Waiting now”, page ',
      'waiting',
    ),
  ];
}

function placed(report: OrdersReport): Content[] {
  const { totals: now, previousTotals: before } = report;
  const figure = (
    key: keyof OrderCounts,
    label: string,
    says: string,
    better?: 'down',
  ): PdfFigure =>
    countFigure(now, before, (counts) => counts[key], {
      label,
      note: says,
      ...(better ? { better } : {}),
    });
  const lead = [
    heading('Placed in the period'),
    note(
      `The orders placed in the period, as each is now, beside those placed in the period before.${
        report.filters.method
          ? ' Only those paid this way: an order not paid for has no way yet.'
          : ''
      }`,
    ),
  ];
  if (now.placed === 0 && before.placed === 0) {
    return [
      kept(
        ...lead,
        quietNote('No order was placed in this period or the one before.'),
      ),
    ];
  }
  const share = (key: keyof OrderCounts) => shareName(now[key], now.placed);
  const [first, ...rest] = tiles([
    [
      { figures: [figure('placed', 'Placed', 'Paid for or not.')] },
      {
        figures: [
          figure('paid', 'Paid for', `${share('paid')} of those placed.`),
        ],
      },
      {
        figures: [
          figure(
            'delivered',
            'Delivered',
            `${share('delivered')} of those placed, so far.`,
          ),
        ],
      },
    ],
    [
      {
        figures: [
          figure(
            'cancelled',
            'Cancelled',
            `${share('cancelled')} of those placed.`,
            'down',
          ),
        ],
      },
      {
        wide: true,
        figures: [
          figure(
            'expired',
            'Not paid in time',
            'Each held its stock for 15 minutes, then gave it back.',
            'down',
          ),
        ],
      },
    ],
  ]);
  const unit = BAR_WORDS[report.series.unit];
  const list = (title: string, says: string, items: ListItem[], none: string) =>
    barList(title, items, HALF, null, {
      show: orders,
      empty: none,
      note: says,
    });
  return [
    kept(...lead, first),
    ...rest,
    chart(
      `Orders placed each ${unit}`,
      'Each bar’s orders, as they are now.',
      countPoints(
        report.series.points,
        report.series.unit,
        (counts) => counts.placed,
      ),
    ),
    pair(
      list(
        'Where they are now',
        'Each order placed in the period, at its step now.',
        partsOf(now, STEPS),
        'No order was placed in this period.',
      ),
      list(
        'Cancelled, by whom',
        'After paying, the payment went back in full.',
        partsOf(now, CANCELLERS),
        'No order placed in this period was cancelled.',
      ),
    ),
    pointing(
      'Each step beside the period before: “Orders placed in the period”, page ',
      'placed',
    ),
  ];
}

function refundsAsked(report: OrdersReport): Content {
  const { byStatus, byReason } = report.refunds;
  const asked = byStatus.reduce((all, row) => all + row.refunds, 0);
  const rupees = byStatus.reduce((all, row) => all + row.rupees, 0);
  const lead = [
    heading('Refunds asked for'),
    note(
      'Every refund asked for in the period, by the day in India it was asked for, whatever its reason, as each is now. The sales report counts only those of cancelled orders: a payment an order could not take was never a sale.',
    ),
  ];
  if (asked === 0) {
    return kept(...lead, quietNote('No refund was asked for in this period.'));
  }
  const list = (title: string, items: ListItem[], id: string) =>
    barList(title, items, HALF, pointer('Each with its count: page ', id));
  return kept(
    ...lead,
    {
      text: [
        { text: refundsWord(asked), bold: true },
        ...runs(`, ${signedRupees(rupees)} in all`),
      ],
      margin: [0, 0, 0, 8],
    },
    pair(
      list(
        'By how each is now',
        byStatus
          .filter((row) => row.refunds > 0)
          .map((row) => ({
            name: REFUND_STATUS_NAMES[row.status],
            value: row.rupees,
          })),
        'refundStatus',
      ),
      list(
        'By why',
        byReason
          .filter((row) => row.refunds > 0)
          .map((row) => ({
            name: REFUND_REASON_NAMES[row.reason],
            value: row.rupees,
          })),
        'refundReason',
      ),
    ),
  );
}

export function ordersPdfReport(report: OrdersReport, about: About): PdfReport {
  const [waiting, summary, bars, byStatus, byReason] = ordersTables(report);
  return {
    about,
    front: [...waitingNow(report), ...placed(report), refundsAsked(report)],
    tables: [
      { table: waiting, id: 'waiting' },
      { table: summary, id: 'placed' },
      { table: bars },
      { table: byStatus, id: 'refundStatus' },
      { table: byReason, id: 'refundReason' },
    ],
  };
}

const days = (value: number) => counted(value, 'day', 'days');

export function stockPdfReport(report: StockReport, about: About): PdfReport {
  const { totals, rateDays } = report;
  const figure = (
    label: string,
    value: string,
    says: string,
    alert = false,
  ): PdfFigure => ({
    label,
    value,
    change: null,
    note: says,
    ...(alert ? { alert } : {}),
  });
  const cover = report.packSizes.filter(
    (item) => item.onSale && item.sellable > 0 && item.daysOfCover !== null,
  );
  const idle = report.packSizes.filter(
    (item) => item.onSale && item.sellable > 0 && item.daysOfCover === null,
  ).length;
  const short = shortOf(report);
  const batches = report.shelfLife;
  const one = batches.length === 1;
  const packs = batches.reduce((all, batch) => all + batch.packs, 0);
  const leftOver = batches.reduce((all, batch) => all + batch.leftOver, 0);
  const front: Content[] = [
    ...tiles([
      [
        figure(
          'Out of stock',
          signedCount(totals.out),
          totals.out > 0
            ? 'Pack sizes on sale with nothing that may be sold.'
            : 'Every pack size on sale has stock.',
          totals.out > 0,
        ),
        figure(
          'Low',
          signedCount(totals.low),
          'At their own low mark or below.',
        ),
        figure(
          'Packs that may be sold',
          signedCount(totals.sellablePacks),
          `In ${counted(totals.packSizes, 'pack size', 'pack sizes')} on sale.`,
        ),
      ].map((each) => ({ figures: [each] })),
      [
        {
          figures: [
            figure(
              'Worth',
              signedRupees(totals.sellableRupees),
              'At today’s prices, GST included.',
            ),
          ],
        },
        {
          wide: true,
          figures: [
            figure(
              'Too near expiry to sell',
              signedCount(totals.unsellablePacks),
              totals.unsellablePacks > 0
                ? 'Packs in batches with less than 6 months left: write them off or send them back.'
                : 'No pack on the shelf is too near its expiry.',
              totals.unsellablePacks > 0,
            ),
          ],
        },
      ],
    ]),
    barList(
      'Days of cover',
      cover.slice(0, 10).map((item) => ({
        name: `${item.productName}, ${packSizeName(item.quantity, item.unit)}`,
        value: item.daysOfCover ?? 0,
      })),
      UPRIGHT_WIDTH,
      pointer(
        'Every pack size: “Stock against sales, by pack size”, page ',
        'packSizes',
      ),
      {
        show: days,
        empty:
          rateDays > 0
            ? 'Nothing on sale sold in this period.'
            : 'The period has no days to today yet, so nothing has sold in it.',
        note: `How long the packs that may be sold last at the period’s rate of sale, over its ${days(rateDays)} to today, the shortest 10 first.${
          idle > 0
            ? ` ${counted(idle, 'pack size', 'pack sizes')} on sale with stock did not sell in the period.`
            : ''
        }`,
      },
    ),
    { text: '', margin: [0, 0, 0, 6] },
    kept(
      heading('Out of stock or low'),
      ...(short.length === 0
        ? [note('Every pack size on sale has more than its low mark.')]
        : [
            note(
              `${counted(totals.out, 'pack size', 'pack sizes')} on sale out of stock and ${signedCount(totals.low)} low: order more of them.`,
            ),
            pointing('Each one: “Out of stock or low”, page ', 'short'),
          ]),
    ),
    kept(
      heading('Running out of shelf life'),
      ...(batches.length === 0
        ? [note('No batch stops selling in the next 90 days.')]
        : [
            note(
              `${counted(batches.length, 'batch', 'batches')} ${one ? 'stops' : 'stop'} selling within 90 days, or ${one ? 'has' : 'have'}, with ${counted(packs, 'pack', 'packs')} in ${one ? 'it' : 'them'}: a batch stops selling 6 months before it expires. ${
                leftOver > 0
                  ? `At the period’s rate, about ${counted(leftOver, 'pack', 'packs')} will be left over.`
                  : 'At the period’s rate, all will be sold first.'
              }`,
            ),
            pointing(
              'Each batch: “Batches running out of shelf life”, page ',
              'shelfLife',
            ),
          ]),
    ),
  ];
  const [packSizes, shelfLife] = stockTables(report).slice(1);
  return {
    about,
    front,
    tables: [
      { table: shortTable(report), id: 'short' },
      { table: packSizes, id: 'packSizes' },
      { table: shelfLife, id: 'shelfLife' },
    ],
  };
}

export const customersPdf = (report: CustomersReport, about: About) =>
  reportPdf(customersPdfReport(report, about));
export const ordersPdf = (report: OrdersReport, about: About) =>
  reportPdf(ordersPdfReport(report, about));
export const stockPdf = (report: StockReport, about: About) =>
  reportPdf(stockPdfReport(report, about));
