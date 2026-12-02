import { z } from 'zod';
import { apiDownload, apiRequest } from '../api/client';
import { idInPath } from '../catalog/catalog-api';
import { REFUND_STATUSES, withParams } from '../orders/orders-api';
import type { ShipmentFields } from '../orders/orders-api';

// The staff returns API (part 16B, ADR 0051): the packs customers asked to
// send back, taken a step at a time. Admins and Super Users accept or
// refuse them, book the courier's pickup and check what arrived; only a
// Super User gives the money back. Every answer is checked against these
// shapes.

const RETURNS = '/v1/staff/returns';

// Whole rupees only: the shop has no paise anywhere.
const rupees = z.number().int();
const moment = z.iso.datetime();
const name = z.string().nullable();

export const RETURN_STATUSES = [
  'REQUESTED',
  'ACCEPTED',
  'REFUSED',
  'PICKUP_BOOKED',
  'RECEIVED',
  'REFUNDED',
] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

// Only what arrived damaged, the wrong item, or past its date (ADR 0050).
export const RETURN_REASONS = ['DAMAGED', 'WRONG_ITEM', 'EXPIRED'] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

// A return in the list, naming its order by its ID and by the reference
// the customer quotes.
export const returnSummarySchema = z.object({
  id: z.string(),
  reference: z.string(),
  status: z.enum(RETURN_STATUSES),
  reason: z.enum(RETURN_REASONS),
  orderId: z.string(),
  orderReference: z.string(),
  packs: z.number().int().positive(),
  createdAt: moment,
});
export type ReturnSummary = z.infer<typeof returnSummarySchema>;
const returnPageSchema = z.object({
  returns: z.array(returnSummarySchema),
  nextAfter: z.string().nullable(),
});
export type ReturnPage = z.infer<typeof returnPageSchema>;

// A batch the order took a line's packs from: what the order still holds
// of it, and whether it has 6 months or more left, so its packs may go
// back on sale.
const takenBatchSchema = z.object({
  batchNumber: z.string(),
  expiresOn: moment,
  packs: z.number().int().nonnegative(),
  sellable: z.boolean(),
});
export type TakenBatch = z.infer<typeof takenBatchSchema>;

export const returnLineSchema = z.object({
  sku: z.string(),
  productName: z.string(),
  priceRupees: rupees,
  // Asked back.
  packs: z.number().int().positive(),
  // Counted when the parcel arrived: null until then.
  arrivedPacks: z.number().int().nonnegative().nullable(),
  backOnSalePacks: z.number().int().nonnegative().nullable(),
  batches: z.array(takenBatchSchema),
});
export type ReturnLine = z.infer<typeof returnLineSchema>;

// Super Users only: what goes back once the parcel is checked (the packs
// that arrived, with the delivery charge inside amountRupees once every
// pack of the order is back), then the refund that gives it back.
const moneySchema = z.object({
  amountRupees: rupees,
  deliveryRupees: rupees,
  refund: z
    .object({
      id: z.string(),
      status: z.enum(REFUND_STATUSES),
      createdAt: moment,
      givenBackAt: moment.nullable(),
    })
    .nullable(),
});
export type ReturnMoney = z.infer<typeof moneySchema>;

// A return, to decide on it, collect it and check it. The courier picks it
// up from the order's delivery address. Each step says when, and who took
// it.
export const returnSchema = z.object({
  id: z.string(),
  reference: z.string(),
  status: z.enum(RETURN_STATUSES),
  reason: z.enum(RETURN_REASONS),
  // The customer's own words.
  note: z.string(),
  createdAt: moment,
  order: z.object({
    id: z.string(),
    reference: z.string(),
    deliveredAt: moment.nullable(),
    deliveryChargeRupees: rupees,
    pickup: z.object({
      fullName: z.string(),
      phone: z.string(),
      line1: z.string(),
      line2: z.string().nullable(),
      city: z.string(),
      state: z.string(),
      pincode: z.string(),
    }),
  }),
  lines: z.array(returnLineSchema).min(1),
  photos: z.array(
    z.object({
      place: z.number().int().min(1).max(3),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
  ),
  decidedAt: moment.nullable(),
  decidedBy: name,
  refusalReason: z.string().nullable(),
  pickupBookedAt: moment.nullable(),
  pickupBookedBy: name,
  courierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  receivedAt: moment.nullable(),
  receivedBy: name,
  checkNote: z.string().nullable(),
  // An Admin's answer has none; a Super User's has null until received.
  money: moneySchema.nullable().optional(),
});
export type OrderReturn = z.infer<typeof returnSchema>;

export interface ReturnQuery {
  status?: ReturnStatus | undefined;
  // By when it was asked for; the API's default is oldest.
  sort?: 'oldest' | 'newest' | undefined;
  after?: string | undefined;
  limit?: number | undefined;
}

// What staff counted of one line when the parcel arrived, and which of
// those packs go back on sale, into which batch.
export interface CountedLine {
  sku: string;
  arrivedPacks: number;
  backOnSale: { batchNumber: string; packs: number }[];
}

export interface ReturnCheck {
  lines: CountedLine[];
  note?: string;
}

// One page of returns: each page's nextAfter asks for the next.
export function listReturns(query: ReturnQuery, signal?: AbortSignal) {
  const path = withParams(RETURNS, {
    status: query.status,
    sort: query.sort,
    after: query.after,
    limit: query.limit,
  });
  return apiRequest(path, { schema: returnPageSchema, signal });
}

// How many returns wait to be accepted or refused: up to 100 are counted,
// and more says there are more than that.
export async function countToDecide(signal?: AbortSignal) {
  const page = await listReturns({ status: 'REQUESTED', limit: 100 }, signal);
  return { count: page.returns.length, more: page.nextAfter !== null };
}

export function getReturn(id: string, signal?: AbortSignal) {
  return apiRequest(idInPath(RETURNS, id), { schema: returnSchema, signal });
}

function send(
  id: string,
  path: string,
  method: 'POST' | 'PATCH',
  body?: object,
) {
  return apiRequest(`${idInPath(RETURNS, id)}/${path}`, {
    method,
    ...(body ? { body } : {}),
    schema: returnSchema,
  });
}

export const acceptReturn = (id: string) => send(id, 'accept', 'POST');

// Why, in the customer's terms: they read it on their order and by email.
export const refuseReturn = (id: string, reason: string) =>
  send(id, 'refuse', 'POST', { reason });

export const bookPickup = (id: string, pickup: ShipmentFields) =>
  send(id, 'pickup', 'POST', pickup);

// A typing mistake while the courier collects it: only what changed.
export const correctPickup = (id: string, changes: Partial<ShipmentFields>) =>
  send(id, 'pickup', 'PATCH', changes);

export const markReceived = (id: string, check: ReturnCheck) =>
  send(id, 'received', 'POST', check);

// Super Users only: the money for what arrived, through Razorpay.
export const giveMoneyBack = (id: string) => send(id, 'refund', 'POST');

export type PhotoSize = 'small' | 'large';

// A photo the customer sent, as the API re-encoded it: never kept by the
// browser (the API says no-store), only by the console while it is open.
export async function returnPhoto(
  id: string,
  place: number,
  size: PhotoSize,
  signal?: AbortSignal,
): Promise<Blob> {
  const path = `${idInPath(RETURNS, id)}/photos/${place}${
    size === 'small' ? '?size=small' : ''
  }`;
  const { file } = await apiDownload(path, 'image/webp', signal);
  return file;
}
