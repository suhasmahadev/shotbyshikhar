// Upload validation: trust the file's bytes, not its name or the browser's MIME type.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB per image
export const MAX_FILES_PER_REQUEST = 20;

function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'avif';
  }
  return null;
}

export const MAX_IMAGE_SIDE = 2400;
export const WEBP_QUALITY = 82;

export class UploadError extends Error {}

// Auto-rotate (EXIF), cap the longest side (never upscale), re-encode as WebP.
export function optimiseToWebp(input) {
  return sharp(input)
    .rotate()
    .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY })
    .toBuffer();
}

// Saves a validated image under a random name; returns its public URL.
export async function saveImage(uploadDir, file) {
  const ext = sniff(file.buffer);
  if (!ext) throw new UploadError(`"${file.originalname}" is not a JPEG, PNG, WebP or AVIF image.`);
  let out;
  try {
    out = await optimiseToWebp(file.buffer);
  } catch {
    throw new UploadError(`"${file.originalname}" could not be read as an image.`);
  }
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}.webp`;
  await fs.writeFile(path.join(uploadDir, name), out, { flag: 'wx' });
  return `/uploads/${name}`;
}

// Removes a previously uploaded file. Only touches files inside uploadDir.
export async function removeImage(uploadDir, src) {
  if (typeof src !== 'string' || !src.startsWith('/uploads/')) return;
  const name = path.basename(src);
  if (name !== src.slice('/uploads/'.length)) return;
  await fs.rm(path.join(uploadDir, name), { force: true });
}
