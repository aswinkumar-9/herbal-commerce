import type { Content } from 'pdfmake/interfaces';
import {
  barList,
  type Change,
  changeFrom,
  chartKey,
  columnChart,
  heading,
  type ListItem,
  type PdfReport,
  type PdfTile,
  quietNote,
  reportPdf,
  signedCount,
  signedRupees,
  tiles,
  UPRIGHT_WIDTH,
  words,
} from './report-pdf';
import {
  type About,
  BAR_WORDS,
  brandName,
  isNarrowed,
  METHOD_NAMES,
  MONTHS,
  NOT_RECORDED,
} from './report-tables';
import type { SeriesUnit } from './sales-periods';
import type { SalesReport, SalesTotals } from './sales-report.service';
import {
  salesTables,
  type SalesTablesInput,
  seriesTable,
} from './sales-tables';

// The sales report as a PDF (part 15F), laid out like the Sales page: its
// tiles beside the period before, its chart of sales over time, the best
// of each grouping, as the Places and catalog tab shows them, then every
// table in full. The register, line by line, stays in the Excel and CSV
// files.

// A bar's name under the chart: "25 Nov", "Nov 2026", "Oct–Dec 2026",
// "FY 2026–27".
export function barLabel(start: string, unit: SeriesUnit): string {
  const year = Number(start.slice(0, 4));
  const month = Number(start.slice(5, 7)) - 1;
  switch (unit) {
    case 'day':
    case 'week':
      return `${Number(start.slice(8, 10))} ${MONTHS[month]}`;
    case 'month':
      return `${MONTHS[month]} ${year}`;
    case 'quarter': {
      const first = month - (month % 3);
      return `${MONTHS[first]}–${MONTHS[first + 2]} ${year}`;
    }
    case 'year': {
      const from = month >= 3 ? year : year - 1;
      return `FY ${from}–${String(from + 1).slice(2)}`;
    }
  }
}

const counted = (count: number, one: string, many: string) =>
  `${count.toLocaleString('en-IN')} ${count === 1 ? one : many}`;

// The average order's change: a period without orders has none.
function averageChange(now: number | null, before: number | null): Change {
  if (before === null) {
    return {
      direction: 'none',
      words: now === null ? 'No orders before either' : 'No orders before',
    };
  }
  if (now === null) {
    return { direction: 'none', words: `${signedRupees(before)} before` };
  }
  return changeFrom(now, before, signedRupees);
}

// The page's tiles: the sales with what goes with them, the customers, the
// orders, the average order and the refunds.
export function salesTiles(report: SalesReport): PdfTile[][] {
  const now = report.totals;
  const before = report.previousTotals;
  const narrowed = isNarrowed(report.filters);
  const rupees = (pick: (totals: SalesTotals) => number) =>
    changeFrom(pick(now), pick(before), signedRupees);
  const counts = (pick: (totals: SalesTotals) => number) =>
    changeFrom(pick(now), pick(before), signedCount);
  return [
    [
      {
        wide: true,
        figures: [
          {
            label: 'Sales',
            value: signedRupees(now.salesRupees),
            change: rupees((totals) => totals.salesRupees),
            note: narrowed
              ? 'What these products sold for, without GST, less refunds.'
              : 'What the products sold for, without GST, less refunds.',
          },
        ],
        parts: [
          { label: 'GST', value: signedRupees(now.gstRupees) },
          now.deliveryRupees === null
            ? {
                label: 'Delivery',
                value: 'Not split',
                note: 'Charged on whole orders',
              }
            : { label: 'Delivery', value: signedRupees(now.deliveryRupees) },
          {
            label: narrowed ? 'Paid for these' : 'Paid in all',
            value: signedRupees(now.paidRupees),
            note: narrowed ? 'With GST' : 'With GST and delivery',
          },
        ],
      },
      {
        figures: [
          {
            label: 'New customers',
            value: signedCount(now.newCustomers),
            change: counts((totals) => totals.newCustomers),
            note: narrowed
              ? 'Paid for the first time, with these in.'
              : 'Paid for the first time.',
          },
          {
            label: 'Returning customers',
            value: signedCount(now.returningCustomers),
            change: counts((totals) => totals.returningCustomers),
            note: narrowed
              ? 'Had paid before, for anything.'
              : 'Had paid before.',
          },
        ],
      },
    ],
    [
      {
        figures: [
          {
            label: 'Orders',
            value: signedCount(now.orders),
            change: counts((totals) => totals.orders),
            note: narrowed
              ? 'Paid in the period, with these in.'
              : 'Paid in the period.',
          },
        ],
      },
      {
        figures: [
          {
            label: 'Average order',
            value:
              now.averageOrderRupees === null
                ? 'No orders'
                : signedRupees(now.averageOrderRupees),
            change: averageChange(
              now.averageOrderRupees,
              before.averageOrderRupees,
            ),
            note: narrowed
              ? 'These products in an order, without GST, before any refund.'
              : 'Its products without GST, before any refund.',
          },
        ],
      },
      {
        figures: [
          {
            label: 'Refunds',
            value: signedRupees(now.refundedRupees),
            change: rupees((totals) => totals.refundedRupees),
            better: 'down',
            note: narrowed
              ? `${counted(now.refundedOrders, 'order', 'orders')} with these in refunded in the period: what these came to, GST included.`
              : `${counted(now.refundedOrders, 'order', 'orders')} refunded in the period, everything included.`,
          },
        ],
      },
    ],
  ];
}

const HALF = (UPRIGHT_WIDTH - 16) / 2;

// The best of each grouping, two to a row, each pointing at its table.
function lists(report: SalesReport): Content[] {
  const net = (item: { salesRupees: number }) => item.salesRupees;
  const list = (
    title: string,
    items: ListItem[],
    table: string,
    id: string,
  ): Content =>
    barList(title, items.slice(0, 10), HALF, [
      words(`The full list: “${table}”, page `),
      { text: '00', pageReference: id },
    ] as Content);
  const pairs: Content[][] = [
    [
      list(
        'Top products',
        report.products.map((product) => ({
          name: product.name,
          value: net(product),
        })),
        'Sales by product',
        'products',
      ),
      list(
        'Categories',
        report.categories.map((category) => ({
          name: category.name ?? NOT_RECORDED,
          value: net(category),
        })),
        'Sales by category',
        'categories',
      ),
    ],
    [
      list(
        'Top brands',
        report.brands.map((brand) => ({
          name: brandName(brand),
          value: net(brand),
        })),
        'Sales by brand',
        'brands',
      ),
      list(
        'States',
        report.states.map((state) => ({
          name: state.state,
          value: net(state),
        })),
        'Sales by state delivered to',
        'states',
      ),
    ],
    [
      list(
        'Payment methods',
        report.methods.map((method) => ({
          name: method.method ? METHOD_NAMES[method.method] : NOT_RECORDED,
          value: net(method),
        })),
        'Sales by payment method',
        'methods',
      ),
      { text: '' },
    ],
  ];
  return pairs.map((pair) => ({
    columns: pair.map((item) => ({ width: HALF, stack: [item] })),
    columnGap: 16,
    margin: [0, 0, 0, 14],
  }));
}

// What the PDF holds: the page's tiles and charts, then every table but
// the register.
export function salesPdfReport(
  input: SalesTablesInput,
  about: About,
): PdfReport {
  const { report } = input;
  const narrowed = isNarrowed(report.filters);
  const quiet =
    report.totals.orders === 0 && report.totals.refundedOrders === 0;
  const unit = BAR_WORDS[report.series.unit];
  const front: Content[] = [
    ...tiles(salesTiles(report)),
    ...(quiet
      ? [
          quietNote(
            narrowed
              ? 'None of these were paid for or refunded in this period.'
              : 'Nothing was paid for or refunded in this period.',
          ),
        ]
      : [
          {
            stack: [
              heading(`Sales each ${unit}`),
              {
                text: words(
                  'Net sales in ₹: what the products sold for, without GST, less refunds.',
                ),
                style: 'note',
              },
              chartKey(),
              columnChart(
                report.series.points.map((point) => ({
                  label: barLabel(point.start, report.series.unit),
                  value: point.salesRupees,
                  before: point.previous.salesRupees,
                })),
              ),
            ],
            unbreakable: true,
          },
          // The heading kept with the first lists.
          ...lists(report).map((row, i) =>
            i === 0
              ? {
                  stack: [heading('Places and catalog'), row],
                  unbreakable: true,
                }
              : row,
          ),
        ]),
  ];
  const tables = salesTables(input);
  return {
    about,
    front,
    tables: [
      { table: seriesTable(report), id: 'series' },
      { table: tables.products, id: 'products' },
      { table: tables.packSizes },
      { table: tables.categories, id: 'categories' },
      { table: tables.subcategories },
      { table: tables.brands, id: 'brands' },
      { table: tables.states, id: 'states' },
      { table: tables.methods, id: 'methods' },
    ],
  };
}

export const salesPdf = (input: SalesTablesInput, about: About) =>
  reportPdf(salesPdfReport(input, about));
