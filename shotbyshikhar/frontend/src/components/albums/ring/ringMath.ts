// Pure helpers for the ring gallery: springs, ring layout and the scroll <-> print mapping.

export type Spring = { x: number; v: number; to: number };
export const spring = (x = 0): Spring => ({ x, v: 0, to: x });

/** One semi-implicit Euler step. `ratio` 1 is critically damped, below 1 it swings. */
export function stepSpring(s: Spring, stiffness: number, ratio: number, dt: number) {
  s.v += ((s.to - s.x) * stiffness - s.v * 2 * Math.sqrt(stiffness) * ratio) * dt;
  s.x += s.v * dt;
}
/** Lands the spring on its target once the rest is invisible. Returns true while it is still moving. */
export function unsettled(s: Spring, eps = 0.0006): boolean {
  if (Math.abs(s.to - s.x) > eps || Math.abs(s.v) > eps * 8) return true;
  s.x = s.to;
  s.v = 0;
  return false;
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/* ── layout, in scene units: a 2:3 portrait print is 1 wide and 1.5 tall ── */
export const PRINT_H = 1.5;
export const PITCH = 1.27;       // arc length from one print to the next
const ARC_BELOW = 9;             // fewer prints than this hang on an arc instead of a full circle
const ARC_RADIUS = 2.7;

export type RingLayout = { closed: boolean; radius: number };
export function layoutRing(count: number): RingLayout {
  if (count < ARC_BELOW) return { closed: false, radius: ARC_RADIUS };
  return { closed: true, radius: (count * PITCH) / (2 * Math.PI) };
}

/** Distance of print i from the front, in prints. On a closed ring it wraps to the short way round. */
export function offsetFrom(i: number, pos: number, count: number, closed: boolean): number {
  let d = i - pos;
  if (closed) d -= Math.round(d / count) * count;
  return d;
}

/* ── scroll mapping ── */
const LEAD = 0.45; // extra scroll (in prints) before the first and after the last print, so both get a moment

export const scrollTurns = (count: number) => (count > 1 ? count - 1 + LEAD * 2 : 0);

/** 0..1 through the section -> position in prints. Dwells a little on each print instead of gliding past. */
export function progressToPos(p: number, count: number): number {
  const raw = clamp(p * scrollTurns(count) - LEAD, 0, count - 1);
  return raw - (0.7 * Math.sin(2 * Math.PI * raw)) / (2 * Math.PI);
}
export function posToProgress(pos: number, count: number): number {
  return count > 1 ? (clamp(pos, 0, count - 1) + LEAD) / scrollTurns(count) : 0;
}

/** Is (x, y) inside the quad a-b-c-d (in order)? Works for either winding. */
export function inQuad(x: number, y: number, q: readonly { x: number; y: number }[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (cross === 0) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}
