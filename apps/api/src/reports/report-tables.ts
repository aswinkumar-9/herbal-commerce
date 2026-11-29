import type { PackUnit, PaymentMethod } from '../generated/prisma/enums';
import { addDays, type SeriesUnit } from './sales-periods';
import type { Period, SalesFilters } from './sales-report.service';

// The reports' tables as the files show them (part 15F): each a title, a
// line on reading it, its columns and its rows, made once and written by
// each kind of file, the Excel workbook (ADR 0047), the CSV files and the
// PDF, so the three never disagree.

// A cell: text, a number, or nothing. A day is text such as 2026-11-25,
// and a moment text such as 2026-11-25 14:30:00, in India's time.
export type Value = string | number | null;

// How a column's numbers read. A column without one holds text.
// - rupees and count: whole numbers;
// - share and change: a part of 1, such as 0.125 for 12.5%; a change may
//   be "New", from nothing;
// - rate: a percentage already, such as 5 for 5% GST;
// - decimal: a number with up to two decimals, such as 2.4 packs a day;
// - day and moment: as above.
export type Shown =
  | 'rupees'
  | 'count'
  | 'share'
  | 'change'
  | 'rate'
  | 'decimal'
  | 'day'
  | 'moment';

export interface Column<T> {
  name: string;
  // Its width in Excel's characters, and its share of a page's width.
  width: number;
  shown?: Shown;
  value: (item: T) => Value;
  // Its total of the rows shown, or the change of the totals.
  total?: 'sum' | 'change';
}

export interface ReportColumn {
  name: string;
  width: number;
  shown?: Shown;
  total?: 'sum' | 'change';
}

export interface ReportTable {
  // The sheet's name, and the CSV file's.
  sheet: string;
  title: string;
  note: string;
  columns: ReportColumn[];
  rows: Value[][];
  // What a table without rows says.
  empty: string;
}

// Text a spreadsheet could take for a formula once copied out as plain
// text, such as a CSV: starting with =, +, -, @, a tab or a return. Led by
// an apostrophe, it stays text. Names come from staff and customers.
export function safeText(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

// A table's rows from its items, each text made safe.
export function tableOf<T>(table: {
  sheet: string;
  title: string;
  note: string;
  columns: Column<T>[];
  items: readonly T[];
  empty: string;
}): ReportTable {
  return {
    sheet: table.sheet,
    title: table.title,
    note: table.note,
    columns: table.columns.map(({ name, width, shown, total }) => ({
      name,
      width,
      ...(shown ? { shown } : {}),
      ...(total ? { total } : {}),
    })),
    rows: table.items.map((item) =>
      table.columns.map((column) => {
        const value = column.value(item);
        return typeof value === 'string' ? safeText(value) : value;
      }),
    ),
    empty: table.empty,
  };
}

export const sum = <T>(items: readonly T[], pick: (item: T) => number) =>
  items.reduce((total, item) => total + pick(item), 0);

// A change on the period before, as a share of it: none from nothing or
// from less (but new, from nothing), or down past 0.
export function changeOf(
  now: number | null,
  before: number | null,
): number | 'New' | null {
  if (now === null || before === null) {
    return null;
  }
  if (before > 0 && now >= 0) {
    return (now - before) / before;
  }
  return before === 0 && now > 0 ? 'New' : null;
}

export const METHOD_NAMES: Record<PaymentMethod, string> = {
  UPI: 'UPI',
  CARD: 'Card',
  NETBANKING: 'Net banking',
  WALLET: 'Wallet',
  EMI: 'EMI',
  PAY_LATER: 'Pay later',
  OTHER: 'Other',
};
export const NOT_RECORDED = 'Not recorded';

export const brandName = (brand: { name: string | null; recorded: boolean }) =>
  brand.name ?? (brand.recorded ? 'No brand' : NOT_RECORDED);

const UNIT_WORDS = {
  G: ['g', 'g'],
  KG: ['kg', 'kg'],
  ML: ['ml', 'ml'],
  L: ['L', 'L'],
  CAPSULES: ['capsule', 'capsules'],
  TABLETS: ['tablet', 'tablets'],
  PIECES: ['piece', 'pieces'],
} as const satisfies Record<PackUnit, readonly [string, string]>;

// "60 capsules", "1 piece", "100 g".
export function packSizeName(quantity: number, unit: PackUnit): string {
  const [one, many] = UNIT_WORDS[unit];
  return `${quantity} ${quantity === 1 ? one : many}`;
}

export const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// A moment as India's time, in text: 2026-11-25 14:30:00.
export const indiaText = (at: Date) =>
  new Date(at.getTime() + 330 * 60_000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');

// "25 Nov 2026"; "25 Nov 2026, 15:50".
export function dayName(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return `${date} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}
export function momentName(at: Date): string {
  const india = indiaText(at);
  return `${dayName(india.slice(0, 10))}, ${india.slice(11, 16)}`;
}
export const periodName = ({ from, to }: Period) =>
  from === to ? dayName(from) : `${dayName(from)} to ${dayName(to)}`;

// Narrowed to some products: the delivery charge, which belongs to a whole
// order, is not split.
export const isNarrowed = (filters: SalesFilters) =>
  Boolean(filters.product ?? filters.category ?? filters.brand);
// Narrowed in any way, to some products or by place.
export const isFiltered = (filters: SalesFilters) =>
  isNarrowed(filters) || filters.state !== null || filters.method !== null;

export function narrowedName(filters: SalesFilters): string {
  const parts = [
    filters.product ? `Product: ${filters.product.name ?? NOT_RECORDED}` : null,
    filters.category
      ? `Category: ${
          filters.category.parentName ? `${filters.category.parentName} › ` : ''
        }${filters.category.name ?? NOT_RECORDED}`
      : null,
    filters.brand ? `Brand: ${filters.brand.name ?? NOT_RECORDED}` : null,
    filters.state ? `State: ${filters.state.state}` : null,
    filters.method
      ? `Payment method: ${
          filters.method.method
            ? METHOD_NAMES[filters.method.method]
            : NOT_RECORDED
        }`
      : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join('; ') : 'All sales';
}

// What a download says first: the report, its period and filters, how
// fresh its figures are, who prepared it, and notes on reading it.
export interface About {
  title: string;
  period: string;
  comparedWith: string | null;
  filters: SalesFilters;
  // "Figures as of" the summaries' last rebuild, or "Read live".
  asOf: { label: string; value: string };
  preparedAt: Date;
  preparedBy: string;
  notes: string[];
}

// A download's name: the shop, the report, the period, and whether it is
// narrowed.
export function reportFileName(
  report: 'sales' | 'customers' | 'orders' | 'stock',
  period: Period,
  filters: SalesFilters,
  extension: 'xlsx' | 'zip' | 'pdf',
): string {
  const narrowed = isFiltered(filters) ? '-narrowed' : '';
  return `herbal-commerce-${report}-${period.from}-to-${period.to}${narrowed}.${extension}`;
}

// What a bar of a chart covers, in words: a day, a week, a month, a
// quarter or a financial year (April to March).
export const BAR_WORDS: Record<SeriesUnit, string> = {
  day: 'day',
  week: 'week',
  month: 'month',
  quarter: 'quarter',
  year: 'financial year',
};

// Each bar's first and last day: the next bar's first, or the period's end.
export function barsWithEnds<T extends { start: string }>(
  points: readonly T[],
  period: Period,
): (T & { end: string })[] {
  return points.map((point, i) => {
    const next = points[i + 1];
    return { ...point, end: next ? addDays(next.start, -1) : period.to };
  });
}

// A bar's days: one column for a day, two for longer bars.
export function barColumns<T extends { start: string; end: string }>(
  unit: SeriesUnit,
): Column<T>[] {
  if (unit === 'day') {
    return [
      { name: 'Day', width: 12, shown: 'day', value: (bar) => bar.start },
    ];
  }
  return [
    { name: 'From', width: 12, shown: 'day', value: (bar) => bar.start },
    { name: 'To', width: 12, shown: 'day', value: (bar) => bar.end },
  ];
}
