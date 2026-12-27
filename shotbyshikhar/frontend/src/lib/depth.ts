// The hero's 3D tilt: where the stage is heading for a given scroll state, eased over 140 ms.
// Shared by useDepthStage (CSS transforms) and the phone flipbook (same tilt, in its shader).
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface Depth { rx: number; ry: number; z: number; sheenOp: number }
export const PERSPECTIVE = 1200;
export const STAGE_SCALE = 1.07;

/** vel: scroll speed in px per frame. mx, my: pointer, -1..1. p: scroll progress, 0..1. Returns true once it has settled. */
export function easeDepth(s: Depth, vel: number, mx: number, my: number, p: number, dt: number): boolean {
  const v = clamp(vel / 60, -1, 1);
  const rx = clamp(-my * 1.6 + v * 1.4 + Math.sin(p * Math.PI * 6) * 0.9, -4, 4);
  const ry = clamp(mx * 2.2 + Math.cos(p * Math.PI * 4) * 1.2, -4, 4);
  const z = 30 + p * 40 + Math.abs(v) * 30; // Spec 5.1: (30 + p*40 + |vel|*30) px

  const a = 1 - Math.exp(-Math.min(dt * 1000, 64) / 140); // Spec 5.2: 140ms (~6.6 Hz)
  s.rx += (rx - s.rx) * a;
  s.ry += (ry - s.ry) * a;
  s.z += (z - s.z) * a;
  s.sheenOp += (Math.abs(s.ry) / 4 - s.sheenOp) * a;
  return Math.abs(rx - s.rx) < 0.01 && Math.abs(ry - s.ry) < 0.01 && Math.abs(z - s.z) < 0.1
    && Math.abs(Math.abs(s.ry) / 4 - s.sheenOp) < 0.002;
}

/** Offsets of the vignette and the sheen inside a w x h stage, and the sheen's opacity. */
export function lighting(s: Depth, w: number, h: number) {
  return {
    vigX: s.ry * -6,
    vigY: s.rx * 6,
    sheenX: clamp(s.ry * 40, -0.15 * w, 0.15 * w),
    sheenY: clamp(-s.rx * 30, -0.15 * h, 0.15 * h),
    sheenOp: clamp(s.sheenOp, 0, 0.6),
  };
}
