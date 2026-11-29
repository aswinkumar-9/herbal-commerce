import { Workbook } from 'exceljs';
import type { PaperSize, Row, Worksheet } from 'exceljs';
import {
  brandName,
  changeOf,
  isNarrowed,
  METHOD_NAMES,
  momentName,
  narrowedName,
  NOT_RECORDED,
  periodName,
  type ReportTable,
  reportFileName,
  safeText,
  type Shown,
  sum,
  type Value,
} from './report-tables';
import { type SheetChart, withCharts } from './sales-charts';
import type { SalesReport, SalesTotals } from './sales-report.service';
import {
  BEFORE,
  figuresOf,
  NET,
  type PackSize,
  packSizesOf,
  salesTables,
  type SalesTablesInput,
} from './sales-tables';

// The sales report as an Excel workbook (part 15D, ADR 0047), as a
// company's sales report reads: a dashboard of the headline figures and
// charts, a summary beside the period before, each day, each grouping in
// full (products, pack sizes, categories, subcategories, brands, states and
// payment methods), and the register of every line sold or refunded. Every
// table has filter and sort buttons, and a total of what it shows. GST
// invoice numbers and the CGST, SGST and IGST split wait until the company
// is registered (ADR 0026). Since part 15F the tables come from
// sales-tables.ts, which the CSV files and the PDF read too.

export { safeText };

export interface SalesWorkbookInput extends SalesTablesInput {
  // When, and by whom.
  preparedAt: Date;
  preparedBy: string;
}

export const XLSX_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Whole rupees, and counts, grouped as the computer groups them.
const RUPEES = '"₹"#,##0;-"₹"#,##0';
const COUNT = '#,##0;-#,##0';
const SHARE = '0.0%;-0.0%';
const CHANGE = '+0%;-0%;0%';
const DAY = 'dd mmm yyyy';
const MOMENT = 'dd mmm yyyy hh:mm';
const RATE = '0"%"';
const DECIMAL = '0.0#';
// A dashboard tile's period before, and its change.
const BEFORE_RUPEES = '"Before ₹"#,##0;"Before -₹"#,##0';
const BEFORE_COUNT = '"Before "#,##0;"Before -"#,##0';
const TILE_CHANGE = '"▲ "0%;"▼ "0%;0%';

const FORMATS: Record<Shown, string> = {
  rupees: RUPEES,
  count: COUNT,
  share: SHARE,
  change: CHANGE,
  rate: RATE,
  decimal: DECIMAL,
  day: DAY,
  moment: MOMENT,
};

// The console's greens and inks (part 15D), as Excel takes colours.
const GREEN = 'FF1F7A55';
const WHITE = 'FFFFFFFF';
const PALE = 'FFF1F6F3';
const EDGE = 'FFC9D8CE';
const MUTED = 'FF4A5A51';

// Printed across a page of A4, the header row on each.
const PRINTED = {
  orientation: 'landscape',
  paperSize: 9 as PaperSize,
  fitToPage: true,
  fitToWidth: 1,
  fitToHeight: 0,
} as const;

// A day as Excel keeps dates: exceljs writes the time in UTC, so a day at
// midnight UTC is that day, and a time in India shifted by 5:30 reads as
// India's.
const dayDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
const indiaDate = (indiaText: string) =>
  new Date(`${indiaText.replace(' ', 'T')}.000Z`);
// The same day as Excel's day number, for a chart.
const daySerial = (day: string) =>
  (dayDate(day).getTime() - Date.UTC(1899, 11, 30)) / 86_400_000;

// A cell as Excel keeps it: a day or a moment as a date.
function cellOf(
  value: Value,
  shown: Shown | undefined,
): string | number | Date | null {
  if (typeof value === 'string' && shown === 'day') {
    return dayDate(value);
  }
  if (typeof value === 'string' && shown === 'moment') {
    return indiaDate(value);
  }
  return value;
}

// The file's name: the shop, the period, and whether it is narrowed.
export function salesFileName(report: SalesReport): string {
  return reportFileName('sales', report.period, report.filters, 'xlsx');
}

// A column's letter: A for the first.
function letterOf(index: number): string {
  let letter = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letter = String.fromCharCode(65 + ((n - 1) % 26)) + letter;
  }
  return letter;
}

// A table's header: white on the console's green, wrapped, kept in view.
function header(row: Row) {
  row.font = { bold: true, color: { argb: WHITE } };
  row.alignment = { vertical: 'middle', wrapText: true };
  row.height = 30;
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
  });
}

// Where a table's rows are, and its columns' letters by name.
interface Table {
  first: number;
  last: number;
  letters: Map<string, string>;
}

// Each table's title, what it covers, and a line on reading it, with how
// a sheet filters.
const HEADER_ROW = 4;
const FILTERING =
  'Filter or sort with the buttons on the header row: the Total row adds up the rows shown.';
function titled(
  sheet: Worksheet,
  input: SalesWorkbookInput,
  title: string,
  note: string,
) {
  const { report } = input;
  sheet.addRow([title]).font = { bold: true, size: 14 };
  sheet.addRow([
    safeText(
      `${periodName(report.period)}, compared with ${periodName(
        report.previousPeriod,
      )} · ${narrowedName(report.filters)}`,
    ),
  ]).font = { color: { argb: MUTED } };
  sheet.addRow([`${note} ${FILTERING}`]).font = { color: { argb: MUTED } };
}

// A sheet of one table: a row for each item, filter and sort buttons on
// its header, and a total of the rows shown under it, apart, so a filter
// never hides it.
function tableSheet(
  book: Workbook,
  input: SalesWorkbookInput,
  table: ReportTable,
): Table {
  const { columns, rows } = table;
  const sheet = book.addWorksheet(table.sheet, {
    views: [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW }],
    pageSetup: { ...PRINTED, printTitlesRow: `${HEADER_ROW}:${HEADER_ROW}` },
  });
  sheet.columns = columns.map((column) => ({ width: column.width }));
  titled(sheet, input, table.title, table.note);
  header(sheet.addRow(columns.map((column) => column.name)));
  const letters = new Map(
    columns.map((column, i) => [column.name, letterOf(i)]),
  );
  const first = HEADER_ROW + 1;
  if (rows.length === 0) {
    sheet.addRow([table.empty]);
    return { first, last: HEADER_ROW, letters };
  }
  for (const values of rows) {
    const row = sheet.addRow(
      values.map((value, i) => cellOf(value, columns[i]?.shown)),
    );
    columns.forEach((column, i) => {
      if (column.shown) {
        const cell = row.getCell(i + 1);
        cell.numFmt = FORMATS[column.shown];
        cell.alignment = { horizontal: 'right' };
      }
    });
  }
  const last = first + rows.length - 1;
  sheet.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: last, column: columns.length },
  };

  sheet.addRow([]);
  const totals = sheet.addRow(['Total']);
  const totalOf = (index: number) =>
    sum(rows, (values) => {
      const value = values[index];
      return typeof value === 'number' ? value : 0;
    });
  const net = columns.findIndex((column) => column.name === NET);
  const before = columns.findIndex((column) => column.name === BEFORE);
  columns.forEach((column, i) => {
    const cell = totals.getCell(i + 1);
    const letter = letterOf(i);
    if (column.total === 'sum') {
      cell.value = {
        formula: `SUBTOTAL(109,${letter}${first}:${letter}${last})`,
        result: totalOf(i),
      };
    } else if (column.total === 'change' && net >= 0 && before >= 0) {
      const now = `${letters.get(NET)}${totals.number}`;
      const was = `${letters.get(BEFORE)}${totals.number}`;
      const result = changeOf(totalOf(net), totalOf(before));
      cell.value = {
        formula: `IF(AND(${was}>0,${now}>=0),(${now}-${was})/${was},IF(AND(${was}=0,${now}>0),"New",""))`,
        result: result ?? '',
      };
    }
    if (column.shown) {
      cell.numFmt = FORMATS[column.shown];
      cell.alignment = { horizontal: 'right' };
    }
    cell.border = { top: { style: 'thin', color: { argb: GREEN } } };
  });
  totals.font = { bold: true };
  return { first, last, letters };
}

function summarySheet(book: Workbook, input: SalesWorkbookInput) {
  const { report } = input;
  const narrowed = isNarrowed(report.filters);
  const sheet = book.addWorksheet('Summary', {
    views: [{ showGridLines: false }],
    pageSetup: PRINTED,
  });
  sheet.columns = [
    { width: 44 },
    { width: 18 },
    { width: 18 },
    { width: 16 },
    { width: 12 },
  ];
  const title = sheet.addRow(['Sales report']);
  title.font = { bold: true, size: 16 };
  sheet.addRow(['Herbal Commerce']);
  sheet.addRow([]);
  for (const [name, value] of [
    ['Period', periodName(report.period)],
    ['Compared with', periodName(report.previousPeriod)],
    ['Narrowed to', safeText(narrowedName(report.filters))],
    [
      'Figures as of',
      report.refreshedAt
        ? `${momentName(report.refreshedAt)} India time`
        : 'Not yet worked out',
    ],
    [
      'Prepared',
      safeText(
        `${momentName(input.preparedAt)} India time, by ${input.preparedBy}`,
      ),
    ],
  ]) {
    const row = sheet.addRow([name, value]);
    row.getCell(1).font = { bold: true };
  }
  sheet.addRow([]);

  header(
    sheet.addRow([
      'Figure',
      'This period',
      'Period before',
      'Change',
      'Change (%)',
    ]),
  );
  for (const figure of figuresOf(narrowed)) {
    const now = figure.pick(report.totals);
    const before = figure.pick(report.previousTotals);
    const row = sheet.addRow([
      figure.label,
      now ?? figure.none,
      before ?? figure.none,
      now !== null && before !== null ? now - before : null,
      changeOf(now, before),
    ]);
    for (const column of [2, 3, 4]) {
      row.getCell(column).numFmt = FORMATS[figure.shown];
    }
    row.getCell(5).numFmt = CHANGE;
    row.getCell(5).alignment = { horizontal: 'right' };
  }
  sheet.addRow([]);
  sheet.addRow(['Notes']).font = { bold: true };
  for (const note of [
    'Sales are what the products sold for, without the GST in their prices, less what was refunded: gross sales less refunds, the net sales of each sheet.',
    'A payment counts on the day in India it was paid; a refund comes off on the day it was made.',
    'Each period is compared with the one of the same length just before it. Each sheet lists all that sold in either.',
    'Every sheet after this one has filter and sort buttons on its header row. Its Total row adds up only the rows shown, and its chart on the Dashboard shows only them.',
    'Pack sizes come from the sales register: what each SKU sold, in this period.',
    ...(narrowed
      ? [
          'Narrowed: every figure counts only these products. Delivery is charged on whole orders, so it is not split by product.',
          'New customers paid for the first time ever, for anything, in an order with these in.',
        ]
      : []),
    'GST invoice numbers and the CGST, SGST and IGST split come once the company is registered.',
  ]) {
    sheet.addRow([note]);
  }
}

interface Tile {
  label: string;
  format: string;
  before: string;
  pick: (totals: SalesTotals) => number | null;
  none: string;
}

// A headline figure in a box three columns wide: its name, its figure, and
// the period before's beside the change.
function tile(
  sheet: Worksheet,
  top: number,
  left: number,
  figure: Tile,
  report: SalesReport,
) {
  const now = figure.pick(report.totals);
  const before = figure.pick(report.previousTotals);
  sheet.mergeCells(top, left, top, left + 2);
  sheet.mergeCells(top + 1, left, top + 1, left + 2);
  sheet.mergeCells(top + 2, left, top + 2, left + 1);
  const name = sheet.getCell(top, left);
  name.value = figure.label;
  name.font = { bold: true, size: 10, color: { argb: MUTED } };
  const value = sheet.getCell(top + 1, left);
  value.value = now ?? figure.none;
  value.numFmt = figure.format;
  value.font = { bold: true, size: 18 };
  value.alignment = { horizontal: 'left', vertical: 'middle' };
  const was = sheet.getCell(top + 2, left);
  was.value = before;
  was.numFmt = figure.before;
  was.font = { size: 9, color: { argb: MUTED } };
  was.alignment = { horizontal: 'left' };
  const change = sheet.getCell(top + 2, left + 2);
  change.value = changeOf(now, before);
  change.numFmt = TILE_CHANGE;
  change.font = { bold: true, size: 9, color: { argb: MUTED } };
  change.alignment = { horizontal: 'right' };
  const edge = { style: 'thin' as const, color: { argb: EDGE } };
  for (let row = top; row <= top + 2; row += 1) {
    for (let column = left; column <= left + 2; column += 1) {
      const cell = sheet.getCell(row, column);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: PALE },
      };
      cell.border = {
        ...(row === top ? { top: edge } : {}),
        ...(row === top + 2 ? { bottom: edge } : {}),
        ...(column === left ? { left: edge } : {}),
        ...(column === left + 2 ? { right: edge } : {}),
      };
    }
  }
  sheet.getRow(top + 1).height = 28;
}

interface Charted {
  days: Table;
  products: Table;
  categories: Table;
  brands: Table;
  states: Table;
  methods: Table;
  packSizes: Table;
}

// The first sheet: what the period came to, and a chart of each grouping
// from its sheet.
function dashboard(
  sheet: Worksheet,
  input: SalesWorkbookInput,
  tables: Charted,
  sizes: PackSize[],
): SheetChart[] {
  const { report, detail } = input;
  const narrowed = isNarrowed(report.filters);
  sheet.columns = [
    { width: 2 },
    ...Array.from({ length: 12 }, () => ({ width: 13 })),
  ];
  sheet.getCell('B1').value = 'Sales report';
  sheet.getCell('B1').font = { bold: true, size: 18 };
  sheet.getCell('B2').value = `Herbal Commerce · ${periodName(
    report.period,
  )}, compared with ${periodName(report.previousPeriod)}`;
  sheet.getCell('B2').font = { color: { argb: MUTED } };
  sheet.getCell('B3').value = safeText(
    `${narrowedName(report.filters)} · ${
      report.refreshedAt
        ? `figures as of ${momentName(report.refreshedAt)} India time`
        : 'figures not yet worked out'
    } · prepared by ${input.preparedBy}`,
  );
  sheet.getCell('B3').font = { color: { argb: MUTED } };

  const rupees = { format: RUPEES, before: BEFORE_RUPEES, none: '' };
  const count = { format: COUNT, before: BEFORE_COUNT, none: '' };
  const tiles: Tile[] = [
    { ...rupees, label: 'Net sales (without GST)', pick: (t) => t.salesRupees },
    { ...rupees, label: 'GST', pick: (t) => t.gstRupees },
    {
      ...rupees,
      label: narrowed ? 'Paid for these' : 'Paid in all',
      pick: (t) => t.paidRupees,
    },
    { ...count, label: 'Orders', pick: (t) => t.orders },
    {
      ...rupees,
      label: 'Average order',
      pick: (t) => t.averageOrderRupees,
      none: 'No orders',
    },
    { ...rupees, label: 'Refunds', pick: (t) => t.refundedRupees },
    { ...count, label: 'New customers', pick: (t) => t.newCustomers },
    {
      ...count,
      label: 'Returning customers',
      pick: (t) => t.returningCustomers,
    },
  ];
  tiles.forEach((figure, i) => {
    tile(sheet, i < 4 ? 5 : 9, 2 + (i % 4) * 3, figure, report);
  });
  sheet.getCell('B13').value =
    'Each chart reads its sheet: filter a sheet with the buttons on its header row and its chart shows only the rows left.';
  sheet.getCell('B13').font = { size: 9, color: { argb: MUTED } };

  // The places: full width for the days, then two to a row. Columns and
  // rows counted from 0.
  const HEIGHT = 17;
  const top = 14;
  const at = (slot: number) => {
    const row = slot === 0 ? top : top + (HEIGHT + 1) * Math.ceil(slot / 2);
    const left = slot === 0 || slot % 2 === 1;
    return {
      from: { column: left ? 1 : 7, row },
      to: { column: slot === 0 || !left ? 13 : 7, row: row + HEIGHT },
    };
  };
  const charts: SheetChart[] = [];
  const ranked = <T>(
    slot: number,
    title: string,
    sheetName: string,
    table: Table,
    items: T[],
    labelColumn: string,
    label: (item: T) => string,
    value: (item: T) => number,
  ) => {
    const shown = items.slice(0, 10);
    const place = at(slot);
    if (shown.length === 0) {
      const cell = sheet.getCell(place.from.row + 1, place.from.column + 1);
      cell.value = `${title}: nothing sold in this period.`;
      cell.font = { color: { argb: MUTED } };
      return;
    }
    charts.push({
      title,
      description: `${title}, from the ${sheetName} sheet, as a bar chart of net sales.`,
      kind: 'bars',
      sheet: sheetName,
      first: table.first,
      last: table.first + shown.length - 1,
      labelColumn: table.letters.get(labelColumn) ?? 'A',
      valueColumn: table.letters.get(NET) ?? 'B',
      labels: shown.map((item) => safeText(label(item))),
      values: shown.map(value),
      valueName: NET,
      valueFormat: RUPEES,
      ...place,
    });
  };

  if (input.days.length > 0) {
    charts.push({
      title: 'Net sales by day',
      description:
        'Net sales of each day of the period, from the Sales by day sheet, as a column chart.',
      kind: 'columns',
      sheet: 'Sales by day',
      first: tables.days.first,
      last: tables.days.last,
      labelColumn: 'A',
      valueColumn: tables.days.letters.get(NET) ?? 'D',
      labels: input.days.map((day) => daySerial(day.day)),
      labelFormat: 'd mmm',
      values: input.days.map((day) => day.salesRupees),
      valueName: NET,
      valueFormat: RUPEES,
      ...at(0),
    });
  }
  const net = (item: { salesRupees: number }) => item.salesRupees;
  ranked(
    1,
    'Top 10 products',
    'Products',
    tables.products,
    detail.products,
    'Product',
    (product) => product.name,
    net,
  );
  ranked(
    2,
    'Net sales by category',
    'Categories',
    tables.categories,
    detail.categories,
    'Category',
    (category) => category.name ?? NOT_RECORDED,
    net,
  );
  ranked(
    3,
    'Top 10 brands',
    'Brands',
    tables.brands,
    detail.brands,
    'Brand',
    brandName,
    net,
  );
  ranked(
    4,
    'Top 10 states',
    'States',
    tables.states,
    detail.states,
    'State',
    (state) => state.state,
    net,
  );
  ranked(
    5,
    'Net sales by payment method',
    'Payment methods',
    tables.methods,
    detail.methods,
    'Payment method',
    (method) => (method.method ? METHOD_NAMES[method.method] : NOT_RECORDED),
    net,
  );
  ranked(
    6,
    'Top 10 pack sizes (SKU)',
    'Pack sizes',
    tables.packSizes,
    sizes,
    'SKU',
    (size) => size.sku,
    net,
  );
  return charts;
}

export async function salesWorkbook(
  input: SalesWorkbookInput,
): Promise<Buffer> {
  const book = new Workbook();
  book.creator = 'Herbal Commerce';
  book.created = input.preparedAt;
  // The totals' formulas are worked out again as the file opens: a result
  // of 0 is not kept in the file.
  book.calcProperties.fullCalcOnLoad = true;
  // First, though filled last: its charts read the sheets after it.
  const first = book.addWorksheet('Dashboard', {
    views: [{ showGridLines: false }],
    pageSetup: PRINTED,
    properties: { tabColor: { argb: GREEN } },
  });
  summarySheet(book, input);
  const sizes = packSizesOf(input.register);
  const tables = salesTables(input, sizes);
  const days = tableSheet(book, input, tables.days);
  const products = tableSheet(book, input, tables.products);
  const packSizes = tableSheet(book, input, tables.packSizes);
  const categories = tableSheet(book, input, tables.categories);
  tableSheet(book, input, tables.subcategories);
  const brands = tableSheet(book, input, tables.brands);
  const states = tableSheet(book, input, tables.states);
  const methods = tableSheet(book, input, tables.methods);
  tableSheet(book, input, tables.register);
  const charts = dashboard(
    first,
    input,
    { days, products, categories, brands, states, methods, packSizes },
    sizes,
  );
  return withCharts(
    Buffer.from(await book.xlsx.writeBuffer()),
    'Dashboard',
    charts,
  );
}
