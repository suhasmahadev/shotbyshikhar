// Build-time photo pipeline.
// Scans ../photos (one folder per album), writes resized AVIF/WebP renditions
// into public/img/, and a typed manifest into src/data/manifest.json.
// The public site never depends on a runtime API: everything is baked here.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(HERE, '..');
const PHOTOS_DIR = path.resolve(FRONTEND, '../photos');
const OUT_IMG = path.join(FRONTEND, 'public/img');
const OUT_DATA = path.join(FRONTEND, 'src/data');
const WIDTHS = [480, 800, 1200, 1800, 2400];
const EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tif', '.tiff']);

fs.mkdirSync(OUT_IMG, { recursive: true });
fs.mkdirSync(OUT_DATA, { recursive: true });

const listImages = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => EXTS.has(path.extname(f).toLowerCase())).sort()
    : [];

const slugOf = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

function altOf(file, album) {
  const base = path.basename(file, path.extname(file));
  // Descriptive names become alt text; camera names (DSC_0421, IMG-2033…) do not.
  if (/^(dsc|img|dji|pxl|mvimg|p\d|photo|image|\d+)[-_ ]?\d*$/i.test(base)) {
    return album ? `Photograph from the ${album} album` : 'Photograph by Shikhar';
  }
  const words = base.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

async function processImage(absPath, alt) {
  const buf = fs.readFileSync(absPath);
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
  // .rotate() applies EXIF orientation; metadata (EXIF incl. GPS) is stripped
  // by default on output; toColorspace keeps everything in sRGB.
  const base = sharp(buf).rotate().toColorspace('srgb');
  const meta = await base.metadata();
  const { dominant } = await base.stats();
  const fullW = meta.width;
  const fullH = meta.height;
  const widths = WIDTHS.filter((w) => w < fullW);
  if (widths.length === 0 || fullW - widths[widths.length - 1] > 100) widths.push(Math.min(fullW, 2400));

  for (const w of widths) {
    const avifOut = path.join(OUT_IMG, `${hash}-${w}.avif`);
    const webpOut = path.join(OUT_IMG, `${hash}-${w}.webp`);
    // Quality chosen for skin tones and dark fabric, not minimum size.
    if (!fs.existsSync(avifOut)) {
      await base.clone().resize({ width: w, withoutEnlargement: true }).avif({ quality: 62, effort: 4 }).toFile(avifOut);
    }
    if (!fs.existsSync(webpOut)) {
      await base.clone().resize({ width: w, withoutEnlargement: true }).webp({ quality: 78 }).toFile(webpOut);
    }
  }
  return {
    id: hash,
    alt,
    width: fullW,
    height: fullH,
    dominant: `rgb(${dominant.r},${dominant.g},${dominant.b})`,
    widths,
  };
}

async function ogImage(firstPhotoAbs) {
  // 1200x630 og:image. From a real photo when one exists; a plain black/ivory
  // typographic card until then (no stock, no generated imagery).
  const out = path.join(FRONTEND, 'public/og.jpg');
  if (firstPhotoAbs) {
    await sharp(firstPhotoAbs).rotate().toColorspace('srgb')
      .resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 82 }).toFile(out);
    return;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#000000"/>
    <text x="80" y="330" fill="#F3EEDF" font-family="Georgia, serif" font-size="88">Shot by Shikhar</text>
    <text x="80" y="408" fill="#F3EEDF" fill-opacity="0.72" font-family="Arial, sans-serif" font-size="34">Wedding and event photography, India</text>
  </svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toFile(out);
}

async function main() {
  const albums = [];
  const special = { hero: [], wall: [], about: [] };
  const byAbs = new Map(); // absolute path -> processed entry

  const folders = fs.existsSync(PHOTOS_DIR)
    ? fs.readdirSync(PHOTOS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    : [];

  const process = async (abs, alt) => {
    if (!byAbs.has(abs)) byAbs.set(abs, await processImage(abs, alt));
    return byAbs.get(abs);
  };

  for (const folder of folders.sort()) {
    const dir = path.join(PHOTOS_DIR, folder);
    const files = listImages(dir);
    if (files.length === 0) continue;
    if (folder.startsWith('_')) {
      const key = folder.slice(1).toLowerCase();
      if (key in special) {
        for (const f of files) special[key].push(await process(path.join(dir, f), altOf(f, null)));
      }
      continue;
    }
    const photos = [];
    for (const f of files) photos.push(await process(path.join(dir, f), altOf(f, folder)));
    albums.push({ slug: slugOf(folder), title: folder, photos });
  }

  // Wall: explicit _wall folder, else the first two photos of each album, up to 16.
  let wall = special.wall;
  if (wall.length === 0) {
    for (const a of albums) wall.push(...a.photos.slice(0, 2));
    wall = wall.slice(0, 16);
  }
  // Hero prints: explicit _hero folder, else the first photo of each album, 5–7.
  let hero = special.hero;
  if (hero.length === 0) hero = albums.map((a) => a.photos[0]).filter(Boolean).slice(0, 7);

  const firstAbs = [...byAbs.keys()][0] ?? null;
  await ogImage(firstAbs);

  const manifest = {
    placeholder: byAbs.size === 0,
    generatedAt: new Date().toISOString().slice(0, 10),
    hero,
    wall,
    portrait: special.about[0] ?? null,
    albums,
  };
  fs.writeFileSync(path.join(OUT_DATA, 'manifest.json'), JSON.stringify(manifest, null, 2));

  // Prune renditions whose source photo is gone.
  const live = new Set([...byAbs.values()].flatMap((e) => e.widths.flatMap((w) => [`${e.id}-${w}.avif`, `${e.id}-${w}.webp`])));
  for (const f of fs.readdirSync(OUT_IMG)) if (!live.has(f)) fs.unlinkSync(path.join(OUT_IMG, f));

  console.log(manifest.placeholder
    ? 'photos: /photos is empty — building with "photo needed" plates.'
    : `photos: ${byAbs.size} photos, ${albums.length} albums, ${wall.length} on the wall, ${hero.length} hero prints.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
