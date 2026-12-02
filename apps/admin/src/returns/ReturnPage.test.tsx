import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openSignedIn } from '../test/console';
import { RAVI, json } from '../test/fake-api';
import {
  ACCEPTED,
  ARRIVED,
  ASKED,
  COLLECTING,
  PHOTO,
  REFUNDED,
  REFUSED,
  RETURN,
  RETURN_STEP,
  forAdmin,
  returnOf,
  webp,
} from '../test/return-fixtures';

type Answers = NonNullable<Parameters<typeof openSignedIn>[1]>['answers'];
type Return = typeof ASKED;

// jsdom draws nothing: a photo is "drawn" when its canvas is given it.
const drawImage = vi.fn();
beforeEach(() => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 400, height: 301, close: vi.fn() })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ drawImage }) as never,
  );
});

async function openReturn(
  value: Return,
  {
    superUser = false,
    answers = {},
  }: { superUser?: boolean; answers?: Answers } = {},
) {
  const console = openSignedIn(`/orders/returns/${value.id}`, {
    ...(superUser ? { staff: RAVI } : {}),
    answers: {
      [RETURN(value)]: returnOf(superUser ? value : forAdmin(value)),
      [PHOTO(value, 1, true)]: webp,
      [PHOTO(value, 2, true)]: webp,
      ...answers,
    },
  });
  await screen.findByRole('heading', {
    name: `Return ${value.reference}`,
    level: 1,
  });
  return console;
}

const card = (name: string) => screen.getByRole('region', { name });
const button = (name: string) => screen.getByRole('button', { name });
const dialog = () => screen.getByRole('dialog');
const step = (value: { id: string }, name: string) =>
  `/v1/staff/returns/${value.id}/${name}`;

describe("a return's page", () => {
  it('shows what the customer asked back, why, their photos, and where to collect it', async () => {
    const { user, api } = await openReturn(ASKED, {
      answers: { [PHOTO(ASKED, 2)]: webp },
    });

    expect(
      screen.getByText('Asked for 12 Nov 2026, 10:30'),
    ).toBeInTheDocument();
    expect(card('What the customer said')).toHaveTextContent('Arrived damaged');
    expect(card('What the customer said')).toHaveTextContent(
      'Two jars cracked, the shampoo leaked.',
    );
    const packs = card('Packs asked back');
    expect(packs).toHaveTextContent('Ashwagandha Capsules');
    expect(packs).toHaveTextContent('2 × ₹449');
    expect(packs).toHaveTextContent('1 × ₹240');
    expect(card('Collect from')).toHaveTextContent(
      'Asha K12, 3rd Cross, IndiranagarBengaluru, Karnataka 560038',
    );
    expect(
      within(card('Collect from')).getByRole('link', {
        name: 'Order 7KQ2M9XDPA',
      }),
    ).toHaveAttribute('href', `/orders/${ASKED.order.id}`);
    // An Admin sees no money, and no History link.
    expect(screen.queryByRole('region', { name: 'Money' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'History' })).toBeNull();

    // Each photo, small, read with the staff token and drawn.
    await waitFor(() => expect(drawImage).toHaveBeenCalledTimes(2));
    expect(
      api.to('GET', `/v1/staff/returns/${ASKED.id}/photos/1?size=small`)[0]
        ?.authorization,
    ).toBe('Bearer t1');

    await user.click(button('Open photo 2 larger'));
    expect(
      await within(dialog()).findByRole('img', {
        name: 'Photo 2 from the customer',
      }),
    ).toBeInTheDocument();
    expect(dialog()).toHaveAccessibleName('Photo 2 of 2');
    // The large one is read only now.
    await waitFor(() => expect(drawImage).toHaveBeenCalledTimes(3));
    expect(
      api.to('GET', `/v1/staff/returns/${ASKED.id}/photos/2`),
    ).toHaveLength(1);
    expect(api.unexpected).toEqual([]);
  });

  it('shows a photo it could not read as such', async () => {
    await openReturn(ASKED, {
      answers: { [PHOTO(ASKED, 2, true)]: () => json(404, { message: 'x' }) },
    });

    expect(
      await screen.findByText('Photo 2 could not be shown'),
    ).toBeInTheDocument();
  });

  it('accepts a return, saying what follows', async () => {
    const { user, api } = await openReturn(ASKED, {
      answers: {
        [RETURN_STEP(ASKED, 'accept')]: returnOf(forAdmin(ACCEPTED)),
      },
    });

    await user.click(button('Accept'));
    expect(dialog()).toHaveTextContent(
      'The customer gets an email saying a courier will collect the packs.',
    );
    await user.click(
      within(dialog()).getByRole('button', { name: 'Accept the return' }),
    );

    expect(
      await screen.findByText('7KQ2M9XDPA-R1 accepted'),
    ).toBeInTheDocument();
    expect(api.to('POST', step(ASKED, 'accept'))).toHaveLength(1);
    expect(button('Book the pickup')).toBeInTheDocument();
    expect(card('Steps')).toHaveTextContent(
      'Accepted12 Nov 2026, 14:30 by Asha Verma',
    );
  });

  it('says so when someone decided it meanwhile, and shows it as it is', async () => {
    const { user } = await openReturn(ASKED, {
      answers: {
        [RETURN(ASKED)]: [
          returnOf(forAdmin(ASKED)),
          returnOf(forAdmin(REFUSED)),
        ],
        [RETURN_STEP(ASKED, 'accept')]: () =>
          json(409, {
            statusCode: 409,
            message: 'This return has been decided already.',
          }),
      },
    });

    await user.click(button('Accept'));
    await user.click(
      within(dialog()).getByRole('button', { name: 'Accept the return' }),
    );

    expect(
      await within(dialog()).findByText(
        'This return has been decided already.',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog()).getByRole('button', { name: 'Not yet' }));
    await waitFor(() =>
      expect(card('Steps')).toHaveTextContent(
        'The photos show the seals intact.',
      ),
    );
  });

  it('refuses a return only with why, which the customer reads', async () => {
    const { user, api } = await openReturn(ASKED, {
      answers: {
        [RETURN_STEP(ASKED, 'refuse')]: returnOf(forAdmin(REFUSED)),
      },
    });

    await user.click(button('Refuse'));
    const form = dialog();
    await user.click(
      within(form).getByRole('button', { name: 'Refuse the return' }),
    );
    const why = within(form).getByLabelText('Why');
    expect(why).toHaveAccessibleDescription(
      /Say why, in at most 1000 characters: the customer reads it/,
    );
    expect(why).toHaveFocus();
    expect(api.to('POST', step(ASKED, 'refuse'))).toEqual([]);

    await user.type(why, '  The photos show the seals intact. ');
    await user.click(
      within(form).getByRole('button', { name: 'Refuse the return' }),
    );

    expect(
      await screen.findByText('7KQ2M9XDPA-R1 refused'),
    ).toBeInTheDocument();
    expect(api.to('POST', step(ASKED, 'refuse'))[0]?.body).toEqual({
      reason: 'The photos show the seals intact.',
    });
    expect(card('Steps')).toHaveTextContent(
      'Refused12 Nov 2026, 14:30 by Asha Verma',
    );
    expect(card('Steps')).toHaveTextContent(
      'The photos show the seals intact.',
    );
    expect(
      screen.getByText(/may ask again for these packs/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('books the pickup with the courier and its tracking number, checked first', async () => {
    const { user, api } = await openReturn(ACCEPTED, {
      answers: {
        [RETURN_STEP(ACCEPTED, 'pickup')]: returnOf(forAdmin(COLLECTING)),
      },
    });

    await user.click(button('Book the pickup'));
    const form = dialog();
    await user.click(
      within(form).getByRole('button', { name: 'Save the pickup' }),
    );
    expect(within(form).getByLabelText('Courier')).toHaveAccessibleDescription(
      /Name the courier in 2 to 60 characters/,
    );
    expect(api.to('POST', step(ACCEPTED, 'pickup'))).toEqual([]);

    await user.type(within(form).getByLabelText('Courier'), ' Delhivery ');
    await user.type(
      within(form).getByLabelText('Tracking number'),
      'dlv 99001',
    );
    await user.click(
      within(form).getByRole('button', { name: 'Save the pickup' }),
    );

    expect(
      await screen.findByText('Pickup of 7KQ2M9XDPA-R1 booked'),
    ).toBeInTheDocument();
    expect(api.to('POST', step(ACCEPTED, 'pickup'))[0]?.body).toEqual({
      courierName: 'Delhivery',
      trackingNumber: 'DLV99001',
    });
    expect(card('Steps')).toHaveTextContent('Delhivery · DLV99001');
  });

  it('corrects the pickup, sending only what changed', async () => {
    const { user, api } = await openReturn(COLLECTING, {
      answers: {
        [RETURN_STEP(COLLECTING, 'pickup', 'PATCH')]: returnOf(
          forAdmin({ ...COLLECTING, trackingNumber: 'DLV99002' }),
        ),
      },
    });

    await user.click(button('Correct the pickup'));
    const tracking = within(dialog()).getByLabelText('Tracking number');
    await user.clear(tracking);
    await user.type(tracking, 'DLV99002');
    await user.click(
      within(dialog()).getByRole('button', { name: 'Save changes' }),
    );

    expect(
      await screen.findByText('Pickup of 7KQ2M9XDPA-R1 corrected'),
    ).toBeInTheDocument();
    expect(api.to('PATCH', step(COLLECTING, 'pickup'))[0]?.body).toEqual({
      trackingNumber: 'DLV99002',
    });
  });

  it('checks what arrived: every line counted, sealed packs back on sale into a batch with 6 months left', async () => {
    const { user, api } = await openReturn(COLLECTING, {
      answers: {
        [RETURN_STEP(COLLECTING, 'received')]: returnOf(forAdmin(ARRIVED)),
      },
    });

    await user.click(button('Check what arrived'));
    const form = dialog();
    const [jars, shampoo] = within(form).getAllByRole('group');
    if (!jars || !shampoo) {
      throw new Error('Both lines are shown');
    }
    // Only AS2 may take packs back; AS0 and AM1 have less than 6 months.
    expect(
      within(jars).getByLabelText('Back on sale into batch AS2'),
    ).toHaveAccessibleDescription(
      'Sealed packs only, up to 2. Expires 31 Aug 2027. Leave it empty for none.',
    );
    expect(jars).toHaveTextContent(
      'Batch AS0 expires 31 Jan 2027, less than 6 months away: its packs are written off.',
    );
    expect(within(shampoo).queryByLabelText(/Back on sale/)).toBeNull();
    expect(shampoo).toHaveTextContent(
      'No batch this order took has 6 months or more left',
    );

    await user.click(
      within(form).getByRole('button', { name: 'Save the check' }),
    );
    expect(
      within(jars).getByLabelText('Packs that arrived'),
    ).toHaveAccessibleDescription(/Type how many arrived, from 0 to 2/);
    expect(within(jars).getByLabelText('Packs that arrived')).toHaveFocus();
    expect(api.to('POST', step(COLLECTING, 'received'))).toEqual([]);

    await user.type(within(jars).getByLabelText('Packs that arrived'), '1');
    await user.type(
      within(jars).getByLabelText('Back on sale into batch AS2'),
      '2',
    );
    await user.type(within(shampoo).getByLabelText('Packs that arrived'), '0');
    await user.click(
      within(form).getByRole('button', { name: 'Save the check' }),
    );
    expect(
      within(jars).getByLabelText('Back on sale into batch AS2'),
    ).toHaveAccessibleDescription(
      /Only 1 pack arrived: put no more than that back on sale/,
    );

    await user.clear(within(jars).getByLabelText('Packs that arrived'));
    await user.type(within(jars).getByLabelText('Packs that arrived'), '2');
    await user.clear(
      within(jars).getByLabelText('Back on sale into batch AS2'),
    );
    await user.type(
      within(jars).getByLabelText('Back on sale into batch AS2'),
      '1',
    );
    expect(jars).toHaveTextContent('Written off: 1 pack');
    await user.type(
      within(form).getByLabelText('Note for the customer (optional)'),
      'The shampoo was not in the parcel.',
    );
    await user.click(
      within(form).getByRole('button', { name: 'Save the check' }),
    );

    expect(
      await screen.findByText('7KQ2M9XDPA-R1 checked'),
    ).toBeInTheDocument();
    expect(api.to('POST', step(COLLECTING, 'received'))[0]?.body).toEqual({
      lines: [
        {
          sku: 'ASH-CAP-60',
          arrivedPacks: 2,
          backOnSale: [{ batchNumber: 'AS2', packs: 1 }],
        },
        { sku: 'AML-SHA-100', arrivedPacks: 0, backOnSale: [] },
      ],
      note: 'The shampoo was not in the parcel.',
    });
    const packs = card('Packs asked back');
    expect(packs).toHaveTextContent(
      'Arrived: 2 of 2 · back on sale: 1 · written off: 1',
    );
    expect(packs).toHaveTextContent('Arrived: 0 of 1');
    expect(packs).toHaveTextContent('The shampoo was not in the parcel.');
    expect(
      screen.getByText(
        'Checked. A Super User gives the money back for the packs that arrived.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Give the money back' }),
    ).toBeNull();
  });

  it('shows what the API found wrong with a check', async () => {
    const { user } = await openReturn(COLLECTING, {
      answers: {
        [RETURN_STEP(COLLECTING, 'received')]: () =>
          json(400, {
            statusCode: 400,
            message: 'Validation failed',
            errors: [
              {
                field: 'lines',
                message:
                  'Batch AS2 has less than 6 months left: write its packs off instead.',
              },
            ],
          }),
      },
    });

    await user.click(button('Check what arrived'));
    const form = dialog();
    for (const box of within(form).getAllByLabelText('Packs that arrived')) {
      await user.type(box, '1');
    }
    await user.click(
      within(form).getByRole('button', { name: 'Save the check' }),
    );

    expect(
      await within(form).findByText(
        'Batch AS2 has less than 6 months left: write its packs off instead.',
      ),
    ).toBeInTheDocument();
  });

  it('lets a Super User give the money back for what arrived', async () => {
    const { user, api } = await openReturn(ARRIVED, {
      superUser: true,
      answers: { [RETURN_STEP(ARRIVED, 'refund')]: returnOf(REFUNDED) },
    });

    const money = card('Money');
    expect(money).toHaveTextContent('For the packs that arrived₹898');
    expect(money).toHaveTextContent('Delivery₹0');
    expect(money).toHaveTextContent(
      'The ₹49 delivery charge goes back only once every pack of the order is back, and only once.',
    );
    expect(
      screen.getByText('Checked. Give ₹898 back for the packs that arrived.'),
    ).toBeInTheDocument();

    await user.click(button('Give the money back'));
    expect(dialog()).toHaveAccessibleName('Give ₹898 back for 7KQ2M9XDPA-R1?');
    expect(dialog()).toHaveTextContent('₹898 for the packs that arrived.');
    expect(dialog()).not.toHaveTextContent('for delivery');
    await user.click(
      within(dialog()).getByRole('button', { name: 'Give the money back' }),
    );

    expect(
      await screen.findByText('Money for 7KQ2M9XDPA-R1 is going back'),
    ).toBeInTheDocument();
    expect(api.to('POST', step(ARRIVED, 'refund'))).toHaveLength(1);
    expect(card('Money')).toHaveTextContent(
      'RefundOn its way backStarted 15 Nov 2026, 13:30',
    );
    expect(
      within(card('Money')).getByRole('link', {
        name: 'See it on order 7KQ2M9XDPA',
      }),
    ).toHaveAttribute('href', `/orders/${ARRIVED.order.id}`);
  });

  it('says the delivery goes back with the packs once every pack is back', async () => {
    const { user } = await openReturn(
      {
        ...ARRIVED,
        money: { amountRupees: 947, deliveryRupees: 49, refund: null },
      },
      { superUser: true },
    );

    expect(card('Money')).not.toHaveTextContent('goes back only once');
    await user.click(button('Give the money back'));
    expect(dialog()).toHaveTextContent(
      '₹49 for delivery: every pack of the order is back.',
    );
  });

  it('gives nothing back when no pack arrived', async () => {
    await openReturn(
      {
        ...ARRIVED,
        lines: ARRIVED.lines.map((line) => ({
          ...line,
          arrivedPacks: 0,
          backOnSalePacks: 0,
        })),
        money: { amountRupees: 0, deliveryRupees: 0, refund: null },
      },
      { superUser: true },
    );

    expect(
      screen.getByText('Checked: no pack arrived, so no money goes back.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Give the money back' }),
    ).toBeNull();
  });

  it('tells an Admin a Super User gave the money back', async () => {
    await openReturn(REFUNDED);

    expect(card('Steps')).toHaveTextContent(
      'A Super User gave the money back.',
    );
    expect(card('Steps')).not.toHaveTextContent('Money given back');
    expect(screen.queryByRole('region', { name: 'Money' })).toBeNull();
  });

  it('says when there is no such return', async () => {
    openSignedIn('/orders/returns/not-an-id');

    expect(
      await screen.findByRole('heading', { name: 'No such return' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to the returns' }),
    ).toHaveAttribute('href', '/orders/returns');
  });
});
