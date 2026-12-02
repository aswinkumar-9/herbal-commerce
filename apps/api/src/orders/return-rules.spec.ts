import {
  EVERY_LINE_ONCE,
  moreOnSaleThanArrived,
  moreThanAsked,
  NOT_RETURNABLE,
  notSellable,
  notTakenFrom,
  RETURN_DAYS_OVER,
  RETURN_STEPS,
  returnRefund,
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

describe('returnRefund (part 16B)', () => {
  const lines = [
    { priceRupees: 449, arrivedPacks: 2 },
    { priceRupees: 199, arrivedPacks: 0 },
  ];

  it('gives back the price of each pack that arrived', () => {
    expect(
      returnRefund(lines, {
        chargeRupees: 49,
        everyPackArrived: false,
        alreadyBack: false,
      }),
    ).toEqual({ amountRupees: 898, deliveryRupees: 0 });
  });

  it('adds the delivery charge once every pack of the order has arrived, unless it went back already', () => {
    expect(
      returnRefund(lines, {
        chargeRupees: 49,
        everyPackArrived: true,
        alreadyBack: false,
      }),
    ).toEqual({ amountRupees: 947, deliveryRupees: 49 });
    expect(
      returnRefund(lines, {
        chargeRupees: 49,
        everyPackArrived: true,
        alreadyBack: true,
      }),
    ).toEqual({ amountRupees: 898, deliveryRupees: 0 });
    expect(
      returnRefund(lines, {
        chargeRupees: 0,
        everyPackArrived: true,
        alreadyBack: false,
      }),
    ).toEqual({ amountRupees: 898, deliveryRupees: 0 });
  });

  it('gives back nothing when nothing arrived', () => {
    expect(
      returnRefund([{ priceRupees: 449, arrivedPacks: 0 }], {
        chargeRupees: 49,
        everyPackArrived: false,
        alreadyBack: false,
      }),
    ).toEqual({ amountRupees: 0, deliveryRupees: 0 });
  });
});

describe("the words of staff's steps (part 16B)", () => {
  it('name the packs, the SKUs and the batches', () => {
    expect(moreThanAsked('ASH-60', 1)).toBe(
      'Only 1 pack of ASH-60 was asked back.',
    );
    expect(moreThanAsked('ASH-60', 2)).toBe(
      'Only 2 packs of ASH-60 were asked back.',
    );
    expect(EVERY_LINE_ONCE(['ASH-60', 'TUL-100'])).toBe(
      'Count what arrived of every line of the return, once each: ASH-60, TUL-100.',
    );
    expect(notTakenFrom('ASH-60', 'AS2')).toBe(
      'This order took no ASH-60 from batch AS2, or not that many.',
    );
    expect(notSellable('AS0')).toBe(
      'Batch AS0 has less than 6 months left: write its packs off instead.',
    );
    expect(moreOnSaleThanArrived('TUL-100')).toBe(
      'More packs of TUL-100 are put back on sale than arrived.',
    );
  });

  it('take each step from the status before it', () => {
    expect(
      Object.fromEntries(
        Object.entries(RETURN_STEPS).map(([to, step]) => [to, step.from]),
      ),
    ).toEqual({
      ACCEPTED: 'REQUESTED',
      REFUSED: 'REQUESTED',
      PICKUP_BOOKED: 'ACCEPTED',
      RECEIVED: 'PICKUP_BOOKED',
      REFUNDED: 'RECEIVED',
    });
  });
});
