// One-off: convert existing uploads to optimised WebP and update data/albums.json references.
// Usage: node scripts/convert-uploads-to-webp.js   (back up uploads/ and data/ first)
// Restart the backend afterwards: the store caches albums.json in memory.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { optimiseToWebp } from '../lib/images.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UPLOADS = path.join(ROOT, 'uploads');
const DB = path.join(ROOT, 'data', 'albums.json');

const db = JSON.parse(await fs.readFile(DB, 'utf8'));
let count = 0, before = 0, after = 0;
const toRemove = [];
for (const album of db.albums) {
  for (const photo of album.photos || []) {
    const m = /^\/uploads\/([^/]+)\.(png|jpe?g)$/i.exec(photo.src || '');
    if (!m) continue;
    const oldFile = path.join(UPLOADS, `${m[1]}.${m[2]}`);
    const newName = `${m[1]}.webp`;
    const buf = await fs.readFile(oldFile);
    const out = await optimiseToWebp(buf);
    await fs.writeFile(path.join(UPLOADS, newName), out);
    photo.src = `/uploads/${newName}`;
    toRemove.push(oldFile);
    count++; before += buf.length; after += out.length;
    console.log(`${m[1]}.${m[2]}  ${(buf.length / 1048576).toFixed(2)} MB -> ${(out.length / 1048576).toFixed(2)} MB`);
  }
}
const tmp = `${DB}.tmp`;
await fs.writeFile(tmp, JSON.stringify(db, null, 2) + '\n');
await fs.rename(tmp, DB);
for (const f of toRemove) await fs.rm(f, { force: true });
console.log(`Converted ${count} files: ${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB`);
