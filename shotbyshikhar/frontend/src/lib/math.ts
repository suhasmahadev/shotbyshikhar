// Pure math helpers
export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export function clamp01(v: number) {
  return clamp(v, 0, 1);
}

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function damp(current: number, target: number, rate: number, dt: number) {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}

export function smoothstep(lo: number, hi: number, x: number) {
  const t = clamp01((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}

export function coverDest(
  imgW: number, imgH: number,
  canW: number, canH: number
): [number, number, number, number] {
  const scale = Math.max(canW / imgW, canH / imgH);
  const dw = imgW * scale;
  const dh = imgH * scale;
  const dx = (canW - dw) / 2;
  const dy = (canH - dh) / 2;
  return [dx, dy, dw, dh];
}
