import { askReturnSchema } from './returns.schemas';

const PHOTO_1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const PHOTO_2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';
const PHOTO_3 = 'f3f3f3f3-f3f3-4f3f-8f3f-f3f3f3f3f3f3';
const PHOTO_4 = 'f4f4f4f4-f4f4-4f4f-8f4f-f4f4f4f4f4f4';

const valid = {
  reason: 'DAMAGED',
  note: 'The jar arrived cracked.',
  lines: [{ sku: 'ASH-CAP-60', packs: 1 }],
  photoIds: [PHOTO_1],
};

// The messages zod gives, by field.
function problems(input: unknown): Record<string, string> {
  const result = askReturnSchema.safeParse(input);
  if (result.success) {
    return {};
  }
  return Object.fromEntries(
    result.error.issues.map((issue) => [issue.path.join('.'), issue.message]),
  );
}

describe('askReturnSchema', () => {
  it('takes the packs, why, the note and 1 to 3 photos, dropping anything else', () => {
    expect(
      askReturnSchema.parse({
        ...valid,
        note: '  The jar arrived cracked.  ',
        lines: [
          { sku: ' ASH-CAP-60 ', packs: 2 },
          { sku: 'TULSI-TEA-100', packs: 1 },
        ],
        photoIds: [PHOTO_1, PHOTO_2, PHOTO_3],
        status: 'REFUNDED',
        orderId: 'someone-else',
      }),
    ).toEqual({
      reason: 'DAMAGED',
      note: 'The jar arrived cracked.',
      lines: [
        { sku: 'ASH-CAP-60', packs: 2 },
        { sku: 'TULSI-TEA-100', packs: 1 },
      ],
      photoIds: [PHOTO_1, PHOTO_2, PHOTO_3],
    });
  });

  it('takes the three reasons only', () => {
    for (const reason of ['DAMAGED', 'WRONG_ITEM', 'EXPIRED']) {
      expect(problems({ ...valid, reason })).toEqual({});
    }
    for (const reason of ['CHANGED_MIND', 'damaged', '', undefined]) {
      expect(problems({ ...valid, reason })).toEqual({
        reason: 'Choose why: DAMAGED, WRONG_ITEM or EXPIRED',
      });
    }
  });

  it('wants a note of 1 to 1,000 characters', () => {
    const message = 'Say what is wrong, in at most 1000 characters';
    expect(problems({ ...valid, note: 'a'.repeat(1000) })).toEqual({});
    for (const note of ['', '    ', 'a'.repeat(1001), undefined, 7]) {
      expect(problems({ ...valid, note })).toEqual({ note: message });
    }
  });

  it('wants at least one line, each once, of whole packs', () => {
    expect(problems({ ...valid, lines: [] })).toEqual({
      lines: 'Choose at least 1 pack to return',
    });
    expect(problems({ ...valid, lines: undefined })).toEqual({
      lines: 'Choose the packs to return',
    });
    expect(
      problems({
        ...valid,
        lines: [
          { sku: 'ASH-CAP-60', packs: 1 },
          { sku: ' ASH-CAP-60', packs: 1 },
        ],
      }),
    ).toEqual({ lines: 'Name each line once' });
    expect(
      problems({ ...valid, lines: [{ sku: 'ASH-CAP-60', packs: 0 }] }),
    ).toEqual({
      'lines.0.packs': 'Return at least 1 pack',
    });
    expect(
      problems({ ...valid, lines: [{ sku: 'ASH-CAP-60', packs: 1.5 }] }),
    ).toEqual({
      'lines.0.packs': 'Return whole packs',
    });
    expect(problems({ ...valid, lines: [{ sku: ' ', packs: 1 }] })).toEqual({
      'lines.0.sku': 'Name the line by its SKU',
    });
  });

  it('wants 1 to 3 photos, each once, by the IDs their uploads answered', () => {
    const message = 'Add 1 to 3 photos of what is wrong';
    expect(problems({ ...valid, photoIds: [] })).toEqual({ photoIds: message });
    expect(problems({ ...valid, photoIds: undefined })).toEqual({
      photoIds: message,
    });
    expect(
      problems({ ...valid, photoIds: [PHOTO_1, PHOTO_2, PHOTO_3, PHOTO_4] }),
    ).toEqual({ photoIds: message });
    expect(problems({ ...valid, photoIds: [PHOTO_1, PHOTO_1] })).toEqual({
      photoIds: 'Send each photo once',
    });
    expect(problems({ ...valid, photoIds: ['photo-1'] })).toEqual({
      'photoIds.0': 'Send the IDs the photo uploads answered',
    });
  });
});
