// Asking to send packs of a delivered order back (part 16A, ADR 0050),
// from the API (docs/api-specification.md, "Returns"): each photo goes to
// the API on its own first, then the return names them. What the order's
// page and the return page show of it comes from the order itself.
import type { RouterContextProvider } from 'react-router';
import { z } from 'zod';
import { askAsCustomer } from './account.server.ts';
import { segment } from './api.server.ts';
import { UUID, orderSchema, whenInIndia } from './orders.server.ts';
import type { Order, OrderReturn } from './orders.server.ts';
import { packName } from './packs.ts';
import { RETURNS_MOST } from './returns.ts';
import type { PhotoType, ReturnReason } from './returns.ts';

type Context = Readonly<RouterContextProvider>;

// The API's words when packs can't be asked back, as it says them
// (apps/api/src/orders/return-rules.ts; a test compares them).
export const API_NOT_RETURNABLE = 'Only a delivered order can be returned.';
export const API_RETURN_DAYS_OVER =
  'The 7 days to return packs of this order are over.';
export const API_TOO_MANY_RETURNS = 'An order can have at most 10 returns.';
export const API_TOO_MANY_WAITING =
  'At most 6 photos can wait to be sent. Send the return with those already added.';
export const API_PHOTO_NOT_FOUND =
  'A photo was not found, or is with another return. Add it again.';
// And when it can't take a photo (apps/api/src/catalog/image-processing.ts).
export const API_PHOTO_UNREADABLE =
  'The image could not be read. It may be damaged.';
export const API_PHOTO_NOT_ITS_TYPE = 'The file is not a ';
export const API_PHOTO_HUGE = 'The image may have at most ';

// Why no more packs of the order can be asked back: not delivered (or no
// longer), its 7 days over, 10 returns already, or every pack asked back.
export type ReturnsClosed = 'notDelivered' | 'over' | 'full' | 'allAsked';

// A line of the order, with how many of its packs can still be asked
// back: those delivered, less those its returns asked for. A refused
// return's packs may be asked back again (part 16B).
export type LineLeft = {
  sku: string;
  productName: string;
  packName: string;
  delivered: number;
  left: number;
};

export function linesLeft(order: Order): LineLeft[] {
  const asked = new Map<string, number>();
  for (const { status, lines } of order.returns) {
    if (status === 'REFUSED') {
      continue;
    }
    for (const { sku, packs } of lines) {
      asked.set(sku, (asked.get(sku) ?? 0) + packs);
    }
  }
  return order.items.map((item) => ({
    sku: item.sku,
    productName: item.productName,
    packName: packName(item),
    delivered: item.packs,
    left: Math.max(0, item.packs - (asked.get(item.sku) ?? 0)),
  }));
}

// The shop's steps a return has taken (part 16B, ADR 0051), each with when,
// in India: after it was asked, accepted or refused, the courier booked,
// the packs arrived and checked, and the money sent back.
export type ReturnStepName =
  'accepted' | 'refused' | 'pickupBooked' | 'arrived' | 'refunded';
export type ReturnStep = { step: ReturnStepName; at: string; when: string };

export function returnSteps(each: OrderReturn): ReturnStep[] {
  const steps: [ReturnStepName, string | null][] = [
    [each.status === 'REFUSED' ? 'refused' : 'accepted', each.decidedAt],
    ['pickupBooked', each.pickupBookedAt],
    ['arrived', each.receivedAt],
    ['refunded', each.refund?.createdAt ?? null],
  ];
  return steps.flatMap(([step, at]) =>
    at === null ? [] : [{ step, at, when: whenInIndia(at) }],
  );
}

// Null while packs can be asked back, as the API decides: delivered, until
// its returnUntil to the moment, fewer than 10 returns, and packs left.
export function returnsClosed(
  order: Order,
  now = Date.now(),
): ReturnsClosed | null {
  if (order.status !== 'DELIVERED' || order.returnUntil === null) {
    return 'notDelivered';
  }
  if (Date.parse(order.returnUntil) <= now) {
    return 'over';
  }
  if (order.returns.length >= RETURNS_MOST) {
    return 'full';
  }
  return linesLeft(order).some((line) => line.left > 0) ? null : 'allAsked';
}

// Which of the API's refusals (409) closes the returns, if one does.
export function closedBy(message: string | undefined): ReturnsClosed | null {
  if (message === API_NOT_RETURNABLE) {
    return 'notDelivered';
  }
  if (message === API_RETURN_DAYS_OVER) {
    return 'over';
  }
  return message === API_TOO_MANY_RETURNS ? 'full' : null;
}

// What a photo the API refused (400) needs, by the API's words for it.
export type PhotoRefused = 'type' | 'unreadable' | 'huge' | 'other';

export function photoRefused(message: string | undefined): PhotoRefused {
  if (message === API_PHOTO_UNREADABLE) {
    return 'unreadable';
  }
  if (message?.startsWith(API_PHOTO_NOT_ITS_TYPE)) {
    return 'type';
  }
  return message?.startsWith(API_PHOTO_HUGE) ? 'huge' : 'other';
}

// What a photo is by its first bytes, whatever its device called it, as
// the API tells (apps/api/src/catalog/image-processing.ts): a JPEG, PNG or
// WebP, or null for anything else.
export async function photoTypeOf(photo: Blob): Promise<PhotoType | null> {
  const bytes = new Uint8Array(await photo.slice(0, 12).arrayBuffer());
  const startsWith = (...first: number[]) =>
    first.every((byte, index) => bytes[index] === byte);
  const latin = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (startsWith(0xff, 0xd8, 0xff)) {
    return 'image/jpeg';
  }
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return 'image/png';
  }
  return latin(0, 4) === 'RIFF' && latin(8, 12) === 'WEBP'
    ? 'image/webp'
    : null;
}

// How long the website waits for the API to take a photo: it checks one
// customer photo at a time, with up to 10 waiting their turn.
export const PHOTO_TIMEOUT_MS = 30_000;

const photoSchema = z.object({ id: z.string().regex(UUID) });

// One photo, as the body itself, with the type its first bytes show.
export async function sendReturnPhoto(
  request: Request,
  context: Context,
  orderId: string,
  photo: Blob,
  type: PhotoType,
) {
  return askAsCustomer(
    request,
    context,
    {
      method: 'POST',
      path: `me/orders/${segment(orderId)}/return-photos`,
      upload: { type, data: photo },
      timeoutMs: PHOTO_TIMEOUT_MS,
    },
    photoSchema,
  );
}

export type ReturnAsked = {
  reason: ReturnReason;
  note: string;
  lines: { sku: string; packs: number }[];
  photoIds: string[];
};

// The return itself. The answer is the order, with it last in its returns.
export async function askReturn(
  request: Request,
  context: Context,
  orderId: string,
  asked: ReturnAsked,
) {
  return askAsCustomer(
    request,
    context,
    {
      method: 'POST',
      path: `me/orders/${segment(orderId)}/returns`,
      body: asked,
    },
    orderSchema,
  );
}

// At most this many return forms are read at once on this website server:
// each holds its photos in memory while it is sent on, up to 30 MB. Any
// more are asked to try again in a minute.
export const RETURN_FORMS_AT_ONCE = 4;

export class Places {
  readonly most: number;
  #taken = 0;

  constructor(most: number) {
    this.most = most;
  }

  get taken(): number {
    return this.#taken;
  }

  take(): boolean {
    if (this.#taken >= this.most) {
      return false;
    }
    this.#taken += 1;
    return true;
  }

  give(): void {
    this.#taken = Math.max(0, this.#taken - 1);
  }
}

export const returnForms = new Places(RETURN_FORMS_AT_ONCE);
