import {
  receiveReturnSchema,
  refuseReturnSchema,
  staffReturnListQuerySchema,
} from './staff-returns.schemas';

const messages = (result: {
  success: boolean;
  error?: { issues: { message: string }[] };
}) => result.error?.issues.map((issue) => issue.message) ?? [];

describe('staff returns schemas', () => {
  describe('the list query', () => {
    it('takes text from the query, the oldest first unless asked', () => {
      expect(
        staffReturnListQuerySchema.parse({ limit: '10', status: 'RECEIVED' }),
      ).toEqual({ limit: 10, status: 'RECEIVED', sort: 'oldest' });
      expect(staffReturnListQuerySchema.parse({})).toEqual({
        limit: 50,
        sort: 'oldest',
      });
    });

    it('refuses an unknown status, a limit over 100 and an after that is no ID', () => {
      expect(
        messages(staffReturnListQuerySchema.safeParse({ status: 'LOST' })),
      ).toEqual(['Use a return status, such as REQUESTED']);
      expect(
        staffReturnListQuerySchema.safeParse({ limit: '101' }).success,
      ).toBe(false);
      expect(staffReturnListQuerySchema.safeParse({ after: 'x' }).success).toBe(
        false,
      );
    });
  });

  describe('refusing', () => {
    it('needs why, trimmed, in at most 1,000 characters', () => {
      const why = 'Say why, in at most 1000 characters: the customer reads it';
      expect(
        refuseReturnSchema.parse({ reason: '  No damage shows. ' }),
      ).toEqual({ reason: 'No damage shows.' });
      expect(messages(refuseReturnSchema.safeParse({}))).toEqual([why]);
      expect(messages(refuseReturnSchema.safeParse({ reason: '   ' }))).toEqual(
        [why],
      );
      expect(
        refuseReturnSchema.safeParse({ reason: 'a'.repeat(1000) }).success,
      ).toBe(true);
      expect(
        messages(refuseReturnSchema.safeParse({ reason: 'a'.repeat(1001) })),
      ).toEqual([why]);
    });
  });

  describe('receiving', () => {
    const line = { sku: 'ASH-60', arrivedPacks: 2 };

    it('takes each line with nothing back on sale unless said, and an optional note', () => {
      expect(
        receiveReturnSchema.parse({
          lines: [
            line,
            {
              sku: ' TUL-100 ',
              arrivedPacks: 0,
              backOnSale: [{ batchNumber: ' TT3 ', packs: 1 }],
            },
          ],
          note: ' The tea was torn. ',
        }),
      ).toEqual({
        lines: [
          { ...line, backOnSale: [] },
          {
            sku: 'TUL-100',
            arrivedPacks: 0,
            backOnSale: [{ batchNumber: 'TT3', packs: 1 }],
          },
        ],
        note: 'The tea was torn.',
      });
    });

    it('refuses no lines, a line twice, a batch twice, and packs that are not whole or counted below 0', () => {
      expect(messages(receiveReturnSchema.safeParse({ lines: [] }))).toEqual([
        'Count what arrived of each line',
      ]);
      expect(
        messages(receiveReturnSchema.safeParse({ lines: [line, line] })),
      ).toEqual(['Name each line once']);
      expect(
        messages(
          receiveReturnSchema.safeParse({
            lines: [
              {
                ...line,
                backOnSale: [
                  { batchNumber: 'AS2', packs: 1 },
                  { batchNumber: 'AS2', packs: 1 },
                ],
              },
            ],
          }),
        ),
      ).toEqual(['Name each batch once']);
      expect(
        messages(
          receiveReturnSchema.safeParse({
            lines: [{ sku: 'ASH-60', arrivedPacks: -1 }],
          }),
        ),
      ).toEqual(['Count 0 or more packs']);
      expect(
        messages(
          receiveReturnSchema.safeParse({
            lines: [{ sku: 'ASH-60', arrivedPacks: 1.5 }],
          }),
        ),
      ).toEqual(['Count whole packs']);
      expect(
        messages(
          receiveReturnSchema.safeParse({
            lines: [
              { ...line, backOnSale: [{ batchNumber: 'AS2', packs: 0 }] },
            ],
          }),
        ),
      ).toEqual(['Put at least 1 pack back']);
    });

    it('refuses a note of spaces, or over 1,000 characters', () => {
      const note =
        'Write the note in at most 1000 characters: the customer reads it';
      expect(
        messages(receiveReturnSchema.safeParse({ lines: [line], note: '  ' })),
      ).toEqual([note]);
      expect(
        messages(
          receiveReturnSchema.safeParse({
            lines: [line],
            note: 'a'.repeat(1001),
          }),
        ),
      ).toEqual([note]);
    });
  });
});
