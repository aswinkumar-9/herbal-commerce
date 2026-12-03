import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { openSignedIn } from '../test/console';
import {
  ASHA_RAO,
  CUSTOMERS,
  DISABLED_RAO,
  NEW_KAPOOR,
  customersOf,
} from '../test/customer-fixtures';

const rows = () =>
  within(screen.getByRole('list', { name: 'Customers' })).getAllByRole(
    'listitem',
  );

describe('the Customers page', () => {
  it('lists the customers for an Admin, the newest first, with what stands out', async () => {
    const { user, router, api } = openSignedIn('/', {
      answers: { [CUSTOMERS()]: customersOf([NEW_KAPOOR, DISABLED_RAO]) },
    });
    const menu = await screen.findByRole('navigation', { name: 'Main' });

    await user.click(within(menu).getByRole('link', { name: 'Customers' }));

    expect(
      await screen.findByRole('heading', { name: 'Customers', level: 1 }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/customers');
    expect(document.title).toBe('Customers · Herbal Commerce Admin');
    await screen.findByRole('list', { name: 'Customers' });
    expect(rows()).toHaveLength(2);
    const [kapoor, rao] = rows() as [HTMLElement, HTMLElement];
    expect(kapoor).toHaveTextContent(
      'Dev KapoorEmail not confirmeddev.kapoor@example.comNo orders · Joined 1 Dec 2026',
    );
    expect(rao).toHaveTextContent(
      'Asha RaoDisabledasha.rao@example.com3 orders · Joined 2 Nov 2026',
    );
    expect(within(rao).getByRole('link', { name: 'Asha Rao' })).toHaveAttribute(
      'href',
      `/customers/${ASHA_RAO.id}`,
    );
    expect(api.unexpected).toEqual([]);
  });

  it('finds customers by what staff type, and clears the search', async () => {
    const { user, router, api } = openSignedIn('/customers', {
      answers: {
        [CUSTOMERS()]: customersOf([ASHA_RAO, NEW_KAPOOR]),
        [CUSTOMERS('?q=98450+12345')]: customersOf([ASHA_RAO]),
        [CUSTOMERS('?q=nobody')]: customersOf([]),
      },
    });
    const box = await screen.findByRole('searchbox', {
      name: 'Find a customer',
    });

    // One character finds nothing, and says why.
    await user.type(box, 'a{Enter}');
    expect(box).toHaveAccessibleDescription('Type at least 2 characters.');
    expect(router.state.location.search).toBe('');

    await user.clear(box);
    await user.type(box, ' 98450 12345 {Enter}');
    expect(await screen.findByText(/^Customers matching/)).toHaveTextContent(
      'Customers matching “98450 12345”.',
    );
    expect(rows()).toHaveLength(1);
    expect(router.state.location.search).toBe('?q=98450+12345');

    await user.clear(box);
    await user.type(box, 'nobody');
    await user.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByText('No customer matches')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(box).toHaveValue('');
    expect(router.state.location.search).toBe('');
    await screen.findByText('Asha Rao');
    expect(rows()).toHaveLength(2);
    expect(api.unexpected).toEqual([]);
  });

  it('shows only the disabled accounts on their chip', async () => {
    const { user, api } = openSignedIn('/customers', {
      answers: {
        [CUSTOMERS()]: customersOf([ASHA_RAO]),
        [CUSTOMERS('?status=DISABLED')]: customersOf([]),
      },
    });
    await screen.findByRole('list', { name: 'Customers' });

    await user.click(screen.getByRole('button', { name: 'Disabled' }));

    expect(await screen.findByText('No disabled accounts')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Disabled' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(api.unexpected).toEqual([]);
  });
});
