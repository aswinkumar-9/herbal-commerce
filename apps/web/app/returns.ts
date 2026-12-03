// Sending packs of a delivered order back (part 16A, ADR 0050): what a
// return's form takes, as the API does (apps/api/src/orders/return-rules.ts
// and apps/api/src/catalog/image-processing.ts; a test compares them). The
// page in the browser and the website server both check the photos with
// these before any is sent.
import { text } from './text/en.ts';

export const RETURN_REASONS = ['DAMAGED', 'WRONG_ITEM', 'EXPIRED'] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

// Where a return stands: asked, then the shop's steps (part 16B, ADR 0051).
export const RETURN_STATUSES = [
  'REQUESTED',
  'ACCEPTED',
  'REFUSED',
  'PICKUP_BOOKED',
  'RECEIVED',
  'REFUNDED',
] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

// An order has at most 10 returns.
export const RETURNS_MOST = 10;
// What is wrong, in the customer's words: 1 to 1,000 characters.
export const NOTE_MOST = 1000;
// 1 to 3 photos, each a JPEG, PNG or WebP of at most 10 MB, of any size
// in pixels a phone makes (the owner, 2026-11-29).
export const PHOTOS_MOST = 3;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];
export const PHOTO_MOST_BYTES = 10 * 1024 * 1024;

// The largest return form the website server takes: three photos and the
// rest of the form. Every other form is far smaller (server/app.ts).
export const RETURN_FORM_MOST_BYTES =
  PHOTOS_MOST * PHOTO_MOST_BYTES + 64 * 1024;

// A photo as the form holds it, a File in the browser and on the server.
type Photo = { name: string; size: number; type: string };

// What devices call the photos the shop takes, in any case: some phones
// say image/jpg, and older Windows image/pjpeg or image/x-png.
const PHOTO_LABELS = new Set<string>([
  ...PHOTO_TYPES,
  'image/jpg',
  'image/pjpeg',
  'image/x-png',
]);

// Whether a file's device calls it a photo the shop takes, which the
// browser can show.
export const isPhotoLabel = (type: string): boolean =>
  PHOTO_LABELS.has(type.toLowerCase());

// Whether a file may be one: also when its device gives it no type, as
// some do. The website server then tells by its first bytes.
export const mayBePhoto = (type: string): boolean =>
  type === '' ||
  type.toLowerCase() === 'application/octet-stream' ||
  isPhotoLabel(type);

// What is wrong with the photos picked, beside those already added: the
// first problem, in the shop's words, or undefined.
export function photosProblem(
  picked: readonly Photo[],
  kept: number,
): string | undefined {
  const said = text.returnPage.problems;
  const total = picked.length + kept;
  if (total === 0) {
    return said.photos;
  }
  if (total > PHOTOS_MOST) {
    return said.tooManyPhotos;
  }
  for (const [index, photo] of picked.entries()) {
    const name = photoName(photo.name, kept + index + 1);
    if (!mayBePhoto(photo.type)) {
      return said.photoType(name);
    }
    if (photo.size > PHOTO_MOST_BYTES) {
      return said.photoLarge(name);
    }
  }
  return undefined;
}

// A photo's file name as the customer's device gave it, shortened, or
// "Photo 2" without one.
export function photoName(name: string, place: number): string {
  const plain = name.trim();
  if (!plain) {
    return text.returnPage.photos.unnamed(place);
  }
  return plain.length > 60 ? `${plain.slice(0, 59)}…` : plain;
}
