// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomerSession } from '../session.server.ts';
import { answer, contextWith, outcome, post } from '../test/route-calls.ts';
import { text } from '../text/en.ts';
import { loader as listLoader } from './support.tsx';
import { action as askAction, loader as askLoader } from './support-new.tsx';
import {
  action as replyAction,
  loader as ticketLoader,
} from './support-ticket.tsx';

// The customer's help requests (part 18A, ADR 0054), against a stand-in
// for the API.
const SITE = 'http://localhost:3001';
const SIGNED_IN: CustomerSession = {
  accessToken: 'access.jwt.one',
  refreshToken: 'refresh-token-one-0123456789',
  accessEndsAt: Date.now() + 10 * 60_000,
  endsAt: Date.now() + 20 * 24 * 60 * 60_000,
};
const TICKET_ID = '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10';
const ORDER_ID = '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30';
const OLD_ORDER_ID = '9b2d4c6e-8f1a-4b3c-9d5e-7f6a8b9c0d1e';
const MESSAGE_ID = 'a3000000-0000-4000-8000-000000000001';
const said = text.support;
const DAY = 86_400_000;

const ticket = (more: Record<string, unknown> = {}) => ({
  id: TICKET_ID,
  reference: 'S-7KQ2M9XD',
  topic: 'ORDER',
  subject: 'Where is my order?',
  status: 'OPEN',
  order: { id: ORDER_ID, reference: '7KQ2M9XDPA' },
  createdAt: '2026-12-01T09:15:00.000Z',
  lastMessageAt: '2026-12-01T09:15:00.000Z',
  resolvedAt: null,
  replyUntil: null,
  messages: [
    {
      id: MESSAGE_ID,
      fromStaff: false,
      body: 'It was shipped a week ago.',
      createdAt: '2026-12-01T09:15:00.000Z',
    },
  ],
  ...more,
});
const listedOrder = (id: string) => ({
  id,
  reference: '7KQ2M9XDPA',
  status: 'DELIVERED',
  totalRupees: 1347,
  holdExpiresAt: '2026-11-07T14:57:38.771Z',
  createdAt: '2026-11-07T20:42:38.771Z',
  firstProductName: 'Ashwagandha Capsules',
  moreProducts: 0,
});

// An order as its own page reads it.
const fullOrder = (id: string) => ({
  id,
  reference: '7KQ2M9XDPB',
  status: 'DELIVERED',
  holdExpiresAt: '2026-09-02T09:15:00.000Z',
  createdAt: '2026-09-02T09:00:00.000Z',
  packedAt: null,
  shippedAt: null,
  courierName: null,
  trackingNumber: null,
  deliveredAt: null,
  itemsTotalRupees: 449,
  itemsGstRupees: 21,
  deliveryChargeRupees: 49,
  totalRupees: 498,
  items: [
    {
      sku: 'ASH-CAP-60',
      productName: 'Ashwagandha Capsules',
      quantity: 60,
      unit: 'CAPSULES',
      packs: 1,
      mrpRupees: 500,
      priceRupees: 449,
      gstRate: 5,
      lineTotalRupees: 449,
      gstRupees: 21,
    },
  ],
  delivery: {
    fullName: 'Asha Verma',
    phone: '9845012345',
    line1: '12 MG Road',
    line2: null,
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560001',
  },
  payment: { paidAt: '2026-09-02T09:05:00.000Z', refunds: [] },
  returnUntil: null,
  returns: [],
});

const fetchMock = vi.fn<typeof fetch>();
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => {
    const where = new URL(String(url));
    return {
      method: init?.method ?? 'GET',
      path: where.pathname,
      query: where.search,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
  });
// The stand-in API: each path's answer.
function api(answers: Record<string, () => Response>) {
  fetchMock.mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    const give = answers[path];
    if (!give) {
      throw new Error(`not expected: ${String(url)}`);
    }
    return give();
  });
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function run(
  page: (args: never) => unknown,
  url: string,
  {
    form,
    params = {},
    session = SIGNED_IN,
  }: {
    form?: Record<string, string>;
    params?: Record<string, string>;
    session?: CustomerSession | null;
  } = {},
) {
  const { context } = contextWith(session);
  const request = form
    ? post(`${SITE}${url}`, form)
    : new Request(`${SITE}${url}`);
  return outcome(() => page({ request, context, params } as never));
}

describe('the list of help requests', () => {
  it('asks the API for 20 of the customer’s requests, and shows each', async () => {
    const { messages: _, ...summary } = ticket();
    api({
      '/v1/me/tickets': () =>
        answer(200, { tickets: [summary], nextAfter: TICKET_ID }),
    });

    const page = await run(listLoader, '/support');

    expect(calls()).toEqual([
      expect.objectContaining({
        method: 'GET',
        path: '/v1/me/tickets',
        query: '?limit=20',
      }),
    ]);
    expect(page.status).toBe(200);
    expect(page.data).toMatchObject({
      tickets: [
        {
          id: TICKET_ID,
          reference: 'S-7KQ2M9XD',
          subject: 'Where is my order?',
          status: 'OPEN',
          order: '7KQ2M9XDPA',
          lastMessageOn: '1 Dec 2026',
        },
      ],
      nextAfter: TICKET_ID,
      after: null,
    });
  });

  it('continues after a request’s ID, and starts again for anything else', async () => {
    api({
      '/v1/me/tickets': () => answer(200, { tickets: [], nextAfter: null }),
    });

    await run(listLoader, `/support?after=${TICKET_ID}`);
    await run(listLoader, '/support?after=../orders');

    expect(calls().map((call) => call.query)).toEqual([
      `?limit=20&after=${TICKET_ID}`,
      '?limit=20',
    ]);
  });

  it('sends anyone signed out to sign in first, asking the API nothing', async () => {
    const page = await run(listLoader, '/support', { session: null });

    expect(page.status).toBe(302);
    expect(page.location).toMatch(/^\/sign-in\?/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('asking for help', () => {
  it('offers the customer’s orders, the one from its page chosen, read on its own when older', async () => {
    api({
      '/v1/me/orders': () =>
        answer(200, { orders: [listedOrder(ORDER_ID)], nextBefore: null }),
      [`/v1/me/orders/${OLD_ORDER_ID}`]: () =>
        answer(200, fullOrder(OLD_ORDER_ID)),
      [`/v1/me/orders/${TICKET_ID}`]: () =>
        answer(404, { message: 'Order not found' }),
    });

    const page = await run(askLoader, `/support/new?order=${ORDER_ID}`);
    expect(page.data).toMatchObject({
      orders: [{ id: ORDER_ID, label: 'Order 7KQ2M9XDPA, 8 Nov 2026' }],
      chosen: ORDER_ID,
    });

    const older = await run(askLoader, `/support/new?order=${OLD_ORDER_ID}`);
    expect(older.data).toMatchObject({
      orders: [
        { id: OLD_ORDER_ID, label: 'Order 7KQ2M9XDPB, 2 Sept 2026' },
        { id: ORDER_ID },
      ],
      chosen: OLD_ORDER_ID,
    });

    // An order the API does not show, or no order at all, is not chosen.
    const unknown = await run(askLoader, `/support/new?order=${TICKET_ID}`);
    expect(unknown.data).toMatchObject({ chosen: '' });
    fetchMock.mockClear();
    const ignored = await run(askLoader, '/support/new?order=nonsense');
    expect(ignored.data).toMatchObject({ chosen: '' });
    expect(calls().map((call) => call.path)).toEqual(['/v1/me/orders']);
  });

  it('sends the request, its message as typed, and opens its page', async () => {
    api({ '/v1/me/tickets': () => answer(201, ticket()) });

    const sent = await run(askAction, '/support/new', {
      form: {
        topic: 'ORDER',
        order: ORDER_ID,
        subject: '  Where is my order?  ',
        message: 'It was shipped\r\na week ago.  ',
      },
    });

    expect(sent.status).toBe(302);
    expect(sent.location).toBe(`/support/${TICKET_ID}?done=opened`);
    expect(calls()).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: '/v1/me/tickets',
        body: {
          topic: 'ORDER',
          orderId: ORDER_ID,
          subject: 'Where is my order?',
          message: 'It was shipped\na week ago.',
        },
      }),
    ]);
  });

  it('sends one about no order without an order', async () => {
    api({ '/v1/me/tickets': () => answer(201, ticket({ order: null })) });

    await run(askAction, '/support/new', {
      form: { topic: 'OTHER', order: '', subject: 'Leh', message: 'Hello' },
    });

    expect(calls()[0]?.body).toEqual({
      topic: 'OTHER',
      subject: 'Leh',
      message: 'Hello',
    });
  });

  it('says what to fix before asking the API, keeping what was typed', async () => {
    const refused = await run(askAction, '/support/new', {
      form: {
        topic: 'COMPLAINT',
        order: 'not-an-order',
        subject: 'x'.repeat(121),
        message: '   ',
      },
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(refused.status).toBe(400);
    expect(refused.data).toEqual({
      typed: {
        topic: 'COMPLAINT',
        order: 'not-an-order',
        subject: 'x'.repeat(121),
        message: '   ',
      },
      problems: {
        topic: said.new.problems.topic,
        order: said.new.problems.order,
        subject: said.new.problems.subjectLong,
        message: said.new.problems.message,
      },
    });
  });

  it.each([
    [
      'an order not the customer’s',
      answer(400, {
        message: 'Validation failed',
        errors: [{ field: 'orderId', message: 'Choose one of your orders' }],
      }),
      400,
      { order: said.new.problems.order },
    ],
    [
      'a sixth open request',
      answer(409, {
        message: 'You have 5 open requests. Wait for one to be resolved first.',
        code: 'TOO_MANY_OPEN_TICKETS',
      }),
      409,
      { form: said.new.problems.tooMany },
    ],
    [
      'too many at once',
      answer(429, { code: 'RATE_LIMITED' }, { 'retry-after': '600' }),
      429,
      { form: text.forms.tooMany(text.forms.minutes(10)) },
    ],
    [
      'the API resting',
      answer(503, {}),
      503,
      { form: said.new.problems.resting },
    ],
  ])('explains %s', async (_, given, status, problems) => {
    api({ '/v1/me/tickets': () => given });

    const refused = await run(askAction, '/support/new', {
      form: { topic: 'ORDER', order: ORDER_ID, subject: 'Hi', message: 'Hi' },
    });

    expect(refused.status).toBe(status);
    expect(refused.data).toMatchObject({ problems });
  });
});

describe('a help request’s own page', () => {
  it('shows the request, and answers 404 for an address no request has, asking the API nothing', async () => {
    api({ [`/v1/me/tickets/${TICKET_ID}`]: () => answer(200, ticket()) });

    const page = await run(ticketLoader, `/support/${TICKET_ID}?done=opened`, {
      params: { id: TICKET_ID },
    });
    expect(page.data).toMatchObject({
      reference: 'S-7KQ2M9XD',
      topic: said.topics.ORDER.label,
      standing: said.request.standing.OPEN,
      messages: [{ id: MESSAGE_ID, fromStaff: false }],
      reply: null,
      done: 'opened',
    });

    fetchMock.mockClear();
    const nowhere = await run(ticketLoader, '/support/new-ish', {
      params: { id: 'new-ish' },
    });
    expect(nowhere.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 404 for another customer’s request', async () => {
    api({
      [`/v1/me/tickets/${TICKET_ID}`]: () =>
        answer(404, { message: 'Support request not found' }),
    });

    const page = await run(ticketLoader, `/support/${TICKET_ID}`, {
      params: { id: TICKET_ID },
    });

    expect(page.status).toBe(404);
  });

  it('offers a reply to a resolved one until its time is up, then a new request', async () => {
    const resolved = (until: number) =>
      ticket({
        status: 'RESOLVED',
        resolvedAt: new Date(until - 14 * DAY).toISOString(),
        replyUntil: new Date(until).toISOString(),
      });
    let given = resolved(Date.now() + DAY);
    api({ [`/v1/me/tickets/${TICKET_ID}`]: () => answer(200, given) });

    const open = await run(ticketLoader, `/support/${TICKET_ID}`, {
      params: { id: TICKET_ID },
    });
    expect(open.data).toMatchObject({ reply: null });
    expect((open.data as { standing: string }).standing).toMatch(
      /^Resolved\. If you need more help, reply by /,
    );

    given = resolved(Date.now() - 1000);
    const closed = await run(ticketLoader, `/support/${TICKET_ID}`, {
      params: { id: TICKET_ID },
    });
    expect(closed.data).toMatchObject({
      reply: 'closed',
      standing: said.request.standing.CLOSED,
    });
  });

  it('offers no reply once a request has 50 messages', async () => {
    const messages = Array.from({ length: 50 }, (_, index) => ({
      id: `a3000000-0000-4000-8000-0000000000${String(index).padStart(2, '0')}`,
      fromStaff: index % 2 === 1,
      body: 'Hello',
      createdAt: '2026-12-01T09:15:00.000Z',
    }));
    api({
      [`/v1/me/tickets/${TICKET_ID}`]: () => answer(200, ticket({ messages })),
    });

    const page = await run(ticketLoader, `/support/${TICKET_ID}`, {
      params: { id: TICKET_ID },
    });

    expect(page.data).toMatchObject({ reply: 'full' });
  });

  it('sends a reply as typed, and shows the request again', async () => {
    api({
      [`/v1/me/tickets/${TICKET_ID}/messages`]: () => answer(201, ticket()),
    });

    const sent = await run(replyAction, `/support/${TICKET_ID}`, {
      form: { message: ' Still not here.\r\nPlease check. ' },
      params: { id: TICKET_ID },
    });

    expect(sent.location).toBe(`/support/${TICKET_ID}?done=sent`);
    expect(calls()).toEqual([
      expect.objectContaining({
        method: 'POST',
        body: { message: 'Still not here.\nPlease check.' },
      }),
    ]);
  });

  it('says what to fix before asking the API', async () => {
    const empty = await run(replyAction, `/support/${TICKET_ID}`, {
      form: { message: ' \r\n ' },
      params: { id: TICKET_ID },
    });
    const long = await run(replyAction, `/support/${TICKET_ID}`, {
      form: { message: 'x'.repeat(2001) },
      params: { id: TICKET_ID },
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(empty).toMatchObject({
      status: 400,
      data: { problems: { message: said.request.problems.message } },
    });
    expect(long).toMatchObject({
      status: 400,
      data: { problems: { message: said.request.problems.messageLong } },
    });
  });

  it.each([
    ['TICKET_CLOSED', said.request.problems.closed],
    ['TOO_MANY_MESSAGES', said.request.problems.tooMany],
  ])('explains a reply refused as %s', async (code, form) => {
    api({
      [`/v1/me/tickets/${TICKET_ID}/messages`]: () =>
        answer(409, { message: 'Refused', code }),
    });

    const refused = await run(replyAction, `/support/${TICKET_ID}`, {
      form: { message: 'Hello?' },
      params: { id: TICKET_ID },
    });

    expect(refused).toMatchObject({
      status: 409,
      data: { typed: 'Hello?', problems: { form } },
    });
  });

  it('answers 404 for a reply to a request that is not the customer’s', async () => {
    api({
      [`/v1/me/tickets/${TICKET_ID}/messages`]: () =>
        answer(404, { message: 'Support request not found' }),
    });

    const refused = await run(replyAction, `/support/${TICKET_ID}`, {
      form: { message: 'Hello?' },
      params: { id: TICKET_ID },
    });

    expect(refused.status).toBe(404);
  });
});
