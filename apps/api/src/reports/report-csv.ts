import JSZip from 'jszip';
import type { ReportTable, Shown, Value } from './report-tables';

// A report as CSV files (part 15F): one file for each of its tables, in a
// zip with a note on what they hold. Each file is UTF-8 with a byte-order
// mark, so Excel reads the ₹ and the names right, has one header row, and
// ends its lines with CR LF. Numbers are plain: whole rupees, counts, and
// percentages as numbers, such as 12.5. Text a spreadsheet could take for a
// formula already starts with an apostrophe (`safeText`). Tables have no
// total row: adding up a column is left to whoever opens it.

export const ZIP_TYPE = 'application/zip';

const BOM = '﻿';
const LINE = '\r\n';

const PERCENT: readonly (Shown | undefined)[] = ['share', 'change'];

// A field, in quotes when it holds a comma, a quote or a line break.
function field(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// A column's name, marked when its numbers are percentages.
function headerOf(name: string, shown: Shown | undefined): string {
  return (PERCENT.includes(shown) || shown === 'rate') && !name.includes('(%)')
    ? `${name} (%)`
    : name;
}

function cellOf(value: Value, shown: Shown | undefined): string {
  if (value === null) {
    return '';
  }
  if (typeof value === 'number') {
    if (PERCENT.includes(shown)) {
      return String(Math.round(value * 1000) / 10);
    }
    return String(shown === 'decimal' ? Math.round(value * 100) / 100 : value);
  }
  // A moment to the minute, as the page shows it.
  return field(shown === 'moment' ? value.slice(0, 16) : value);
}

export function csvOf(table: ReportTable): string {
  const lines = [
    table.columns.map((column) => field(headerOf(column.name, column.shown))),
    ...table.rows.map((values) =>
      values.map((value, i) => cellOf(value, table.columns[i]?.shown)),
    ),
  ];
  return BOM + lines.map((cells) => cells.join(',')).join(LINE) + LINE;
}

// "Sales by day" as sales-by-day.
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// The zip: a note first, then each table in order, numbered so they list
// in that order, all dated when the report was prepared.
export function csvZip(
  about: readonly string[],
  tables: readonly ReportTable[],
  preparedAt: Date,
): Promise<Buffer> {
  const zip = new JSZip();
  const date = preparedAt;
  zip.file('00-about.txt', about.join(LINE) + LINE, { date });
  tables.forEach((table, i) => {
    const name = `${String(i + 1).padStart(2, '0')}-${slug(table.sheet)}.csv`;
    zip.file(name, csvOf(table), { date });
  });
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

// The lines every note ends with: how the files read.
export const CSV_READING = [
  'Each .csv file is one table with a header row, in UTF-8.',
  'Amounts are whole rupees, without GST unless a column says so. A column marked (%) holds percentages, such as 12.5.',
  'Days are in India, as 2026-11-25, and times are India time, as 2026-11-25 14:30.',
];
