// Usage: npm run import-photos
// Imports photos dropped into backend/import/<Album title>/ into the matching albums.
// Safe to re-run: files already imported (same bytes) are skipped. Originals are left in place.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createStore } from '../lib/store.js';
import { createDiskStorage } from '../lib/storage.js';
import { saveImage } from '../lib/images.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IMPORT_DIR = path.join(ROOT, 'import');
const DATA_DIR = path.join(ROOT, 'data');
const RECORD_FILE = path.join(DATA_DIR, 'imported.json');
const IMAGE_EXT = /\.(jpe?g|png|webp|avif)$/i;

const normalise = (title) => title.toLowerCase().replace(/[\s-]+/g, '');
const byName = (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true });

// SHA-256 of a file's bytes -> id of the photo it became.
async function loadRecord() {
  try {
    return JSON.parse(await fs.readFile(RECORD_FILE, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

async function saveRecord(record) {
  const tmp = `${RECORD_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(record, null, 2));
  await fs.rename(tmp, RECORD_FILE);
}

async function importFile(store, albumId, filePath, buffer) {
  const src = await saveImage(storage, { buffer, originalname: path.basename(filePath) });
  try {
    return await store.mutate((data) => {
      const album = data.albums.find((a) => a.id === albumId);
      const photo = { id: store.newId('ph'), src, caption: '' };
      album.photos.push(photo);
      if (!album.coverId) album.coverId = photo.id;
      return photo.id;
    });
  } catch (err) {
    await storage.removeImage(src);
    throw err;
  }
}

await fs.mkdir(IMPORT_DIR, { recursive: true });

const storage = createDiskStorage(ROOT); // always the local files, even if a Blob token is set
const store = createStore(storage);
const albums = await store.all();
const record = await loadRecord();
const folders = (await fs.readdir(IMPORT_DIR, { withFileTypes: true })).filter((e) => e.isDirectory()).sort(byName);
const totals = { imported: 0, skipped: 0, failed: 0 };

if (!folders.length) console.log(`No album folders found in ${IMPORT_DIR}`);

for (const folder of folders) {
  const album = albums.find((a) => normalise(a.title) === normalise(folder.name));
  if (!album) {
    console.log(`${folder.name}: no album with this title, folder skipped`);
    continue;
  }

  const dir = path.join(IMPORT_DIR, folder.name);
  const files = (await fs.readdir(dir, { withFileTypes: true }))
    .filter((e) => e.isFile() && IMAGE_EXT.test(e.name))
    .sort(byName);
  let imported = 0;
  let skipped = 0;
  const failures = [];

  for (const file of files) {
    const filePath = path.join(dir, file.name);
    let photoId;
    let hash;
    try {
      const buffer = await fs.readFile(filePath);
      hash = crypto.createHash('sha256').update(buffer).digest('hex');
      if (Object.hasOwn(record, hash)) {
        skipped += 1;
        continue;
      }
      photoId = await importFile(store, album.id, filePath, buffer);
    } catch (err) {
      failures.push(`${file.name}: ${err.message}`);
      continue;
    }
    // Outside the try: if the record cannot be saved, stop rather than risk duplicates next run.
    record[hash] = photoId;
    await saveRecord(record);
    imported += 1;
  }

  const total = (await store.all()).find((a) => a.id === album.id).photos.length;
  console.log(
    `${album.title}: ${imported} imported, ${skipped} skipped (already imported), ${failures.length} failed, album now has ${total}`,
  );
  for (const f of failures) console.log(`  failed - ${f}`);
  totals.imported += imported;
  totals.skipped += skipped;
  totals.failed += failures.length;
}

console.log(`Done: ${totals.imported} imported, ${totals.skipped} skipped, ${totals.failed} failed.`);
