import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { data } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { historyOf } from '../orders.server.ts';
import type { Order, OrderReturn } from '../orders.server.ts';
import { returnSteps } from '../returns.server.ts';
import { renderPage } from '../test/render.tsx';
import { text } from '../text/en.ts';
import OrderPage from './order.tsx';
import ReturnPage from './order-return.tsx';

// Asking to send packs back (part 16A, ADR 0050), as drawn and read out,
// and the order's returns on its page.
const ORDER_ID = '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30';
const PHOTO_ID = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
const said = text.returnPage;
const LINES = [
  {
    sku: 'ASH-CAP-60',
    productName: 'Ashwagandha Capsules',
    packName: '60 capsules',
    delivered: 2,
    left: 2,
  },
  {
    sku: 'TUL-TEA-100',
    productName: 'Tulsi Green Tea',
    packName: '100 g',
    delivered: 2,
    left: 1,
  },
];

// The browser's own copies of picked photos, which jsdom lacks.
let made = 0;
const createObjectURL = vi.fn(() => {
  made += 1;
  return `blob:http://localhost:3001/photo-${made}`;
});
const revokeObjectURL = vi.fn();
beforeEach(() => {
  made = 0;
  Object.assign(URL, { createObjectURL, revokeObjectURL });
});
afterEach(() => {
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
});

function openReturn({
  closed = null,
  action,
}: {
  closed?: string | null;
  action?: (args: { request: Request }) => unknown;
} = {}) {
  return renderPage({
    path: '/orders/:id/return',
    url: `/orders/${ORDER_ID}/return`,
    Component: ReturnPage as never,
    loader: () => ({
      id: ORDER_ID,
      reference: '7KQ2M9XDPA',
      until: '14 Nov 2026, 2:30 pm',
      closed,
      lines: LINES,
      origin: 'https://shop.example.com',
    }),
    ...(action ? { action } : {}),
  });
}

const photo = (name: string, type = 'image/jpeg') =>
  new File([new Uint8Array(64)], name, { type });
const photoBox = () =>
  screen.getByLabelText(/^(Photos|Add more photos)$/) as HTMLInputElement;

// Fills the form in, as a customer would, and sends it.
async function fillAndSend(user = userEvent.setup()) {
  await user.selectOptions(
    await screen.findByRole('combobox', {
      name: 'Packs to return Ashwagandha Capsules, 60 capsules',
    }),
    '1',
  );
  await user.click(screen.getByRole('radio', { name: 'It arrived damaged' }));
  await user.type(
    screen.getByRole('textbox', { name: 'What is wrong?' }),
    'The jar arrived cracked.',
  );
  await user.upload(photoBox(), [photo('crushed-box.jpg')]);
  // jsdom never counts a file a test picks as filling a required box (it
  // reads a list of its own), so the form leaves its checks to the browser
  // here, and the box stays as the page made it.
  (photoBox().form as HTMLFormElement).noValidate = true;
  await user.click(screen.getByRole('button', { name: said.send }));
}

const refused = (outcome: Record<string, unknown>, status = 400) =>
  data(
    {
      typed: {
        packs: [{ sku: 'ASH-CAP-60', packs: 1 }],
        reason: 'DAMAGED',
        note: 'The jar arrived cracked.',
      },
      kept: [],
      problems: {},
      closed: null,
      sent: false,
      ...outcome,
    },
    { status },
  );

describe('the return page', () => {
  it('asks which packs, why, what is wrong, and for photos, until when', async () => {
    openReturn();
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Return packs of order 7KQ2M9XDPA',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(said.intro('14 Nov 2026, 2:30 pm'))).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Back to order 7KQ2M9XDPA' }),
    ).toHaveAttribute('href', `/orders/${ORDER_ID}`);

    const packs = within(screen.getByRole('group', { name: 'Which packs?' }));
    const first = packs.getByRole('combobox', {
      name: 'Packs to return Ashwagandha Capsules, 60 capsules',
    });
    expect(first).toHaveAttribute('name', 'packs:ASH-CAP-60');
    expect(first).toHaveValue('0');
    expect(
      within(first)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['None', '1 pack', '2 packs']);
    const second = packs.getByRole('combobox', {
      name: 'Packs to return Tulsi Green Tea, 100 g',
    });
    expect(
      within(second)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['None', '1 pack']);
    expect(packs.getByText('2 packs delivered')).toBeVisible();
    expect(packs.getByText('1 of 2 can still be returned')).toBeVisible();

    const why = within(screen.getByRole('group', { name: 'Why?' }));
    for (const [name, hint] of [
      ['It arrived damaged', 'Broken, crushed or leaking.'],
      ['It is not what I ordered', 'A different product or pack size.'],
      ['It is past its date', 'Its expiry date had passed when it arrived.'],
    ]) {
      const choice = why.getByRole('radio', { name });
      expect(choice).toHaveAccessibleDescription(hint);
      expect(choice).toBeRequired();
      expect(choice).not.toBeChecked();
    }

    const note = screen.getByRole('textbox', { name: 'What is wrong?' });
    expect(note).toBeRequired();
    expect(note).toHaveAttribute('maxlength', '1000');
    expect(note).toHaveAccessibleDescription(said.note.hint);

    const box = photoBox();
    expect(box).toHaveAttribute('type', 'file');
    expect(box).toHaveAttribute('name', 'photos');
    expect(box).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
    expect(box).toHaveAttribute('multiple');
    expect(box).toBeRequired();
    expect(box).toHaveAccessibleDescription(said.photos.hint);

    expect(screen.getByRole('button', { name: 'Ask to return' })).toBeEnabled();
    expect(screen.getByText(said.slow)).toBeVisible();
    expect(screen.getByRole('button').closest('form')).toHaveAttribute(
      'enctype',
      'multipart/form-data',
    );
  });

  it('shows the photos as they are picked, from the browser’s own copies, and lets each copy go', async () => {
    const user = userEvent.setup();
    openReturn();
    await screen.findByRole('heading', { level: 1 });

    await user.upload(photoBox(), [
      photo('crushed-box.jpg'),
      photo('seal.png', 'image/png'),
    ]);
    const shown = await screen.findAllByRole('img');
    expect(shown.map((image) => image.getAttribute('alt'))).toEqual([
      'Photo 1: crushed-box.jpg',
      'Photo 2: seal.png',
    ]);
    expect(shown.map((image) => image.getAttribute('src'))).toEqual([
      'blob:http://localhost:3001/photo-1',
      'blob:http://localhost:3001/photo-2',
    ]);
    expect(photoBox().validity.customError).toBe(false);

    await user.upload(photoBox(), [photo('date.webp', 'image/webp')]);
    expect(
      (await screen.findAllByRole('img')).map((image) =>
        image.getAttribute('alt'),
      ),
    ).toEqual(['Photo 1: date.webp']);
    expect(revokeObjectURL.mock.calls).toEqual([
      ['blob:http://localhost:3001/photo-1'],
      ['blob:http://localhost:3001/photo-2'],
    ]);
  });

  it('checks the photos as they are picked, saying what is wrong, and stops the form going', async () => {
    const user = userEvent.setup({ applyAccept: false });
    openReturn();
    await screen.findByRole('heading', { level: 1 });

    await user.upload(photoBox(), [photo('box.heic', 'image/heic')]);
    const problem = said.problems.photoType('box.heic');
    expect(await screen.findByText(problem)).toBeVisible();
    expect(photoBox()).toHaveAccessibleDescription(
      `${said.photos.hint} ${problem}`,
    );
    expect(photoBox()).toHaveAttribute('aria-invalid', 'true');
    expect(photoBox().validationMessage).toBe(problem);
    expect(screen.queryByRole('img')).toBeNull();

    await user.upload(photoBox(), [
      photo('1.jpg'),
      photo('2.jpg'),
      photo('3.jpg'),
      photo('4.jpg'),
    ]);
    expect(await screen.findByText(said.problems.tooManyPhotos)).toBeVisible();

    await user.upload(photoBox(), [photo('fine.jpg')]);
    await waitFor(() =>
      expect(screen.queryByText(said.problems.tooManyPhotos)).toBeNull(),
    );
    expect(photoBox().validity.customError).toBe(false);
  });

  it('leaves a photo its device gave no type to the website server, showing no copy of it', async () => {
    const user = userEvent.setup({ applyAccept: false });
    openReturn();
    await screen.findByRole('heading', { level: 1 });

    await user.upload(photoBox(), [
      photo('IMG_0042', ''),
      photo('date.jpg', 'image/jpg'),
    ]);
    const shown = await screen.findAllByRole('img');
    expect(shown.map((image) => image.getAttribute('alt'))).toEqual([
      'Photo 2: date.jpg',
    ]);
    expect(photoBox().validity.customError).toBe(false);
    expect(photoBox()).not.toHaveAttribute('aria-invalid');
  });

  it('says why packs can no longer be asked back, with no form', async () => {
    openReturn({ closed: 'over' });
    expect(
      await screen.findByText(
        'The 7 days to return packs of this order are over.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: said.send })).toBeNull();
    expect(screen.queryByText(said.intro('14 Nov 2026, 2:30 pm'))).toBeNull();
  });

  it('says it is sending once pressed, and a second press waits', async () => {
    const user = userEvent.setup();
    openReturn({ action: () => new Promise(() => undefined) });
    await fillAndSend(user);
    const button = await screen.findByRole('button', { name: 'Sending…' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it('refused, says what to fix beside its field, with the keyboard on it, and keeps what was chosen', async () => {
    openReturn({
      action: () => refused({ problems: { note: said.problems.note } }),
    });
    await fillAndSend();
    const note = await screen.findByRole('textbox', { name: 'What is wrong?' });
    await waitFor(() => expect(note).toHaveFocus());
    expect(note).toHaveAttribute('aria-invalid', 'true');
    expect(note).toHaveAccessibleDescription(
      `${said.note.hint} ${said.problems.note}`,
    );
    expect(
      screen.getByRole('combobox', {
        name: 'Packs to return Ashwagandha Capsules, 60 capsules',
      }),
    ).toHaveValue('1');
    expect(
      screen.getByRole('radio', { name: 'It arrived damaged' }),
    ).toBeChecked();
    // No photo reached the API: the one picked is still in the box.
    expect(photoBox().files).toHaveLength(1);
  });

  it('keeps the photos the API took, emptying the box, and names the one to fix', async () => {
    const problem = said.problems.photoUnreadable('seal.png');
    openReturn({
      action: () =>
        refused({
          kept: [{ id: PHOTO_ID, name: 'crushed-box.jpg' }],
          problems: { photos: problem },
          sent: true,
        }),
    });
    await fillAndSend();

    const kept = within(
      await screen.findByRole('group', { name: 'Photos already added' }),
    );
    const tick = kept.getByRole('checkbox', { name: 'crushed-box.jpg' });
    expect(tick).toBeChecked();
    expect(tick).toHaveAttribute('name', 'kept');
    expect(tick).toHaveAttribute('value', `${PHOTO_ID}|crushed-box.jpg`);
    expect(kept.getByText(said.photos.keptHint)).toBeVisible();

    const box = screen.getByLabelText('Add more photos') as HTMLInputElement;
    await waitFor(() => expect(box).toHaveFocus());
    expect(box).not.toBeRequired();
    expect(box.value).toBe('');
    expect(box).toHaveAccessibleDescription(`${said.photos.hint} ${problem}`);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('counts the photos kept when more are picked, and when one is left out', async () => {
    const user = userEvent.setup();
    openReturn({
      action: () =>
        refused({
          kept: [
            { id: PHOTO_ID, name: 'crushed-box.jpg' },
            { id: 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2', name: 'seal.png' },
          ],
          problems: { form: said.problems.resting },
          sent: true,
        }),
    });
    await fillAndSend(user);
    await screen.findByRole('group', { name: 'Photos already added' });

    await user.upload(screen.getByLabelText('Add more photos'), [
      photo('3.jpg'),
      photo('4.jpg'),
    ]);
    expect(await screen.findByText(said.problems.tooManyPhotos)).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: 'seal.png' }));
    await waitFor(() =>
      expect(screen.queryByText(said.problems.tooManyPhotos)).toBeNull(),
    );
    expect(
      screen.getAllByRole('img').map((image) => image.getAttribute('alt')),
    ).toEqual(['Photo 2: 3.jpg', 'Photo 3: 4.jpg']);
  });

  it('says a problem with the whole form, with the keyboard on it', async () => {
    openReturn({
      action: () => refused({ problems: { form: said.problems.busy } }, 503),
    });
    await fillAndSend();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(said.problems.busy);
    await waitFor(() => expect(alert).toHaveFocus());
  });

  it('says when sending found the packs can no longer be asked back, with the form gone', async () => {
    openReturn({
      action: () => refused({ closed: 'over', problems: {} }, 409),
    });
    await fillAndSend();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'The 7 days to return packs of this order are over.',
    );
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.queryByRole('button', { name: said.send })).toBeNull();
  });
});

// The order's page, delivered, with its returns.
const ORDER: Order = {
  id: ORDER_ID,
  reference: '7KQ2M9XDPA',
  status: 'DELIVERED',
  holdExpiresAt: '2026-11-07T14:57:38.771Z',
  createdAt: '2026-11-07T14:42:38.771Z',
  packedAt: '2026-11-08T05:30:00.000Z',
  shippedAt: '2026-11-08T11:05:00.000Z',
  courierName: 'Blue Courier',
  trackingNumber: 'BC1234567890',
  deliveredAt: '2026-11-10T09:20:00.000Z',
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
      packs: 2,
      mrpRupees: 500,
      priceRupees: 449,
      gstRate: 5,
      lineTotalRupees: 898,
      gstRupees: 43,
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
  payment: { paidAt: '2026-11-07T14:45:00.000Z', refunds: [] },
  returnUntil: '2026-11-17T09:20:00.000Z',
  returns: [],
};
const RETURN: OrderReturn = {
  reference: '7KQ2M9XDPA-R1',
  status: 'REQUESTED',
  reason: 'DAMAGED',
  note: 'The jar arrived cracked.',
  lines: [
    {
      sku: 'ASH-CAP-60',
      productName: 'Ashwagandha Capsules',
      packs: 1,
      arrivedPacks: null,
    },
  ],
  photos: 2,
  createdAt: '2026-11-11T05:00:00.000Z',
  decidedAt: null,
  refusalReason: null,
  pickupBookedAt: null,
  courierName: null,
  trackingNumber: null,
  receivedAt: null,
  checkNote: null,
  refund: null,
};

function openOrder({
  returns = [] as OrderReturn[],
  returnUntil = '17 Nov 2026, 2:50 pm' as string | null,
  done = null as 'returned' | null,
} = {}) {
  const order = { ...ORDER, returns };
  return renderPage({
    path: '/orders/:id',
    url: `/orders/${ORDER_ID}`,
    Component: OrderPage as never,
    loader: () => ({
      order,
      history: historyOf(order),
      holdUntil: '8:27 pm',
      pay: null,
      payProblem: null,
      payWait: null,
      returned: null,
      canCancel: false,
      done,
      returns: returns.map((each) => ({
        ...each,
        when: '11 Nov 2026, 10:30 am',
        steps: returnSteps(each),
      })),
      returnUntil,
      origin: 'https://shop.example.com',
    }),
  });
}

describe('an order’s returns, on its page', () => {
  it('leads to the return page while packs can be asked back, saying until when', async () => {
    openOrder();
    const returns = within(
      await screen.findByRole('region', { name: 'Returns' }),
    );
    expect(
      returns.getByText(text.order.returns.intro('17 Nov 2026, 2:50 pm')),
    ).toBeVisible();
    expect(returns.getByRole('link', { name: 'Return packs' })).toHaveAttribute(
      'href',
      `/orders/${ORDER_ID}/return`,
    );
  });

  it('lists each return: its packs, why, its photos and note, and where it stands', async () => {
    openOrder({ returns: [RETURN], returnUntil: null });
    const returns = within(
      await screen.findByRole('region', { name: 'Returns' }),
    );
    expect(
      returns.getByRole('heading', { level: 3, name: 'Return 7KQ2M9XDPA-R1' }),
    ).toBeVisible();
    expect(returns.getByText('11 Nov 2026, 10:30 am')).toHaveAttribute(
      'datetime',
      '2026-11-11T05:00:00.000Z',
    );
    expect(
      returns.getByText('1 pack of Ashwagandha Capsules, 60 capsules'),
    ).toBeVisible();
    expect(
      returns.getByText('It arrived damaged. 2 photos sent.'),
    ).toBeVisible();
    expect(
      returns.getByText('Your note: The jar arrived cracked.'),
    ).toBeVisible();
    expect(
      returns.getByText(text.order.returns.status.REQUESTED),
    ).toBeVisible();
    // Nothing more can be asked back: no way to.
    expect(returns.queryByRole('link', { name: 'Return packs' })).toBeNull();
  });

  it('follows each return through the shop’s steps, with when, in staff’s words', async () => {
    const decided = { decidedAt: '2026-11-11T09:00:00.000Z' };
    const collected = {
      ...decided,
      pickupBookedAt: '2026-11-12T05:00:00.000Z',
      courierName: 'Delhivery',
      trackingNumber: 'DLV99001',
    };
    const checked = {
      ...collected,
      receivedAt: '2026-11-14T06:30:00.000Z',
    };
    const two = (arrivedPacks: number | null) => [
      { ...RETURN.lines[0]!, packs: 2, arrivedPacks },
    ];
    openOrder({
      returnUntil: null,
      returns: [
        {
          ...RETURN,
          reference: '7KQ2M9XDPA-R1',
          status: 'ACCEPTED',
          ...decided,
        },
        {
          ...RETURN,
          reference: '7KQ2M9XDPA-R2',
          status: 'REFUSED',
          ...decided,
          refusalReason: 'The photos show the seal intact.',
        },
        {
          ...RETURN,
          reference: '7KQ2M9XDPA-R3',
          status: 'PICKUP_BOOKED',
          ...collected,
        },
        {
          ...RETURN,
          reference: '7KQ2M9XDPA-R4',
          status: 'RECEIVED',
          ...checked,
          lines: two(1),
          checkNote: 'One jar was not in the parcel.',
        },
        {
          ...RETURN,
          reference: '7KQ2M9XDPA-R5',
          status: 'RECEIVED',
          ...checked,
          lines: two(0),
        },
        {
          ...RETURN,
          reference: '7KQ2M9XDPA-R6',
          status: 'REFUNDED',
          ...checked,
          lines: two(2),
          refund: {
            amountRupees: 947,
            deliveryRupees: 49,
            status: 'PENDING',
            createdAt: '2026-11-14T08:00:00.000Z',
            givenBackAt: null,
          },
        },
        {
          ...RETURN,
          reference: '7KQ2M9XDPA-R7',
          status: 'REFUNDED',
          ...checked,
          lines: two(2),
          refund: {
            amountRupees: 898,
            deliveryRupees: 0,
            status: 'PROCESSED',
            createdAt: '2026-11-14T08:00:00.000Z',
            givenBackAt: null,
          },
        },
      ],
    });
    const said = text.order.returns;
    const returnOf = async (number: number) =>
      within(
        (
          await screen.findByRole('heading', {
            level: 3,
            name: `Return 7KQ2M9XDPA-R${number}`,
          })
        ).closest('li')!,
      );
    const steps = (number: number) =>
      within(
        screen.getByRole('list', {
          name: `Steps of return 7KQ2M9XDPA-R${number}`,
        }),
      )
        .getAllByRole('listitem')
        .map((step) => step.textContent);

    const accepted = await returnOf(1);
    expect(steps(1)).toEqual(['Accepted: 11 Nov 2026, 2:30 pm']);
    expect(accepted.getByText(said.status.ACCEPTED)).toBeVisible();

    const refused = await returnOf(2);
    expect(steps(2)).toEqual(['Not accepted: 11 Nov 2026, 2:30 pm']);
    expect(refused.getByText(said.status.REFUSED)).toBeVisible();
    expect(
      refused.getByText('Why: The photos show the seal intact.'),
    ).toBeVisible();

    const coming = await returnOf(3);
    expect(steps(3)).toEqual([
      'Accepted: 11 Nov 2026, 2:30 pm',
      'Courier booked: 12 Nov 2026, 10:30 am',
    ]);
    expect(coming.getByText(said.status.PICKUP_BOOKED)).toBeVisible();
    expect(coming.getByText('Delhivery')).toBeVisible();
    expect(coming.getByText('DLV99001')).toBeVisible();

    const some = await returnOf(4);
    expect(steps(4)).toEqual([
      'Accepted: 11 Nov 2026, 2:30 pm',
      'Courier booked: 12 Nov 2026, 10:30 am',
      'Arrived and checked: 14 Nov 2026, 12:00 pm',
    ]);
    expect(
      some.getByText(/2 packs of Ashwagandha Capsules, 60 capsules/),
    ).toHaveTextContent(
      '2 packs of Ashwagandha Capsules, 60 capsules. Only 1 arrived.',
    );
    expect(some.getByText(said.status.RECEIVED)).toBeVisible();
    expect(
      some.getByText('Our note: One jar was not in the parcel.'),
    ).toBeVisible();
    // The courier is no longer coming.
    expect(some.queryByText('DLV99001')).toBeNull();

    const none = await returnOf(5);
    expect(none.getByText(/2 packs of Ashwagandha Capsules/)).toHaveTextContent(
      'None arrived.',
    );
    expect(
      none.getByText(
        'No pack of this return reached us, so no money comes back for it. Please contact us if you think this is wrong.',
      ),
    ).toBeVisible();

    const refunded = await returnOf(6);
    expect(steps(6)).toContain('Money sent back: 14 Nov 2026, 1:30 pm');
    expect(
      refunded.getByText(/2 packs of Ashwagandha Capsules/),
    ).toHaveTextContent('All arrived.');
    expect(refunded.getByText('₹947 is on its way back to you.')).toBeVisible();
    expect(
      refunded.getByText(
        'It includes the ₹49 delivery charge, as every pack of the order came back.',
      ),
    ).toBeVisible();

    const back = await returnOf(7);
    expect(back.getByText('₹898 is back with you.')).toBeVisible();
    expect(back.queryByText(/delivery charge/)).toBeNull();
  });

  it('shows nothing of returns while there are none and none can be asked', async () => {
    openOrder({ returnUntil: null });
    await screen.findByRole('heading', { level: 1, name: 'Order 7KQ2M9XDPA' });
    expect(screen.queryByRole('region', { name: 'Returns' })).toBeNull();
  });

  it('says a return was just asked, with the keyboard on it', async () => {
    openOrder({ returns: [RETURN], done: 'returned' });
    const status = await screen.findByText(
      'We have your return request 7KQ2M9XDPA-R1. Our team will check it.',
    );
    await waitFor(() => expect(status).toHaveFocus());
  });
});
