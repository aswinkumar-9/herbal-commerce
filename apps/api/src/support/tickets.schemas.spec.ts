import {
  openTicketSchema,
  staffTicketListQuerySchema,
  ticketListQuerySchema,
  ticketMessageSchema,
} from './tickets.schemas';

const ORDER_ID = '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10';

function problems(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) {
  return (result.error?.issues ?? []).map(
    (issue) => `${issue.path.join('.')}: ${issue.message}`,
  );
}

describe('openTicketSchema', () => {
  it('takes a topic, an optional order, a subject and the first message, trimmed', () => {
    expect(
      openTicketSchema.parse({
        topic: 'ORDER',
        orderId: ORDER_ID,
        subject: '  Where is my order?  ',
        message: '  It was shipped a week ago.  ',
      }),
    ).toStrictEqual({
      topic: 'ORDER',
      orderId: ORDER_ID,
      subject: 'Where is my order?',
      message: 'It was shipped a week ago.',
    });
    expect(
      openTicketSchema.parse({
        topic: 'OTHER',
        subject: 'A question',
        message: 'Do you deliver to Leh?',
      }),
    ).toStrictEqual({
      topic: 'OTHER',
      subject: 'A question',
      message: 'Do you deliver to Leh?',
    });
  });

  it('says what to fix: the topic, the order, a blank or long subject, a blank or long message', () => {
    expect(
      problems(
        openTicketSchema.safeParse({
          topic: 'REFUND',
          orderId: '7KQ2M9XDPA',
          subject: '   ',
          message: 'x'.repeat(2001),
        }),
      ),
    ).toEqual([
      'topic: Choose a topic: ORDER, PAYMENT, PRODUCT, ACCOUNT or OTHER',
      'orderId: Choose one of your orders',
      'subject: Say what it is about, in at most 120 characters',
      'message: Write the message, in at most 2000 characters',
    ]);
    expect(
      problems(
        openTicketSchema.safeParse({
          topic: 'OTHER',
          subject: 'x'.repeat(121),
          message: ' ',
        }),
      ),
    ).toEqual([
      'subject: Say what it is about, in at most 120 characters',
      'message: Write the message, in at most 2000 characters',
    ]);
  });
});

describe('ticketMessageSchema', () => {
  it('takes 1 to 2000 characters, trimmed', () => {
    expect(ticketMessageSchema.parse({ message: ' Thank you ' })).toEqual({
      message: 'Thank you',
    });
    expect(
      ticketMessageSchema.safeParse({ message: 'x'.repeat(2000) }).success,
    ).toBe(true);
    expect(problems(ticketMessageSchema.safeParse({}))).toEqual([
      'message: Write the message, in at most 2000 characters',
    ]);
  });
});

describe('the list queries', () => {
  it('pages a customer 20 at a time, at most 50', () => {
    expect(ticketListQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(ticketListQuerySchema.safeParse({ limit: '51' }).success).toBe(
      false,
    );
  });

  it('filters staff lists by status, search and customer, dropping unknown values', () => {
    expect(
      staffTicketListQuerySchema.parse({
        status: 'OPEN',
        q: ' S-7KQ2M9XD ',
        customer: ORDER_ID,
        sort: 'old',
      }),
    ).toEqual({
      limit: 50,
      status: 'OPEN',
      q: 'S-7KQ2M9XD',
      customer: ORDER_ID,
    });
    expect(
      problems(
        staffTicketListQuerySchema.safeParse({ status: 'CLOSED', q: 'a' }),
      ),
    ).toEqual([
      'status: Use OPEN, ANSWERED or RESOLVED',
      'q: Search with 2 to 100 characters',
    ]);
  });
});
