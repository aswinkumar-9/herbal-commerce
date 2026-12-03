import { describe, expect, it } from 'vitest';
import { ASKED } from '../test/return-fixtures';
import { returnSchema } from './returns-api';
import {
  REFUSAL_RULE,
  RETURN_FILTERS,
  arrivedKey,
  checkCount,
  onSaleKey,
  refusalReason,
  returnFilter,
  sellableBatches,
  toCheck,
} from './returns-display';
import type { CheckValues } from './returns-display';

const { lines } = returnSchema.parse(ASKED);
const [jars, shampoo] = lines;
const values = (changes: Partial<CheckValues> = {}): CheckValues => ({
  arrived: { 'ASH-CAP-60': '2', 'AML-SHA-100': '1' },
  onSale: {},
  note: '',
  ...changes,
});
const AS2 = onSaleKey('ASH-CAP-60', 'AS2');

describe('the check when a parcel arrives', () => {
  it('offers only the batches with 6 months or more left that hold the order’s packs', () => {
    expect(
      jars && sellableBatches(jars).map((batch) => batch.batchNumber),
    ).toEqual(['AS2']);
    expect(shampoo && sellableBatches(shampoo)).toEqual([]);
    expect(
      jars &&
        sellableBatches({
          ...jars,
          batches: jars.batches.map((batch) => ({ ...batch, packs: 0 })),
        }),
    ).toEqual([]);
  });

  it('needs how many of every line arrived, from 0 to what was asked', () => {
    expect(checkCount(lines, values())).toEqual({});
    expect(
      checkCount(lines, values({ arrived: { 'ASH-CAP-60': '0' } })),
    ).toEqual({
      [arrivedKey('AML-SHA-100')]: 'Type how many arrived, from 0 to 1',
    });
    for (const typed of ['', ' ', '3', '-1', '1.5', 'two']) {
      expect(
        checkCount(
          lines,
          values({ arrived: { 'ASH-CAP-60': typed, 'AML-SHA-100': '0' } }),
        ),
      ).toEqual({
        [arrivedKey('ASH-CAP-60')]: 'Type how many arrived, from 0 to 2',
      });
    }
  });

  it('puts back on sale no more than arrived, nor more than the batch holds', () => {
    expect(checkCount(lines, values({ onSale: { [AS2]: ' 2 ' } }))).toEqual({});
    expect(
      checkCount(
        lines,
        values({
          arrived: { 'ASH-CAP-60': '1', 'AML-SHA-100': '0' },
          onSale: { [AS2]: '2' },
        }),
      ),
    ).toEqual({
      [AS2]: 'Only 1 pack arrived: put no more than that back on sale',
    });
    // At most what was asked back, though the batch holds 3.
    expect(checkCount(lines, values({ onSale: { [AS2]: '3' } }))).toEqual({
      [AS2]: 'From 0 to 2, or leave it empty',
    });
    expect(checkCount(lines, values({ onSale: { [AS2]: 'x' } }))).toEqual({
      [AS2]: 'From 0 to 2, or leave it empty',
    });
  });

  it('keeps the note to 1000 characters', () => {
    expect(
      checkCount(lines, values({ note: ` ${'a'.repeat(1000)} ` })),
    ).toEqual({});
    expect(checkCount(lines, values({ note: 'a'.repeat(1001) }))).toEqual({
      note: 'Say it in at most 1000 characters',
    });
  });

  it('sends every line, only the batches with packs, and a note only when there is one', () => {
    expect(
      toCheck(
        lines,
        values({
          arrived: { 'ASH-CAP-60': ' 2', 'AML-SHA-100': '0' },
          onSale: { [AS2]: '1' },
          note: '  The shampoo was not in the parcel. ',
        }),
      ),
    ).toEqual({
      lines: [
        {
          sku: 'ASH-CAP-60',
          arrivedPacks: 2,
          backOnSale: [{ batchNumber: 'AS2', packs: 1 }],
        },
        { sku: 'AML-SHA-100', arrivedPacks: 0, backOnSale: [] },
      ],
      note: 'The shampoo was not in the parcel.',
    });
    expect(
      toCheck(lines, values({ onSale: { [AS2]: '0' }, note: ' ' })),
    ).toEqual({
      lines: [
        { sku: 'ASH-CAP-60', arrivedPacks: 2, backOnSale: [] },
        { sku: 'AML-SHA-100', arrivedPacks: 1, backOnSale: [] },
      ],
    });
  });
});

describe('refusing', () => {
  it('needs why, tidied, in at most 1000 characters', () => {
    expect(refusalReason('  The seal is intact. ')).toBe('The seal is intact.');
    expect(refusalReason('   ')).toBeUndefined();
    expect(refusalReason('a'.repeat(1000))).toHaveLength(1000);
    expect(refusalReason('a'.repeat(1001))).toBeUndefined();
    expect(REFUSAL_RULE).toBe(
      'Say why, in at most 1000 characters: the customer reads it',
    );
  });
});

describe('the list’s filters', () => {
  it('open on the returns to decide, and know each by its name', () => {
    expect(returnFilter(null).query).toEqual({
      status: 'REQUESTED',
      sort: 'oldest',
    });
    expect(returnFilter('nonsense')).toBe(RETURN_FILTERS[0]);
    for (const filter of RETURN_FILTERS) {
      expect(returnFilter(filter.name)).toBe(filter);
    }
  });
});
