import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pdfmake = require('pdfmake');
import type {
  Content,
  ContentTable,
  CustomTableLayout,
  TableCell,
  TDocumentDefinitions,
} from 'pdfmake/interfaces';
import {
  type About,
  changeOf,
  dayName,
  momentName,
  narrowedName,
  type ReportColumn,
  type ReportTable,
  type Shown,
  sum,
  type Value,
} from './report-tables';
import { BEFORE, NET } from './sales-tables';

// The reports as PDFs (part 15F): made by the API, so each looks the same
// every time, laid out like the Sales page, for presentations and audits.
// A4: first, on upright pages, what the report is, its tiles beside the
// period before, and its charts; then each table in full, on landscape
// pages; a page number on each. In Poppins, the console's typeface, and
// its light colours.

export const PDF_TYPE = 'application/pdf';

// The console's light look.
const INK = '#1d2820';
const MUTED = '#56665a';
const LINE = '#dce3d5';
const LINE_STRONG = '#7f8d82';
const PALE = '#eef2ea';
const SERIES = '#1f7a55';
const GOOD = '#007049';
const DANGER = '#b42318';
const WHITE = '#ffffff';

// A4 in points, and the width left inside each page's margins.
const UPRIGHT_SIDE = 40;
const LANDSCAPE_SIDE = 28;
export const UPRIGHT_WIDTH = 595.28 - 2 * UPRIGHT_SIDE;
export const LANDSCAPE_WIDTH = 841.89 - 2 * LANDSCAPE_SIDE;

// Poppins, kept with the API (assets/fonts, under the SIL Open Font
// License, from Fontsource): its Latin letters, and its Latin extras for
// the rupee sign and accented names. Each subset is a font of its own.
const FONT = 'Poppins';
const EXTRA = 'PoppinsExtra';
const FONTS = join(__dirname, '..', '..', 'assets', 'fonts');

let ready = false;
function maker(): typeof pdfmake {
  if (!ready) {
    const file = (name: string) =>
      readFileSync(join(FONTS, `poppins-${name}-normal.woff`));
    pdfmake.setFonts({
      [FONT]: { normal: file('latin-400'), bold: file('latin-600') },
      [EXTRA]: { normal: file('latin-ext-400'), bold: file('latin-ext-600') },
    });
    // Nothing is fetched, or read from disk, while a PDF is made: its fonts
    // are in memory already, and it has no pictures.
    pdfmake.setUrlAccessPolicy(() => false);
    pdfmake.setLocalAccessPolicy(() => false);
    ready = true;
  }
  return pdfmake;
}

// The characters of Poppins's Latin subset, as Fontsource cuts it.
const LATIN_TOO = new Set([
  0x131, 0x152, 0x153, 0x2bb, 0x2bc, 0x2c6, 0x2da, 0x2dc, 0x304, 0x308, 0x329,
  0x20ac, 0x2122, 0x2191, 0x2193, 0x2212, 0x2215, 0xfeff, 0xfffd,
]);
const inLatin = (code: number) =>
  code <= 0xff || (code >= 0x2000 && code <= 0x206f) || LATIN_TOO.has(code);

// Text in the Latin letters, with each run of anything else, such as ₹, in
// the Latin extras.
export function words(text: string): Content {
  const runs: Content[] = [];
  let run = '';
  let extra = false;
  for (const character of text) {
    const other = !inLatin(character.codePointAt(0) ?? 0);
    if (other !== extra && run !== '') {
      runs.push(extra ? { text: run, font: EXTRA } : run);
      run = '';
    }
    extra = other;
    run += character;
  }
  if (run !== '') {
    runs.push(extra ? { text: run, font: EXTRA } : run);
  }
  return runs.length === 1 && typeof runs[0] === 'string' ? runs[0] : runs;
}

// Figures as the console writes them: Indian grouping, a real minus.
const MINUS = '−';
const grouped = (value: number, digits = 0) =>
  Math.abs(value).toLocaleString('en-IN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const sign = (value: number) => (value < 0 ? MINUS : '');
export const signedRupees = (amount: number) =>
  `${sign(amount)}₹${grouped(amount)}`;
export const signedCount = (value: number) => `${sign(value)}${grouped(value)}`;

// A cell's text, as its column shows it.
export function shownText(value: Value, shown: Shown | undefined): string {
  if (value === null) {
    return '';
  }
  if (typeof value === 'string') {
    if (shown === 'day') {
      return dayName(value);
    }
    if (shown === 'moment') {
      return `${dayName(value.slice(0, 10))}, ${value.slice(11, 16)}`;
    }
    return value;
  }
  switch (shown) {
    case 'rupees':
      return signedRupees(value);
    case 'share': {
      const tenths = Math.round(value * 1000) / 10;
      return `${sign(tenths)}${grouped(tenths, 1)}%`;
    }
    case 'change': {
      const percent = Math.round(value * 100);
      return percent === 0
        ? '0%'
        : `${percent > 0 ? '+' : MINUS}${grouped(percent)}%`;
    }
    case 'rate':
      return `${value}%`;
    case 'decimal': {
      const hundredths = Math.round(value * 100) / 100;
      const digits = Math.abs(hundredths).toLocaleString('en-IN', {
        maximumFractionDigits: 2,
      });
      return `${sign(hundredths)}${digits}`;
    }
    default:
      return signedCount(value);
  }
}

// How a figure moved since the period before, as the console words it: by
// what share of it, when it was above 0 and still is not below, else by
// how much. "Up 15% from ₹10,435", "Down ₹1,802 from ₹1,374".
export interface Change {
  direction: 'up' | 'down' | 'same' | 'none';
  words: string;
}
export function changeFrom(
  now: number,
  before: number,
  show: (value: number) => string,
): Change {
  if (now === before) {
    return { direction: 'same', words: `Same as before, ${show(before)}` };
  }
  const direction = now > before ? 'up' : 'down';
  const word = direction === 'up' ? 'Up' : 'Down';
  const by = Math.abs(now - before);
  if (before > 0 && now >= 0) {
    const share = Math.round((by / before) * 100);
    const shown = share === 0 ? 'less than 1' : share.toLocaleString('en-IN');
    return { direction, words: `${word} ${shown}% from ${show(before)}` };
  }
  return { direction, words: `${word} ${show(by)} from ${show(before)}` };
}

// A tile's figures: each with its change, green when for the better, red
// when for the worse, always in words too.
export interface PdfFigure {
  label: string;
  value: string;
  change: Change | null;
  // Which way is better: up, but down for refunds.
  better?: 'up' | 'down';
  note?: string;
}
export interface PdfPart {
  label: string;
  value: string;
  note?: string;
}
export interface PdfTile {
  figures: PdfFigure[];
  // Smaller figures under a line, such as the GST beside the sales.
  parts?: PdfPart[];
  // Two of a row's three places, for the headline.
  wide?: boolean;
}

function toneOf(figure: PdfFigure): string {
  const direction = figure.change?.direction;
  if (direction !== 'up' && direction !== 'down') {
    return MUTED;
  }
  return direction === (figure.better ?? 'up') ? GOOD : DANGER;
}

function figureOf(figure: PdfFigure, large: boolean): Content[] {
  return [
    { text: words(figure.label), style: 'tileLabel' },
    {
      text: words(figure.value),
      style: large ? 'tileValueLarge' : 'tileValue',
    },
    ...(figure.change
      ? [
          {
            text: words(figure.change.words),
            style: 'tileChange',
            color: toneOf(figure),
          },
        ]
      : []),
    ...(figure.note ? [{ text: words(figure.note), style: 'tileNote' }] : []),
  ];
}

// Three tiles and two gaps across the page. A table's widths leave out its
// cells' padding and its lines: 10 points each side of a tile, and six
// lines.
const GAP = 10;
const PAD = 10;
const EDGE = 0.75;
const SLOT = (UPRIGHT_WIDTH - 2 * GAP - 6 * PAD - 6 * EDGE) / 3;

function tileCell(tile: PdfTile): TableCell {
  // A wide tile also covers the padding and lines between its two places.
  const width = tile.wide ? 2 * SLOT + GAP + 2 * PAD + 2 * EDGE : SLOT;
  return {
    stack: [
      ...tile.figures.flatMap((figure, i) => [
        ...(i > 0 ? [{ text: '', margin: [0, 6, 0, 0] } as Content] : []),
        ...figureOf(figure, tile.wide === true),
      ]),
      ...(tile.parts
        ? [
            {
              canvas: [
                {
                  type: 'line' as const,
                  x1: 0,
                  y1: 0,
                  x2: width,
                  y2: 0,
                  lineWidth: 0.5,
                  lineColor: LINE,
                },
              ],
              margin: [0, 8, 0, 6] as [number, number, number, number],
            },
            {
              columns: tile.parts.map((part) => ({
                stack: [
                  { text: words(part.label), style: 'tileNote' },
                  { text: words(part.value), style: 'partValue' },
                  ...(part.note
                    ? [{ text: words(part.note), style: 'tileNote' }]
                    : []),
                ],
              })),
              columnGap: 8,
            },
          ]
        : []),
    ],
    fillColor: PALE,
    border: [true, true, true, true],
    borderColor: [LINE, LINE, LINE, LINE],
    ...(tile.wide ? { colSpan: 3 } : {}),
  };
}

const gapCell = (): TableCell => ({
  text: '',
  border: [false, false, false, false],
});

// The tiles, three to a row, as the page lays them out: a row's tiles as
// tall as its tallest.
export function tiles(rows: PdfTile[][]): Content[] {
  return rows.map((row) => {
    const cells: TableCell[] = [];
    for (const tile of row) {
      if (cells.length > 0) {
        cells.push(gapCell());
      }
      cells.push(tileCell(tile));
      if (tile.wide) {
        cells.push({}, {});
      }
    }
    while (cells.length < 5) {
      cells.push(gapCell(), gapCell());
    }
    return {
      table: {
        widths: [SLOT, GAP, SLOT, GAP, SLOT],
        body: [cells.slice(0, 5)],
      },
      layout: {
        hLineWidth: () => EDGE,
        vLineWidth: () => EDGE,
        paddingLeft: (i: number) => (i % 2 === 0 ? PAD : 0),
        paddingRight: (i: number) => (i % 2 === 0 ? PAD : 0),
        paddingTop: () => 9,
        paddingBottom: () => 9,
      },
      margin: [0, 0, 0, GAP],
      unbreakable: true,
    } satisfies ContentTable;
  });
}

// A box for a period with nothing in it.
export function quietNote(text: string): Content {
  return {
    table: {
      widths: ['*'],
      body: [
        [
          {
            text: words(text),
            style: 'note',
            alignment: 'center',
            margin: [0, 10, 0, 10],
          },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 0.75,
      vLineWidth: () => 0.75,
      hLineColor: () => LINE,
      vLineColor: () => LINE,
    },
    margin: [0, 4, 0, 12],
  };
}

export function heading(text: string): Content {
  return { text: words(text), style: 'heading' };
}

// Clean steps for an axis: 1, 2, 2.5 or 5, times a power of ten, with 0
// among them (the console's scale).
export function scaleFor(values: readonly number[], count = 4) {
  const least = Math.min(0, ...values);
  const most = Math.max(0, ...values);
  if (least === most) {
    return { low: 0, high: 1, ticks: [0] };
  }
  const rough = (most - least) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(
    1,
    ([1, 2, 2.5, 5, 10].find((candidate) => candidate * power >= rough) ?? 10) *
      power,
  );
  const low = Math.floor(least / step) * step;
  const high = Math.ceil(most / step) * step;
  const ticks: number[] = [];
  for (let tick = low; tick <= high + step / 2; tick += step) {
    ticks.push(Math.round(tick * 100) / 100);
  }
  return { low, high, ticks };
}

// An axis's amounts, short the Indian way once they reach 10,000: 10K,
// 1.5L, 1Cr. The rupee sign is in the chart's caption.
const COMPACT = new Intl.NumberFormat('en-IN', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
export function tickText(ticks: readonly number[]): (value: number) => string {
  const reach = Math.max(0, ...ticks.map(Math.abs));
  return (value) =>
    `${sign(value)}${reach < 10_000 ? grouped(value) : COMPACT.format(Math.abs(value))}`;
}

const xml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const at = (value: number) => Math.round(value * 100) / 100;

export interface ChartBar {
  label: string;
  value: number;
  // The same days of the period before.
  before: number;
}

// Columns for the period, from 0, rounded at their data end, and the period
// before as a dashed line behind them; gridlines at clean steps.
export function columnChart(bars: readonly ChartBar[], height = 170): Content {
  const width = UPRIGHT_WIDTH;
  const left = 36;
  const right = 14;
  const top = 6;
  const bottom = 16;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const scale = scaleFor(bars.flatMap((bar) => [bar.value, bar.before]));
  const y = (value: number) =>
    top + (plotHeight * (scale.high - value)) / (scale.high - scale.low);
  const tick = tickText(scale.ticks);
  const marks: string[] = [];
  for (const value of scale.ticks) {
    marks.push(
      `<line x1="${left}" y1="${at(y(value))}" x2="${width - right}" y2="${at(y(value))}" stroke="${value === 0 ? LINE_STRONG : LINE}" stroke-width="0.6"/>`,
      `<text x="${left - 5}" y="${at(y(value) + 2.5)}" text-anchor="end" fill="${MUTED}">${xml(tick(value))}</text>`,
    );
  }
  const band = plotWidth / Math.max(1, bars.length);
  const barWidth = Math.max(0.6, band * 0.68);
  const zero = y(0);
  bars.forEach((bar, i) => {
    const x = left + i * band + (band - barWidth) / 2;
    const end = y(bar.value);
    const tall = Math.abs(zero - end);
    if (tall < 0.01) {
      return;
    }
    const r = Math.min(1.5, barWidth / 2, tall);
    const out = end < zero ? r : -r;
    marks.push(
      `<path d="M${at(x)} ${at(zero)}V${at(end + out)}Q${at(x)} ${at(end)} ${at(x + r)} ${at(end)}H${at(x + barWidth - r)}Q${at(x + barWidth)} ${at(end)} ${at(x + barWidth)} ${at(end + out)}V${at(zero)}Z" fill="${SERIES}"/>`,
    );
  });
  const centre = (i: number) => left + i * band + band / 2;
  const before =
    bars.length === 1
      ? `${at(left + band * 0.1)},${at(y(bars[0]?.before ?? 0))} ${at(left + band * 0.9)},${at(y(bars[0]?.before ?? 0))}`
      : bars.map((bar, i) => `${at(centre(i))},${at(y(bar.before))}`).join(' ');
  if (bars.length > 0) {
    marks.push(
      `<polyline points="${before}" fill="none" stroke="${LINE_STRONG}" stroke-width="1.1" stroke-dasharray="3 2"/>`,
    );
  }
  // As many labels as fit, evenly spaced, from the first bar.
  const longest = Math.max(...bars.map((bar) => bar.label.length), 1);
  const fits = Math.max(1, Math.floor(plotWidth / (longest * 3.9 + 10)));
  const every = Math.ceil(bars.length / fits);
  bars.forEach((bar, i) => {
    if (i % every === 0) {
      marks.push(
        `<text x="${at(centre(i))}" y="${height - 4}" text-anchor="middle" fill="${MUTED}">${xml(bar.label)}</text>`,
      );
    }
  });
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${at(width)}" height="${height}" viewBox="0 0 ${at(width)} ${height}" font-family="${FONT}" font-size="7">${marks.join('')}</svg>`,
    width,
    font: FONT,
  } as Content;
}

// What the chart's marks are: a green square, a dashed grey line.
export function chartKey(): Content {
  const swatch = (canvas: Content) => ({ width: 14, stack: [canvas] });
  return {
    columns: [
      swatch({
        canvas: [
          { type: 'rect', x: 0, y: 2.5, w: 8, h: 6, r: 1, color: SERIES },
        ],
      }),
      { width: 'auto', text: 'This period', style: 'note' },
      { width: 16, text: '' },
      swatch({
        canvas: [
          {
            type: 'line',
            x1: 0,
            y1: 5.5,
            x2: 10,
            y2: 5.5,
            lineWidth: 1.1,
            lineColor: LINE_STRONG,
            dash: { length: 3, space: 2 },
          },
        ],
      }),
      {
        width: 'auto',
        text: 'The same days of the period before',
        style: 'note',
      },
    ],
    margin: [0, 2, 0, 4],
  };
}

export interface ListItem {
  name: string;
  value: number;
}

// The best of a grouping as thin bars, each with its name and its figure,
// from 0, or from a line at 0 when some are below it.
export function barList(
  title: string,
  items: readonly ListItem[],
  width: number,
  more: Content | null,
): Content {
  const barWidth = Math.round(width * 0.3);
  const least = Math.min(0, ...items.map((item) => item.value));
  const most = Math.max(0, ...items.map((item) => item.value));
  const span = most - least || 1;
  const x = (value: number) => (barWidth * (value - least)) / span;
  const rows: TableCell[][] = items.map((item) => {
    const from = Math.min(x(0), x(item.value));
    const long = Math.abs(x(item.value) - x(0));
    return [
      { text: words(item.name), style: 'listName' },
      {
        canvas: [
          ...(least < 0
            ? [
                {
                  type: 'line' as const,
                  x1: x(0),
                  y1: 0,
                  x2: x(0),
                  y2: 10,
                  lineWidth: 0.6,
                  lineColor: LINE_STRONG,
                },
              ]
            : []),
          ...(long > 0.01
            ? [
                {
                  type: 'rect' as const,
                  x: from,
                  y: 2.5,
                  w: Math.max(long, 0.6),
                  h: 5,
                  r: Math.min(1.5, long / 2),
                  color: SERIES,
                },
              ]
            : []),
        ],
      },
      {
        text: words(signedRupees(item.value)),
        style: 'listValue',
        noWrap: true,
      },
    ];
  });
  return {
    stack: [
      { text: words(title), style: 'listTitle' },
      items.length > 0
        ? {
            table: { widths: ['*', barWidth, 'auto'], body: rows },
            layout: {
              hLineWidth: () => 0,
              vLineWidth: () => 0,
              paddingLeft: (i: number) => (i === 0 ? 0 : 4),
              paddingRight: (i: number) => (i === 2 ? 0 : 4),
              paddingTop: () => 2,
              paddingBottom: () => 2,
            },
          }
        : { text: 'Nothing sold in this period.', style: 'note' },
      ...(more ? [{ text: more, style: 'note', margin: [0, 3, 0, 0] }] : []),
    ],
    unbreakable: true,
  } as Content;
}

// A table's total row: the sum of each column that adds up, and the change
// of the totals; none for a table without rows or totals.
export function totalsOf(table: ReportTable): Value[] | null {
  if (
    table.rows.length === 0 ||
    !table.columns.some((column) => column.total)
  ) {
    return null;
  }
  const totalOf = (index: number) =>
    sum(table.rows, (values) => {
      const value = values[index];
      return typeof value === 'number' ? value : 0;
    });
  const net = table.columns.findIndex((column) => column.name === NET);
  const before = table.columns.findIndex((column) => column.name === BEFORE);
  return table.columns.map((column, i) => {
    if (column.total === 'sum') {
      return totalOf(i);
    }
    if (column.total === 'change' && net >= 0 && before >= 0) {
      return changeOf(totalOf(net), totalOf(before));
    }
    return null;
  });
}

const cellOf = (
  value: Value,
  column: ReportColumn | undefined,
  bold = false,
): TableCell => ({
  text: words(shownText(value, column?.shown)),
  ...(column?.shown ? { alignment: 'right' as const, noWrap: true } : {}),
  ...(bold ? { bold: true } : {}),
});

// A table in full, on a landscape page: its title and its line on reading
// it over its column names, all three again on each page it runs onto;
// its total, when it adds up, under the column names, so a page break
// never parts it from them; then every row, a light band on every other.
const SHORT_TABLE = 20;
export function pdfTable(table: ReportTable, id?: string): Content {
  const { columns } = table;
  const span = (cell: object): TableCell[] => [
    { ...cell, colSpan: columns.length } as TableCell,
    ...columns.slice(1).map(() => ({})),
  ];
  const totals = totalsOf(table);
  const body: TableCell[][] = [
    // Its title carries the id: only text can be pointed at.
    span({
      text: words(table.title),
      style: 'tableTitle',
      ...(id ? { id } : {}),
    }),
    span({ text: words(table.note), style: 'note', margin: [0, 0, 0, 4] }),
    columns.map((column) => ({
      text: words(column.name),
      style: 'columnName',
      ...(column.shown ? { alignment: 'right' as const } : {}),
    })),
    ...(totals
      ? [
          totals.map((value, i) =>
            i === 0
              ? { text: 'Total', bold: true }
              : cellOf(value, columns[i], true),
          ),
        ]
      : []),
    ...(table.rows.length === 0
      ? [span({ text: words(table.empty), style: 'note' })]
      : table.rows.map((values) =>
          values.map((value, i) => cellOf(value, columns[i])),
        )),
  ];
  // The rows from the first item's.
  const first = totals ? 4 : 3;
  const layout: CustomTableLayout = {
    hLineWidth: (i) => (totals && i === first ? 0.8 : 0),
    vLineWidth: () => 0,
    hLineColor: () => SERIES,
    fillColor: (row) => {
      if (row === 2) {
        return SERIES;
      }
      return row >= first && (row - first) % 2 === 1 ? PALE : null;
    },
    paddingLeft: () => 4,
    paddingRight: () => 4,
    paddingTop: (row) => (row < 2 ? 0 : 2),
    paddingBottom: (row) => (row < 2 ? 0 : 2),
  };
  // Text columns share what the figures leave; with none, all share.
  const texts = columns.some((column) => !column.shown);
  return {
    table: {
      headerRows: 3,
      // The total, or the first row, never apart from the column names.
      keepWithHeaderRows: 1,
      dontBreakRows: true,
      widths: columns.map((column) => (!texts || !column.shown ? '*' : 'auto')),
      body,
    },
    layout,
    fontSize: columns.length > 12 ? 6.6 : 7.2,
    margin: [0, 0, 0, 16],
    // A short table on one page; a long one runs on from where it starts.
    unbreakable: table.rows.length <= SHORT_TABLE,
  } as Content;
}

// The front page's head: the shop, the report, and what it covers.
function titleBlock(about: About): Content[] {
  const lines: [string, string][] = [
    ['Period', about.period],
    ...(about.comparedWith
      ? [['Compared with', about.comparedWith] as [string, string]]
      : []),
    ['Narrowed to', narrowedName(about.filters)],
    [about.asOf.label, about.asOf.value],
    [
      'Prepared',
      `${momentName(about.preparedAt)} India time, by ${about.preparedBy}`,
    ],
  ];
  return [
    { text: 'HERBAL COMMERCE', style: 'brand' },
    { text: words(about.title), style: 'title' },
    {
      table: {
        widths: [78, '*'],
        body: lines.map(([label, value]) => [
          { text: words(label), color: MUTED },
          { text: words(value) },
        ]),
      },
      layout: 'noBorders',
      margin: [0, 8, 0, 16],
    },
  ];
}

export interface PdfReport {
  about: About;
  // The tiles and charts, on upright pages after the head.
  front: Content[];
  // Each table in full, on landscape pages, with an id a page number can
  // point at.
  tables: { table: ReportTable; id?: string }[];
}

// The PDF as pdfmake describes it.
export function pdfDocument(report: PdfReport): TDocumentDefinitions {
  const { about } = report;
  const side = (orientation: string) =>
    orientation === 'landscape' ? LANDSCAPE_SIDE : UPRIGHT_SIDE;
  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [UPRIGHT_SIDE, 46, UPRIGHT_SIDE, 44],
    info: {
      title: `${about.title}, ${about.period}`,
      author: 'Herbal Commerce',
      subject: narrowedName(about.filters),
      creator: 'Herbal Commerce',
      producer: 'Herbal Commerce',
      creationDate: about.preparedAt,
      modDate: about.preparedAt,
    },
    language: 'en-IN',
    header: (page, _pages, size) =>
      page === 1
        ? null
        : {
            columns: [
              { text: words(`${about.title} · ${about.period}`) },
              { text: 'Herbal Commerce', alignment: 'right' },
            ],
            style: 'running',
            margin: [side(size.orientation), 20, side(size.orientation), 0],
          },
    footer: (page, pages, size) => ({
      columns: [
        {
          text: words(
            `Prepared ${momentName(about.preparedAt)} India time, by ${about.preparedBy}`,
          ),
        },
        { text: `Page ${page} of ${pages}`, alignment: 'right', width: 'auto' },
      ],
      style: 'running',
      margin: [side(size.orientation), 16, side(size.orientation), 0],
    }),
    content: [
      {
        section: [
          ...titleBlock(about),
          ...report.front,
          heading('Notes'),
          {
            ul: about.notes.map((note) => ({ text: words(note) })),
            style: 'note',
          },
        ],
      },
      {
        section: report.tables.map(({ table, id }) => pdfTable(table, id)),
        pageOrientation: 'landscape',
        pageMargins: [LANDSCAPE_SIDE, 46, LANDSCAPE_SIDE, 44],
      },
    ],
    defaultStyle: { font: FONT, fontSize: 8.5, color: INK, lineHeight: 1.15 },
    styles: {
      brand: { fontSize: 8, bold: true, color: SERIES, characterSpacing: 1 },
      title: { fontSize: 22, bold: true, margin: [0, 2, 0, 0] },
      heading: { fontSize: 11, bold: true, margin: [0, 10, 0, 6] },
      note: { fontSize: 7.2, color: MUTED },
      running: { fontSize: 7, color: MUTED },
      tileLabel: { fontSize: 8, bold: true, color: MUTED },
      tileValue: { fontSize: 17, bold: true, margin: [0, 2, 0, 1] },
      tileValueLarge: { fontSize: 22, bold: true, margin: [0, 2, 0, 1] },
      tileChange: { fontSize: 7.5, bold: true },
      tileNote: { fontSize: 7, color: MUTED },
      partValue: { fontSize: 10, bold: true },
      listTitle: { fontSize: 9, bold: true, margin: [0, 0, 0, 4] },
      listName: { fontSize: 7.5 },
      listValue: { fontSize: 7.5, alignment: 'right' },
      tableTitle: { fontSize: 11, bold: true, margin: [0, 0, 0, 1] },
      columnName: { bold: true, color: WHITE },
    },
  };
}

export function reportPdf(report: PdfReport): Promise<Buffer> {
  return maker().createPdf(pdfDocument(report)).getBuffer();
}
