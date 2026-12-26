export interface CropGeom { sx: number; sy: number; sw: number; sh: number; W: number; H: number; key: string }

/** Cover-fit crop of a srcW x srcH frame into a cssW x cssH box.
 *  Backing size never exceeds source resolution (no point upscaling in the canvas; CSS/compositor does it for free)
 *  and is capped at maxBackingPx total pixels. */
export function computeCrop(
  srcW: number, srcH: number, cssW: number, cssH: number, dpr: number, maxBackingPx = 2_400_000, fx = 0.5, fy = 0.5,
): CropGeom {
  const s = Math.max(cssW / srcW, cssH / srcH);            // CSS px per source px
  const sw = Math.min(srcW, cssW / s);
  const sh = Math.min(srcH, cssH / s);
  const sx = (srcW - sw) * fx;
  const sy = (srcH - sh) * fy;
  let k = Math.min(dpr, 1 / s);                            // backing px per CSS px
  const area = cssW * k * cssH * k;
  if (area > maxBackingPx) k *= Math.sqrt(maxBackingPx / area);
  const W = Math.max(1, Math.round(cssW * k));
  const H = Math.max(1, Math.round(cssH * k));
  const r = { sx: Math.round(sx), sy: Math.round(sy), sw: Math.round(sw), sh: Math.round(sh), W, H };
  return { ...r, key: `${r.sx},${r.sy},${r.sw},${r.sh},${W},${H}` };
}

/** Max decoded bitmaps that fit a byte budget, clamped. */
export function bitmapBudget(W: number, H: number, budgetBytes: number, min = 16, max = 236): number {
  return Math.max(min, Math.min(max, Math.floor(budgetBytes / (W * H * 4))));
}
