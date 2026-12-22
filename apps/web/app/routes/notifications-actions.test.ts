// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomerSession } from '../session.server.ts';
import { answer, contextWith, outcome, post } from '../test/route-calls.ts';
import { action, loader, shouldRevalidate } from './notifications.tsx';

// The customer's notifications (part 18B, ADR 0055), against a stand-in
// for the API.
const SITE = 'http://localhost:3001';
const SIGNED_IN: CustomerSession = {
  accessToken: 'access.jwt.one',
  refreshToken: 'refresh-token-one-0123456789',
  accessEndsAt: Date.now() + 10 * 60_000,
  endsAt: Date.now() + 20 * 24 * 60 * 60_000,
};
const ORDER = {
  id: '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30',
  reference: '7KQ2M9XDPA',
};
const TICKET = {
  id: '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10',
  reference: 'S-7KQ2M9XD',
  subject: 'Where is my order?',
};

const notification = (
  id: string,
  kind: string,
  at: string,
  more: Record<string, unknown> = {},
) => ({
  id: `a3000000-0000-4000-8000-00000000000${id}`,
  kind,
  at,
  unread: false,
  order: ORDER,
  orderReturn: null,
  refund: null,
  ticket: null,
  ...more,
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
function api(path: string, given: () => Response) {
  fetchMock.mockImplementation(async (url) => {
    if (new URL(String(url)).pathname !== path) {
      throw new Error(`not expected: ${String(url)}`);
    }
    return given();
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
  {
    form,
    session = SIGNED_IN,
  }: { form?: Record<string, string>; session?: CustomerSession | null } = {},
) {
  const { context } = contextWith(session);
  const url = `${SITE}/notifications`;
  const request = form ? post(url, form) : new Request(url);
  return outcome(() => page({ request, context, params: {} } as never));
}

describe('the notifications page', () => {
  it('asks the API for the latest 20, and says what each one is about and where it leads', async () => {
    api('/v1/me/notifications', () =>
      answer(200, {
        notifications: [
          notification('1', 'TICKET_REPLIED', '2026-12-11T09:15:00.000Z', {
            unread: true,
            order: null,
            ticket: TICKET,
          }),
          notification('2', 'RETURN_ACCEPTED', '2026-12-10T09:15:00.000Z', {
            orderReturn: {
              id: 'b3000000-0000-4000-8000-000000000001',
              reference: '7KQ2M9XDPA-R1',
            },
          }),
          notification('3', 'REFUND_PROCESSED', '2026-12-09T09:15:00.000Z', {
            refund: { amountRupees: 1347 },
          }),
          notification('4', 'ORDER_SHIPPED', '2026-12-08T09:15:00.000Z'),
        ],
        unread: 1,
        seenAt: '2026-12-10T12:00:00.000Z',
      }),
    );

    const page = await run(loader);

    expect(calls()).toEqual([
      expect.objectContaining({
        method: 'GET',
        path: '/v1/me/notifications',
        query: '?limit=20',
      }),
    ]);
    expect(page.status).toBe(200);
    expect(page.data).toMatchObject({
      notifications: [
        {
          says: 'We replied to your request S-7KQ2M9XD',
          about: 'Where is my order?',
          to: `/support/${TICKET.id}`,
          unread: true,
          at: '2026-12-11T09:15:00.000Z',
          when: '11 Dec 2026, 2:45 pm',
        },
        {
          says: 'Your return 7KQ2M9XDPA-R1 is accepted',
          about: null,
          to: `/orders/${ORDER.id}#returns-heading`,
          unread: false,
        },
        {
          says: 'Your refund of ₹1,347 for order 7KQ2M9XDPA is complete',
          to: `/orders/${ORDER.id}#refunds-heading`,
        },
        {
          says: 'Your order 7KQ2M9XDPA is on its way',
          to: `/orders/${ORDER.id}`,
        },
      ],
    });
  });

  it('sends anyone signed out to sign in first, asking the API nothing', async () => {
    const page = await run(loader, { session: null });

    expect(page.status).toBe(302);
    expect(page.location).toMatch(/^\/sign-in\?/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says the shop is taking a short break when the API can’t answer', async () => {
    api('/v1/me/notifications', () => answer(503, {}));

    expect((await run(loader)).status).toBe(503);
  });
});

describe('marking them seen', () => {
  it('sends the newest time shown, and gives back how many are new after', async () => {
    api('/v1/me/notifications/seen', () => answer(200, { unread: 0 }));

    const marked = await run(action, {
      form: { upTo: '2026-12-11T09:15:00.000Z' },
    });

    expect(calls()).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: '/v1/me/notifications/seen',
        body: { upTo: '2026-12-11T09:15:00.000Z' },
      }),
    ]);
    expect(marked.data).toEqual({ unread: 0 });
  });

  it('asks the API nothing for anything but a time, and says nothing when it can’t answer', async () => {
    expect((await run(action, { form: { upTo: 'yesterday' } })).data).toEqual({
      unread: null,
    });
    expect((await run(action, { form: {} })).data).toEqual({ unread: null });
    expect(fetchMock).not.toHaveBeenCalled();

    api('/v1/me/notifications/seen', () => answer(503, {}));
    expect(
      (await run(action, { form: { upTo: '2026-12-11T09:15:00.000Z' } })).data,
    ).toEqual({ unread: null });
  });

  it('leaves the list as it was, so what was new stays marked, and reads it again for anything else', () => {
    const asked = (formAction: string | undefined) =>
      shouldRevalidate({
        formAction,
        defaultShouldRevalidate: true,
      } as never);

    expect(asked('/notifications')).toBe(false);
    expect(asked('/cart')).toBe(true);
    expect(asked(undefined)).toBe(true);
  });
});
