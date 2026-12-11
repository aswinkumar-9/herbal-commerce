import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RAVI, json } from '../test/fake-api';
import { openSignedIn } from '../test/console';
import {
  ANSWERED,
  GENERAL,
  TICKET,
  TICKET_STEP,
  WHERE_IS_IT,
  ticketOf,
} from '../test/ticket-fixtures';

// One support request in the console (part 18A, ADR 0054).
const PATH = `/v1/staff/tickets/${WHERE_IS_IT.id}`;
const messages = () =>
  within(screen.getByRole('region', { name: 'Messages' })).getAllByRole(
    'listitem',
  );

describe('a support request’s page', () => {
  it('shows the messages, naming who on the staff replied, the customer and the order', async () => {
    const { api } = openSignedIn(`/support/${WHERE_IS_IT.id}`, {
      answers: { [TICKET(ANSWERED)]: ticketOf(ANSWERED) },
    });

    expect(
      await screen.findByRole('heading', {
        name: 'Where is my order?',
        level: 1,
      }),
    ).toBeInTheDocument();
    expect(document.title).toBe('S-7KQ2M9XD · Herbal Commerce Admin');
    expect(messages().map((item) => item.textContent)).toEqual([
      'Asha RaoCustomer · 1 Dec 2026, 14:45It was shipped a week ago.\nStill not here.',
      'Ravi KumarStaff · 2 Dec 2026, 10:00It reaches you tomorrow.',
    ]);
    expect(
      screen.getByText(
        'Waiting for the customer. If they don’t reply, it resolves on its own on 9 Dec 2026.',
      ),
    ).toBeInTheDocument();
    const customer = screen.getByRole('region', { name: 'Customer' });
    expect(
      within(customer).getByRole('link', { name: 'Asha Rao' }),
    ).toHaveAttribute('href', `/customers/${WHERE_IS_IT.customer.id}`);
    const about = screen.getByRole('region', { name: 'About' });
    expect(about).toHaveTextContent('AboutAn order7KQ2M9XDPAOn its way');
    expect(
      within(about).getByRole('link', { name: '7KQ2M9XDPA' }),
    ).toHaveAttribute('href', `/orders/${WHERE_IS_IT.order?.id}`);
    // The audit log is for Super Users.
    expect(screen.queryByRole('link', { name: 'History' })).toBeNull();
    expect(api.unexpected).toEqual([]);
  });

  it('sends a reply as typed, then empties the box and says the customer is emailed', async () => {
    const { user, api } = openSignedIn(`/support/${WHERE_IS_IT.id}`, {
      answers: {
        [TICKET(WHERE_IS_IT)]: ticketOf(WHERE_IS_IT),
        [TICKET_STEP(WHERE_IS_IT, 'messages')]: ticketOf(ANSWERED, 201),
      },
    });
    const box = await screen.findByRole('textbox', { name: 'Your reply' });

    // Nothing but spaces is not sent.
    await user.type(box, '   ');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(box).toHaveAccessibleDescription(
      /Write the reply, in at most 2000 characters/,
    );
    expect(box).toHaveFocus();
    expect(api.to('POST', `${PATH}/messages`)).toEqual([]);

    await user.clear(box);
    await user.type(box, ' It reaches you tomorrow. ');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));

    expect(
      await screen.findByText(
        'Reply sent. The customer is emailed a link to it.',
      ),
    ).toBeInTheDocument();
    expect(api.to('POST', `${PATH}/messages`)[0]?.body).toEqual({
      message: 'It reaches you tomorrow.',
    });
    expect(box).toHaveValue('');
    expect(messages()).toHaveLength(2);
    expect(api.unexpected).toEqual([]);
  });

  it('says why a reply was refused, and reads the request again', async () => {
    const { user, api } = openSignedIn(`/support/${WHERE_IS_IT.id}`, {
      answers: {
        [TICKET(WHERE_IS_IT)]: [ticketOf(WHERE_IS_IT), ticketOf(GENERAL)],
        [TICKET_STEP(WHERE_IS_IT, 'messages')]: () =>
          json(409, {
            statusCode: 409,
            message:
              'This request is resolved. The customer opens it again by replying.',
            code: 'TICKET_RESOLVED',
          }),
      },
    });

    await user.type(
      await screen.findByRole('textbox', { name: 'Your reply' }),
      'Hello',
    );
    await user.click(screen.getByRole('button', { name: 'Send reply' }));

    expect(
      await screen.findByText(
        /This request is resolved\. The customer opens it again by replying\./,
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(api.to('GET', PATH).length).toBeGreaterThanOrEqual(2),
    );
  });

  it('marks it resolved for a Super User, who also sees its history', async () => {
    const resolved = {
      ...ANSWERED,
      status: 'RESOLVED' as const,
      resolvedAt: '2026-12-03T04:30:00.000Z',
      resolvedBy: { id: RAVI.id, fullName: 'Ravi Kumar' },
    };
    const { user, api } = openSignedIn(`/support/${WHERE_IS_IT.id}`, {
      staff: RAVI,
      answers: {
        [TICKET(ANSWERED)]: ticketOf(ANSWERED),
        [TICKET_STEP(ANSWERED, 'resolve')]: ticketOf(resolved),
      },
    });
    expect(
      await screen.findByRole('link', { name: 'History' }),
    ).toHaveAttribute('href', `/audit-log?target=${WHERE_IS_IT.id}`);

    await user.click(screen.getByRole('button', { name: 'Mark resolved' }));

    expect(
      await screen.findByText('Request S-7KQ2M9XD resolved'),
    ).toBeInTheDocument();
    expect(api.to('POST', `${PATH}/resolve`)).toHaveLength(1);
    expect(
      screen.getByText(
        'Resolved by Ravi Kumar 3 Dec 2026, 10:00. The customer can open it again by replying until 17 Dec 2026.',
      ),
    ).toBeInTheDocument();
    // Only the customer opens it again.
    expect(screen.queryByRole('textbox', { name: 'Your reply' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark resolved' })).toBeNull();
    expect(api.unexpected).toEqual([]);
  });

  it('names no one for a reply by someone since removed, or a request that resolved on its own', async () => {
    const left = {
      ...ANSWERED,
      status: 'RESOLVED' as const,
      resolvedAt: '2026-12-09T05:00:00.000Z',
      messages: ANSWERED.messages.map((message) => ({
        ...message,
        staff: null,
      })),
    };
    openSignedIn(`/support/${WHERE_IS_IT.id}`, {
      answers: { [TICKET(left)]: ticketOf(left) },
    });

    expect(
      await screen.findByText('A removed staff member'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Resolved 9 Dec 2026, 10:30\./),
    ).toBeInTheDocument();
  });

  it('says so when there is no such request', async () => {
    openSignedIn(`/support/${WHERE_IS_IT.id}`, {
      answers: {
        [TICKET(WHERE_IS_IT)]: () =>
          json(404, { statusCode: 404, message: 'Support request not found' }),
      },
    });

    expect(
      await screen.findByRole('heading', { name: 'No such request' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to Support' }),
    ).toHaveAttribute('href', '/support');
  });
});
