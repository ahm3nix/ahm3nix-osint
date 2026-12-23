#!/usr/bin/env node
// Renders the home-screen and favicon rasters from `public/ahm3nix.png`.
//
// Re-run after changing the logo: `node scripts/generate-icons.mjs`. The output
// is committed, because the install icons have to exist in a plain `vite build`
// and contributors should not need an image toolchain to ship the app.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const REPO_ROOT = path.resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '..',
);
const LOGO = path.join(REPO_ROOT, 'public', 'ahm3nix.png');
const OUT_DIR = path.join(REPO_ROOT, 'public', 'icons');

/** `--bg-dark` from src/ui/styles/foundation.css, so the tile matches the app. */
const BACKGROUND = '#0a0a0f';

/**
 * Fraction of the canvas the mark is allowed to occupy.
 *
 * A maskable icon may be cropped to a circle inscribed in the middle 80% of the
 * square, so its mark stays well inside that circle; the other icons are shown
 * as drawn and only need optical breathing room.
 */
// The AHM3NIX badge is already round with its own dark margin, so it fills
// the tile; the maskable one keeps it inside the 80% safe circle.
const INSET = { normal: 1, maskable: 0.8 };

const TARGETS = [
  { file: 'icon-32.png', size: 32, inset: INSET.normal },
  { file: 'icon-180.png', size: 180, inset: INSET.normal },
  { file: 'icon-192.png', size: 192, inset: INSET.normal },
  { file: 'icon-512.png', size: 512, inset: INSET.normal },
  {
    file: 'icon-512-maskable.png',
    size: 512,
    inset: INSET.maskable,
    maskable: true,
  },
];

/**
 * The badge as a coin: the logo inside `size * inset`, cut to a circle.
 * Favicons and home-screen icons keep transparent corners; the maskable icon,
 * which a platform crops itself, sits on an opaque square.
 */
async function render(logo, { size, inset, maskable = false }) {
  const box = Math.round(size * inset);
  const circle = Buffer.from(
    `<svg width="${box}" height="${box}"><circle cx="${box / 2}" cy="${box / 2}" r="${box / 2}"/></svg>`,
  );
  const mark = await sharp(logo)
    .resize(box, box, { fit: 'cover' })
    .composite([{ input: circle, blend: 'dest-in' }])
    .png()
    .toBuffer();
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: maskable ? BACKGROUND : { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: mark, gravity: 'centre' }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

const svg = await readFile(LOGO);
await mkdir(OUT_DIR, { recursive: true });
for (const target of TARGETS) {
  await writeFile(path.join(OUT_DIR, target.file), await render(svg, target));
  console.log(`icons: wrote ${target.file} (${target.size}px)`);
}
