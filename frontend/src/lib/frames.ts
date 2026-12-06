// Frame list — 236 WebP frames (converted from JPG, same clarity ~40% smaller)
export const TOTAL_FRAMES = 236;
const FOLDER = '/frames-webp/';

export function frameUrl(index: number): string {
  const n = String(index + 1).padStart(3, '0');
  return `${FOLDER}ezgif-frame-${n}.webp`;
}

// Fallback JPG if WebP not decoded yet
export function frameUrlJpg(index: number): string {
  const n = String(index + 1).padStart(3, '0');
  return `/frames/ezgif-frame-${n}.jpg`;
}
