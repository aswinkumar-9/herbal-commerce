import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { data } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderPage } from '../test/render.tsx';
import { text } from '../text/en.ts';
import SupportList from './support.tsx';
import SupportNew from './support-new.tsx';
import SupportTicket from './support-ticket.tsx';

// The help request pages (part 18A, ADR 0054), as drawn and read out.
const TICKET_ID = '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10';
const ORDER_ID = '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30';
const said = text.support;
const ORIGIN = 'https://shop.example.com';

function openList(tickets: unknown[], after: string | null = null) {
  return renderPage({
    path: '/support',
    url: after ? `/support?after=${after}` : '/support',
    Component: SupportList as never,
    loader: () => ({ tickets, nextAfter: null, after, origin: ORIGIN }),
  });
}

describe('the list of help requests', () => {
  it('shows each request as a card that opens it, saying where it stands', async () => {
    openList([
      {
        id: TICKET_ID,
        reference: 'S-7KQ2M9XD',
        subject: 'Where is my order?',
        status: 'ANSWERED',
        lastMessageAt: '2026-12-01T09:15:00.000Z',
        lastMessageOn: '1 Dec 2026',
        order: '7KQ2M9XDPA',
      },
    ]);

    const link = await screen.findByRole('link', {
      name: 'Where is my order?, request S-7KQ2M9XD',
    });
    expect(link).toHaveAttribute('href', `/support/${TICKET_ID}`);
    const card = within(link.closest('article') as HTMLElement);
    expect(card.getByText(said.status.ANSWERED)).toBeInTheDocument();
    expect(card.getByText('Order 7KQ2M9XDPA')).toBeInTheDocument();
    expect(card.getByText('Last message on 1 Dec 2026')).toHaveAttribute(
      'dateTime',
      '2026-12-01T09:15:00.000Z',
    );
    expect(screen.getByRole('link', { name: said.ask })).toHaveAttribute(
      'href',
      '/support/new',
    );
  });

  it('says there are none yet, with the way to ask', async () => {
    openList([]);

    expect(await screen.findByText(said.empty)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: said.ask })).toHaveAttribute(
      'href',
      '/support/new',
    );
  });
});

function openForm({
  chosen = '',
  action,
}: {
  chosen?: string;
  action?: () => unknown;
} = {}) {
  return renderPage({
    path: '/support/new',
    url: chosen ? `/support/new?order=${chosen}` : '/support/new',
    Component: SupportNew as never,
    loader: () => ({
      orders: [{ id: ORDER_ID, label: 'Order 7KQ2M9XDPA, 8 Nov 2026' }],
      chosen,
      origin: ORIGIN,
    }),
    ...(action ? { action } : {}),
  });
}

describe('asking for help', () => {
  it('asks what it is about, which order, a subject and the message', async () => {
    openForm();

    const topics = await screen.findByRole('group', { name: said.new.topic });
    const radios = within(topics).getAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('value'))).toEqual([
      'ORDER',
      'PAYMENT',
      'PRODUCT',
      'ACCOUNT',
      'OTHER',
    ]);
    expect(
      within(topics).getByRole('radio', { name: said.topics.PRODUCT.label }),
    ).toHaveAccessibleDescription(said.topics.PRODUCT.hint);
    expect(radios.some((radio) => (radio as HTMLInputElement).checked)).toBe(
      false,
    );
    expect(screen.getByRole('combobox', { name: said.new.order })).toHaveValue(
      '',
    );
    expect(
      screen.getByRole('textbox', { name: said.new.subject }),
    ).toHaveAttribute('maxLength', '120');
    expect(
      screen.getByRole('textbox', { name: said.new.message }),
    ).toHaveAttribute('maxLength', '2000');
    expect(
      screen.getByRole('button', { name: said.new.submit }),
    ).toBeInTheDocument();
  });

  it('from an order’s page, is about that order', async () => {
    openForm({ chosen: ORDER_ID });

    expect(
      await screen.findByRole('radio', { name: said.topics.ORDER.label }),
    ).toBeChecked();
    expect(screen.getByRole('combobox', { name: said.new.order })).toHaveValue(
      ORDER_ID,
    );
  });

  it('refused, says why, keeps what was typed, and the keyboard goes to the first field to fix', async () => {
    const user = userEvent.setup();
    openForm({
      action: () =>
        data(
          {
            typed: {
              topic: 'OTHER',
              order: '',
              subject: 'Delivery to Leh',
              message: '',
            },
            problems: { message: said.new.problems.message },
          },
          { status: 400 },
        ),
    });

    await user.click(
      await screen.findByRole('radio', { name: said.topics.OTHER.label }),
    );
    await user.click(screen.getByRole('button', { name: said.new.submit }));

    const message = await screen.findByRole('textbox', {
      name: said.new.message,
    });
    await waitFor(() => expect(message).toHaveFocus());
    expect(message).toHaveAccessibleDescription(
      `${said.new.messageHint} ${said.new.problems.message}`,
    );
    expect(screen.getByRole('textbox', { name: said.new.subject })).toHaveValue(
      'Delivery to Leh',
    );
    expect(
      screen.getByRole('radio', { name: said.topics.OTHER.label }),
    ).toBeChecked();
  });

  it('refused as a whole, says so first', async () => {
    const user = userEvent.setup();
    openForm({
      action: () =>
        data(
          {
            typed: { topic: 'OTHER', order: '', subject: 'Hi', message: 'Hi' },
            problems: { form: said.new.problems.tooMany },
          },
          { status: 409 },
        ),
    });

    await user.click(
      await screen.findByRole('button', { name: said.new.submit }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(said.new.problems.tooMany);
    await waitFor(() => expect(alert).toHaveFocus());
  });
});

const message = (fromStaff: boolean, body: string, minute: number) => ({
  id: `a3000000-0000-4000-8000-0000000000${String(minute).padStart(2, '0')}`,
  fromStaff,
  body,
  at: `2026-12-01T09:${String(minute).padStart(2, '0')}:00.000Z`,
  when: `1 Dec 2026, 2:${45 + minute} pm`,
});

function openTicket(
  more: Record<string, unknown> = {},
  action?: () => unknown,
  url = `/support/${TICKET_ID}`,
) {
  return renderPage({
    path: '/support/:id',
    url,
    Component: SupportTicket as never,
    loader: () => ({
      id: TICKET_ID,
      reference: 'S-7KQ2M9XD',
      subject: 'Where is my order?',
      topic: said.topics.ORDER.label,
      status: 'ANSWERED',
      order: { id: ORDER_ID, reference: '7KQ2M9XDPA' },
      standing: said.request.standing.ANSWERED,
      messages: [
        message(false, 'It was shipped\na week ago.', 0),
        message(true, 'It reaches you tomorrow.', 5),
      ],
      reply: null,
      done: null,
      origin: ORIGIN,
      ...more,
    }),
    ...(action ? { action } : {}),
  });
}

describe('a help request’s own page', () => {
  it('shows what was asked, the messages either way and the reply box, naming no staff', async () => {
    openTicket();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Where is my order?',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Request S-7KQ2M9XD')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Order 7KQ2M9XDPA' }),
    ).toHaveAttribute('href', `/orders/${ORDER_ID}`);
    expect(
      screen.getByText(said.request.standing.ANSWERED),
    ).toBeInTheDocument();

    const thread = within(
      screen.getByRole('region', { name: said.request.messages }),
    ).getAllByRole('listitem');
    expect(thread.map((item) => item.textContent)).toEqual([
      `${said.request.you}1 Dec 2026, 2:45 pmIt was shipped\na week ago.`,
      `${said.request.shop}1 Dec 2026, 2:50 pmIt reaches you tomorrow.`,
    ]);
    expect(
      screen.getByRole('textbox', { name: said.request.reply }),
    ).toHaveAccessibleDescription(said.request.replyHint);
    expect(
      screen.getByRole('button', { name: said.request.send }),
    ).toBeInTheDocument();
  });

  it('just sent, says so, and the keyboard starts there', async () => {
    openTicket(
      { done: 'opened' },
      undefined,
      `/support/${TICKET_ID}?done=opened`,
    );

    const notice = await screen.findByText(said.request.done.opened);
    await waitFor(() => expect(notice).toHaveFocus());
  });

  it('once it can no longer be answered, offers a new request about the same order', async () => {
    openTicket({
      status: 'RESOLVED',
      standing: said.request.standing.CLOSED,
      reply: 'closed',
    });

    expect(
      await screen.findByText(said.request.standing.CLOSED),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: said.request.askAgain }),
    ).toHaveAttribute('href', `/support/new?order=${ORDER_ID}`);
  });

  it('with 50 messages, says to send a new request', async () => {
    openTicket({ reply: 'full', order: null });

    expect(
      await screen.findByText(said.request.problems.tooMany),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: said.request.askAgain }),
    ).toHaveAttribute('href', '/support/new');
  });

  it('a refused reply says why, keeping what was typed', async () => {
    const user = userEvent.setup();
    openTicket({}, () =>
      data(
        { typed: 'Hello?', problems: { form: said.request.problems.closed } },
        { status: 409 },
      ),
    );

    await user.type(
      await screen.findByRole('textbox', { name: said.request.reply }),
      'Hello?',
    );
    await user.click(screen.getByRole('button', { name: said.request.send }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(said.request.problems.closed);
    await waitFor(() => expect(alert).toHaveFocus());
    expect(
      screen.getByRole('textbox', { name: said.request.reply }),
    ).toHaveValue('Hello?');
  });
});
