// Builds the two hero frame sets that ship to visitors from the full-size originals in frames-src/.
// Runs before `npm run dev` and `npm run build`; frames that are already up to date are skipped.
//
// The output folders are served with a one-year immutable cache and the file names carry no hash,
// so when frames-src/ or the settings below change, bump the version suffix (-v1 -> -v2) here,
// in src/lib/frames.ts and in index.html.
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'frames-src');
const SETS = [
  { dir: 'frames-phone-v1', width: 720, quality: 68 },
  { dir: 'frames-desktop-v1', width: 1080, quality: 70 },
];

const mtime = path => stat(path).then(s => s.mtimeMs, () => 0);

const files = (await readdir(SRC)).filter(f => f.endsWith('.webp'));
const jobs = [];
for (const set of SETS) {
  const outDir = join(ROOT, 'public', set.dir);
  await mkdir(outDir, { recursive: true });
  for (const file of files) jobs.push({ ...set, from: join(SRC, file), to: join(outDir, file) });
}

const stale = (await Promise.all(
  jobs.map(async job => ((await mtime(job.to)) > (await mtime(job.from)) ? null : job)),
)).filter(Boolean);

if (stale.length === 0) {
  console.log(`hero frames: ${jobs.length} up to date`);
} else {
  const { default: sharp } = await import('sharp'); // loaded only when there is work to do
  const started = Date.now();
  const queue = [...stale];
  const worker = async () => {
    for (let job = queue.pop(); job; job = queue.pop()) {
      const tmp = `${job.to}.tmp`; // write then rename: an interrupted run never leaves a half frame
      try {
        await sharp(job.from)
          .resize({ width: job.width, withoutEnlargement: true })
          .webp({ quality: job.quality, effort: 5, smartSubsample: true })
          .toFile(tmp);
        await rename(tmp, job.to);
      } catch (err) {
        await rm(tmp, { force: true });
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, availableParallelism()) }, worker));
  console.log(`hero frames: built ${stale.length} of ${jobs.length} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
