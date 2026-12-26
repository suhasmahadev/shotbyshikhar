// Pure intro timeline math (no DOM). Ported from public/shot-hero.html (phone branch), used on all sizes.
export const REVEAL_MS = 2100;
export const EXPAND_MS = 900;
export const FONT_WAIT_MAX_MS = 600;
export const HOLD_FOR_ALL_MS = 2700;   // since mount: wait for all blobs at most until here
export const CAP_MS = 3200;            // since mount: handoff starts no later than this (=> overlay gone <= ~4.1 s)
export const MARGIN = 20;
export const PILL_RATIO = 1.85;

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {           // Newton
      const err = sx(t) - x;
      if (Math.abs(err) < 1e-7) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0, hi = 1;                     // bisection fallback
    t = x;
    for (let i = 0; i < 40; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-7) break;
      if (v < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

export const E1 = cubicBezier(.5, 0, .3, 1);
export const E2 = cubicBezier(.45, 0, .3, 1);
export const E3 = cubicBezier(.4, 0, .2, 1);
export const EX = cubicBezier(.65, 0, .2, 1);   // expansion

export interface IntroLayout { vw: number; vh: number; fs: number; colW: number; H: number; cx: number; cy: number }

/** maxWord100 = widest of the two words measured at font-size 100px. */
export function layoutIntro(vw: number, vh: number, maxWord100: number): IntroLayout {
  const avail = vw - 2 * MARGIN;
  const H = Math.min(avail / PILL_RATIO, vh * 0.46);
  const colW = H * PILL_RATIO;
  const fs = Math.min(colW / (maxWord100 / 100), vh * 0.165, vw * 0.34);
  return { vw, vh, fs, colW, H, cx: vw / 2, cy: vh * 0.47 };
}

const seg = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export interface RevealFrame { w: number; h: number; gapEm: number; hairOp: number; paperOp: number }

/** t in 0..1 over REVEAL_MS. */
export function revealAt(t: number, L: IntroLayout): RevealFrame {
  const w = L.colW * seg(t, 0, 0.14);
  let h = 1.5;
  if (t > 0.14 && t <= 0.30) h = mix(1.5, 0.10 * L.H, E1(seg(t, 0.14, 0.30)));
  else if (t > 0.30 && t <= 0.58) h = mix(0.10 * L.H, 0.55 * L.H, E2(seg(t, 0.30, 0.58)));
  else if (t > 0.58) h = mix(0.55 * L.H, L.H, E3(seg(t, 0.58, 1)));
  const gapEm = t <= 0.14 ? 0.03 : t <= 0.58 ? mix(0.03, 0.06, seg(t, 0.14, 0.58)) : mix(0.06, 0.10, seg(t, 0.58, 1));
  const hairOp = 1 - seg(t, 0.14, 0.30);
  const paperOp = seg(t, 0.45, 0.78);
  return { w, h, gapEm, hairOp, paperOp };
}

/** Word offsets relative to their final (t=1) DOM position: top word moves down, bottom word moves up. */
export function wordShift(h: number, gapEm: number, L: IntroLayout): number {
  return (L.H - h) / 2 + (0.10 - gapEm) * L.fs;
}

export interface Rect { x: number; y: number; w: number; h: number; r: number }
export function pillRect(w: number, h: number, L: IntroLayout, py: number): Rect {
  return { x: L.cx - w / 2, y: py - h / 2, w, h, r: Math.min(w, h) / 2 };
}

/** e in 0..1 over EXPAND_MS (linear time). */
export function expandAt(e: number, from: Rect, L: IntroLayout): { rect: Rect; wordsOp: number; veilOp: number } {
  const k = EX(e);
  const to = { x: -2, y: -2, w: L.vw + 4, h: L.vh + 4, r: 0 };
  const rect = { x: mix(from.x, to.x, k), y: mix(from.y, to.y, k), w: mix(from.w, to.w, k), h: mix(from.h, to.h, k), r: mix(from.r, 0, k) };
  return { rect, wordsOp: 1 - seg(e, 0, 0.5), veilOp: 1 - seg(e, 0.7, 1) };
}

/** Even-odd path: full viewport minus a rounded rect (the hole). r is clamped to min(w,h)/2. */
export function holePath(vw: number, vh: number, R: Rect): string {
  const n = (v: number) => v.toFixed(2);
  const w = Math.max(0, R.w), h = Math.max(0, R.h);
  const r = Math.max(0, Math.min(R.r, w / 2, h / 2));
  const { x, y } = R;
  return (
    `M0 0H${n(vw)}V${n(vh)}H0Z ` +
    `M${n(x + r)} ${n(y)}H${n(x + w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(y + r)}` +
    `V${n(y + h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w - r)} ${n(y + h)}` +
    `H${n(x + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y + h - r)}` +
    `V${n(y + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + r)} ${n(y)}Z`
  );
}

/** The prototype's 15 paper strokes (seed 7, same PRNG and formula). */
export function paperPaths(): { d: string; sw: string; op: string }[] {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: { d: string; sw: string; op: string }[] = [];
  for (let i = 0; i < 15; i++) {
    const y0 = 380 + i * 55 + rnd() * 40;
    const d = `M-60 ${y0} C 250 ${y0 - 120 - rnd() * 80}, 420 ${y0 - 40 + rnd() * 120}, 640 ${y0 - 260 - rnd() * 60} S 980 ${y0 - 520 - rnd() * 80}, 1080 ${y0 - 620}`;
    const sw = (1.2 + rnd() * 2.7).toFixed(2);
    const op = (0.06 + rnd() * 0.1).toFixed(3);
    out.push({ d, sw, op });
  }
  return out;
}
