import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { openSignedIn } from '../test/console';
import {
  ANSWERED,
  GENERAL,
  TICKETS,
  WAITING,
  WHERE_IS_IT,
  ticketsOf,
} from '../test/ticket-fixtures';

// The Support page (part 18A, ADR 0054).
const rows = () =>
  within(screen.getByRole('list', { name: 'Requests' })).getAllByRole(
    'listitem',
  );

describe('the Support page', () => {
  it('opens from the menu, which counts the requests waiting, on those waiting the longest first', async () => {
    const { user, router, api } = openSignedIn('/', {
      answers: {
        [WAITING]: ticketsOf([GENERAL, WHERE_IS_IT]),
        [TICKETS('?status=OPEN')]: ticketsOf([GENERAL, WHERE_IS_IT]),
      },
    });
    const menu = await screen.findByRole('navigation', { name: 'Main' });
    const support = await within(menu).findByRole('link', {
      name: 'Support: 2 waiting',
    });

    await user.click(support);

    expect(
      await screen.findByRole('heading', { name: 'Support', level: 1 }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/support');
    expect(document.title).toBe('Support · Herbal Commerce Admin');
    await screen.findByRole('list', { name: 'Requests' });
    const [general, order] = rows() as [HTMLElement, HTMLElement];
    expect(general).toHaveTextContent(
      'Do you deliver to Leh?Waiting for usAsha Rao · Something elseS-9PLM4QRT · Waiting since 30 Nov 2026, 18:00',
    );
    expect(order).toHaveTextContent('Asha Rao · An order · Order 7KQ2M9XDPA');
    expect(
      within(order).getByRole('link', { name: 'Where is my order?' }),
    ).toHaveAttribute('href', `/support/${WHERE_IS_IT.id}`);
    expect(
      screen.getByRole('button', { name: 'Waiting for us' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(api.unexpected).toEqual([]);
  });

  it('shows the other steps on their chips, keeping the choice in the address', async () => {
    const { user, router, api } = openSignedIn('/support', {
      answers: {
        [TICKETS('?status=OPEN')]: ticketsOf([]),
        [TICKETS('?status=ANSWERED')]: ticketsOf([ANSWERED]),
        [TICKETS()]: ticketsOf([]),
      },
    });
    expect(
      await screen.findByText('Nothing waits for a reply'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Answered' }));
    await screen.findByRole('list', { name: 'Requests' });
    expect(rows()[0]).toHaveTextContent(
      'Where is my order?AnsweredAsha Rao · An order · Order 7KQ2M9XDPAS-7KQ2M9XD · Last message 2 Dec 2026, 10:00',
    );
    expect(router.state.location.search).toBe('?show=answered');

    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(await screen.findByText('No requests yet')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?show=all');
    expect(api.unexpected).toEqual([]);
  });

  it('finds requests by what staff type, and clears the search', async () => {
    const { user, router, api } = openSignedIn('/support?show=all', {
      answers: {
        [TICKETS()]: ticketsOf([GENERAL, WHERE_IS_IT]),
        [TICKETS('?q=7KQ2M9XDPA')]: ticketsOf([WHERE_IS_IT]),
        [TICKETS('?q=nobody')]: ticketsOf([]),
      },
    });
    const box = await screen.findByRole('searchbox', {
      name: 'Find a request',
    });

    await user.type(box, 'x{Enter}');
    expect(box).toHaveAccessibleDescription('Type at least 2 characters.');

    await user.clear(box);
    await user.type(box, ' 7KQ2M9XDPA {Enter}');
    expect(await screen.findByText(/^Requests matching/)).toHaveTextContent(
      'Requests matching “7KQ2M9XDPA”.',
    );
    expect(router.state.location.search).toBe('?show=all&q=7KQ2M9XDPA');
    expect(rows()).toHaveLength(1);

    await user.clear(box);
    await user.type(box, 'nobody{Enter}');
    expect(await screen.findByText('No request matches')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear the search' }));
    await screen.findByText('Do you deliver to Leh?');
    expect(rows()).toHaveLength(2);
    expect(api.unexpected).toEqual([]);
  });
});
