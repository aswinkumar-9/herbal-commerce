import JSZip from 'jszip';
import { CSV_READING, csvOf, csvZip, ZIP_TYPE } from './report-csv';
import { type ReportTable, tableOf } from './report-tables';

const BOM = '﻿';

function table(overrides: Partial<ReportTable> = {}): ReportTable {
  return {
    sheet: 'Sales by day',
    title: 'Sales by day',
    note: 'A note.',
    columns: [{ name: 'Name', width: 10 }],
    rows: [],
    empty: 'Nothing.',
    ...overrides,
  };
}

describe('csvOf', () => {
  it('starts with a byte-order mark and ends each line with CR LF', () => {
    expect(csvOf(table({ rows: [['Tulsi Tea'], ['Neem Soap']] }))).toBe(
      `${BOM}Name\r\nTulsi Tea\r\nNeem Soap\r\n`,
    );
  });

  it('gives a table without rows its header only, and no total row', () => {
    expect(csvOf(table())).toBe(`${BOM}Name\r\n`);
  });

  it('quotes a field with a comma, a quote or a line break, doubling its quotes', () => {
    const csv = csvOf(
      table({
        columns: [
          { name: 'Name', width: 10 },
          { name: 'Note, if any', width: 10 },
        ],
        rows: [
          ['Amla, 500 ml', 'Says "best"'],
          ['Two\r\nlines', 'One\nline'],
        ],
      }),
    );
    expect(csv).toBe(
      `${BOM}Name,"Note, if any"\r\n"Amla, 500 ml","Says ""best"""\r\n"Two\r\nlines","One\nline"\r\n`,
    );
  });

  it('writes whole rupees and counts plainly, below 0 too, and nothing as an empty field', () => {
    const csv = csvOf(
      table({
        columns: [
          { name: 'Net sales', width: 10, shown: 'rupees' },
          { name: 'Packs', width: 10, shown: 'count' },
        ],
        rows: [
          [129999, -2],
          [null, 0],
        ],
      }),
    );
    expect(csv).toBe(`${BOM}Net sales,Packs\r\n129999,-2\r\n,0\r\n`);
  });

  it('writes shares and changes as percentages to one decimal, marking their columns', () => {
    const csv = csvOf(
      table({
        columns: [
          { name: 'Share of net sales', width: 10, shown: 'share' },
          { name: 'Change (%)', width: 10, shown: 'change' },
          { name: 'GST rate', width: 10, shown: 'rate' },
        ],
        rows: [
          [0.12345, -0.5, 5],
          [1, 'New', 18],
        ],
      }),
    );
    expect(csv).toBe(
      `${BOM}Share of net sales (%),Change (%),GST rate (%)\r\n12.3,-50,5\r\n100,New,18\r\n`,
    );
  });

  it('writes decimals to two places, days as they are and moments to the minute', () => {
    const csv = csvOf(
      table({
        columns: [
          { name: 'Sold a day', width: 10, shown: 'decimal' },
          { name: 'Date', width: 10, shown: 'day' },
          { name: 'At', width: 10, shown: 'moment' },
        ],
        rows: [[2.456, '2026-11-25', '2026-11-25 14:30:59']],
      }),
    );
    expect(csv).toBe(
      `${BOM}Sold a day,Date,At\r\n2.46,2026-11-25,2026-11-25 14:30\r\n`,
    );
  });

  it('keeps text a spreadsheet could run as text, led by an apostrophe', () => {
    const made = tableOf({
      sheet: 'Products',
      title: 'Products',
      note: '',
      columns: [{ name: 'Product', width: 10, value: (name: string) => name }],
      items: [
        '=HYPERLINK("http://example.com")',
        '+1',
        '-1',
        '@SUM(A1)',
        'Tulsi',
      ],
      empty: '',
    });
    expect(csvOf(made)).toBe(
      `${BOM}Product\r\n"'=HYPERLINK(""http://example.com"")"\r\n'+1\r\n'-1\r\n'@SUM(A1)\r\nTulsi\r\n`,
    );
  });
});

describe('csvZip', () => {
  it('holds the note first, then each table numbered in order, as a zip', async () => {
    const at = new Date('2026-11-25T06:45:00.000Z');
    const file = await csvZip(
      ['Sales report · Herbal Commerce', 'Period: 1 Nov 2026'],
      [
        table({ sheet: 'Summary', rows: [['a']] }),
        table({ sheet: 'Sales by day' }),
        table({ sheet: 'Pack sizes (SKU)' }),
      ],
      at,
    );
    expect(ZIP_TYPE).toBe('application/zip');
    expect(file.subarray(0, 2).toString()).toBe('PK');
    const zip = await JSZip.loadAsync(file);
    expect(Object.keys(zip.files)).toEqual([
      '00-about.txt',
      '01-summary.csv',
      '02-sales-by-day.csv',
      '03-pack-sizes-sku.csv',
    ]);
    expect(await zip.file('00-about.txt')?.async('string')).toBe(
      'Sales report · Herbal Commerce\r\nPeriod: 1 Nov 2026\r\n',
    );
    expect(await zip.file('01-summary.csv')?.async('string')).toBe(
      `${BOM}Name\r\na\r\n`,
    );
    const bytes = await zip.file('01-summary.csv')?.async('uint8array');
    expect(Array.from(bytes?.subarray(0, 3) ?? [])).toEqual([0xef, 0xbb, 0xbf]);
    expect(zip.files['01-summary.csv']?.date.getTime()).toBe(at.getTime());
  });

  it('tells how the files read', () => {
    expect(CSV_READING.join(' ')).toContain(
      'A column marked (%) holds percentages',
    );
  });
});
