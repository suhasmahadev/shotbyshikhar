export const SOURCE_FRAMES = 236;
/** Phone profile: coarse pointer and a small physical screen (stable across rotation). Evaluated once. */
export const IS_PHONE: boolean =
  typeof window !== 'undefined' &&
  window.matchMedia('(pointer: coarse)').matches &&
  Math.min(screen.width, screen.height) <= 820;

/** Frame sets built from frames-src/ by scripts/optimize-frames.mjs. SRC_W x SRC_H is the size of the set in use. */
const FOLDER = IS_PHONE ? '/frames-phone-v1/' : '/frames-desktop-v1/';
export const SRC_W = IS_PHONE ? 720 : 1080;
export const SRC_H = IS_PHONE ? 1280 : 1920;

/** Phones play every 2nd file. Set to 1 to disable. */
export const MOBILE_STRIDE = 2;
export const FRAME_STRIDE = IS_PHONE ? MOBILE_STRIDE : 1;
export const TOTAL_FRAMES = Math.ceil(SOURCE_FRAMES / FRAME_STRIDE);   // 236 desktop, 118 phone

/** Scroll distance per playable frame. */
export const PX_PER_FRAME = IS_PHONE ? 18 : 14;
export const SCRUB_PX = (TOTAL_FRAMES - 1) * PX_PER_FRAME;             // 3290 desktop, 2106 phone

/** Cover-crop focal point (0..1). 0.5/0.5 = current centred crop. */
export const FOCAL_X = 0.5;
export const FOCAL_Y = 0.5;

/** Frames that must be decoded before the hero is revealed / the intro hands off. */
export const CRITICAL_FRAMES = 10;
/** Reduced-motion key still (index into the playable set). */
export const KEY_STILL_FRAME = 0;

/** URL of a source file by its number (1..236). Odd numbers are also in the phone scrub set, so they come from cache. */
export function frameFileUrl(file: number): string {
  return `${FOLDER}ezgif-frame-${String(file).padStart(3, '0')}.webp`;
}

/** URL of a playable frame by its index in the scrub. */
export function frameUrl(index: number): string {
  return frameFileUrl(Math.min(SOURCE_FRAMES, index * FRAME_STRIDE + 1));
}
