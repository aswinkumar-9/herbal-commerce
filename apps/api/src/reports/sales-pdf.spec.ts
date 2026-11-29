import type {
  ContentColumns,
  ContentStack,
  ContentTable,
  ContentText,
} from 'pdfmake/interfaces';
import type { About } from './report-tables';
import type { SalesDetail } from './sales-detail';
import { barLabel, salesPdf, salesPdfReport, salesTiles } from './sales-pdf';
import type { SalesReport, SalesTotals } from './sales-report.service';
import { seriesTable } from './sales-tables';

const NONE: SalesTotals = {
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
const TOTALS: SalesTotals = {
  salesRupees: 1374,
  gstRupees: 179,
  deliveryRupees: 49,
  paidRupees: 1602,
  orders: 4,
  averageOrderRupees: 451,
  refundedOrders: 1,
  refundedRupees: 498,
  newCustomers: 2,
  returningCustomers: 1,
};
const ALL = {
  product: null,
  category: null,
  brand: null,
  state: null,
  method: null,
};
const brand = (i: number) => ({
  brandId: `b${i}`,
  name: `Brand ${i}`,
  recorded: true,
  salesRupees: 1000 - i,
});
const REPORT: SalesReport = {
  period: { from: '2026-11-20', to: '2026-11-21' },
  filters: ALL,
  previousPeriod: { from: '2026-11-18', to: '2026-11-19' },
  refreshedAt: new Date('2026-11-25T06:40:00.000Z'),
  totals: TOTALS,
  previousTotals: {
    ...NONE,
    salesRupees: 1000,
    orders: 2,
    averageOrderRupees: 500,
    refundedRupees: 600,
    newCustomers: 2,
  },
  series: {
    unit: 'day',
    points: [
      {
        start: '2026-11-20',
        salesRupees: 1802,
        orders: 4,
        previous: { salesRupees: 1000, orders: 2 },
      },
      {
        start: '2026-11-21',
        salesRupees: -428,
        orders: 0,
        previous: { salesRupees: 0, orders: 0 },
      },
    ],
  },
  calendar: null,
  products: [
    {
      productId: 'p1',
      name: 'Ashwagandha Capsules',
      salesRupees: 1284,
      packs: 3,
    },
  ],
  categories: [
    { categoryId: null, name: null, salesRupees: 174, subcategories: [] },
  ],
  brands: Array.from({ length: 12 }, (_, i) => brand(i)),
  states: [{ state: 'Kerala', salesRupees: 1374, orders: 4 }],
  methods: [{ method: null, salesRupees: -428, orders: 0 }],
};
const NO_DETAIL: SalesDetail = {
  products: [],
  categories: [],
  subcategories: [],
  brands: [],
  states: [],
  methods: [],
};
const ABOUT: About = {
  title: 'Sales report',
  period: '20 Nov 2026 to 21 Nov 2026',
  comparedWith: '18 Nov 2026 to 19 Nov 2026',
  filters: ALL,
  asOf: { label: 'Figures as of', value: '25 Nov 2026, 12:10 India time' },
  preparedAt: new Date('2026-11-25T10:20:00.000Z'),
  preparedBy: 'Ravi Kumar',
  notes: [],
};
const input = (report: SalesReport = REPORT) => ({
  report,
  days: [],
  detail: NO_DETAIL,
  register: [],
});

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
    if ('table' in content) {
      return textOf((content as ContentTable).table.body.flat());
    }
  }
  return '';
}

describe('barLabel', () => {
  it('names a bar as the page does', () => {
    expect(barLabel('2026-11-05', 'day')).toBe('5 Nov');
    expect(barLabel('2026-11-02', 'week')).toBe('2 Nov');
    expect(barLabel('2026-11-01', 'month')).toBe('Nov 2026');
    // A quarter cut short by the period is still its quarter.
    expect(barLabel('2026-11-15', 'quarter')).toBe('Oct–Dec 2026');
    expect(barLabel('2026-01-01', 'quarter')).toBe('Jan–Mar 2026');
    // Financial years run April to March.
    expect(barLabel('2026-04-01', 'year')).toBe('FY 2026–27');
    expect(barLabel('2027-03-31', 'year')).toBe('FY 2026–27');
  });
});

describe('salesTiles', () => {
  const figures = (report: SalesReport) =>
    salesTiles(report).flatMap((row) =>
      row.flatMap((tile) => [
        ...tile.figures.map((figure) => [
          figure.label,
          figure.value,
          figure.change?.words ?? null,
          figure.note ?? null,
        ]),
        ...(tile.parts ?? []).map((part) => [
          part.label,
          part.value,
          part.note ?? null,
        ]),
      ]),
    );

  it('shows the page’s tiles, each beside the period before', () => {
    expect(figures(REPORT)).toEqual([
      [
        'Sales',
        '₹1,374',
        'Up 37% from ₹1,000',
        'What the products sold for, without GST, less refunds.',
      ],
      ['GST', '₹179', null],
      ['Delivery', '₹49', null],
      ['Paid in all', '₹1,602', 'With GST and delivery'],
      ['New customers', '2', 'Same as before, 2', 'Paid for the first time.'],
      ['Returning customers', '1', 'Up 1 from 0', 'Had paid before.'],
      ['Orders', '4', 'Up 100% from 2', 'Paid in the period.'],
      [
        'Average order',
        '₹451',
        'Down 10% from ₹500',
        'Its products without GST, before any refund.',
      ],
      [
        'Refunds',
        '₹498',
        'Down 17% from ₹600',
        '1 order refunded in the period, everything included.',
      ],
    ]);
    const [[sales], [, , refunds]] = salesTiles(REPORT);
    expect(sales?.wide).toBe(true);
    expect(sales?.large).toBe(true);
    // Refunds down is for the better.
    expect(refunds?.figures[0]?.better).toBe('down');
  });

  it('words a narrowed report for those products, delivery not split', () => {
    const narrowed: SalesReport = {
      ...REPORT,
      filters: {
        ...ALL,
        product: { productId: 'p1', name: 'Ashwagandha Capsules' },
      },
      totals: {
        ...TOTALS,
        deliveryRupees: null,
        averageOrderRupees: null,
        refundedOrders: 2,
      },
      previousTotals: { ...NONE, averageOrderRupees: null },
    };
    const shown = figures(narrowed);
    expect(shown).toContainEqual([
      'Delivery',
      'Not split',
      'Charged on whole orders',
    ]);
    expect(shown).toContainEqual(['Paid for these', '₹1,602', 'With GST']);
    expect(shown).toContainEqual([
      'Average order',
      'No orders',
      'No orders before either',
      'These products in an order, without GST, before any refund.',
    ]);
    expect(shown).toContainEqual([
      'Refunds',
      '₹498',
      'Up ₹498 from ₹0',
      '2 orders with these in refunded in the period: what these came to, GST included.',
    ]);
  });
});

describe('seriesTable', () => {
  it('lists the page’s bars beside the period before, a day in one column', () => {
    const table = seriesTable(REPORT);
    expect(table.title).toBe('Net sales each day');
    expect(table.columns.map((column) => column.name)).toEqual([
      'Day',
      'Orders',
      'Net sales',
      'Orders, period before',
      'Net sales, period before',
      'Change',
      'Change (%)',
    ]);
    expect(table.rows).toEqual([
      ['2026-11-20', 4, 1802, 2, 1000, 802, 0.802],
      ['2026-11-21', 0, -428, 0, 0, -428, null],
    ]);
  });

  it('gives longer bars their first and last day', () => {
    const table = seriesTable({
      ...REPORT,
      period: { from: '2026-11-01', to: '2026-11-12' },
      series: {
        unit: 'week',
        points: [
          {
            start: '2026-11-01',
            salesRupees: 1,
            orders: 1,
            previous: { salesRupees: 0, orders: 0 },
          },
          {
            start: '2026-11-02',
            salesRupees: 2,
            orders: 1,
            previous: { salesRupees: 0, orders: 0 },
          },
        ],
      },
    });
    expect(table.title).toBe('Net sales each week');
    expect(table.rows.map((row) => row.slice(0, 2))).toEqual([
      ['2026-11-01', '2026-11-01'],
      ['2026-11-02', '2026-11-12'],
    ]);
  });
});

describe('salesPdfReport', () => {
  it('opens on the tiles and the chart, then the best of each grouping, pointing at its table', () => {
    const { front } = salesPdfReport(input(), ABOUT);
    const texts = front.map(textOf);
    expect(
      texts.filter((text) => text.startsWith('Sales each day')),
    ).toHaveLength(1);
    const chart = (front[2] as ContentStack).stack;
    expect((chart[3] as { svg: string }).svg).toContain('>20 Nov</text>');
    const lists = front
      .slice(3)
      .map((row) =>
        'stack' in (row as object) ? (row as ContentStack).stack[1] : row,
      )
      .flatMap((row) =>
        (row as ContentColumns).columns.map((column) => textOf(column)),
      );
    expect(lists[0]).toContain('Top products');
    expect(lists[0]).toContain(
      'The full list: “Sales by product”, page [page of products]',
    );
    expect(lists[1]).toContain('Not recorded');
    // The best ten, as on the page.
    expect(lists[2]).toContain('Brand 9');
    expect(lists[2]).not.toContain('Brand 10');
    expect(lists[4]).toContain('Not recorded−₹428');
    // Each pointing at its own table.
    expect(lists.map((list) => /\[page of (\w+)\]/.exec(list)?.[1])).toEqual([
      'products',
      'categories',
      'brands',
      'states',
      'methods',
      undefined,
    ]);
    expect(textOf(front[3])).toContain('Places and catalog');
  });

  it('draws the period before behind the bars', () => {
    const { front } = salesPdfReport(input(), ABOUT);
    const svg = ((front[2] as ContentStack).stack[3] as { svg: string }).svg;
    const points = /<polyline points="([^"]+)"/.exec(svg)?.[1] ?? '';
    // ₹1,000 before the first day, nothing before the second.
    const [first, second] = points
      .split(' ')
      .map((point) => point.split(',')[1]);
    expect(first).not.toBe(second);
  });

  it('charts a period with refunds alone', () => {
    const refunded = {
      ...REPORT,
      totals: { ...NONE, refundedOrders: 1, refundedRupees: 498 },
    };
    const { front } = salesPdfReport(input(refunded), ABOUT);
    expect(textOf(front[2])).toContain('Sales each day');
  });

  it('says so when nothing was paid for or refunded, with no chart', () => {
    const quiet = { ...REPORT, totals: NONE };
    const { front } = salesPdfReport(input(quiet), ABOUT);
    expect(front).toHaveLength(3);
    expect(textOf((front[2] as ContentTable).table.body[0]?.[0])).toBe(
      'Nothing was paid for or refunded in this period.',
    );
    const narrowed = {
      ...quiet,
      filters: { ...ALL, brand: { brandId: 'b1', name: 'Jiva' } },
    };
    const [, , note] = salesPdfReport(input(narrowed), ABOUT).front;
    expect(textOf((note as ContentTable).table.body[0]?.[0])).toBe(
      'None of these were paid for or refunded in this period.',
    );
  });

  it('has every table of the page in full, but not the register', () => {
    const { tables } = salesPdfReport(input(), ABOUT);
    expect(tables.map(({ table, id }) => [table.title, id])).toEqual([
      ['Net sales each day', 'series'],
      ['Sales by product', 'products'],
      ['Sales by pack size (SKU)', undefined],
      ['Sales by category', 'categories'],
      ['Sales by subcategory', undefined],
      ['Sales by brand', 'brands'],
      ['Sales by state delivered to', 'states'],
      ['Sales by payment method', 'methods'],
    ]);
  });
});

describe('salesPdf', () => {
  it('makes the PDF', async () => {
    const file = await salesPdf(input(), ABOUT);
    expect(file.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
