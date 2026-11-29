// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Order } from './orders.server.ts';
import { Places, photoTypeOf, returnsClosed } from './returns.server.ts';
import {
  PHOTO_MOST_BYTES,
  isPhotoLabel,
  mayBePhoto,
  photoName,
  photosProblem,
} from './returns.ts';
import { text } from './text/en.ts';

// A return's photos, as the page in the browser and the website server
// both check them (part 16A, ADR 0050).
const said = text.returnPage.problems;
const photo = (name: string, type = 'image/jpeg', size = 1000) => ({
  name,
  type,
  size,
});

describe('a return’s photos', () => {
  it('are 1 to 3, counting those already added', () => {
    expect(photosProblem([], 0)).toBe(said.photos);
    expect(photosProblem([], 1)).toBeUndefined();
    expect(photosProblem([photo('a.jpg')], 2)).toBeUndefined();
    expect(photosProblem([photo('a.jpg')], 3)).toBe(said.tooManyPhotos);
    expect(
      photosProblem([photo('a.jpg'), photo('b.jpg'), photo('c.jpg')], 0),
    ).toBeUndefined();
  });

  it('are each a JPEG, PNG or WebP of at most 10 MB, the first problem named by its place', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      expect(photosProblem([photo('a', type, PHOTO_MOST_BYTES)], 0)).toBe(
        undefined,
      );
    }
    expect(
      photosProblem(
        [
          photo('fine.jpg'),
          photo('box.gif', 'image/gif'),
          photo('x.svg', 'image/svg+xml'),
        ],
        0,
      ),
    ).toBe(said.photoType('box.gif'));
    expect(
      photosProblem([photo('big.jpg', 'image/jpeg', PHOTO_MOST_BYTES + 1)], 1),
    ).toBe(said.photoLarge('big.jpg'));
    expect(photosProblem([photo('', 'text/plain')], 1)).toBe(
      said.photoType('Photo 2'),
    );
  });

  it('are taken by what their device calls them, in any case, or when it gives no type', () => {
    for (const type of [
      'image/jpeg',
      'IMAGE/JPEG',
      'image/jpg',
      'image/pjpeg',
      'image/png',
      'image/x-png',
      'image/webp',
    ]) {
      expect([type, isPhotoLabel(type), mayBePhoto(type)]).toEqual([
        type,
        true,
        true,
      ]);
    }
    for (const type of ['', 'application/octet-stream']) {
      expect([type, isPhotoLabel(type), mayBePhoto(type)]).toEqual([
        type,
        false,
        true,
      ]);
    }
    for (const type of [
      'image/heic',
      'image/heif',
      'image/gif',
      'image/svg+xml',
      'application/pdf',
      'video/mp4',
    ]) {
      expect([type, isPhotoLabel(type), mayBePhoto(type)]).toEqual([
        type,
        false,
        false,
      ]);
    }
    expect(photosProblem([photo('IMG_0042', '')], 0)).toBeUndefined();
  });

  it('are told by their first bytes on the website server, as the API tells them', async () => {
    const file = (...bytes: number[]) => new Blob([new Uint8Array(bytes)]);
    const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
    expect(await photoTypeOf(file(0xff, 0xd8, 0xff, 0xe1, 0, 0))).toBe(
      'image/jpeg',
    );
    expect(
      await photoTypeOf(
        file(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13),
      ),
    ).toBe('image/png');
    expect(await photoTypeOf(file(...ascii('RIFF\x10\0\0\0WEBPVP8 ')))).toBe(
      'image/webp',
    );
    for (const wrong of [
      file(),
      file(0xff, 0xd8),
      file(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0b),
      file(...ascii('RIFF\x10\0\0\0WAVEfmt ')),
      file(...ascii('RIFX\x10\0\0\0WEBPVP8 ')),
      file(...ascii('\0\0\0\x18ftypheic\0\0\0\0')),
      file(...ascii('GIF89a')),
      file(...ascii('%PDF-1.7')),
    ]) {
      expect(await photoTypeOf(wrong)).toBeNull();
    }
  });

  it('are named as the device named them, shortened, or by their place', () => {
    expect(photoName('  crushed-box.jpg ', 1)).toBe('crushed-box.jpg');
    expect(photoName('   ', 3)).toBe('Photo 3');
    const long = `${'a'.repeat(70)}.jpg`;
    expect(photoName(long, 1)).toBe(`${'a'.repeat(59)}…`);
    expect(photoName('b'.repeat(60), 1)).toBe('b'.repeat(60));
  });
});

describe('when packs can no longer be asked back', () => {
  it('is to the moment of the order’s returnUntil, as the API decides', () => {
    const until = Date.UTC(2026, 11, 5, 15, 18);
    const order = {
      status: 'DELIVERED',
      returnUntil: new Date(until).toISOString(),
      returns: [],
      items: [
        {
          sku: 'ASH-60',
          productName: 'Ash',
          quantity: 60,
          unit: 'CAPSULES',
          packs: 1,
        },
      ],
    } as unknown as Order;
    expect(returnsClosed(order, until - 1)).toBeNull();
    expect(returnsClosed(order, until)).toBe('over');
  });
});

describe('the places for forms being read at once', () => {
  it('gives out at most its number, and takes each back once', () => {
    const places = new Places(2);
    expect([places.take(), places.take(), places.take()]).toEqual([
      true,
      true,
      false,
    ]);
    expect(places.taken).toBe(2);
    places.give();
    expect(places.take()).toBe(true);
    places.give();
    places.give();
    places.give();
    expect(places.taken).toBe(0);
    expect(places.take()).toBe(true);
  });
});
