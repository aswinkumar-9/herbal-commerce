import { SHOP_CANVAS } from '@herbal/design';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { text } from './text/en.ts';

// The web app manifest (part 21) is a plain file in public/, as JSON holds
// no comments: these tests keep it true to the shop's name, its words and
// the design system's colours, and check the icons it names.
const publicFile = (name: string) =>
  readFileSync(join(import.meta.dirname, '..', 'public', name));

const manifest = JSON.parse(publicFile('manifest.webmanifest').toString()) as {
  [key: string]: unknown;
  icons: { src: string; sizes: string; type: string; purpose: string }[];
};

// A PNG's width, height and colour type, from its header (IHDR).
function png(name: string) {
  const bytes = publicFile(name);
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    // 2 is RGB with no alpha: nothing see-through.
    colourType: bytes.readUInt8(25),
  };
}

describe('the web app manifest', () => {
  it('opens the shop on its own, from its home page, under its name', () => {
    expect(manifest).toMatchObject({
      id: '/',
      name: text.shop.name,
      short_name: text.shop.name,
      description: text.home.description,
      lang: 'en',
      dir: 'ltr',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      categories: ['shopping'],
    });
  });

  it('takes its colours from the design system: the light page', () => {
    expect(manifest['background_color']).toBe(SHOP_CANVAS.light);
    expect(manifest['theme_color']).toBe(SHOP_CANVAS.light);
  });

  it('names the icon as drawn and on its own green, each at 192 and 512 pixels', () => {
    expect(
      manifest.icons.map(({ src, sizes, purpose }) => [src, sizes, purpose]),
    ).toEqual([
      ['/icon-192.png', '192x192', 'any'],
      ['/icon-512.png', '512x512', 'any'],
      ['/icon-maskable-192.png', '192x192', 'maskable'],
      ['/icon-maskable-512.png', '512x512', 'maskable'],
    ]);
    for (const icon of manifest.icons) {
      const size = Number(icon.sizes.split('x')[0]);
      expect(icon.type).toBe('image/png');
      const drawn = png(icon.src.slice(1));
      expect([drawn.width, drawn.height]).toEqual([size, size]);
      // Android cuts a maskable icon to its own shape: no corner of it may
      // be see-through.
      if (icon.purpose === 'maskable') {
        expect(drawn.colourType).toBe(2);
      }
    }
  });

  it('has the iPhone’s icon at 180 pixels, with nothing see-through', () => {
    expect(png('apple-touch-icon.png')).toEqual({
      width: 180,
      height: 180,
      colourType: 2,
    });
  });
});
