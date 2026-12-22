// Makes the photo of the smoke test's product (checks-shop.sql) as the API
// keeps photos: a large and a small WebP file in MEDIA_DIR (part 19,
// ADR 0056). Only for a run on GitHub, whose media folder is thrown away.
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

// The photo's file key in checks-shop.sql.
const FILE_KEY = 'c2e7a9d4-5f1b-4c8e-9a3d-6b1f4e7c2a05';

async function main() {
  const folder = path.resolve(
    process.env.MEDIA_DIR ?? 'storage/media',
    'products',
  );
  mkdirSync(folder, { recursive: true });
  const photo = sharp({
    create: {
      width: 1200,
      height: 1200,
      channels: 3,
      background: { r: 76, g: 122, b: 84 },
    },
  });
  for (const [size, width] of [
    ['large', 1200],
    ['small', 400],
  ]) {
    await photo
      .clone()
      .resize(width)
      .webp({ quality: 80 })
      .toFile(path.join(folder, `${FILE_KEY}-${size}.webp`));
  }
  console.log(`Made the photo's two files in ${folder}.`);
}

main().catch((error) => {
  console.error(`Could not make the photo: ${error.message}`);
  process.exitCode = 1;
});
