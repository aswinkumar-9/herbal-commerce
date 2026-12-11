import { live } from './live-account';

describe('live', () => {
  it('answers a live account as it is, and nothing as nothing', () => {
    const admin = { id: 'a-1', email: 'ada@example.com', fullName: 'Ada' };

    expect(live(admin)).toBe(admin);
    expect(live(null)).toBe(null);
  });

  it('throws for an erased account, whichever detail is read (ADR 0053)', () => {
    for (const erased of [
      { id: 'c-1', email: null },
      { id: 'c-1', fullName: null },
      { id: 'c-1', passwordHash: null },
    ]) {
      expect(() => live(erased)).toThrow(
        'An erased account was read as a live one',
      );
    }
  });
});
