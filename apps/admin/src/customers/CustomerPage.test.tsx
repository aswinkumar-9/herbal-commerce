import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { openSignedIn } from '../test/console';
import {
  ASHA_RAO,
  CUSTOMER,
  CUSTOMER_PATH,
  DISABLED_RAO,
  ORDERS_OF,
  customerOf,
} from '../test/customer-fixtures';
import { RAVI, json } from '../test/fake-api';
import { DELIVERED, PAID, ordersOf } from '../test/order-fixtures';

const card = (name: string) => screen.getByRole('region', { name });
const dialog = () => screen.getByRole('dialog');

describe("a customer's page", () => {
  it('shows an Admin the account, orders and saved addresses, but no way to disable it', async () => {
    const { api } = openSignedIn(`/customers/${ASHA_RAO.id}`, {
      answers: {
        [CUSTOMER(ASHA_RAO)]: customerOf(ASHA_RAO),
        [ORDERS_OF(ASHA_RAO)]: ordersOf([
          PAID,
          { ...DELIVERED, id: '0f000000-0000-4000-8000-0000000000d1' },
        ]),
      },
    });

    expect(
      await screen.findByRole('heading', { name: 'Asha Rao', level: 1 }),
    ).toBeInTheDocument();
    expect(document.title).toBe('Asha Rao · Herbal Commerce Admin');
    expect(card('Account')).toHaveTextContent(
      'Emailasha.rao@example.comEmail confirmed2 Nov 2026, 09:20Orders3 orders',
    );
    expect(card('Saved addresses')).toHaveTextContent(
      'Asha RaoDefault12 MG RoadBengaluru, Karnataka 5600019845012345',
    );
    expect(
      within(card('Saved addresses')).getByRole('link', {
        name: '9845012345',
      }),
    ).toHaveAttribute('href', 'tel:+919845012345');
    const orders = await screen.findByRole('list', {
      name: 'Orders of Asha Rao',
    });
    expect(within(orders).getAllByRole('listitem')).toHaveLength(2);
    expect(within(orders).getAllByRole('link')[0]).toHaveAttribute(
      'href',
      `/orders/${PAID.id}`,
    );
    expect(
      screen.queryByRole('button', { name: 'Disable the account' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'History' }),
    ).not.toBeInTheDocument();
    expect(api.unexpected).toEqual([]);
  });

  it('tells an Admin why an account is disabled, and who may enable it', async () => {
    openSignedIn(`/customers/${DISABLED_RAO.id}`, {
      answers: {
        [CUSTOMER(DISABLED_RAO)]: customerOf(DISABLED_RAO),
        [ORDERS_OF(DISABLED_RAO)]: ordersOf([]),
      },
    });

    const note = await screen.findByRole('note', { name: 'Disabled' });
    expect(note).toHaveTextContent(
      'Disabled 3 Dec 2026, 16:00Why: Orders paid with stolen cardsThey can’t sign in. Only a Super User can enable it again.',
    );
    expect(await screen.findByText('No orders yet.')).toBeInTheDocument();
  });

  it('lets a Super User disable the account only with why, and shows it at once', async () => {
    const { user, api } = openSignedIn(`/customers/${ASHA_RAO.id}`, {
      staff: RAVI,
      answers: {
        [CUSTOMER(ASHA_RAO)]: customerOf(ASHA_RAO),
        [ORDERS_OF(ASHA_RAO)]: ordersOf([]),
        [`PATCH ${CUSTOMER_PATH(ASHA_RAO)}`]: customerOf(DISABLED_RAO),
      },
    });
    expect(
      await screen.findByRole('link', { name: 'History' }),
    ).toHaveAttribute('href', `/audit-log?target=${ASHA_RAO.id}`);

    await user.click(
      screen.getByRole('button', { name: 'Disable the account' }),
    );
    const form = dialog();
    expect(form).toHaveAccessibleName('Disable Asha Rao’s account?');
    await user.click(
      within(form).getByRole('button', { name: 'Disable the account' }),
    );
    const why = within(form).getByLabelText('Why');
    expect(why).toHaveAccessibleDescription(
      /Say why, in at most 1000 characters/,
    );
    expect(why).toHaveFocus();
    expect(api.to('PATCH', CUSTOMER_PATH(ASHA_RAO))).toEqual([]);

    await user.type(why, '  Orders paid with stolen cards ');
    await user.click(
      within(form).getByRole('button', { name: 'Disable the account' }),
    );

    expect(
      await screen.findByText('Asha Rao’s account disabled'),
    ).toBeInTheDocument();
    expect(api.to('PATCH', CUSTOMER_PATH(ASHA_RAO))[0]?.body).toEqual({
      status: 'DISABLED',
      reason: 'Orders paid with stolen cards',
    });
    expect(screen.getByRole('note', { name: 'Disabled' })).toHaveTextContent(
      'Enable the account to let them back in.',
    );
    expect(
      screen.getByRole('button', { name: 'Enable the account' }),
    ).toBeInTheDocument();
    expect(api.unexpected).toEqual([]);
  });

  it('shows the API’s reason when enabling fails, and keeps the dialog open', async () => {
    const { user } = openSignedIn(`/customers/${DISABLED_RAO.id}`, {
      staff: RAVI,
      answers: {
        [CUSTOMER(DISABLED_RAO)]: customerOf(DISABLED_RAO),
        [ORDERS_OF(DISABLED_RAO)]: ordersOf([]),
        [`PATCH ${CUSTOMER_PATH(DISABLED_RAO)}`]: () =>
          json(404, { statusCode: 404, message: 'Customer not found' }),
      },
    });

    await user.click(
      await screen.findByRole('button', { name: 'Enable the account' }),
    );
    const form = dialog();
    expect(form).toHaveAccessibleName('Enable Asha Rao’s account?');
    await user.type(within(form).getByLabelText('Why'), 'The bank cleared it');
    await user.click(
      within(form).getByRole('button', { name: 'Enable the account' }),
    );

    expect(await within(form).findByText(/Customer not found/)).toBeVisible();
  });

  it('says so when there is no such customer', async () => {
    openSignedIn(`/customers/${ASHA_RAO.id}`, {
      answers: {
        [CUSTOMER(ASHA_RAO)]: () =>
          json(404, { statusCode: 404, message: 'Customer not found' }),
      },
    });

    expect(
      await screen.findByRole('heading', { name: 'No such customer' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to the customers' }),
    ).toHaveAttribute('href', '/customers');
  });
});
