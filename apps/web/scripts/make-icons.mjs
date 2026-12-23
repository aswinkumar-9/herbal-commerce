// Makes the website's and the console's icons from the owner's app icon
// (part 21). Run by hand when the icon changes, from the repository's root:
//   node apps/web/scripts/make-icons.mjs "C:/dev/Application_icons/Herbal-dot_Playstore icon.png"
// It uses sharp from the API's packages, so the website gains none.
// - favicon.ico (16, 32 and 48 pixels), icon-192.png and icon-512.png: the
//   icon as drawn, its rounded corners see-through.
// - icon-maskable-192.png, icon-maskable-512.png and apple-touch-icon.png:
//   the icon at 80% on a full square of its own green. Android cuts icons to
//   its own shape, and an iPhone can't show see-through corners. The art is
//   only resized and placed, never changed (the owner's choice, 2026-12-23).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire(
  new URL('../../api/package.json', import.meta.url),
);
const sharp = require('sharp');

const source = process.argv[2];
if (!source) {
  console.error(
    'usage: node apps/web/scripts/make-icons.mjs <the app icon, a square PNG>',
  );
  process.exit(2);
}
const web = new URL('../public/', import.meta.url);
const admin = new URL('../../admin/public/', import.meta.url);

const { width, height } = await sharp(source).metadata();
if (width !== height || width < 512) {
  throw new Error(
    `the icon must be square and at least 512 pixels: it is ${width} by ${height}`,
  );
}

// Its own green: the average of the opaque pixels in a band just inside its
// edges, away from the rounded corners.
const { data, info } = await sharp(source)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const band = Math.round(width * 0.03);
const total = [0, 0, 0];
let count = 0;
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const nearEdge =
      x < band * 2 ||
      y < band * 2 ||
      x >= width - band * 2 ||
      y >= height - band * 2;
    const awayFromCorners =
      (x > width * 0.2 && x < width * 0.8) ||
      (y > height * 0.2 && y < height * 0.8);
    if (!nearEdge || !awayFromCorners) continue;
    const at = (y * width + x) * info.channels;
    if (data[at + 3] < 250) continue;
    total[0] += data[at];
    total[1] += data[at + 1];
    total[2] += data[at + 2];
    count++;
  }
}
const green = {
  r: Math.round(total[0] / count),
  g: Math.round(total[1] / count),
  b: Math.round(total[2] / count),
};

const asDrawn = (size) =>
  sharp(source).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
async function onItsGreen(size) {
  const inner = Math.round(size * 0.8);
  const icon = await sharp(source).resize(inner, inner).toBuffer();
  const placed = await sharp({
    create: { width: size, height: size, channels: 3, background: green },
  })
    .composite([{ input: icon, gravity: 'centre' }])
    .png()
    .toBuffer();
  // sharp flattens before it places, so the alpha channel goes in a second
  // pass: every pixel is opaque already.
  return sharp(placed)
    .flatten({ background: green })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// An .ico file holding PNG images, which every browser reads.
async function ico(sizes) {
  const images = await Promise.all(sizes.map(asDrawn));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((size, i) => {
    const entry = 6 + 16 * i;
    head.writeUInt8(size, entry);
    head.writeUInt8(size, entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(images[i].length, entry + 8);
    head.writeUInt32LE(offset, entry + 12);
    offset += images[i].length;
  });
  return Buffer.concat([head, ...images]);
}

const favicon = await ico([16, 32, 48]);
const files = {
  'favicon.ico': favicon,
  'icon-192.png': await asDrawn(192),
  'icon-512.png': await asDrawn(512),
  'icon-maskable-192.png': await onItsGreen(192),
  'icon-maskable-512.png': await onItsGreen(512),
  'apple-touch-icon.png': await onItsGreen(180),
};
mkdirSync(web, { recursive: true });
for (const [name, bytes] of Object.entries(files)) {
  writeFileSync(new URL(name, web), bytes);
  console.log(`apps/web/public/${name}: ${bytes.length} bytes`);
}
writeFileSync(new URL('favicon.ico', admin), favicon);
console.log(`apps/admin/public/favicon.ico: ${favicon.length} bytes`);
console.log(`its green: rgb(${green.r}, ${green.g}, ${green.b})`);
