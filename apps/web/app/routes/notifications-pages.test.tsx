import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '../test/render.tsx';
import { text } from '../text/en.ts';
import Notifications from './notifications.tsx';

// The notifications page (part 18B, ADR 0055), as drawn and read out.
const said = text.notifications;
const ORIGIN = 'https://shop.example.com';
const TICKET_ID = '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10';
const ORDER_ID = '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30';

const REPLY = {
  id: 'a3000000-0000-4000-8000-000000000001',
  at: '2026-12-11T09:15:00.000Z',
  when: '11 Dec 2026, 2:45 pm',
  unread: true,
  says: 'We replied to your request S-7KQ2M9XD',
  about: 'Where is my order?',
  to: `/support/${TICKET_ID}`,
};
const SHIPPED = {
  id: 'a3000000-0000-4000-8000-000000000002',
  at: '2026-12-08T09:15:00.000Z',
  when: '8 Dec 2026, 2:45 pm',
  unread: false,
  says: 'Your order 7KQ2M9XDPA is on its way',
  about: null,
  to: `/orders/${ORDER_ID}`,
};

function open(notifications: unknown[]) {
  const seen = vi.fn(async ({ request }: { request: Request }) => ({
    upTo: (await request.formData()).get('upTo'),
  }));
  renderPage({
    path: '/notifications',
    Component: Notifications as never,
    loader: () => ({ notifications, origin: ORIGIN }),
    action: seen,
  });
  return seen;
}

describe('the notifications page', () => {
  it('shows each one as a card that leads to what it is about, marking the new ones', async () => {
    open([REPLY, SHIPPED]);

    const reply = await screen.findByRole('link', { name: REPLY.says });
    expect(reply).toHaveAttribute('href', `/support/${TICKET_ID}`);
    const replyCard = within(reply.closest('article') as HTMLElement);
    expect(replyCard.getByText('Where is my order?')).toBeInTheDocument();
    expect(replyCard.getByText(said.new)).toBeInTheDocument();
    expect(replyCard.getByText('11 Dec 2026, 2:45 pm')).toHaveAttribute(
      'dateTime',
      REPLY.at,
    );

    const shipped = screen.getByRole('link', { name: SHIPPED.says });
    expect(shipped).toHaveAttribute('href', `/orders/${ORDER_ID}`);
    expect(
      within(shipped.closest('article') as HTMLElement).queryByText(said.new),
    ).toBeNull();
  });

  it('marks them seen once, up to the newest one shown', async () => {
    const seen = open([REPLY, SHIPPED]);

    await screen.findByRole('link', { name: REPLY.says });
    await waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
    await expect(seen.mock.results[0]?.value).resolves.toEqual({
      upTo: REPLY.at,
    });
    // What was new stays marked until the customer comes back.
    expect(screen.getByText(said.new)).toBeInTheDocument();
  });

  it('marks nothing when none are new', async () => {
    const seen = open([SHIPPED]);

    await screen.findByRole('link', { name: SHIPPED.says });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(seen).not.toHaveBeenCalled();
  });

  it('says there are none yet, and what will show', async () => {
    const seen = open([]);

    expect(await screen.findByText(said.empty)).toBeInTheDocument();
    expect(screen.getByText(said.emptyHint)).toBeInTheDocument();
    expect(screen.queryByText(said.intro)).toBeNull();
    expect(seen).not.toHaveBeenCalled();
  });
});
