// Frame list — 236 WebP frames (converted from JPG, same clarity ~40% smaller)
export const TOTAL_FRAMES = 236;
// Fixed source asset size (portrait)
export const SRC_W = 1080;
export const SRC_H = 1920;
const FOLDER = '/frames-webp/';

export function frameUrl(index: number): string {
  const n = String(index + 1).padStart(3, '0');
  return `${FOLDER}ezgif-frame-${n}.webp`;
}
