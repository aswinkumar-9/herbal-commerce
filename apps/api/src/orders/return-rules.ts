import type { ImageRules } from '../catalog/image-processing';
import type { OrderStatus } from '../generated/prisma/enums';

// The rules of a return (part 16A, ADR 0050), by the owner's choices on
// 2026-11-29: only packs that arrived damaged, are the wrong item or are
// past their date come back, asked for within 7 days of delivery, with
// photos.

// A customer may ask for 7 days after delivery, to the moment.
export const RETURN_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
// An order has at most 10 returns, as the database also says.
export const MAX_RETURNS_PER_ORDER = 10;
// Each return shows 1 to 3 photos.
export const MAX_RETURN_PHOTOS = 3;
// A photo may be of any size a phone makes (the owner, 2026-11-29): beside
// its type and its 10 MB, it may only have at most 250 megapixels, so a
// small file that claims a huge image (a "decompression bomb") cannot fill
// the memory. The largest phone cameras make 200, far over 10 MB.
export const MAX_RETURN_PHOTO_PIXELS = 250_000_000;
export const RETURN_PHOTO_RULES: ImageRules = {
  mostPixels: MAX_RETURN_PHOTO_PIXELS,
};
// Photos uploaded for an order and not sent with a return yet: at most 6,
// counted before each upload, so nobody fills the storage with photos
// never sent.
export const MAX_WAITING_PHOTOS = 6;
// A photo not sent with a return within an hour of its upload is deleted.
export const WAITING_PHOTO_MS = 60 * 60 * 1000;
// The job deletes at most this many a run; the rest wait for the next.
export const CLEAR_PHOTOS_PER_RUN = 100;
// What a customer says is wrong, in at most 1,000 characters, as the
// database also says.
export const MAX_NOTE_LENGTH = 1000;

export const NOT_RETURNABLE = 'Only a delivered order can be returned.';
export const RETURN_DAYS_OVER = `The ${RETURN_DAYS} days to return packs of this order are over.`;
export const TOO_MANY_RETURNS = `An order can have at most ${MAX_RETURNS_PER_ORDER} returns.`;
export const TOO_MANY_WAITING_PHOTOS = `At most ${MAX_WAITING_PHOTOS} photos can wait to be sent. Send the return with those already added.`;
export const PHOTO_NOT_FOUND =
  'A photo was not found, or is with another return. Add it again.';

// Until when a delivered order's packs may be asked back: 7 days after
// delivery, to the moment. None before it is delivered.
export function returnUntil(deliveredAt: Date | null): Date | null {
  return deliveredAt
    ? new Date(deliveredAt.getTime() + RETURN_DAYS * DAY_MS)
    : null;
}

// Whether a return may be asked for now: the order is delivered, and its
// 7 days are not over. Answers why not, or null.
export function whyNotReturnable(
  order: { status: OrderStatus; deliveredAt: Date | null },
  now: Date,
): string | null {
  const until = returnUntil(order.deliveredAt);
  if (order.status !== 'DELIVERED' || !until) {
    return NOT_RETURNABLE;
  }
  return now.getTime() < until.getTime() ? null : RETURN_DAYS_OVER;
}

// A return's reference: its order's, then R and its number, such as
// "7KQ2M9XDPA-R1", as the database also says.
export function returnReference(
  orderReference: string,
  number: number,
): string {
  return `${orderReference}-R${number}`;
}

// What a line asks for when more than is left: the packs left, by name.
export function tooManyPacks(productName: string, left: number): string {
  if (left === 0) {
    return `Every pack of ${productName} has been asked back already.`;
  }
  return `Only ${left} ${left === 1 ? 'pack' : 'packs'} of ${productName} can still be returned.`;
}
