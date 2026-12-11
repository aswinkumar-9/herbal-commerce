import {
  TICKET_REFERENCE,
  answeredBefore,
  newTicketReference,
  replyUntil,
} from './ticket-rules';

describe('ticket rules', () => {
  it('makes references such as S-7KQ2M9XD from the letters and digits of order references', () => {
    const bytes = Buffer.from([0, 1, 31, 32, 63, 255, 8, 23]);

    expect(newTicketReference(() => bytes)).toBe('S-AB9A99JZ');
    expect(TICKET_REFERENCE.test(newTicketReference())).toBe(true);
  });

  it('knows a reference as it is made, and never an order reference', () => {
    expect(TICKET_REFERENCE.test('S-7KQ2M9XD')).toBe(true);
    expect(TICKET_REFERENCE.test('7KQ2M9XDPA')).toBe(false);
    expect(TICKET_REFERENCE.test('S-7KQ2M9XO')).toBe(false);
    expect(TICKET_REFERENCE.test('S-7KQ2M9X')).toBe(false);
  });

  it('lets the customer reply for 14 days after a request is resolved', () => {
    const resolvedAt = new Date('2026-12-01T10:00:00.000Z');

    expect(replyUntil(resolvedAt)).toEqual(
      new Date('2026-12-15T10:00:00.000Z'),
    );
    expect(replyUntil(null)).toBe(null);
  });

  it('resolves a request answered 7 days ago and not replied to since', () => {
    expect(answeredBefore(new Date('2026-12-11T10:00:00.000Z'))).toEqual(
      new Date('2026-12-04T10:00:00.000Z'),
    );
  });
});
