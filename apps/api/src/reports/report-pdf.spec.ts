import type {
  Content,
  ContentColumns,
  ContentStack,
  ContentTable,
  ContentText,
  DynamicContent,
  TDocumentDefinitions,
} from 'pdfmake/interfaces';
import {
  barList,
  changeFrom,
  chartKey,
  columnChart,
  counted,
  lineChart,
  PDF_TYPE,
  pdfDocument,
  pdfTable,
  type PdfReport,
  pointer,
  reportPdf,
  runs,
  scaleFor,
  shareName,
  shownText,
  signedRupees,
  tickText,
  tiles,
  totalsOf,
  widthsOf,
  words,
} from './report-pdf';
import type { ReportColumn } from './report-tables';
import { type About, type ReportTable, tableOf } from './report-tables';
import { BEFORE, NET } from './sales-tables';

const ALL = {
  product: null,
  category: null,
  brand: null,
  state: null,
  method: null,
};
const ABOUT: About = {
  title: 'Sales report',
  period: '1 Nov 2026 to 25 Nov 2026',
  comparedWith: '7 Oct 2026 to 31 Oct 2026',
  filters: ALL,
  asOf: { label: 'Figures as of', value: '25 Nov 2026, 12:10 India time' },
  preparedAt: new Date('2026-11-28T10:20:00.000Z'),
  preparedBy: 'Ravi Kumar',
  notes: ['Sales are without GST.'],
};

// A grouping's table: a name, net sales, the period before's, its change.
function grouping(rows: [string, number, number][]): ReportTable {
  return tableOf<[string, number, number]>({
    sheet: 'Brands',
    title: 'Sales by brand',
    note: 'Amounts in rupees.',
    columns: [
      { name: 'Brand', width: 20, value: ([name]) => name },
      {
        name: NET,
        width: 12,
        shown: 'rupees',
        value: ([, now]) => now,
        total: 'sum',
      },
      {
        name: BEFORE,
        width: 12,
        shown: 'rupees',
        value: ([, , before]) => before,
        total: 'sum',
      },
      {
        name: 'Change (%)',
        width: 10,
        shown: 'change',
        value: ([, now, before]) =>
          before > 0 ? (now - before) / before : null,
        total: 'change',
      },
    ],
    items: rows,
    empty: 'Nothing was sold.',
  });
}

// The text of a cell or run, runs joined.
function textOf(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content.map(textOf).join('');
  }
  if (content && typeof content === 'object' && 'text' in content) {
    return textOf((content as ContentText).text);
  }
  return '';
}

describe('words', () => {
  it('keeps Latin text as it is', () => {
    expect(words('Café Crème, 12.5% — up')).toBe('Café Crème, 12.5% — up');
  });

  it('puts the rupee sign, and other letters beyond Latin, in the Latin extras', () => {
    expect(words('₹1,234')).toEqual([
      { text: '₹', font: 'PoppinsExtra' },
      '1,234',
    ]);
    expect(words('Price in ₹')).toEqual([
      'Price in ',
      { text: '₹', font: 'PoppinsExtra' },
    ]);
    expect(words('Łódź −₹5')).toEqual([
      { text: 'Ł', font: 'PoppinsExtra' },
      'ód',
      { text: 'ź', font: 'PoppinsExtra' },
      ' −',
      { text: '₹', font: 'PoppinsExtra' },
      '5',
    ]);
  });
});

describe('shownText', () => {
  it('writes each kind of figure as the page does', () => {
    expect(shownText(1234567, 'rupees')).toBe('₹12,34,567');
    expect(shownText(-428, 'rupees')).toBe('−₹428');
    expect(shownText(-12345, 'count')).toBe('−12,345');
    expect(shownText(12345, undefined)).toBe('12,345');
    expect(shownText(0.125, 'share')).toBe('12.5%');
    expect(shownText(-0.0012, 'share')).toBe('−0.1%');
    expect(shownText(1, 'share')).toBe('100.0%');
    expect(shownText(0.124, 'change')).toBe('+12%');
    expect(shownText(-0.05, 'change')).toBe('−5%');
    expect(shownText(0.004, 'change')).toBe('0%');
    expect(shownText(12.5, 'change')).toBe('+1,250%');
    expect(shownText('New', 'change')).toBe('New');
    expect(shownText(5, 'rate')).toBe('5%');
    expect(shownText(2.456, 'decimal')).toBe('2.46');
    expect(shownText(-0.5, 'decimal')).toBe('−0.5');
    expect(shownText('2026-11-05', 'day')).toBe('5 Nov 2026');
    expect(shownText('2026-11-25 14:30:59', 'moment')).toBe(
      '25 Nov 2026, 14:30',
    );
    expect(shownText('Kerala', undefined)).toBe('Kerala');
    expect(shownText(null, 'rupees')).toBe('');
  });
});

describe('changeFrom', () => {
  it('says how a figure moved, by a share when it can', () => {
    expect(changeFrom(1200, 1000, signedRupees)).toEqual({
      direction: 'up',
      words: 'Up 20% from ₹1,000',
    });
    expect(changeFrom(999, 1000, signedRupees)).toEqual({
      direction: 'down',
      words: 'Down less than 1% from ₹1,000',
    });
    expect(changeFrom(3, 3, String)).toEqual({
      direction: 'same',
      words: 'Same as before, 3',
    });
  });

  it('says by how much from nothing, or down past 0', () => {
    expect(changeFrom(500, 0, signedRupees).words).toBe('Up ₹500 from ₹0');
    expect(changeFrom(-428, 1000, signedRupees).words).toBe(
      'Down ₹1,428 from ₹1,000',
    );
  });
});

describe('the chart axis', () => {
  it('steps cleanly from 0', () => {
    expect(scaleFor([])).toEqual({ low: 0, high: 1, ticks: [0] });
    expect(scaleFor([1374, 900])).toEqual({
      low: 0,
      high: 1500,
      ticks: [0, 500, 1000, 1500],
    });
    expect(scaleFor([46_000, -9_000]).ticks).toEqual([
      -20_000, 0, 20_000, 40_000, 60_000,
    ]);
  });

  it('writes amounts short the Indian way once they reach 10,000', () => {
    expect(tickText([0, 5000])(2500)).toBe('2,500');
    const lakhs = tickText([0, 150_000]);
    expect(lakhs(150_000)).toBe('1.5L');
    expect(lakhs(-20_000)).toBe('−20K');
  });
});

describe('totalsOf', () => {
  it('adds up the columns that add up, and the change of the totals', () => {
    expect(
      totalsOf(
        grouping([
          ['Himalaya', 1200, 1000],
          ['Jiva', 300, 500],
        ]),
      ),
    ).toEqual([null, 1500, 1500, 0]);
    expect(totalsOf(grouping([['Jiva', 300, 0]]))?.[3]).toBe('New');
    // A total of 0 is a total.
    expect(
      totalsOf(
        grouping([
          ['Jiva', 5, 3],
          ['Dabur', -5, -3],
        ]),
      ),
    ).toEqual([null, 0, 0, null]);
  });

  it('finds the net sales and the period before’s wherever they are', () => {
    const turned = tableOf<[number, number]>({
      sheet: 'S',
      title: 'T',
      note: '',
      columns: [
        {
          name: BEFORE,
          width: 1,
          shown: 'rupees',
          value: ([before]) => before,
          total: 'sum',
        },
        {
          name: NET,
          width: 1,
          shown: 'rupees',
          value: ([, now]) => now,
          total: 'sum',
        },
        {
          name: 'Change (%)',
          width: 1,
          shown: 'change',
          value: () => null,
          total: 'change',
        },
      ],
      items: [[100, 150]],
      empty: '',
    });
    expect(totalsOf(turned)).toEqual([100, 150, 0.5]);
  });

  it('has none for a table without rows or totals', () => {
    expect(totalsOf(grouping([]))).toBeNull();
    const plain = tableOf({
      sheet: 'S',
      title: 'T',
      note: '',
      columns: [{ name: 'A', width: 1, value: (item: number) => item }],
      items: [1],
      empty: '',
    });
    expect(totalsOf(plain)).toBeNull();
  });
});

describe('pdfTable', () => {
  const table = pdfTable(
    grouping([
      ['Himalaya', 1200, 1000],
      ['=HYPERLINK("x")', -428, 0],
    ]),
    'brands',
  ) as ContentTable;
  const body = table.table.body;

  it('heads each page it runs onto with its title, its note and its column names', () => {
    expect(table.table.headerRows).toBe(3);
    expect(textOf(body[0]?.[0])).toBe('Sales by brand');
    // The title is what a page number points at.
    expect(body[0]?.[0]).toMatchObject({ id: 'brands', colSpan: 4 });
    expect(textOf(body[1]?.[0])).toBe('Amounts in rupees.');
    expect(body[2]?.map(textOf)).toEqual(['Brand', NET, BEFORE, 'Change (%)']);
  });

  it('puts the total under the column names, kept with them', () => {
    expect(body[3]?.map(textOf)).toEqual(['Total', '₹772', '₹1,000', '−23%']);
    expect(body[3]?.[1]).toMatchObject({ bold: true });
    expect(table.table.keepWithHeaderRows).toBe(1);
    expect(table.table.dontBreakRows).toBe(true);
  });

  it('writes every row, figures to the right and never wrapped', () => {
    expect(body.slice(4).map((row) => row.map(textOf))).toEqual([
      ['Himalaya', '₹1,200', '₹1,000', '+20%'],
      ['\'=HYPERLINK("x")', '−₹428', '₹0', ''],
    ]);
    expect(body[4]?.[1]).toMatchObject({ alignment: 'right', noWrap: true });
    expect(body[4]?.[0]).not.toHaveProperty('alignment');
    // The names share what the figures leave.
    expect(table.table.widths).toEqual(['*', 'auto', 'auto', 'auto']);
  });

  it('sets its rows close, a month of days to a page', () => {
    expect(table).toMatchObject({ lineHeight: 1 });
  });

  it('keeps a month of days on one page, and lets a longer table run on', () => {
    expect(table.unbreakable).toBe(true);
    const rows = (length: number) =>
      pdfTable(
        grouping(Array.from({ length }, (_, i) => [`B${i}`, i, i])),
      ) as ContentTable;
    expect(rows(31).unbreakable).toBe(true);
    expect(rows(32).unbreakable).toBe(false);
  });

  it('says what a table without rows means, with no total', () => {
    const empty = pdfTable(grouping([])) as ContentTable;
    expect(empty.table.body).toHaveLength(4);
    expect(textOf(empty.table.body[3]?.[0])).toBe('Nothing was sold.');
  });
});

describe('widthsOf', () => {
  const column = (
    name: string,
    width: number,
    shown?: ReportColumn['shown'],
  ): ReportColumn => ({ name, width, ...(shown ? { shown } : {}) });

  it('lets the long text columns share what the others leave', () => {
    expect(
      widthsOf([
        column('SKU', 14),
        column('Product', 30),
        column('Packs', 10, 'count'),
      ]),
    ).toEqual(['auto', '*', 'auto']);
    // Twenty letters are long.
    expect(widthsOf([column('Brand', 20), column('Batch', 19)])).toEqual([
      '*',
      'auto',
    ]);
  });

  it('lets short text columns share without a long one, and all without text', () => {
    expect(
      widthsOf([
        column('SKU', 14),
        column('Batch', 14),
        column('Packs', 10, 'count'),
      ]),
    ).toEqual(['*', '*', 'auto']);
    expect(
      widthsOf([column('Day', 12, 'day'), column('Orders', 12, 'count')]),
    ).toEqual(['*', '*']);
  });
});

describe('pointer', () => {
  it('ends with a table’s page, on a line of its own that never wraps', () => {
    const line = pointer(
      'Each batch: “Batches”, page ',
      'shelfLife',
    ) as ContentText;
    expect(line).toMatchObject({ style: 'note', noWrap: true });
    expect((line.text as unknown[]).at(-1)).toEqual({
      text: '00',
      pageReference: 'shelfLife',
    });
    expect(textOf(line)).toBe('Each batch: “Batches”, page 00');
  });

  it('puts text beyond Latin beside other runs', () => {
    expect(runs('In all ₹5')).toEqual([
      'In all ',
      { text: '₹', font: 'PoppinsExtra' },
      '5',
    ]);
    expect(runs('In all')).toEqual(['In all']);
  });
});

describe('counted and shareName', () => {
  it('counts as the page does', () => {
    expect(counted(1, 'order', 'orders')).toBe('1 order');
    expect(counted(1204, 'order', 'orders')).toBe('1,204 orders');
    expect(counted(0, 'order', 'orders')).toBe('0 orders');
    expect(counted(-1, 'day', 'days')).toBe('−1 day');
  });

  it('gives a share of a whole as the page does', () => {
    expect(shareName(57, 412)).toBe('14%');
    expect(shareName(1, 400)).toBe('less than 1%');
    expect(shareName(0, 5)).toBe('0%');
    expect(shareName(3, 0)).toBe('0%');
  });
});

describe('lineChart', () => {
  const svgOf = (content: unknown) => (content as { svg: string }).svg;

  it('draws the period as a line over the dashed period before', () => {
    const svg = svgOf(
      lineChart([
        { label: '1 Nov', value: 12, before: 9 },
        { label: '2 Nov', value: 4, before: 10 },
        { label: '3 Nov', value: 7, before: 0 },
      ]),
    );
    const before = svg.search(
      /<polyline points="(\S+ ){2}\S+" fill="none" stroke="#7f8d82"[^>]*stroke-dasharray/,
    );
    const now = svg.search(
      /<polyline points="(\S+ ){2}\S+" fill="none" stroke="#1f7a55" stroke-width="1.6"/,
    );
    expect(before).toBeGreaterThan(0);
    // The period over the period before.
    expect(now).toBeGreaterThan(before);
    expect(svg).not.toContain('<path');
    expect(svg).toContain('>3 Nov</text>');
  });

  it('draws a single bar as a dot, at its height', () => {
    // A scale of 0 to 6: 6 at the top of the plot.
    const svg = svgOf(lineChart([{ label: '1 Nov', value: 6, before: 2 }]));
    expect(svg).toContain(
      '<circle cx="268.64" cy="6" r="2.2" fill="#1f7a55"/>',
    );
    expect(svg.match(/<polyline/g)).toHaveLength(1);
  });

  it('draws only the axis without bars', () => {
    const svg = svgOf(lineChart([]));
    expect(svg).not.toContain('<polyline');
    expect(svg).not.toContain('<circle');
  });

  it('keys a line as a line, and columns as a square', () => {
    const mark = (content: Content) =>
      (
        ((content as ContentColumns).columns[0] as ContentStack).stack[0] as {
          canvas: { type: string; lineColor?: string }[];
        }
      ).canvas[0];
    expect(mark(chartKey('line'))).toMatchObject({
      type: 'line',
      lineColor: '#1f7a55',
    });
    expect(mark(chartKey())).toMatchObject({ type: 'rect' });
  });
});

describe('columnChart', () => {
  const svgOf = (content: unknown) => (content as { svg: string }).svg;

  it('draws a column for each bar from 0, and the period before as a dashed line', () => {
    const svg = svgOf(
      columnChart([
        { label: '1 Nov', value: 1200, before: 900 },
        { label: '2 Nov', value: 0, before: 300 },
        { label: '3 Nov', value: -428, before: 0 },
      ]),
    );
    // No column for a bar of 0.
    expect(svg.match(/<path [^>]*fill="#1f7a55"/g)).toHaveLength(2);
    expect(svg).toMatch(
      /<polyline points="(\S+ ){2}\S+" [^>]*stroke-dasharray/,
    );
    expect(svg).toContain('>1 Nov</text>');
    expect(svg).toContain('>−500</text>');
    expect(svg).toContain('font-family="Poppins"');
  });

  it('names only as many bars as fit, evenly, from the first', () => {
    const bars = Array.from({ length: 200 }, (_, i) => ({
      label: `${i + 1} Nov`,
      value: i,
      before: i,
    }));
    const svg = svgOf(columnChart(bars));
    // 12 names of 7 letters fit: every 17th bar.
    expect(svg.match(/>\d+ Nov<\/text>/g)).toHaveLength(12);
    expect(svg).toContain('>1 Nov</text>');
    expect(svg).toContain('>18 Nov</text>');
    expect(svg).not.toContain('>2 Nov</text>');
  });

  it('draws the period before across a single bar', () => {
    const svg = svgOf(columnChart([{ label: '1 Nov', value: 5, before: 3 }]));
    expect(svg).toMatch(/<polyline points="\S+ \S+" /);
  });

  it('draws only the axis without bars', () => {
    expect(svgOf(columnChart([]))).not.toContain('<polyline');
  });
});

describe('barList', () => {
  it('lists each with a bar and its figure, and where the rest are', () => {
    const list = barList(
      'Top brands',
      [
        { name: 'Himalaya', value: 1200 },
        { name: 'Not recorded', value: -428 },
      ],
      250,
      pointer('The full list: page ', 'brands'),
    ) as ContentStack;
    const [title, table, more] = list.stack as [
      ContentText,
      ContentTable,
      ContentStack,
    ];
    expect(title.text).toBe('Top brands');
    expect(
      table.table.body.map((row) => [textOf(row[0]), textOf(row[2])]),
    ).toEqual([
      ['Himalaya', '₹1,200'],
      ['Not recorded', '−₹428'],
    ]);
    // A line at 0, with some below it.
    const bar = table.table.body[0]?.[1] as
      { canvas: { type: string }[] } | undefined;
    expect(bar?.canvas.map((mark) => mark.type)).toEqual(['line', 'rect']);
    expect(textOf(more.stack)).toBe('The full list: page 00');
    expect(list.unbreakable).toBe(true);
  });

  it('shows other figures, notes what it lists, and says what none means', () => {
    const list = barList(
      'Where they are now',
      [{ name: 'Delivered', value: 690 }],
      250,
      null,
      {
        show: (value) => `${value} orders`,
        empty: 'No order.',
        note: 'Each order at its step.',
      },
    ) as ContentStack;
    expect(textOf(list.stack[1])).toBe('Each order at its step.');
    const table = list.stack[2] as ContentTable;
    expect(textOf(table.table.body[0]?.[2])).toBe('690 orders');
    const none = barList('Steps', [], 250, null, {
      empty: 'No order.',
    }) as ContentStack;
    expect(none.stack.map(textOf)).toEqual(['Steps', 'No order.']);
  });

  it('draws no line at 0 when nothing is below it', () => {
    const list = barList(
      'States',
      [{ name: 'Kerala', value: 5 }],
      250,
      null,
    ) as ContentStack;
    const table = list.stack[1] as ContentTable;
    const bar = table.table.body[0]?.[1] as
      { canvas: { type: string }[] } | undefined;
    expect(bar?.canvas.map((mark) => mark.type)).toEqual(['rect']);
  });

  it('says when nothing sold', () => {
    const list = barList('States', [], 250, null) as ContentStack;
    expect(list.stack.map(textOf)).toEqual([
      'States',
      'Nothing sold in this period.',
    ]);
  });
});

describe('tiles', () => {
  const [row] = tiles([
    [
      {
        wide: true,
        figures: [
          {
            label: 'Sales',
            value: '₹1,200',
            change: { direction: 'up', words: 'Up 20% from ₹1,000' },
          },
        ],
        parts: [{ label: 'GST', value: '₹60' }],
      },
      {
        figures: [
          {
            label: 'Refunds',
            value: '₹498',
            change: { direction: 'up', words: 'Up ₹498 from ₹0' },
            better: 'down',
          },
        ],
      },
    ],
  ]) as ContentTable[];

  it('lays a row out as the page does: a wide tile over two places', () => {
    const cells = row?.table.body[0] ?? [];
    expect(cells).toHaveLength(5);
    expect(cells[0]).toMatchObject({ colSpan: 3, fillColor: '#eef2ea' });
    expect(cells[4]).toMatchObject({ fillColor: '#eef2ea' });
    expect(row?.unbreakable).toBe(true);
  });

  it('colours a change green for the better and red for the worse, in words too', () => {
    const cells = row?.table.body[0] ?? [];
    const changeOf = (cell: unknown) =>
      ((cell as ContentStack).stack as ContentText[]).find(
        (item) => item.style === 'tileChange',
      );
    expect(changeOf(cells[0])).toMatchObject({ color: '#007049' });
    expect(textOf(changeOf(cells[0]))).toBe('Up 20% from ₹1,000');
    // Refunds up is worse.
    expect(changeOf(cells[4])).toMatchObject({ color: '#b42318' });
  });
});

describe('a row of one tile', () => {
  const [row] = tiles([
    [
      {
        figures: [
          {
            label: 'Orders',
            value: '4',
            change: { direction: 'same', words: 'Same as before, 4' },
          },
        ],
      },
    ],
  ]) as ContentTable[];
  const cells = row?.table.body[0] ?? [];

  it('keeps the other two places empty', () => {
    expect(cells).toHaveLength(5);
    expect(cells.slice(1).map(textOf)).toEqual(['', '', '', '']);
  });

  it('leaves a change neither way grey', () => {
    const change = ((cells[0] as ContentStack).stack as ContentText[]).find(
      (item) => item.style === 'tileChange',
    );
    expect(change).toMatchObject({ color: '#56665a' });
  });
});

describe('a tile to put right', () => {
  const [row] = tiles([
    [
      {
        large: true,
        figures: [
          {
            label: 'Out of stock',
            value: '3',
            change: null,
            note: 'Pack sizes with nothing.',
            alert: true,
          },
        ],
      },
      {
        wide: true,
        figures: [
          { label: 'Low', value: '0', change: null, note: 'At their mark.' },
        ],
      },
    ],
  ]) as ContentTable[];
  const cells = row?.table.body[0] ?? [];
  const stackOf = (cell: unknown) => (cell as ContentStack).stack;

  it('says it in red beside a warning mark', () => {
    const note = stackOf(cells[0]).at(-1) as ContentColumns;
    expect(note.columns[1]).toMatchObject({ color: '#b42318' });
    expect(textOf(note.columns[1])).toBe('Pack sizes with nothing.');
    const mark = note.columns[0] as { canvas: { type: string }[] };
    expect(mark.canvas.map((part) => part.type)).toEqual([
      'polyline',
      'line',
      'ellipse',
    ]);
  });

  it('writes a large figure only when asked, however wide', () => {
    expect(stackOf(cells[0])[1]).toMatchObject({ style: 'tileValueLarge' });
    expect(stackOf(cells[2])[1]).toMatchObject({ style: 'tileValue' });
    expect(stackOf(cells[2]).at(-1)).toMatchObject({ style: 'tileNote' });
    expect(cells[2]).toMatchObject({ colSpan: 3 });
  });
});

describe('pdfDocument', () => {
  const report: PdfReport = {
    about: ABOUT,
    front: [{ text: 'Tiles' }],
    tables: [{ table: grouping([['Jiva', 1, 1]]), id: 'brands' }],
  };
  const document: TDocumentDefinitions = pdfDocument(report);
  const pageSize = (orientation: 'portrait' | 'landscape') => ({
    width: orientation === 'portrait' ? 595.28 : 841.89,
    height: orientation === 'portrait' ? 841.89 : 595.28,
    orientation,
  });

  it('is A4: the head, the front and the notes upright, then the tables on their side', () => {
    expect(document.pageSize).toBe('A4');
    const [front, tables] = document.content as {
      section: unknown[];
      pageOrientation?: string;
    }[];
    const texts = (front?.section ?? []).map(textOf);
    expect(texts.slice(0, 2)).toEqual(['HERBAL COMMERCE', 'Sales report']);
    expect(texts).toContain('Tiles');
    expect(texts).toContain('Notes');
    expect(tables?.pageOrientation).toBe('landscape');
    expect(tables?.section).toHaveLength(1);
  });

  it('says what the report covers under its title', () => {
    const [front] = document.content as { section: unknown[] }[];
    const head = front?.section[2] as ContentTable | undefined;
    const lines = head?.table.body.map((row) => row.map(textOf));
    expect(lines).toEqual([
      ['Period', '1 Nov 2026 to 25 Nov 2026'],
      ['Compared with', '7 Oct 2026 to 31 Oct 2026'],
      ['Narrowed to', 'All sales'],
      ['Figures as of', '25 Nov 2026, 12:10 India time'],
      ['Prepared', '28 Nov 2026, 15:50 India time, by Ravi Kumar'],
    ]);
    const stock = pdfDocument({
      ...report,
      about: { ...ABOUT, comparedWith: null },
    });
    const [front2] = stock.content as { section: unknown[] }[];
    const head2 = front2?.section[2] as ContentTable | undefined;
    expect(head2?.table.body.map((row) => textOf(row[0]))).not.toContain(
      'Compared with',
    );
  });

  it('numbers every page, and heads each after the first with the report and its period', () => {
    const footer = document.footer as DynamicContent;
    const header = document.header as DynamicContent;
    const foot = footer(2, 5, pageSize('landscape')) as ContentColumns;
    expect(foot.columns.map(textOf)).toEqual([
      'Prepared 28 Nov 2026, 15:50 India time, by Ravi Kumar',
      'Page 2 of 5',
    ]);
    expect(foot.margin).toEqual([28, 16, 28, 0]);
    expect(header(1, 5, pageSize('portrait'))).toBeNull();
    const head = header(2, 5, pageSize('portrait')) as ContentColumns;
    expect(head.columns.map(textOf)).toEqual([
      'Sales report · 1 Nov 2026 to 25 Nov 2026',
      'Herbal Commerce',
    ]);
    expect(head.margin).toEqual([40, 20, 40, 0]);
  });

  it('names the file inside: its title, the shop, and when it was prepared', () => {
    expect(document.info).toMatchObject({
      title: 'Sales report, 1 Nov 2026 to 25 Nov 2026',
      author: 'Herbal Commerce',
      subject: 'All sales',
      creationDate: ABOUT.preparedAt,
    });
    expect(document.defaultStyle).toMatchObject({ font: 'Poppins' });
  });
});

describe('reportPdf', () => {
  it('makes a PDF with Poppins in it, read from the API’s own files', async () => {
    const file = await reportPdf({
      about: ABOUT,
      front: [{ text: words('Sales ₹1,200') }],
      tables: [{ table: grouping([['Jiva', 1200, 1000]]), id: 'brands' }],
    });
    expect(PDF_TYPE).toBe('application/pdf');
    expect(file.subarray(0, 5).toString()).toBe('%PDF-');
    const text = file.toString('latin1');
    // Each subset in its regular and its bold, the ₹ in both.
    const fonts = (name: string) =>
      new Set(
        text.match(new RegExp(`/BaseFont /[A-Z]{6}\\+Poppins-${name}`, 'g')),
      ).size;
    expect(fonts('Regular')).toBe(2);
    expect(fonts('SemiBold')).toBe(2);
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(2);
  });
});
