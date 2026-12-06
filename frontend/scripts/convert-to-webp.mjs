// scripts/convert-to-webp.mjs
import sharp from 'sharp';
import { readdir, mkdir } from 'fs/promises';
import { join } from 'path';

const INPUT_DIR  = 'C:\\Users\\sinch\\Desktop\\photography _client\\frontend\\public\\frames';
const OUTPUT_DIR = 'C:\\Users\\sinch\\Desktop\\photography _client\\frontend\\public\\frames-webp';

await mkdir(OUTPUT_DIR, { recursive: true });

const files = (await readdir(INPUT_DIR)).filter(f => f.endsWith('.jpg'));
console.log(`Converting ${files.length} JPG frames to WebP (quality 85)…`);

const CONCURRENCY = 12;

async function convertFile(file) {
  const inPath  = join(INPUT_DIR, file);
  const outName = file.replace('.jpg', '.webp');
  const outPath = join(OUTPUT_DIR, outName);
  await sharp(inPath)
    .webp({ quality: 85, effort: 2, smartSubsample: true })
    .toFile(outPath);
}

for (let i = 0; i < files.length; i += CONCURRENCY) {
  const batch = files.slice(i, i + CONCURRENCY);
  await Promise.all(batch.map(convertFile));
  process.stdout.write(`\r  Converted: ${Math.min(i + CONCURRENCY, files.length)}/${files.length}`);
}

console.log('\n✅ All frames converted to WebP!');
