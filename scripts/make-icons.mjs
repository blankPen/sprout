// Builds every app icon from design/logo-sprout.jpg — the illustrated sprout
// girl with the "Sprout" wordmark. Run with: node scripts/make-icons.mjs
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'design', 'logo-sprout.jpg');
const out = join(root, 'public', 'icons');
await mkdir(out, { recursive: true });

// Flat illustration compresses ~3x smaller as an indexed PNG with no visible loss.
const PNG = { palette: true, quality: 88, effort: 10, compressionLevel: 9 };

/** Rounded-square icon ("any" purpose): the artwork with transparent corners. */
async function roundedPng(size) {
  const art = await sharp(source).resize(size, size, { fit: 'cover' }).png(PNG).toBuffer();
  const radius = Math.round((size * 116) / 512);
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}"/></svg>`,
  );
  return sharp(art).composite([{ input: mask, blend: 'dest-in' }]).png(PNG).toBuffer();
}

/** Full-bleed square: the launcher (maskable) and iOS round the corners themselves. */
function squarePng(size) {
  return sharp(source).resize(size, size, { fit: 'cover' }).png(PNG).toBuffer();
}

for (const [name, size] of [
  ['icon-512.png', 512],
  ['icon-192.png', 192],
  ['favicon-48.png', 48],
]) {
  await writeFile(join(out, name), await roundedPng(size));
  console.log('wrote', name);
}

for (const [name, size] of [
  ['icon-maskable-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  await writeFile(join(out, name), await squarePng(size));
  console.log('wrote', name);
}

// In-app top-bar mark: a portrait crop of the girl alone, so it stays readable
// at 38–40px next to the baby's name (the wordmark is the home-screen icon).
await sharp(source)
  .extract({ left: 240, top: 95, width: 760, height: 760 })
  .resize(160, 160)
  .png(PNG)
  .toFile(join(out, 'brand-mark.png'));
console.log('wrote brand-mark.png');

const favicon = await roundedPng(64);
await writeFile(
  join(out, 'favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><image width="64" height="64" href="data:image/png;base64,${favicon.toString('base64')}"/></svg>\n`,
  'utf8',
);
console.log('wrote favicon.svg');
