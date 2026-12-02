import {
  NOT_RETURNABLE,
  RETURN_DAYS_OVER,
  returnReference,
  returnUntil,
  tooManyPacks,
  whyNotReturnable,
} from './return-rules';

// Delivered on 10 November 2026 at 14:15 in India.
const DELIVERED = new Date('2026-11-10T08:45:00.000Z');
const SEVEN_DAYS_LATER = new Date('2026-11-17T08:45:00.000Z');

describe('return rules', () => {
  it('lets packs be asked back for 7 days after delivery, to the moment', () => {
    expect(returnUntil(DELIVERED)).toEqual(SEVEN_DAYS_LATER);
    expect(returnUntil(null)).toBeNull();
  });

  it('takes a return of a delivered order until its 7 days are over', () => {
    const delivered = { status: 'DELIVERED' as const, deliveredAt: DELIVERED };

    expect(whyNotReturnable(delivered, DELIVERED)).toBeNull();
    expect(
      whyNotReturnable(delivered, new Date(SEVEN_DAYS_LATER.getTime() - 1)),
    ).toBeNull();
    expect(whyNotReturnable(delivered, SEVEN_DAYS_LATER)).toBe(
      RETURN_DAYS_OVER,
    );
    expect(RETURN_DAYS_OVER).toBe(
      'The 7 days to return packs of this order are over.',
    );
  });

  it('refuses a return of an order not delivered, whatever its dates say', () => {
    for (const status of [
      'PENDING_PAYMENT',
      'PAID',
      'PACKED',
      'SHIPPED',
      'CANCELLED',
      'EXPIRED',
    ] as const) {
      expect(
        whyNotReturnable({ status, deliveredAt: DELIVERED }, DELIVERED),
      ).toBe(NOT_RETURNABLE);
    }
    expect(
      whyNotReturnable({ status: 'DELIVERED', deliveredAt: null }, DELIVERED),
    ).toBe(NOT_RETURNABLE);
  });

  it('names a return after its order and its number', () => {
    expect(returnReference('7KQ2M9XDPA', 1)).toBe('7KQ2M9XDPA-R1');
    expect(returnReference('7KQ2M9XDPA', 10)).toBe('7KQ2M9XDPA-R10');
  });

  it('says how many packs of a line can still be returned', () => {
    expect(tooManyPacks('Tulsi Green Tea', 2)).toBe(
      'Only 2 packs of Tulsi Green Tea can still be returned.',
    );
    expect(tooManyPacks('Tulsi Green Tea', 1)).toBe(
      'Only 1 pack of Tulsi Green Tea can still be returned.',
    );
    expect(tooManyPacks('Tulsi Green Tea', 0)).toBe(
      'Every pack of Tulsi Green Tea has been asked back already.',
    );
  });
});
