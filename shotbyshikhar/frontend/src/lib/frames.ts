export const SOURCE_FRAMES = 236;
export const SRC_W = 1080;
export const SRC_H = 1920;
const FOLDER = '/frames-webp/';

/** Phone profile: coarse pointer and a small physical screen (stable across rotation). Evaluated once. */
export const IS_PHONE: boolean =
  typeof window !== 'undefined' &&
  window.matchMedia('(pointer: coarse)').matches &&
  Math.min(screen.width, screen.height) <= 820;

/** Mobile set = every 2nd existing file (no new assets; the source is already 1080 wide). Set to 1 to disable. */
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

export function frameUrl(index: number): string {
  const file = Math.min(SOURCE_FRAMES, index * FRAME_STRIDE + 1);
  return `${FOLDER}ezgif-frame-${String(file).padStart(3, '0')}.webp`;
}
