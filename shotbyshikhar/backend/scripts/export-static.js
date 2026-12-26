// Copies the album data and photos into frontend/public/photos/ so a static host
// (Vercel, which does not run this backend) can show them.
// Run after adding or changing photos, then commit frontend/public/photos/.
//   npm run export-photos
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uploads = path.join(root, 'uploads');
const out = path.resolve(root, '..', 'frontend', 'public', 'photos');

const { albums } = JSON.parse(await fs.readFile(path.join(root, 'data', 'albums.json'), 'utf8'));
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(out, { recursive: true });

let copied = 0;
for (const album of albums) {
  for (const photo of album.photos) {
    const name = path.basename(photo.src);
    await fs.copyFile(path.join(uploads, name), path.join(out, name));
    photo.src = `/photos/${name}`;
    copied++;
  }
}
await fs.writeFile(path.join(out, 'albums.json'), JSON.stringify({ albums }));
console.log(`Exported ${copied} photos in ${albums.length} albums to ${out}`);
