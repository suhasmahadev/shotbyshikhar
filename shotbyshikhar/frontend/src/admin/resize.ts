// Shrinks big photos in the browser before upload: Vercel rejects request bodies over 4.5 MB.
// The server still validates and re-encodes whatever it receives.

const TARGET_BYTES = 3.5 * 1024 * 1024;

// Each step is tried only if the previous result is still too large.
const STEPS = [
  { side: 2400, quality: 0.9 },
  { side: 2400, quality: 0.8 },
  { side: 2000, quality: 0.8 },
  { side: 1600, quality: 0.75 },
];

/** Returns the file itself when it is small enough, otherwise a smaller JPEG copy. */
export async function prepareForUpload(file: File): Promise<File> {
  if (file.size <= TARGET_BYTES) return file;
  const image = await decode(file);
  try {
    const { width, height } = image instanceof ImageBitmap ? image : { width: image.naturalWidth, height: image.naturalHeight };
    for (const { side, quality } of STEPS) {
      const blob = await toJpeg(image, width, height, side, quality);
      if (blob && blob.size <= TARGET_BYTES) {
        return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' });
      }
    }
  } finally {
    if (image instanceof ImageBitmap) image.close();
  }
  throw new Error(`"${file.name}" could not be made small enough to upload.`);
}

// Both routes apply the camera's EXIF rotation.
async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch { /* older engines: take the <img> route below */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error(`"${file.name}" could not be read as an image.`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toJpeg(image: CanvasImageSource, width: number, height: number, side: number, quality: number) {
  const k = Math.min(1, side / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not resize the photo.');
  ctx.fillStyle = '#fff'; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
}
