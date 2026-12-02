import { json } from './fake-api';

// Returns as the staff returns API answers them (part 16B, ADR 0051). Each
// is as a Super User sees it, with its money; forAdmin takes it away.

const ASHWAGANDHA = {
  sku: 'ASH-CAP-60',
  productName: 'Ashwagandha Capsules',
  priceRupees: 449,
  packs: 2,
  arrivedPacks: null as number | null,
  backOnSalePacks: null as number | null,
  batches: [
    // Sellable: 6 months or more left.
    {
      batchNumber: 'AS2',
      expiresOn: '2027-08-31T00:00:00.000Z',
      packs: 3,
      sellable: true,
    },
    {
      batchNumber: 'AS0',
      expiresOn: '2027-01-31T00:00:00.000Z',
      packs: 1,
      sellable: false,
    },
  ],
};

const SHAMPOO = {
  sku: 'AML-SHA-100',
  productName: 'Amla Shampoo',
  priceRupees: 240,
  packs: 1,
  arrivedPacks: null as number | null,
  backOnSalePacks: null as number | null,
  batches: [
    {
      batchNumber: 'AM1',
      expiresOn: '2027-03-31T00:00:00.000Z',
      packs: 2,
      sellable: false,
    },
  ],
};

export const ASKED = {
  id: '6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a41',
  reference: '7KQ2M9XDPA-R1',
  status: 'REQUESTED',
  reason: 'DAMAGED',
  note: 'Two jars cracked, the shampoo leaked.',
  createdAt: '2026-11-12T05:00:00.000Z',
  order: {
    id: '4f7c2a9e-3b1d-4e8a-9c6f-2d5b8e1a7c30',
    reference: '7KQ2M9XDPA',
    deliveredAt: '2026-11-10T08:45:00.000Z' as string | null,
    deliveryChargeRupees: 49,
    pickup: {
      fullName: 'Asha K',
      phone: '9845012345',
      line1: '12, 3rd Cross, Indiranagar',
      line2: null as string | null,
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560038',
    },
  },
  lines: [ASHWAGANDHA, SHAMPOO],
  photos: [
    { place: 1, width: 1600, height: 1205 },
    { place: 2, width: 1205, height: 1600 },
  ],
  decidedAt: null as string | null,
  decidedBy: null as string | null,
  refusalReason: null as string | null,
  pickupBookedAt: null as string | null,
  pickupBookedBy: null as string | null,
  courierName: null as string | null,
  trackingNumber: null as string | null,
  receivedAt: null as string | null,
  receivedBy: null as string | null,
  checkNote: null as string | null,
  money: null as {
    amountRupees: number;
    deliveryRupees: number;
    refund: {
      id: string;
      status: string;
      createdAt: string;
      givenBackAt: string | null;
    } | null;
  } | null,
};

type Return = typeof ASKED;

export const ACCEPTED: Return = {
  ...ASKED,
  status: 'ACCEPTED',
  decidedAt: '2026-11-12T09:00:00.000Z',
  decidedBy: 'Asha Verma',
};

export const REFUSED: Return = {
  ...ASKED,
  status: 'REFUSED',
  decidedAt: '2026-11-12T09:00:00.000Z',
  decidedBy: 'Asha Verma',
  refusalReason: 'The photos show the seals intact.',
};

export const COLLECTING: Return = {
  ...ACCEPTED,
  status: 'PICKUP_BOOKED',
  pickupBookedAt: '2026-11-13T05:00:00.000Z',
  pickupBookedBy: 'Asha Verma',
  courierName: 'Delhivery',
  trackingNumber: 'DLV99001',
};

// Both jars came, one sealed; the shampoo did not.
export const ARRIVED: Return = {
  ...COLLECTING,
  status: 'RECEIVED',
  receivedAt: '2026-11-15T06:30:00.000Z',
  receivedBy: 'Asha Verma',
  checkNote: 'The shampoo was not in the parcel.',
  lines: [
    { ...ASHWAGANDHA, arrivedPacks: 2, backOnSalePacks: 1 },
    { ...SHAMPOO, arrivedPacks: 0, backOnSalePacks: 0 },
  ],
  money: { amountRupees: 898, deliveryRupees: 0, refund: null },
};

export const REFUNDED: Return = {
  ...ARRIVED,
  status: 'REFUNDED',
  money: {
    amountRupees: 898,
    deliveryRupees: 0,
    refund: {
      id: 'b9e1c3d5-7f2a-4c6e-8a0b-1d3f5a7c9e21',
      status: 'PENDING',
      createdAt: '2026-11-15T08:00:00.000Z',
      givenBackAt: null,
    },
  },
};

// The return as an Admin sees it: no money at all.
export function forAdmin(value: Return) {
  const { money: _money, ...rest } = value;
  return rest;
}

export const summaryOf = (value: Return) => ({
  id: value.id,
  reference: value.reference,
  status: value.status,
  reason: value.reason,
  orderId: value.order.id,
  orderReference: value.order.reference,
  packs: value.lines.reduce((sum, line) => sum + line.packs, 0),
  createdAt: value.createdAt,
});

export const RETURNS = (query = '') => `GET /v1/staff/returns${query}`;
export const RETURN = (value: { id: string }) =>
  `GET /v1/staff/returns/${value.id}`;
export const RETURN_STEP = (
  value: { id: string },
  step: string,
  method = 'POST',
) => `${method} /v1/staff/returns/${value.id}/${step}`;
export const PHOTO = (value: { id: string }, place: number, small = false) =>
  `GET /v1/staff/returns/${value.id}/photos/${place}${small ? '?size=small' : ''}`;
// The Returns tab's count of returns to decide.
export const TO_DECIDE = RETURNS('?status=REQUESTED&limit=100');

export const returnsOf =
  (values: Return[], nextAfter: string | null = null) =>
  () =>
    json(200, { returns: values.map(summaryOf), nextAfter });
export const returnOf = (value: object) => () => json(200, value);

// A photo as the API sends it: WebP, never kept.
export const webp = () =>
  new Response(new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]), {
    status: 200,
    headers: {
      'Content-Type': 'image/webp',
      'Cache-Control': 'private, no-store',
    },
  });
