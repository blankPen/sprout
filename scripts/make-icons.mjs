// Draws the app icon (a measuring-stem with a new leaf) and writes every PNG size
// the manifest and iOS home screen need. Run with: node scripts/make-icons.mjs
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'icons');
await mkdir(out, { recursive: true });

const PINE = '#1E4B3F';
const CREAM = '#F8F1E2';
const LEAF = '#A9C79F';
const CORAL = '#E4633F';

/** @param {{maskable?: boolean}} opts */
function markSvg({ maskable = false } = {}) {
  const bg = maskable
    ? `<rect width="512" height="512" fill="${PINE}"/>`
    : `<rect width="512" height="512" rx="116" fill="${PINE}"/>`;
  // Artwork is laid out in a 512 box; maskable pulls it into the safe zone.
  const transform = maskable ? 'translate(256 256) scale(0.78) translate(-256 -256)' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  ${bg}
  <g transform="${transform}">
    <path d="M236 388 C236 300 232 228 228 152" fill="none" stroke="${CREAM}" stroke-width="38" stroke-linecap="round"/>
    <path d="M240 318 H270 M238 272 H262 M235 226 H266" fill="none" stroke="${PINE}" stroke-width="9" stroke-linecap="round"/>
    <path d="M246 218 C262 144 334 102 420 108 C404 186 338 234 246 218 Z" fill="${LEAF}"/>
    <path d="M262 206 C304 176 350 146 398 124" fill="none" stroke="${PINE}" stroke-width="8" stroke-linecap="round" opacity=".55"/>
    <circle cx="223" cy="140" r="38" fill="${CORAL}"/>
  </g>
</svg>`;
}

const jobs = [
  ['icon-512.png', markSvg(), 512],
  ['icon-192.png', markSvg(), 192],
  ['icon-maskable-512.png', markSvg({ maskable: true }), 512],
  ['apple-touch-icon.png', markSvg({ maskable: true }), 180],
  ['favicon-48.png', markSvg(), 48],
];
for (const [name, svg, size] of jobs) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(join(out, name));
  console.log('wrote', name);
}
await writeFile(join(out, 'favicon.svg'), markSvg(), 'utf8');
console.log('wrote favicon.svg');
