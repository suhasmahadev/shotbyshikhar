# Plan: smoothness (scroll + animation jank)

Owner ask: "make the website more and more smoother". Scope is the React + Vite site in `shotbyshikhar/frontend`.
Keep the charcoal/ivory liquid-glass look. The coder should not need to explore; every change below names a file and a selector or function.
Dev server is already running at http://localhost:5174. Do not start or stop it. The backend runs at :8787 and is proxied.

Note: `hx` is not installed in this repo, so design decisions are recorded in the "Decisions" section at the end, not via `hx decision add`.

---

## 1. What was measured (2026-12-08, Chromium 1243 via playwright-core, viewport 1536x864)

The scroll probe (Appendix A) sends 90 wheel steps of 60 px through the hero and records a trace. Times are summed per thread over about 3 s of scrolling, at DPR 2, with no CPU throttle.

| Variant (CSS injected) | Renderer `BeginMainFrame` | GPU `FinishPaintRenderPass` | Viz `DrawRenderPass` | Renderer `GpuImageDecodeCache::UploadImage` |
|---|---|---|---|---|
| baseline | 6051 ms | 3185 ms | 1821 ms | ~890 ms |
| no backdrop-filter anywhere | 4862 | **1064** | below top 40 | 959 |
| hero stage flat (no 3D) + sheen `mix-blend-mode: normal` | **3941** | 1544 | **836** | 793 |
| hero canvas hidden | **2433** | 1683 | 913 | **gone** |

CPU profile with 4x throttle (JS self time): `useFrameSequence tick` 857 ms, `Navbar onScroll` 510 ms, React `prepareFreshStack`/`run` about 680 ms (re-renders every frame), `FrameDebugHud tick` 113 ms, `matchMedia` 46 ms. `Document::UpdateStyleAndLayout` (forced sync layout from JS) is about 1.0 to 1.3 s in every variant. Over 90 wheel steps there were 737 style recalcs and 225 layouts, which is several per frame.

Frame assets: 236 WebP frames at **1080x1920 (portrait)**, 22 MB on disk. **49 of them are byte-identical duplicates** (187 unique). Each decoded `ImageBitmap` is 8.3 MB, so all 236 together are about **1.96 GB** of decoded pixels. The app also has a stray dev counter bug: the HUD shows `237/236` decoded, because StrictMode double-mounts the effect and frame 0 is fetched and decoded twice.

## 2. Root causes, ranked

1. **Hero canvas does far too much pixel work every frame** (`src/hooks/useFrameSequence.ts`).
   - The canvas backing store is `clientWidth*DPR x clientHeight*DPR`, which is 3072x1728 (5.3 MP) at DPR 2.
   - Every frame it draws two full 1080x1920 bitmaps, scaled up 2.8x, for the crossfade.
   - On a landscape screen only the middle 1080x607 strip of each portrait frame is visible, so most of each draw is thrown away.
   - 1.96 GB of decoded bitmaps can't stay resident on the GPU. Chrome re-uploads them on draw (`GpuImageDecodeCache::UploadImage` runs on the renderer main thread).
   - Hiding the canvas cut main-frame time by 60%.
2. **backdrop-filter render passes over a surface that repaints every frame.** The fixed navbar (`blur(24px) saturate(180%) brightness(1.1)`), a nested `.nav-cta` backdrop inside it, and the dev HUD (`blur(16px) saturate(160%)`) all sit on top of the canvas. That forces a fresh backdrop read and blur every frame. Removing backdrop-filter cut GPU `FinishPaintRenderPass` by 67%. Several other glass surfaces blur a flat solid colour (Services cards on `--charcoal`, Contact submit on `--black`, pills on the opaque album tint), so their blur costs GPU time and changes nothing on screen.
3. **The 3D depth stage plus a `mix-blend-mode: screen` sheen** (`useDepthStage.ts`, `HeroScroll.css`):
   - `.hero-stage` has `transform-style: preserve-3d` and a perspective rotate rewritten every frame, forever, even when the hero is off screen.
   - The 160%-size `.hero-sheen` with a blend mode forces an extra render pass over the full viewport.
   - Removing both cut main-frame time by 35% and Viz draw by 54%.
4. **Main-thread churn every frame:**
   - Forced sync layout, in this order. `FrameDebugHud` writes `textContent`, then `useFrameSequence` reads `canvas.clientWidth/clientHeight`. `Navbar` reads `window.scrollY` in a scroll handler.
   - `window.matchMedia('(pointer: coarse)')` is called on every tick.
   - React setState runs every frame: `HeroScroll` calls `setScrolled(true)` every tick, and `Navbar` calls `setScrolled`/`setHidden` on every scroll event.
   - The shared ticker never pauses hero work while the hero is off screen.
5. **The dev HUD itself costs frames.** It writes text every frame, adds a backdrop blur over the canvas, and causes the forced layout above. The 21 to 26 fps the owner saw was measured with the HUD on.
6. **Albums section:**
   - The carousel writes the `--drag` custom property on `<section>` every frame. That invalidates style for the whole section subtree.
   - `.albums-ambient img` has `filter: blur(56px)` on a 140%-wide layer that moves every frame.
   - Cards get a fresh `filter: blur(Npx)` value every frame (`depthBlur`).
   - `giantIn` animates `letter-spacing` (layout) and `filter` on 280 px text each time the album changes.
   - Covers are raw 1 to 4 MB PNGs (1055x1491).
7. **Album open transition** (`AlbumDetail.tsx`):
   - GSAP tweens `left/top/width/height` (layout every frame) on an element with an animated `backdrop-filter` radius.
   - The whole full-screen content layer goes through an SVG `feTurbulence` + `feDisplacementMap` filter whose `scale` is animated for 1.1 s. That is CPU-rasterised and recomputed every frame.
8. **Minor items:**
   - `.hero-shimmer` keeps an infinite `background-position` animation running after it's hidden.
   - The index.html preload of frame 001 is `as="image"`, but the hook loads it with `fetch()`, so it downloads twice.
   - Lenis CSS is not imported.
   - Durations and curves are scattered literals.
   - Reduced-motion handling is partial.

Smooth inertial scroll **already exists**. Lenis 1.3.29 is driven from the shared ticker (`src/lib/scrollStore.ts`, `lerp: 0.12`). The jank comes from frame cost, not from missing smoothing. Section P2-4 below only tunes Lenis.

---

## 3. Fixes, prioritised

Legend: Impact = expected effect on scroll frame time in the hero. Risk = chance of visual or behaviour regression.

### P0-1 Rebuild the frame-sequence renderer to draw at source resolution and bound memory
Files: `src/hooks/useFrameSequence.ts` (rewrite internals; same exported hook name and options), new `src/lib/frameGeometry.ts`, `src/lib/frames.ts`, `index.html`.
Impact: very high (removes the per-frame GPU uploads and about 85% of canvas fill). Risk: medium (core hero code). Keep the public API so `HeroScroll.tsx` changes stay small.

**New file `src/lib/frameGeometry.ts`:**
```ts
export interface CropGeom { sx: number; sy: number; sw: number; sh: number; W: number; H: number; key: string }

/** Cover-fit crop of a srcW x srcH frame into a cssW x cssH box.
 *  Backing size never exceeds source resolution (no point upscaling in the canvas; CSS/compositor does it for free)
 *  and is capped at maxBackingPx total pixels. */
export function computeCrop(
  srcW: number, srcH: number, cssW: number, cssH: number, dpr: number, maxBackingPx = 2_400_000,
): CropGeom {
  const s = Math.max(cssW / srcW, cssH / srcH);            // CSS px per source px
  const sw = Math.min(srcW, cssW / s);
  const sh = Math.min(srcH, cssH / s);
  const sx = (srcW - sw) / 2;
  const sy = (srcH - sh) / 2;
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
```
Expected values (these go in the unit tests):
- `computeCrop(1080,1920,1536,864,2)` → `{sw:1080, sh:608, W:1080, H:608}`. `sh`/`H` may be 607 or 608 because of rounding, so assert ±1.
- `computeCrop(1080,1920,390,844,3)` → `sw≈887, sh=1920, W≈887, H≈1920`.
- `computeCrop(1080,1920,3840,2160,1)` → `W=1080, H≈608`.
- `computeCrop(1080,1920,1080,1920,1)` → `sx=0, sy=0, sw=1080, sh=1920, W=1080, H=1920`.
- Cap case: `computeCrop(4000,4000,2000,2000,2, 1_000_000)` → `W*H <= 1_000_000` (±1%).
- `bitmapBudget(1080,608,192e6)` → `73`. `bitmapBudget(887,1920,96e6)` → `16` (min clamp).

**`useFrameSequence.ts` design. Keep the exported `FrameDebugStats` and `UseFrameSequenceOptions`, and add one option:**
```ts
interface UseFrameSequenceOptions {
  canvasRef; scrollProgress; enabled?; onFirstFrame?; debugStatsRef?;
  activeRef?: React.RefObject<boolean>;   // NEW: when false, tick returns immediately (hero off screen)
}
```
Internals:
1. **Move all per-run state inside the effect.** Use local arrays: `blobs: (Blob|null)[]`, `bitmaps: (ImageBitmap|null)[]`, `bitmapKey: (string|null)[]`, `fetching: boolean[]`, `decoding: boolean[]`. This keeps StrictMode and HMR from sharing stale or closed bitmaps between runs. Create one `AbortController` per run, pass `signal` to every `fetch`, and `abort()` it in cleanup. In cleanup, `close()` every bitmap and set a `disposed = true` flag. Every promise continuation checks it first and calls `bm.close()` if disposed. This fixes the `237/236` double count and avoids drawing closed bitmaps (`InvalidStateError`).
2. **Two-stage pipeline.**
   - Stage A fetches compressed blobs for all 236 frames. Use the existing priority order (warm set, then distance from the lead frame) with `MAX_CONCURRENT = 6`. Keep every blob; together they're about 22 MB.
   - Stage B decodes cropped and resized bitmaps from blobs with `MAX_DECODE = 3` in flight:
     ```ts
     createImageBitmap(blob, g.sx, g.sy, g.sw, g.sh, { resizeWidth: g.W, resizeHeight: g.H, resizeQuality: 'medium' })
     ```
     Each result is stored with `bitmapKey[i] = g.key`.
3. **Source size.** Read it once from the first decoded frame 0. Decode it first without a crop, read `width/height`, then close it and re-decode with the crop. Alternatively hard-code `SRC_W = 1080, SRC_H = 1920` in `src/lib/frames.ts` and export them. Choose the hard-code; it's simpler, and the frames are a fixed asset.
4. **Geometry from a ResizeObserver, not per tick.** On mount, `new ResizeObserver(([e]) => { cssW = e.contentRect.width; cssH = e.contentRect.height; scheduleGeom(); })` observes the canvas. `scheduleGeom()` debounces 120 ms. It then recomputes `g = computeCrop(SRC_W, SRC_H, cssW, cssH, Math.min(devicePixelRatio, 2))`. If `g.key` changed, it sets `canvas.width = g.W; canvas.height = g.H` and recomputes `maxBitmaps = bitmapBudget(g.W, g.H, isCoarse ? 96e6 : 192e6)`. Stale bitmaps (with an old key) stay usable; they are drawn scaled (see 6) until re-decoded. Delete the `clientWidth/clientHeight` reads from the tick.
5. **Decoded window (LRU by distance).** Each tick, once `dampedPos` is known, compute the wanted set. That is the `maxBitmaps` frames nearest the lead frame, biased 70% ahead in the scroll direction (`dir = sign(speed) || 1`). The decode queue holds wanted frames that have a blob and lack a bitmap with the current key, nearest first. Recompute it only when `leadFrame` changes (as today). Eviction: when `decodedCount > maxBitmaps`, `close()` and null the bitmaps farthest from `pos`, but never `base` or `next`.
6. **Draw.** Get the context once: `ctx = canvas.getContext('2d', { alpha: false })`. `alpha:false` lets the compositor treat the canvas as opaque.
   ```ts
   function blit(bm: ImageBitmap) {
     if (bm.width === canvas.width && bm.height === canvas.height) ctx.drawImage(bm, 0, 0);
     else ctx.drawImage(bm, 0, 0, canvas.width, canvas.height);   // stale geometry: scale, still correct framing
   }
   ```
   Keep the 64-step crossfade and the `lastPair` early-out. Remove `clearRect` (opaque canvas, full overwrite). `nearestDecoded()` stays as the fallback.
   Stale-bitmap framing: a stale bitmap was cropped for an older aspect. On an aspect change it looks slightly stretched for up to about 150 ms during re-decode. That's acceptable.
7. **Per-tick cleanup.**
   - Compute `isCoarse` once in the effect from `matchMedia('(pointer: coarse)')` and update it on its `change` event. Don't call `matchMedia` in tick.
   - `if (activeRef && !activeRef.current) return;` goes first in tick.
   - Debug stats are only written when `debugStatsRef` is given (as today).
8. **Preload fix** in `index.html`: replace the image preload with
   `<link rel="preload" href="/frames-webp/ezgif-frame-001.webp" as="fetch" crossorigin="anonymous" fetchpriority="high" />`. With `as="fetch"`, the preload is reused by `fetch()`.
9. Optional, low value: skip the 49 duplicate frames with a build manifest. **Not in this plan** (see Decisions).

Acceptance:
- Memory: with the hero fully scrolled, DevTools > Memory > "ImageBitmap"/GPU stays under about 250 MB on desktop. Today it's about 2 GB.
- The probe in Appendix A at DPR 2 shows `GpuImageDecodeCache::UploadImage` under 150 ms (today about 890 ms).
- The HUD decoded counter never exceeds `total`.
- The hero looks pixel-equivalent at desktop and mobile sizes. Compare screenshots at scroll positions 0, 25%, 50%, 75% and 100% of the hero.

### P0-2 Make the dev HUD opt-in and cheap
Files: `src/components/HeroScroll.tsx`, `src/components/FrameDebugHud.tsx`, `src/components/FrameDebugHud.css`.
Impact: high in dev, which is where the owner measures. Risk: none (dev only).
- `HeroScroll.tsx`: add `const showHud = import.meta.env.DEV && new URLSearchParams(location.search).has('hud');` at module scope. Pass `debugStatsRef: showHud ? debugStatsRef : undefined` and render `{showHud && <FrameDebugHud .../>}`. The owner then opens `http://localhost:5174/?hud` to see it.
- `FrameDebugHud.tsx`: throttle DOM writes to every 250 ms. Keep `let acc = 0` in the effect, do `acc += dt; if (acc < 0.25) return; acc = 0;`. Only assign `textContent` when the string differs from the last one written (cache in local vars). The bar transform may still update every tick (it's a transform).
- `FrameDebugHud.css` `.frame-debug-hud`: delete both `backdrop-filter` lines and use `background: rgba(8,8,8,0.92);`. Add `contain: layout paint style;` so its text changes don't dirty page layout.

### P0-3 Flatten the hero depth stage and stop it when idle or off screen
Files: `src/hooks/useDepthStage.ts`, `src/components/HeroScroll.css`, `src/components/HeroScroll.tsx`.
Impact: high (minus about 35% main-frame time, minus about 50% Viz draw). Risk: low to medium (the sheen look changes slightly).
- `HeroScroll.css .hero-stage`: remove `transform-style: preserve-3d;`. The children are flat overlays, and the perspective is inside the transform function, so the tilt still renders.
- `HeroScroll.css .hero-sheen`:
  - Change `mix-blend-mode: screen` to normal blending. Delete the property.
  - Lower the gradient alpha from `rgba(245,240,230,0.38)` to `rgba(245,240,230,0.26)`. Over a dark image, normal blending at 0.26 looks close to screen at 0.38.
  - Change `inset: -30%` to `inset: -15%`. The max shift is about 160 px horizontally and 120 px vertically, which is under 15% of a 1440x900 viewport. The JS clamps in the next block guarantee it.
- `useDepthStage.ts`:
  - Add the option `activeRef?: React.RefObject<boolean>`. First line of tick: `if (activeRef && !activeRef.current) return;`.
  - Clamp the sheen translation to `±(0.15 * innerWidth)` horizontally and `±(0.15 * innerHeight)` vertically. Cache `innerWidth`/`innerHeight` from a resize listener, not per tick.
  - Write styles only when something visibly changed. Keep `last = { rx, ry, z, op }`. Skip all three element writes when `|Δrx|,|Δry| < 0.005`, `|Δz| < 0.05` and `|Δop| < 0.002`. This removes the style invalidation every frame at rest.
  - Round written numbers: `toFixed(3)` for degrees and `toFixed(2)` for px.
- `HeroScroll.tsx`:
  - Add `const activeRef = useRef(true);` and an `IntersectionObserver` on `sectionRef` with `{ rootMargin: '200px 0px' }` that sets `activeRef.current = entry.isIntersecting`.
  - Pass `activeRef` to `useFrameSequence`, `useDepthStage` and the local progress tick. The local tick returns early when inactive, except on the transition frame, so the progress bar ends at 1.
  - Replace `if (p > 0.01) setScrolled(true);` with `if (p > 0.01 && !scrolledRef.current) { scrolledRef.current = true; setScrolled(true); }`.

### P0-4 Keep Lenis running when hero subscribers pause
File: `src/lib/ticker.ts`. Impact: required for P0-1 and P0-3 correctness. Risk: low.

Today the rAF loop stops when `subs.size === 0`. The Lenis pre-tick would then stop too, and wheel scrolling would freeze. Change it so the loop runs while `subs.size > 0 || preTick !== null`:
```ts
function ensureRunning() { if (!rafId) { last = performance.now(); rafId = requestAnimationFrame(loop); } }
function maybeStop() { if (rafId && subs.size === 0 && !preTick) { cancelAnimationFrame(rafId); rafId = 0; } }
export function setPreTicker(fn: Subscriber | null) { preTick = fn; fn ? ensureRunning() : maybeStop(); }
export function addTicker(fn: Subscriber) { subs.add(fn); ensureRunning(); }
export function removeTicker(fn: Subscriber) { subs.delete(fn); maybeStop(); }
```
(With P0-3 using `activeRef` early returns, subscribers aren't actually removed, but this keeps the ticker correct for the carousel's add/remove pattern.)

### P1-1 Cut backdrop-filter cost, keep the look
Impact: high on GPU (backdrop removal cut `FinishPaintRenderPass` by 67%). Risk: low. Rule: blur only where something non-uniform and moving shows through. Where the backdrop is a flat colour or already blurred, keep fill, border and highlight and drop the filter. There is no visible change.

| File | Selector | Change |
|---|---|---|
| `src/index.css` `:root` | `--glass-blur` | `blur(18px) saturate(160%)` → `blur(12px)`. Add `--glass-blur-nav: blur(14px);` |
| `src/components/Navbar.css` | `.navbar` | `backdrop-filter`/`-webkit-` → `var(--glass-blur-nav)`. Fold the old `brightness(1.1)` into the fill: `background: rgba(22,22,22,0.30)`. Remove `top 0.4s ease` from `transition` (top never animates). Add `contain: layout paint;` |
| `src/components/Navbar.css` | `.navbar.scrolled` | keep (`rgba(8,8,8,0.6)`) |
| `src/components/Navbar.css` | `.nav-cta`, `.mobile-cta` | delete both backdrop-filter lines (nested inside the already-blurred navbar, so the second blur is invisible) |
| `src/components/Services.css` | `.service-card` | delete both backdrop-filter lines (backdrop is flat `--charcoal`) |
| `src/components/Contact.css` | `.form-submit` | delete both backdrop-filter lines (backdrop is flat `--black`) |
| `src/components/albums/Albums.css` | `.albums-arrow` | delete both backdrop-filter lines. Change `background` to `rgba(28,28,30,0.58)` (the backdrop is the already-blurred ambient) |
| `src/components/albums/AlbumDetail.css` | `.glass-pill` | delete both backdrop-filter lines (sits on the 0.95-opaque `.ad-glass__tint`) |
| `src/components/albums/AlbumDetail.css` | `.glass-pill--caption` | add `backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);` (over photos, small area, keeps the frosted caption) |
| `src/components/albums/AlbumDetail.css` | `.ad-discover` (lines ~235-237) | delete both backdrop-filter lines |
| `src/components/albums/AlbumDetail.css` | `.ad-glass` | `blur(var(--lg-blur)) saturate(160%) brightness(1.04)` → `blur(var(--lg-blur))` (see P1-3 for the radius) |
| `src/index.css` | `.liquid-glass` | inherits the new token, no other change |

Also in `.navbar`: keep `overflow: hidden` and the radius. The `box-shadow` stays; it's static.

### P1-2 Albums section per-frame work
Files: `src/components/albums/Albums.tsx`, `Albums.css`, `AlbumCarousel.tsx`.
Impact: medium to high while swiping. Risk: low to medium.
1. **Replace the `--drag` custom property with direct transforms.**
   - In `Albums.tsx`, add refs `ambientRef` (on `.albums-ambient`) and `giantRef` (on `.albums-giant`).
   - In `onFrame`, write `ambientRef.current.style.transform = translate3d(${(-60*frac).toFixed(1)}px,0,0)` and `giantRef.current.style.transform = translate3d(${(160*frac).toFixed(1)}px,0,0)`. Skip the writes when `frac` is unchanged to 3 decimals. Stop setting `--drag`.
   - In `Albums.css`, remove `var(--drag…)` from `.albums-ambient img` (keep `transform: scale(1.15)`), from `.albums-giant span` (keep `transform: translateY(-8%)`) and from the `giantIn` keyframes. Add `will-change: transform` to `.albums-ambient` and `.albums-giant`.
2. **Ambient light becomes a static, pre-blurred tiny canvas** (cheap look-alike of `blur(56px)`).
   - Replace `<img>` inside `.albums-ambient` with a new component `AmbientCover({ src })` in `src/components/albums/AmbientCover.tsx`. It renders `<canvas width={64} height={40} className="albums-ambient__canvas" />`, keyed by `src`.
   - Effect: `const img = new Image(); img.decoding='async'; img.src = src; await img.decode();`
   - Then draw with cover-fit into 64x40, using `coverDest` from `lib/math.ts`. Set `ctx.filter = 'grayscale(1) contrast(1.15) brightness(0.78) blur(2px)'` when `'filter' in ctx`.
   - Otherwise (older Safari), draw unfiltered, then do a manual pass over `getImageData`: `y = 0.2126r+0.7152g+0.0722b`, then `y = clamp((y-128)*1.15+128)*0.78`, written to r, g and b.
   - CSS `.albums-ambient__canvas { position:absolute; inset:0; width:100%; height:100%; transform: scale(1.15); animation: ambientIn 1.1s var(--ease-out-quint) both; }`. The browser's bilinear upscale of 64 px gives the soft glow, with no per-frame filter.
   - Delete the `filter: blur(56px)…` rule.
   - Compare screenshots before and after. If it looks banded, raise the canvas to 96x60 and the ctx blur to 3px.
3. **Card depth blur** in `AlbumCarousel.tsx` `render()`:
   - Quantise with `blur = Math.round(blur * 2) / 2`. Cap the intro blur: change `Math.max(0, r) * 12` to `* 6`.
   - Keep a per-card cache `lastBlur: number[]`, `lastZ: number[]`, `lastVis: string[]`, and only assign `style.filter`, `style.zIndex` and `style.visibility` when the value changed.
   - Transform and opacity keep being written every frame (they're composited).
4. `Albums.css .ac-card__shadow`: delete `filter: blur(6px)`. The `radial-gradient(closest-side…)` is already soft. Make the gradient end at `transparent 100%` explicitly.
5. `Albums.css` `@keyframes giantIn`: remove `letter-spacing` from both keyframes. Use `transform: translateY(4%) scaleX(1.04)` → `translateY(-8%) scaleX(1)` and set `transform-origin: 50% 50%`. Change `filter: blur(10px)` to `blur(6px)`. Add `will-change: transform, opacity, filter` to `.albums-giant span`.
6. `Albums.css .albums-ticks span`: animate `transform: scaleX()` instead of `width`. Base `width: 28px; transform: scaleX(0.5); transform-origin: center;` and `.is-active { transform: scaleX(1) }`. Transition on `transform` and `background`.
7. `.albums-header > *, .albums-caption, .albums-ticks` reveal: change `filter: blur(8px)` to `blur(4px)`. This is a one-off and smaller is cheaper.
8. `AlbumCarousel.tsx`: add `loading="lazy"` to both `<img>` (face and reflection). They are below the fold. Keep `decoding="async"`.

### P1-3 Album open/close transition without layout tweens or full-screen SVG filters
File: `src/components/albums/AlbumDetail.tsx`, `AlbumDetail.css`.
Impact: high for the open/close moment. Risk: medium (choreography change; must review visually).
1. **Glass sheet as FLIP transform.**
   - In CSS, `.ad-glass` becomes `position: fixed; inset: 0; transform-origin: 0 0; will-change: transform;`. Remove `will-change: left, top, width, height, border-radius` and set `--lg-blur: 20px` as a static value.
   - In JS, initial state: `gsap.set(glass, { x: r.left, y: r.top, scaleX: r.width / vw, scaleY: r.height / vh })`.
   - Timeline (same timings as today):
     ```ts
     tl.to(glass, { x: 0, scaleX: 1, duration: 0.72, ease: 'expo.inOut' }, 0)
       .to(glass, { y: 0, scaleY: 1, duration: 0.82, ease: 'expo.inOut' }, 0.05)
     ```
   - Corner radius compensation: animate a proxy `rad = { v: 14 }` → `{ v: 0 }` (0.62 s, `power3.inOut`, at 0.22). Its `onUpdate` (shared with the timeline via a single `onUpdate` on `tl`) does:
     ```ts
     const sx = gsap.getProperty(glass,'scaleX') as number, sy = gsap.getProperty(glass,'scaleY') as number;
     glass.style.borderRadius = `${rad.v / sx}px / ${rad.v / sy}px`;
     ```
     This keeps visible corners round while the sheet is non-uniformly scaled.
   - Delete the `'--lg-blur'` tween (the ghost covers the glass while it would ramp).
   - On resize when `tl.progress() === 1`, nothing is needed (it's inset 0).
2. **Ghost cover outside the scaled sheet.**
   - Move `.ad-glass__ghost` out of `.ad-glass`, making it a sibling after it. Style: `position: fixed; left: r.left; top: r.top; width: r.width; height: r.height; border-radius: 14px; overflow: hidden;`, set via `gsap.set`.
   - Tween it with uniform `scale` and opacity, as today: `opacity 0, scale 1.12, filter blur(18px)` → change `blur(18px)` to `blur(10px)`. That keeps the image from being distorted by the sheet's non-uniform scale.
   - The tint and sheen stay inside the glass; they're gradients and distortion is invisible.
3. **Displacement ripple limited to the hero shape.**
   - Change `gsap.set(content, { opacity: 0, filter: url(#…) })` to `gsap.set(content, { opacity: 0 })`.
   - Apply `filter: url(#${filterId})` to `heroShape` only at 0.56 and clear it at 1.75 (`.set(heroShape, { filter: 'none' }, 1.75)`).
   - Remove `.set(content, { filter: 'none' }, 1.75)`.
   - In `<filter>`, set `x="-5%" y="-5%" width="110%" height="110%"`.
4. `flows` tween: change `filter: 'blur(10px)'` to `'blur(6px)'`. Add `force3D: true`.
5. `close()`: change `filter: 'blur(8px)'` to `'blur(4px)'`.
6. `AlbumDetail.css .ad-photo` reveal: `filter: blur(9px)` → `blur(5px)`. Drop `border-radius` from the transition list and keep the blob radius until `.is-in` snaps. Then `.ad-photo.is-in` gets its final radius without a transition. If that snap is visible, instead keep border-radius but add `contain: paint` to `.ad-photo`.
7. `Slot` `<img>` is already `loading="lazy" decoding="async"`. Add `sizes="(min-width: 600px) 270px, 45vw"` for when the backend provides `srcset` (P3-3). Add `decoding="async"` to the hero `<img>`.

### P2-1 Reveal and idle animations
- `HeroScroll.css`:
  - Change `.hero-shimmer.hidden { opacity: 0; pointer-events: none; }` to `{ opacity: 0; pointer-events: none; animation: none; visibility: hidden; transition: opacity .6s var(--ease-out-quint), visibility 0s linear .6s; }`. The infinite background-position animation stops after load.
  - Add `.hero-scroll-hint.gone .hint-line { animation: none; }`.
- `Services.tsx`: change `onMouseMove` to cache the rect on `onMouseEnter` in a `WeakMap<Element, DOMRect>`, and rAF-throttle the `--sheen-x` write (one write per frame max). This stops a `getBoundingClientRect()` on every mousemove.
- `Services.css .service-card`: remove `box-shadow` from `transition`. Move the hover shadow to `.service-card::after { content:''; position:absolute; inset:0; border-radius:inherit; box-shadow: 0 18px 44px rgba(0,0,0,0.5); opacity:0; transition: opacity 400ms var(--ease-standard); pointer-events:none; }` with `.service-card.visible:hover::after { opacity: 1 }`. The base `box-shadow` stays static. Add `will-change: transform, opacity` only while not visible: `.service-card:not(.visible) { will-change: transform, opacity; }`.
- `Navbar.tsx`: delete the window `scroll` listener, which reads `window.scrollY` (forced layout) and calls setState on every event. Replace it with `addTicker(tick)` from `lib/ticker.ts`, where `tick` reads `scrollStore.y` (no layout read) and applies the same show/hide logic. Keep `scrolledRef`/`hiddenRef`, and call `setScrolled`/`setHidden` only when the boolean flips. `scrollStore.y` works with Lenis on, and with Lenis in reduced-motion mode because Lenis still emits `scroll`. Use the ticker rather than `lenis.on` because `Navbar` mounts before `App`'s effect creates Lenis.
- `Stats.tsx useCountUp`: fine as is (4 small re-renders for 1.8 s once). No change.

### P2-2 Easing and duration tokens
- `src/index.css :root` add:
  ```css
  --ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-out-quint: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-standard: cubic-bezier(0.2, 0.7, 0.2, 1);
  --ease-in-out: cubic-bezier(0.4, 0, 0.2, 1);
  --ease-liquid: cubic-bezier(0.22, 1.2, 0.36, 1);
  --dur-fast: 200ms; --dur-base: 400ms; --dur-slow: 600ms; --dur-xslow: 900ms;
  ```
- Replace literals (same values, so no visual change) in:
  - `HeroScroll.css`: `captionIn` uses → `--ease-out-expo`. `ease` in `.hero-brand`, `.hero-caption`, `.hero-scroll-hint` → `--ease-out-quint`.
  - `Navbar.css`: `0.4s cubic-bezier(0.4,0,0.2,1)` → `var(--dur-base) var(--ease-in-out)`.
  - `Services.css`: `cubic-bezier(.2,.7,.2,1)` → `--ease-standard`.
  - `Albums.css`: `0.22,1,0.36,1` → `--ease-out-quint`, `0.16,1,0.3,1` → `--ease-out-expo`, `0.22,1.2,0.36,1` → `--ease-liquid`.
  - `AlbumDetail.css`: same mapping.
  - `Gallery.css`/`Hero.css` are unused (see P3-1), so skip them.
- New `src/lib/motion.ts` for JS:
  ```ts
  export const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
  export const easeOutQuint = (t: number) => 1 - Math.pow(1 - t, 5);
  export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  export const SCROLL_TO_DURATION = 1.1;
  ```
  Use `prefersReducedMotion()` in `scrollStore.ts`, `HeroScroll.tsx`, `AlbumCarousel.tsx` and `AlbumDetail.tsx` instead of repeated inline `matchMedia` calls.

### P2-3 prefers-reduced-motion, site-wide
- `src/index.css`, append:
  ```css
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      transition-delay: 0s !important;
    }
  }
  ```
  Existing per-component reduced-motion blocks stay; they're harmless.
- Behaviour under reduced motion:
  - The hero frame scrub still follows scroll. It's user-driven and allowed, and the depth stage is already disabled.
  - Lenis runs with `lerp: 1, smoothWheel: false` (already).
  - The anchor `lenis.scrollTo(dest, { immediate: true })` when reduced (`scrollStore.ts` onClick).
  - The carousel and AlbumDetail already short-circuit.

### P2-4 Lenis tuning (inertial scroll already present)
File: `src/lib/scrollStore.ts`, `src/App.tsx`. Risk: low.
- `import 'lenis/dist/lenis.css';` at the top of `src/App.tsx`. It gives `.lenis-stopped { overflow: clip }` and `[data-lenis-prevent] { overscroll-behavior: contain }`.
- `new Lenis({ lerp: reduced ? 1 : 0.1, smoothWheel: !reduced, syncTouch: false, wheelMultiplier: 1, autoRaf: false })`. 0.1 is the Lenis default and a slightly longer glide than 0.12. Because the hero frames follow Lenis 1:1, the scrub inherits the glide.
- Anchor clicks: `lenis.scrollTo(dest, { duration: SCROLL_TO_DURATION, easing: easeOutExpo, immediate: reduced })`.
- Keep `syncTouch: false` (native mobile momentum is smoother than JS on touch).
- `AlbumDetail.tsx` scroll lock: replace `html.style.overflow = 'hidden'` with only `lenis.stop()`. With lenis.css, `.lenis-stopped` clips overflow. If Lenis is null, keep the inline overflow fallback.

### P3-1 Dead code (reduces confusion and bundle)
- Delete `src/components/ScrollStage.tsx` and `ScrollStage.css`. They're unused, and the progress-bar ref callback starts an rAF loop on every render, which would leak if ever mounted.
- `src/components/Hero.tsx` and `Gallery.tsx` with their CSS are not imported by `App.tsx`.
  - **Before deleting `Hero.css`:** `.btn-primary` (used by `About.tsx` "Work With Us") is defined only in `Hero.css`, which is never loaded. The button is currently unstyled. Move the `.btn-primary` rules (Hero.css lines 138-163) into `About.css`, using `var(--glass-blur)` and without saturate. Then delete `Hero.tsx`, `Hero.css`, `Gallery.tsx` and `Gallery.css`.
  - Flag the `.btn-primary` change to the owner. It restores intended styling, so the button will look different than it does now.
- `src/lib/frames.ts`: remove the unused `frameUrlJpg`. Do **not** delete `public/frames` or `src/assets/...frames` in this change. Ask the owner first: they add about 72 MB to `dist`, but they are assets.

### P3-2 Fonts (load smoothness, not scroll)
- Move the Google Fonts `@import` from `src/index.css` to a `<link rel="stylesheet" href="…same URL…">` in `index.html` after the existing preconnects. A CSS `@import` is a render-blocking request chain. Keep `display=swap`.

### P3-3 Album image sizes (backend; separate follow-up, not in this change)
- Uploads are stored as raw PNG, 1-4 MB at 1055x1491 (`backend/uploads`). Recommend that `backend/lib/images.js` generate `-480.webp` and `-1080.webp` variants with `sharp` on upload, and that `/api/albums` return `srcset`. The frontend would then set `srcset`/`sizes` on carousel covers and `Slot`. This needs a backend dependency, so propose it to the owner as its own feature.

---

## 4. Implementation order
1. P0-4 (ticker), then P0-2 (HUD opt-in, so measurements are honest), then P0-1, then P0-3. Run the probe after each.
2. P1-1 (CSS only), P1-2, P1-3.
3. P2-1 to P2-4, then P3-1 and P3-2.

## 5. Tests and verification

Unit tests (Node 24 runs TypeScript directly). Create `frontend/tests/frameGeometry.test.ts`. It sits outside `src` on purpose, so `tsc -b` ignores it:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCrop, bitmapBudget } from '../src/lib/frameGeometry.ts';
// cases listed in P0-1 "Expected values"
```
Required cases:
1. desktop 1536x864@2
2. mobile 390x844@3
3. 4K@1
4. exact fit
5. pixel cap
6. `bitmapBudget` normal and min clamp
7. `computeCrop` never returns `W > sw` or `H > sh`. Loop over widths 320..3840 step 160, heights 480..2160 step 120, dpr in [1, 1.5, 2, 3].

Commands (from `D:\vluprojects\resume_analyzer\shotbyshikhar\frontend`):
- `node --test tests/` passes.
- `npm run lint` shows no new errors.
- `npm run build` runs `tsc -b` and the vite build, and must pass.
- Manual check in the running dev server: http://localhost:5174/?hud
  - The hero scrubs smoothly, the HUD shows `decoded <= 236`, and with the hero off screen (scroll to Services) the HUD stops updating.
  - Hero visuals match before and after at 0, 25, 50, 75 and 100%.
  - The navbar still looks frosted over the hero.
  - Swipe the albums carousel: the ambient glow and giant title still drift.
  - Open and close an album: the glass grows from the card, the corners stay round, and the ripple shows on the hero shape.
  - Repeat at a 390x844 mobile viewport (DevTools device mode).
  - Repeat with DevTools > Rendering > "Emulate prefers-reduced-motion: reduce".

Performance acceptance (Appendix A probe, same machine, DPR 2, 1536x864, HUD off):
- Renderer `ProxyMain::BeginMainFrame` total is at least 50% below the baseline of 6051 ms.
- GPU `FinishPaintRenderPass` is at least 50% below the baseline of 3185 ms.
- `GpuImageDecodeCache::UploadImage` is under 150 ms.
- `Document::UpdateStyleAndLayout` (forced layout) is under 300 ms.
- In the rAF probe (`measure.js`) under 4x CPU throttle at DPR 2, average fps is at least 40 (baseline 20).

---

## Decisions (record with `hx decision add` once hx exists; it's not installed here)
1. **Keep the canvas plus ImageBitmap pipeline. Don't switch to `<img>` swapping or video scrubbing.** Video `currentTime` seeking is janky and keyframe-bound. `<img>` swapping can't crossfade cheaply. The fix is to draw at source resolution, crop at decode, and bound memory.
2. **Canvas backing store is capped at source resolution (and 2.4 MP).** The CSS/compositor upscale is free and looks identical, because the source is only 1080 px wide.
3. **Keep all compressed blobs (about 22 MB) and decode a distance-weighted window** of `bitmapBudget()` frames (192 MB desktop, 96 MB coarse pointer). Memory is bounded, and resizing only re-decodes; it never re-downloads.
4. **Keep Lenis.** It's already integrated with the shared ticker at zero scroll-to-frame latency. Tune `lerp` to 0.1 rather than adding a custom lerp.
5. **Glass rule:** blur only over non-uniform content. Use 12-14 px, and never add `saturate()`/`brightness()` (fold those into the fill). Nested glass inside glass gets no backdrop. The tiny pre-blurred canvas replaces large CSS `filter: blur()` on moving layers.
6. **The dev HUD is opt-in (`?hud`)** and throttled, so in-dev measurements reflect what users get.
7. **Not deduplicating the 49 identical frames for now.** The bytes saved are small once decoding is windowed. Revisit with a build manifest if mobile memory is still tight.

---

## Appendix A: perf probe (not part of the app; run from a scratch dir)
Setup: `mkdir %TEMP%\pw && cd %TEMP%\pw && npm init -y && npm i playwright-core`. Chromium is already installed at `%LOCALAPPDATA%\ms-playwright\chromium-1243`. Two scripts were used and are kept at:
- `C:\Users\Suhas\AppData\Local\Temp\claude\s\633041573723\scratchpad\pw\measure.js`: rAF frame-time probe. Env: `DPR`, `W`, `H`, `THROTTLE`. Flag: `--only=baseline,noHud,...`.
- `C:\Users\Suhas\AppData\Local\Temp\claude\s\633041573723\scratchpad\pw\trace.js`: Chrome trace, summed by thread/event. Env: `DPR`, `CSS` (CSS to inject).

If the scratchpad is gone, recreate `trace.js`:
```js
const { chromium } = require('playwright-core'); const path = require('path'); const fs = require('fs');
const exe = path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1243/chrome-win64/chrome.exe');
(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: false, args: ['--window-position=3000,3000'] });
  const ctx = await browser.newContext({ viewport: { width: 1536, height: 864 }, deviceScaleFactor: Number(process.env.DPR || 2) });
  const page = await ctx.newPage();
  await page.goto('http://localhost:5174/', { waitUntil: 'load' });
  if (process.env.CSS) await page.addStyleTag({ content: process.env.CSS });
  await page.waitForTimeout(8000); // let frames load
  await page.mouse.move(700, 400);
  await browser.startTracing(page, { path: 'trace.json', categories: ['devtools.timeline','disabled-by-default-devtools.timeline','blink','cc','gpu','viz'] });
  for (let i = 0; i < 90; i++) { await page.mouse.wheel(0, 60); await page.waitForTimeout(16); }
  await browser.stopTracing(); await browser.close();
  const ev = JSON.parse(fs.readFileSync('trace.json', 'utf8')).traceEvents, th = {}, agg = {};
  ev.filter(e => e.name === 'thread_name').forEach(e => th[e.pid + ':' + e.tid] = e.args.name);
  for (const e of ev) { if (e.ph !== 'X' || !e.dur) continue; const t = th[e.pid + ':' + e.tid] || '?';
    if (!/CrRendererMain|VizCompositor|CrGpuMain/.test(t)) continue; agg[t + ' | ' + e.name] = (agg[t + ' | ' + e.name] || 0) + e.dur; }
  Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 40).forEach(([k, v]) => console.log((v / 1000).toFixed(1).padStart(9) + 'ms  ' + k));
})();
```
Run: `node trace.js | findstr /R "UploadImage FinishPaintRenderPass BeginMainFrame UpdateStyleAndLayout"`. The HUD is off by default once P0-2 lands. Wait for frames with the fixed timeout above.
