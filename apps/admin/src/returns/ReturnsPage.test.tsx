import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { openSignedIn } from '../test/console';
import { RAVI } from '../test/fake-api';
import { ORDERS, PAID, ordersOf } from '../test/order-fixtures';
import {
  ACCEPTED,
  ASKED,
  COLLECTING,
  REFUNDED,
  RETURN,
  RETURNS,
  TO_DECIDE,
  forAdmin,
  returnOf,
  returnsOf,
} from '../test/return-fixtures';

const TO_DECIDE_LIST = RETURNS('?status=REQUESTED&sort=oldest');
const ORDERS_TO_PACK = ORDERS('?status=PAID&sort=oldest');

const rows = () =>
  within(screen.getByRole('list', { name: 'Returns' })).getAllByRole(
    'listitem',
  );

describe('the Returns tab', () => {
  it('shows Admins the orders and the returns, with how many wait to be decided, but no refunds', async () => {
    const { user, router, api } = openSignedIn('/orders', {
      answers: {
        [ORDERS_TO_PACK]: ordersOf([PAID]),
        [TO_DECIDE]: returnsOf([ASKED, { ...ASKED, id: 'other' }]),
        [TO_DECIDE_LIST]: returnsOf([ASKED]),
      },
    });
    const tabs = await screen.findByRole('navigation', {
      name: 'Orders and returns',
    });
    expect(
      within(tabs).queryByRole('link', { name: 'Refunds' }),
    ).not.toBeInTheDocument();
    const returnsTab = await within(tabs).findByRole('link', {
      name: 'Returns: 2 to decide',
    });

    await user.click(returnsTab);

    expect(
      await screen.findByRole('heading', { name: 'Returns', level: 1 }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/orders/returns');
    expect(document.title).toBe('Returns · Herbal Commerce Admin');
    expect(screen.getByRole('button', { name: 'To decide' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const [only, ...more] = rows();
    expect(more).toEqual([]);
    expect(only).toHaveTextContent('7KQ2M9XDPA-R1');
    expect(only).toHaveTextContent('Arrived damaged · 3 packs');
    // When it was asked for, in India.
    expect(only).toHaveTextContent('Asked for 12 Nov 2026, 10:30');
    expect(api.unexpected).toEqual([]);
  });

  it('gives Super Users the refunds too', async () => {
    openSignedIn('/orders/returns', {
      staff: RAVI,
      answers: { [TO_DECIDE_LIST]: returnsOf([]) },
    });
    const tabs = await screen.findByRole('navigation', {
      name: 'Orders, returns and refunds',
    });
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Orders', 'Returns', 'Refunds']);
    expect(within(tabs).getByRole('link', { name: 'Returns' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows each step by its chip, in the address, and every return with its step', async () => {
    const { user, router, api } = openSignedIn('/orders/returns', {
      answers: {
        [TO_DECIDE_LIST]: returnsOf([ASKED]),
        [RETURNS('?status=PICKUP_BOOKED&sort=oldest')]: returnsOf([COLLECTING]),
        [RETURNS('?sort=newest')]: returnsOf([REFUNDED, ACCEPTED]),
      },
    });
    await screen.findByRole('list', { name: 'Returns' });

    await user.click(screen.getByRole('button', { name: 'Pickup booked' }));
    await waitFor(() =>
      expect(router.state.location.search).toBe('?show=collecting'),
    );
    expect(
      await screen.findByText(
        'Returns coming back with the courier, the oldest first. Check each when it arrives.',
      ),
    ).toBeInTheDocument();
    expect(
      api.to('GET', '/v1/staff/returns?status=PICKUP_BOOKED&sort=oldest'),
    ).toHaveLength(1);
    // Every row is at that step, so none says it.
    expect(rows()[0]).not.toHaveTextContent('Pickup booked');

    await user.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toHaveTextContent('Money given back');
    expect(rows()[1]).toHaveTextContent('Accepted');

    await user.click(screen.getByRole('button', { name: 'To decide' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('says when there is nothing to decide, and offers every return', async () => {
    const { user } = openSignedIn('/orders/returns', {
      answers: {
        [TO_DECIDE_LIST]: returnsOf([]),
        [RETURNS('?sort=newest')]: returnsOf([ACCEPTED]),
      },
    });

    expect(await screen.findByText('Nothing to decide')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all returns' }));
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it('opens a return, and goes back to the list as it was', async () => {
    const { user, router } = openSignedIn('/orders/returns?show=all', {
      answers: {
        [RETURNS('?sort=newest')]: returnsOf([ACCEPTED]),
        [RETURN(ACCEPTED)]: returnOf(forAdmin(ACCEPTED)),
      },
    });
    const list = await screen.findByRole('list', { name: 'Returns' });

    await user.click(within(list).getByRole('link', { name: '7KQ2M9XDPA-R1' }));

    expect(
      await screen.findByRole('heading', {
        name: 'Return 7KQ2M9XDPA-R1',
        level: 1,
      }),
    ).toBeInTheDocument();
    expect(document.title).toBe('Return 7KQ2M9XDPA-R1 · Herbal Commerce Admin');
    await user.click(
      within(screen.getByRole('main')).getByRole('link', { name: 'Returns' }),
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/orders/returns'),
    );
    expect(router.state.location.search).toBe('?show=all');
  });
});
