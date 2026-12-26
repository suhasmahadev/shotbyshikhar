# Scrub audit: hero frame sequence + intro merge plan

Date: 2026-12-10. Scope: `shotbyshikhar/frontend` hero scroll scrub (`HeroScroll.tsx`, `hooks/useFrameSequence.ts`, `hooks/useDepthStage.ts`, `lib/ticker.ts`, `lib/scrollStore.ts`, `lib/frames.ts`, `lib/frameGeometry.ts`, `index.html`). `ScrollStage.tsx` is unused.
Background: `docs/plans/smoothness.md`, the 2026-12-08 work. Part 1 is the audit and changes no code. Part 2 lists the scrub fixes. Part 3 plans the intro merge.

`hx` is not installed in this repo, so design decisions are recorded in the "Decisions" section at the end, not via `hx decision add`.
Line numbers below refer to the files as they are on 2026-12-10.

---

## 0. Build health (2026-12-10)

| Command (from `frontend/`) | Result |
|---|---|
| `npx tsc -b --noEmit` | **exit 0**, no errors |
| `npm run build` | **exit 0**. vite 8.3.8: 61 modules, `index-*.js` 363.67 kB (120.03 kB gzip), `index-*.css` 40.74 kB, AdminApp chunk 17.11 kB. Built in 4.8 s |
| `node --test "tests/*.test.ts"` | 7/7 pass (`tests/frameGeometry.test.ts`) |
| `node --test tests/` (the command in smoothness.md section 5) | **fails** on Node 24, because the directory argument is treated as a module. Use the glob form above from now on |
| `npm run lint` | 1 error and 2 warnings. The error is `prefer-const` in the unused `src/components/ScrollStage.tsx:48` and predates this audit. One warning is `exhaustive-deps` in `useDepthStage.ts` (effect deps `[enabled]`, deliberate) |

---

## 1. The stopped 2026-12-09 pass (`_backup_smooth2_2026-12-09`)

The backup holds 22 files. I diffed each against the current file with `diff --strip-trailing-cr`, because several files changed line endings and a plain diff shows whole-file changes.

**Changed: only one scrub file, `src/hooks/useFrameSequence.ts`** (backup 19:24, current mtime 2026-12-09 19:55). The file also went from LF to CRLF. The changes:

1. `fetchedAll` / `fetchedCount` added (l.70-71). `++fetchedCount` runs on each blob success (l.139), and `buildFetchQueue` returns early once all blobs are in (l.160). **Complete and correct.** A failed fetch is not counted and is retried through the queue.
2. **Coarse-pointer DPR cap lowered from 2 to 1.5** (l.99 and l.105): `Math.min(devicePixelRatio, isCoarse ? 1.5 : 2)`. **This is inconsistent.**
   - No plan or decision records it.
   - It contradicts the checklist (`min(dpr,2)`).
   - **It changes visuals on phones.** At 390x844@3 the canvas backing drops from 780x1688 to 585x1266 (-44% pixels), so the hero is visibly softer than in the approved 12-08 state.
   - It also raises the coarse decode window from 16 to 32 bitmaps (96 MB / 2.96 MB). That is probably why it was done.
3. `rebuildDecodeQueue` (l.176-200): the 236-element sort is replaced by an O(window) two-pointer merge, ahead cost `0.7n` against behind cost `1.3n`. **Complete and equivalent** to the old ordering, except that ties now go to the ahead side (it was the lower index). `order.length < TOTAL_FRAMES` in the loop is redundant but harmless.

**Backed up but unchanged** (the pass stopped before reaching them): `App.tsx`, `App.css`, `index.css`, `HeroScroll.tsx`, `HeroScroll.css`, `Navbar.tsx/.css`, `Stats.tsx/.css`, `About.css`, `Contact.css`, `Footer.css`, `albums/AlbumCarousel.tsx`, `Albums.tsx`, `Albums.css`, `useDepthStage.ts`, `lib/ticker.ts`, `lib/scrollStore.ts`.

**Also differs, but belongs to a different pass:** `Services.tsx/.css` were rewritten into the photo-led `svs-*` view-timeline stage (19:46). `_backup_services_2026-12-09` (19:48) holds the same pre-state as the smooth2 backup, so this is the separate "services" feature, not smoothness. It is complete and builds. It touches the hero frames only as fallback `<img>`s: `/frames-webp/ezgif-frame-001/060/120.webp`, the first two `loading="eager"`. These compete with the hero preload for a few hundred kB on first load.

**Verdict:** the half-finished state compiles and runs. The one thing to settle is the 1.5 DPR cap: revert it (S4a below) or record it as a decision.

---

## 2. Frame assets

| Fact | Value |
|---|---|
| Folder | `frontend/public/frames-webp/ezgif-frame-001.webp` … `-236.webp` |
| Count | 236 |
| Pixel size | 1080 x 1920 (portrait) for all 236 (read with sharp) |
| Size per frame | min 52.9 KB, avg 89.6 KB, max 123.1 KB |
| Total | 20.65 MiB (21.65 MB) |
| Exact duplicates (md5) | **49** files are byte-identical to the frame just before them, giving **187 unique frames**. The duplicated frames are 2, 6, 12, 17, 21, 27, 32, 36, 42, 47, 51, 57, 62, 66, 72, 77, 81, 87, 90, 92, 96, … 231, 236: one roughly every 4.8 frames, with a 5/6/4 cadence |
| Source fps | Not recorded anywhere; there is no source video in the repo. The duplicate cadence (187/236 = 0.79 ≈ 24/30) strongly suggests a **~24 fps clip resampled to 30 fps** by ezgif, giving about 7.8 s of footage |
| Mobile frame set | **None.** `public/` holds only `frames-webp/`, `favicon.svg`, `icons.svg` and `shot-hero.html`. The source is already 1080 wide, so a "~1080-wide" mobile set needs no resize, only a stride (see S2) |
| ffmpeg on PATH | **No** (`ffmpeg: command not found`). Playwright ships `%LOCALAPPDATA%\ms-playwright\ffmpeg-1011`, but that is a recorder-only build, so don't rely on it. `sharp` 0.35.5 is a devDependency and can re-encode WebP if ever needed |
| Decoded cost | full frame 8.29 MB. Cropped for 1440x960: 1080x720 = 3.11 MB. For 1536x864: 1080x608 = 2.63 MB. For 390x844 phone at the DPR-2 cap: 780x1688 = 5.27 MB; at the 1.5 cap: 585x1266 = 2.96 MB |

---

## 3. Checklist

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | One Lenis (lerp 0.08, smoothWheel, syncTouch false) on the shared rAF loop | **partial** | There is one instance: `scrollStore.ts:18` is `new Lenis({...})`, guarded by `scrollStore.lenis` at l.15 and created once from `App.tsx:15-17`. **lerp is 0.1, not 0.08** (l.19). `smoothWheel: !reduced` (l.20), `syncTouch: false` (l.21), `autoRaf: false` (l.23). `lenis.raf(now)` runs as the ticker's pre-tick (l.35-37 to `ticker.ts:12`). |
| 1b | GSAP | n/a | **GSAP is in the project**: `package.json` has `"gsap": "^3.15.1"`, installed 3.15.1, imported only in `components/albums/AlbumDetail.tsx:8` for the album open/close tween. It plays no part in scrolling. The shared ticker is the equivalent of "gsap.ticker drives lenis.raf, lagSmoothing(0)": `ticker.ts:9-15` is one rAF loop that calls `preTick` (`lenis.raf(now)`) first and then every subscriber in the same frame. Lenis gets the raw `now`, so there is no lag smoothing. Only subscriber `dt` is capped at 64 ms (`ticker.ts:10`). While an album is open, GSAP runs its own second rAF loop; that is acceptable. |
| 2 | Pinned section, smoothed scrub ~0.6 s, linear mapping, integer frame snap | **partial** | Pinned: `.hero-sticky { position: sticky; top: 0; height: 100dvh }` (`HeroScroll.css:13-19`) inside a 500vh section (l.6-10). Linear: `getProgress` (`HeroScroll.tsx:68-71`), then `rawPos = p*(N-1)` (`useFrameSequence.ts:323`). Smoothing comes only from Lenis on desktop (frame = rawPos, l.327). At lerp 0.1 that is λ=6/s, so it settles 95% in about **0.50 s**; lerp 0.08 gives **0.62 s**. Touch / no Lenis uses `damp(rate 12)`, which settles 95% in 0.25 s (l.33, l.327). **No integer snap**: the hook crossfades base→next in 64 alpha steps (l.278-303). That is deliberate (12-08 Decision 1), and changing it would change visuals. |
| 3 | `PX_PER_FRAME` constant (10-14 desktop, 16-20 mobile) | **missing** | Scrub length comes from CSS `height: 500vh` (`HeroScroll.css:7`), so the range is 400vh / 235 steps = 1.70vh per frame. That is 16.3 px at 1440x960, 14.7 px at 1536x864 and 14.4 px at 390x844. There is no constant. |
| 4 | Single canvas, dpr min(dpr,2), ResizeObserver, cover fit with focal point | **partial** | Single canvas: `HeroScroll.tsx:171`. ResizeObserver with a 120 ms debounce: `useFrameSequence.ts:120-127`. Cover crop: `frameGeometry.ts:6-21`. **The DPR cap is 1.5 on coarse pointers** (l.99/105, from the 12-09 pass). **No focal point**: the crop is always centred, `sx = (srcW-sw)/2; sy = (srcH-sh)/2` (`frameGeometry.ts:12-13`). The backing store is also capped at source resolution and 2.4 MP (12-08 Decision 2), which is fine. |
| 5 | ≤1 draw per rAF, skip unchanged frames, draw the NEAREST decoded frame, never blank | **partial** | Skip unchanged: the `lastPair` early-out (l.286-287). Nearest frame: `nearestDecoded` (l.264-271), used for the base frame (l.289). Never blank after the first decode: the canvas is opaque (`alpha:false`, l.59) and is only cleared when resized, and `applyGeometry` redraws straight after that. **Not strictly one draw per rAF**: `applyGeometry()` calls `draw()` from a `setTimeout` (l.117), outside the tick, so a resize can produce two draws in one frame. Before the first decode the canvas is black under `.hero-shimmer`. |
| 6 | fetch→blob→createImageBitmap, concurrency 6, queue by distance from playhead | **done** | `fetch(...).then(r=>r.blob())` (l.134-135), then `createImageBitmap(blob, crop, {resizeWidth/Height})` (l.231-235). `MAX_CONCURRENT = 6` (l.30, used l.153). Queue order: the warm set (frames 0-23 plus every 8th) first, then the rest, each sorted by distance from the lead frame (l.159-172). Minor: `r.ok` is not checked, so a 404 body is decoded, fails, and is retried. |
| 7 | Keep encoded blobs; decoded window ±40 desktop / ±20 mobile, biased to scroll direction; `close()` outside the window | **partial** | Blobs are all kept (`blobs[]`, l.66/138). The window is a **byte budget**, not a frame radius: `bitmapBudget(W,H, 192 MB desktop / 96 MB coarse)` (l.34-35, l.100), biased 0.7/1.3 by `dir` (l.185-194). At 1440x960 that is 61 bitmaps, about 39 ahead and 21 behind, so the desktop target is met. On a phone with the 1.5 cap it is 32 bitmaps (~21 ahead / 11 behind); with the DPR-2 cap it would be 16 (~10/6). **The mobile ±20 is not met.** Eviction is lazy: `close()` only runs once `decodedCount > maxBitmaps`, and frames outside the window survive until then (l.202-216). That is acceptable because memory stays bounded. |
| 8 | 5-10 frame lookahead | **partial** | `leadFrame = round(pos + speed*0.12 s)` (l.32, l.333-336). At slow scroll the lookahead is about 1 frame, and at very fast scroll it can exceed 10. There is no 5-10 clamp. The ahead-biased window decodes far beyond the lead anyway, so the practical impact is small. |
| 9 | preload + fetchpriority high on frame 1 | **done** | `index.html:15` has `<link rel="preload" href="/frames-webp/ezgif-frame-001.webp" as="fetch" crossorigin="anonymous" fetchpriority="high">`. The hook's fetch for frame 0 uses `priority: 'high'` (l.134) and reuses the preload: same-origin CORS mode, same credentials. |
| 10 | Critical batch of the first 10 frames before reveal | **missing** | The reveal (`loaded`, which hides the shimmer and shows the brand, caption and hint) fires on the **first** decoded frame: `onFirstFrame` (l.247-250) calls `setLoaded(true)` (`HeroScroll.tsx:143`). The remaining queue starts on `requestIdleCallback` with a 500 ms timeout (l.309-312). |
| 11 | Mobile frame set (~1080 wide, every 2nd frame) | **missing** | There is only one set (`frames.ts:2-11`). |
| 12 | Overlays animate only opacity/transform | **done (2 negligible exceptions)** | These all use opacity/transform only: captions `captionIn` (`HeroScroll.css:193-196`), brand and hint transitions (l.126, l.219), `hintPulse` (l.241-244), the depth stage, vignette and sheen (`useDepthStage.ts:60-73`), and the progress bar (`HeroScroll.tsx:107`). The exceptions: `.hero-dot` transitions `background`/`border-color` on 5 px dots (`HeroScroll.css:264`), and `.hero-shimmer` animates `background-position` only until the first frame is ready (l.49, stopped at l.55). No action recommended. |
| 13 | Reduced motion = no Lenis + a key still | **partial** | Lenis is still created when reduced, with `lerp 1, smoothWheel false` (`scrollStore.ts:17-21`). The depth stage is off (`HeroScroll.tsx:149-159`), and the CSS kills animations site-wide (`index.css:90-97`). **The frames still scrub with scroll; there is no key still.** |
| 14 | `?debug` HUD (fps, frame, window size, queue, dropped draws) | **partial** | `?hud`, DEV only (`HeroScroll.tsx:23`). The HUD (`FrameDebugHud.tsx:38-42`) shows frame, pos/progress, blend pair and alpha, fps/dt/velocity, and decoded/total. **Missing:** the `?debug` alias, window size (`maxBitmaps`), queue lengths, blobs fetched, and dropped draws. It doesn't work in a production build. |

### 3.1 Is the frame drawn at scale ≤ 1.0 at DPR 2 on a 1440-wide viewport?

**Inside the canvas, yes: 1:1. On screen, no: about 2.9x upscale.** Worked through for 1440x960 at DPR 2 (1440x900 gives the same numbers):

- Cover scale: `s = max(1440/1080, 960/1920) = 1.333` CSS px per source px. The visible source region is 1080x720 (`sx=0, sy=600`).
- Canvas backing: `k = min(dpr 2, 1/s = 0.75) = 0.75` backing px per CSS px, so the backing is **1080x720**. The bitmap is decoded as a 1080x720 crop with no resample, and `drawImage(bm,0,0)` is **1:1** (`useFrameSequence.ts:274`).
- Display: 1440 CSS px = 2880 device px, so the compositor upscales **2.67x**. On top of that, `.hero-stage` has `scale(1.07)` and `perspective(1200px) translateZ(30..100px)` (another 1.026-1.09x) (`useDepthStage.ts:60`). The net on-screen scale is **about 2.9-3.1 device px per source px**.
- Reaching ≤ 1.0 would need source frames at least 2880-3100 px wide (a re-render of the source). That is out of scope; the result is source-limited, not code-limited.
- For reference, at 390x844@3 the cover scale is 0.44. With the DPR-2 cap the backing is 780x1688: the decode downsamples 887 to 780 (0.88x), then the compositor upscales 1.5x. With the 12-09 1.5 cap it is 585x1266 (0.66x), then a 2.0x upscale, which is softer.

---

## 4. Scrub engine: minimal implementation list (missing or partial items only)

Visual rule: on desktop, every change below leaves the rendered hero pixel-identical. The exceptions are listed explicitly: S1 changes feel (glide length), S2/S6 change mobile temporal resolution and scrub length, and S7 applies only to reduced-motion users, by design.

**S0. Backup first.** Copy every file listed below into `D:\vluprojects\resume_analyzer\shotbyshikhar\_backup_scrub_2026-12-10\frontend\...`, keeping relative paths, before the first edit. Files touched by both this section and section 5 (`index.html`, `HeroScroll.tsx`, `HeroScroll.css`, `scrollStore.ts`, `useFrameSequence.ts`) go into **both** `_backup_scrub_2026-12-10` and `_backup_intro_2026-12-10`.

### S1. Lenis lerp 0.08. File `src/lib/scrollStore.ts`, function `initSmoothScroll`
- l.19: `lerp: prefersReduced ? 1 : 0.1` becomes `lerp: 0.08` (reduced users no longer get Lenis; see S7).
- Risk: low. The glide gets about 0.1 s longer; the scrub inherits it.

### S2. Frame constants and mobile set. File `src/lib/frames.ts` (rewrite; keep the existing exports)
```ts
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
```
- The phone set uses files 1, 3, 5 … 235. File 236 duplicates 235, so the end frame is identical.
- Risks:
  - Medium on phones: half the temporal resolution. The crossfade hides most of it, and 49 of the source frames are duplicates anyway.
  - Scrub length changes: desktop 3290 px against today's 3840 px at 960 tall; phone 2106 px against 3376 px. Owner decision D3; tune with one constant.
  - Desktop frames are identical.

### S3. Focal point. File `src/lib/frameGeometry.ts`, `computeCrop`
- Signature: `computeCrop(srcW, srcH, cssW, cssH, dpr, maxBackingPx = 2_400_000, fx = 0.5, fy = 0.5)`.
- l.12-13: `const sx = (srcW - sw) * fx; const sy = (srcH - sh) * fy;`
- Risk: none, because the defaults reproduce today's output.
- Add a test case to `tests/frameGeometry.test.ts`: `computeCrop(1080,1920,1440,960,2,2_400_000,0.5,0)` gives `sy === 0`, and the default call gives `sy === 600`.

### S4. Engine fixes. File `src/hooks/useFrameSequence.ts`
a. **Revert the 12-09 phone DPR cap** (l.99 and l.105): `Math.min(window.devicePixelRatio || 1, 2)`, so phones get the 12-08 sharpness back. Raise `BUDGET_COARSE` (l.35) from `96e6` to `128e6`: about 24 bitmaps at 780x1688, ~127 MB. With the stride-2 set that is about ±12 playable frames, which is ±24 source frames, so the "±20 mobile" target is met in source-time terms. Risk: about 30 MB more GPU memory on phones than 12-08. Decision D2.
b. **Focal point:** pass `FOCAL_X, FOCAL_Y` (from `frames.ts`) as the 7th/8th args of both `computeCrop` calls (l.99, l.105).
c. **One draw per rAF:** delete `draw(dampedPos);` in `applyGeometry` (l.117). `lastPair` is already reset at l.115, so the next tick redraws before paint. The only exception is the still mode (S7), which calls `draw(stillFrame)` there.
d. **Lookahead 5-10 frames** (replace l.333-336):
   ```ts
   const LOOKAHEAD_MIN = 5, LOOKAHEAD_MAX = 10;           // module scope, next to DECODE_LEAD_SEC
   const moving = Math.abs(speed) > 0.5;                   // frames/s
   const ahead = moving ? Math.min(LOOKAHEAD_MAX, Math.max(LOOKAHEAD_MIN, Math.abs(speed) * DECODE_LEAD_SEC)) : 0;
   const leadFrame = Math.max(0, Math.min(TOTAL_FRAMES - 1, Math.round(dampedPos + dir * ahead)));
   ```
   Risk: low. The current frame stays in the window (behind cost 1.3·5 = 6.5).
e. **Fetch queue starts immediately** (l.309-312): replace the `requestIdleCallback`/`setTimeout` pair with a direct `buildFetchQueue(0)` after `fetchFrame(0)`, and remove the matching cleanup lines (l.377-378). Frame 0 is already in flight first, and concurrency stays 6. This matters for the intro: idle callbacks are starved during the reveal animation, which would lose up to 500 ms of preload. Risk: low.
f. **`r.ok` check:** `.then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })`.
g. **Critical batch + load store:** after the blob/decode bookkeeping, report to the new `src/lib/frameLoad.ts` (S5). New option `onCriticalReady?: () => void`, called once when frames `0..min(CRITICAL_FRAMES,TOTAL_FRAMES)-1` all have a bitmap, **or** 2500 ms after the first frame decoded (fallback timer, cleared on dispose). `onFirstFrame` stays and still fires on frame 0.
   - At the start of the effect: `resetFrameLoad(TOTAL_FRAMES, Math.min(CRITICAL_FRAMES, TOTAL_FRAMES))`.
   - In fetch success: `reportFrameLoad({ blobs: fetchedCount })`.
   - In decode success and in `evict`: recompute `criticalDecoded = count of i < critical with bitmaps[i]`, then `reportFrameLoad({ criticalDecoded, decoded: decodedCount })`.
h. **Debug stats** (S8): extend `FrameDebugStats` with `win: number` (maxBitmaps), `blobs: number`, `fetchQ: number` (fetchQ.length + activeFetches), `decodeQ: number` (decodeQ.length + activeDecodes), `dropped: number` and `late: number`.
   - `dropped` counts draws where `bitmaps[base]` was null, so a neighbour was drawn or nothing was. Increment it in `draw` after the `lastPair` early-out.
   - `late` counts ticks with `dt > 0.025`.
   - Write them in the existing `debugStatsRef` block (l.345-364).
i. **Still mode** (S7): new option `stillFrame?: number`. When it is set:
   - set `lastLead = dampedPos = stillFrame`;
   - call `fetchFrame(stillFrame)` only, with no `buildFetchQueue` and **no `addTicker`**;
   - in decode success call `draw(stillFrame)`, and in `applyGeometry` call `draw(stillFrame)`;
   - call `resetFrameLoad(1, 1)`, and call `onCriticalReady` when that frame decodes.

### S5. New file `src/lib/frameLoad.ts`: the frame loader's progress, no second loader
```ts
export interface FrameLoadState { total: number; critical: number; blobs: number; criticalDecoded: number; decoded: number }
const state: FrameLoadState = { total: 0, critical: 0, blobs: 0, criticalDecoded: 0, decoded: 0 };
const subs = new Set<(s: Readonly<FrameLoadState>) => void>();
export function getFrameLoad(): Readonly<FrameLoadState> { return state; }
export function resetFrameLoad(total: number, critical: number) { Object.assign(state, { total, critical, blobs: 0, criticalDecoded: 0, decoded: 0 }); emit(); }
export function reportFrameLoad(p: Partial<FrameLoadState>) { Object.assign(state, p); emit(); }
export function onFrameLoad(fn: (s: Readonly<FrameLoadState>) => void): () => void { subs.add(fn); return () => subs.delete(fn); }
export const isCriticalReady = (s = state) => s.critical > 0 && s.criticalDecoded >= s.critical;
export const isAllFetched = (s = state) => s.total > 0 && s.blobs >= s.total;
/** Resolves true when critical frames are decoded, false on timeout. */
export function whenCriticalReady(timeoutMs: number): Promise<boolean> { /* resolve immediately if ready; else subscribe + setTimeout; unsubscribe on settle */ }
function emit() { for (const fn of subs) fn(state); }
```
StrictMode runs the effect twice in dev, so state resets to 0 and refills from the HTTP cache. Consumers must re-check conditions on each emit, not latch the first value.

### S6. `PX_PER_FRAME`, critical reveal and still mode. Files `src/components/HeroScroll.tsx`, `HeroScroll.css`
- Module scope: `const REDUCED = prefersReducedMotion();`. Change `showHud` (l.23) to `new URLSearchParams(location.search).has('debug') || (import.meta.env.DEV && ...has('hud'))`. That makes `?debug` work in any build and keeps `?hud` in dev.
- Section height: `<section ... style={{ height: REDUCED ? '100dvh' : \`calc(100dvh + ${SCRUB_PX}px)\` }}>`. The CSS `500vh` (l.7) stays as the fallback. The `measure()` effect (l.54-66) is unchanged; its `range` becomes ≈ `SCRUB_PX`.
- New prop `revealed?: boolean` (default `true`) for the intro. `const shown = loaded && revealed;` replaces `loaded` in the `hero-brand`, `hero-caption` and `hero-scroll-hint` class expressions (l.190, 196, 208). Leave `hero-shimmer` on `loaded`. Add `${revealed ? '' : 'pre'}` to `hero-dots` (l.214), with CSS `.hero-dots { transition: opacity .6s var(--ease-out-quint); } .hero-dots.pre { opacity: 0; }`.
- `useFrameSequence({... onCriticalReady: () => setLoaded(true), stillFrame: REDUCED ? KEY_STILL_FRAME : undefined })`. Remove `setLoaded` from `onFirstFrame` (keep the option and pass nothing).
- Reduced: skip the progress-tick effect (l.86-136) when `REDUCED` (the beat stays 0, the bar stays 0), and hide `.hero-dots` and `.hero-progress-track` with `{!REDUCED && ...}`.
- Risks:
  - Low. The shimmer shows about 100-300 ms longer on non-intro loads while frames 0-9 decode, with a 2.5 s cap.
  - The scrub length changes (D3).

### S7. Reduced motion = no Lenis + key still. File `src/lib/scrollStore.ts`
- In `initSmoothScroll`, if `prefersReducedMotion()`:
  - don't construct Lenis;
  - `const onScroll = () => { scrollStore.y = window.scrollY; }`, registered with `addEventListener('scroll', onScroll, { passive: true })`, and call `onScroll()` once;
  - anchor clicks use the browser default (no `preventDefault`);
  - return a cleanup that removes the listener.
- Keep `scrollStore.isLenisActive = false`.
- `Navbar` reads `scrollStore.y` from the ticker, so it keeps working. `AlbumDetail.tsx:46-55` already falls back to `html.style.overflow` when `scrollStore.lenis` is null.
- The key still itself is S4i/S6.
- Risk: low to medium. Check the navbar hide/show and the album lock with DevTools "Emulate prefers-reduced-motion".

### S8. Debug HUD. File `src/components/FrameDebugHud.tsx` (+ `.css` only if the row wraps)
Add two cells after GPU:
- `WIN` shows `${s.win} · blobs ${s.blobs}/${s.total}`.
- `QUEUE` shows `f${s.fetchQ} d${s.decodeQ} · drop ${s.dropped} · late ${s.late}`.

Use `setText` indexes 5 and 6 (extend `lastTxt` to 7 entries). Update the `debugStatsRef` initial object in `HeroScroll.tsx:37-47` with the new fields set to 0. Risk: none (opt-in).

### Not changed, by decision
- Integer frame snap: keep the 64-step crossfade (Decision D1). Snapping would visibly change the scrub.
- Overlay paint transitions on `.hero-dot`: negligible.
- Deduplicating the 49 duplicate frames: still deferred (12-08 Decision 7).

### Verification for section 4
1. `npx tsc -b --noEmit`, `npm run build` and `node --test "tests/*.test.ts"` all pass. `npm run lint` shows no new errors.
2. Open `http://localhost:5174/?debug` at 1536x864 DPR 2. Then, in DevTools device mode, at 390x844 DPR 3 with a coarse pointer.
   - The HUD `total` is 236 on desktop and 118 on the phone, and `win` is about 73 / 24.
   - `drop` stays 0 during a slow scrub, and `blobs` reaches `total`.
3. Take screenshots at hero 0/25/50/75/100% and compare them with screenshots taken before S0. Desktop must be pixel-identical. The phone may differ only in the in-between frames.
4. Run the 12-08 probe (`scratchpad/pw/measure.js`, `trace.js`). The numbers must not regress compared with the 12-08 results.
5. With DevTools emulating reduced motion: the hero is one still, 100dvh tall. The page scrolls natively, the navbar hides and shows, and opening an album locks scroll.

---

## 5. Intro merge (pill hero prototype as the site's first screen)

Source: `frontend/public/shot-hero.html` (vanilla, 2.1 s Web Animations timeline). The owner's firm requirements are applied below. The prototype file itself stays in `public/` as a reference and is not linked.

**S0 for the intro:** back up `src/App.tsx`, `index.html`, `src/components/HeroScroll.tsx`, `HeroScroll.css`, `src/lib/scrollStore.ts` and `src/hooks/useFrameSequence.ts` to `D:\vluprojects\resume_analyzer\shotbyshikhar\_backup_intro_2026-12-10\frontend\...` before editing.

**Order:** do section 4 first (S2, S4e, S4g, S5 and S6 `revealed` are prerequisites), then I1-I7.

### 5.1 Core idea: the pill is a window onto the real hero
The intro does **not** draw its own copy of frame 001. The overlay is an opaque "veil" (page black plus paper lines) with a **hole cut in it** with `clip-path: path(evenodd, "<viewport rect> <pill rounded-rect>")`. The real, already-mounted hero shows through the hole: the canvas at frame 0, cover-cropped by the engine, with the depth stage, vignette and fades. Consequences:
- The pill **is** frame 001, cropped exactly like the canvas, because it is the canvas.
- The handoff is the hole growing to the full viewport, then the veil fading and unmounting. **No visual jump is possible**, because no pixels are swapped.
- There is one loader. HeroScroll mounts under the overlay at t=0 and its `useFrameSequence` does all the preloading. The intro only reads `frameLoad.ts`.

Only clip-path, opacity and transform change. Nothing animates layout: the prototype animated `height`/`width`/`gap`; here the words move by `translateY`.

### 5.2 Files

| File | New/changed | Purpose |
|---|---|---|
| `src/components/intro/introTimeline.ts` | new, pure (no DOM) | cubic-bezier, layout and timeline math, hole path, paper paths. Unit-tested |
| `src/components/intro/introGate.ts` | new | `shouldPlayIntro()`, `INTRO_KEY`, `markIntroSeen()`. Kept outside the .tsx so the react-refresh lint stays clean |
| `src/components/intro/Intro.tsx` | new | overlay component |
| `src/components/intro/Intro.css` | new | styles |
| `src/App.tsx` | changed | mount, `inert`, pass `revealed` |
| `src/lib/scrollStore.ts` | changed | `setScrollLocked()` |
| `index.html` | changed | add Montserrat 800 |
| `tests/introTimeline.test.ts` | new | unit tests |

### 5.3 `introTimeline.ts` (exact math, ported from the prototype's phone branch, used on all sizes)
```ts
export const REVEAL_MS = 2100;
export const EXPAND_MS = 900;
export const FONT_WAIT_MAX_MS = 600;
export const HOLD_FOR_ALL_MS = 2700;   // since mount: wait for all blobs at most until here
export const CAP_MS = 3200;            // since mount: handoff starts no later than this (=> overlay gone <= ~4.1 s)
export const MARGIN = 20;
export const PILL_RATIO = 1.85;

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number; // Newton + bisection solve on x, return y; exact at 0 and 1
export const E1 = cubicBezier(.5, 0, .3, 1), E2 = cubicBezier(.45, 0, .3, 1), E3 = cubicBezier(.4, 0, .2, 1);
export const EX = cubicBezier(.65, 0, .2, 1);   // expansion

export interface IntroLayout { vw: number; vh: number; fs: number; colW: number; H: number; cx: number; cy: number }
/** maxWord100 = widest of the two words measured at font-size 100px. */
export function layoutIntro(vw: number, vh: number, maxWord100: number): IntroLayout {
  const avail = vw - 2 * MARGIN;
  const H = Math.min(avail / PILL_RATIO, vh * 0.46);         // phones: = avail/1.85, exactly the prototype
  const colW = H * PILL_RATIO;
  const fs = Math.min(colW / (maxWord100 / 100), vh * 0.165, vw * 0.34);
  return { vw, vh, fs, colW, H, cx: vw / 2, cy: vh * 0.47 };
}
// cy = 0.47*vh is the column centre. The pill centre is measured from the DOM slot (see 5.4); pass it in as py.

const seg = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export interface RevealFrame { w: number; h: number; gapEm: number; hairOp: number; paperOp: number }
/** t in 0..1 over REVEAL_MS. Keyframes copied from shot-hero.html (phone branch). */
export function revealAt(t: number, L: IntroLayout): RevealFrame {
  const w = L.colW * seg(t, 0, 0.14);                                   // clip inset(0 50%) -> inset(0), linear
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
  return (L.H - h) / 2 + (0.10 - gapEm) * L.fs;   // topDy = +shift, botDy = -shift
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
export function holePath(vw: number, vh: number, R: Rect): string; // "M0 0H{vw}V{vh}H0Z M{x+r} {y}H{x+w-r}A{r} {r} 0 0 1 {x+w} {y+r}V{y+h-r}A... Z", numbers toFixed(2)

/** The prototype's 15 paper strokes (seed 7, same PRNG and formula). */
export function paperPaths(): { d: string; sw: string; op: string }[];
```
During the expansion the words follow the hole edges: `topDy = rect.y - from.y` and `botDy = (rect.y + rect.h) - (from.y + from.h)`, with `opacity = wordsOp`.

### 5.4 `Intro.tsx`
Props: `{ onDone: () => void }`. Markup, ported from the prototype with the nav, footer, paragraph, "Let's Shoot" button and pill icons removed:
```tsx
<div ref={rootRef} className="intro" aria-hidden="true">
  <div ref={veilRef} className="intro-veil">
    <div ref={paperRef} className="intro-paper">
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">{PAPER.map((p, i) => <path key={i} d={p.d} strokeWidth={p.sw} style={{ opacity: p.op }} vectorEffect="non-scaling-stroke" />)}</svg>
    </div>
  </div>
  <div ref={hairRef} className="intro-hair" />
  <div ref={colRef} className="intro-col">
    <span ref={topRef} className="intro-word intro-word--top">SHOT</span>
    <span ref={slotRef} className="intro-slot" />
    <span ref={botRef} className="intro-word intro-word--bot"><span className="intro-by">by</span>SHIKHAR</span>
  </div>
  <div className="intro-progress"><div ref={progRef} className="intro-progress__fill" /></div>
</div>
```
`PAPER = paperPaths()` sits at module scope.

Behaviour:
1. **`useLayoutEffect` (mount):**
   - `history.scrollRestoration = 'manual'; window.scrollTo(0, 0); setScrollLocked(true);`
   - `m0 = performance.now()`.
   - Cleanup: `setScrollLocked(false); history.scrollRestoration = 'auto'`. StrictMode runs this twice, which is harmless.
2. **Fonts:** `await Promise.race([Promise.all([document.fonts.load('800 100px Montserrat'), document.fonts.load('italic 300 100px "Cormorant Garamond"')]), sleep(FONT_WAIT_MAX_MS)])`. Until then the root has class `is-waiting`: words `visibility: hidden`, veil `clip-path: none` (solid black).
3. **Measure:**
   - Set `--fs: 100px` on the root and read `maxWord100 = max(topRef.width, botRef.width)` from `getBoundingClientRect`.
   - Compute `L = layoutIntro(innerWidth, innerHeight, maxWord100)` and set `--fs: ${L.fs}px`, `--col-w: ${L.colW}px`, `--pill-h: ${L.H}px` on the root.
   - Read `py` = slot rect centre y (the final pill centre).
   - Remeasure on `resize` (debounced 100 ms) and keep the current phase and time.
4. **One subscriber on the shared ticker** (`addTicker`; there is no second rAF loop). It holds `phase: 'wait' | 'reveal' | 'hold' | 'expand' | 'done'` and `tR0` (set when fonts resolve). Each tick:
   - **reveal**: `t = min(1, (now - tR0)/REVEAL_MS)`, `f = revealAt(t, L)`, `R = pillRect(f.w, f.h, L, py)`. Write:
     - `veil.style.clipPath = \`path(evenodd, "${holePath(vw, vh, R)}")\``
     - `hair.style.clipPath = \`inset(${R.y}px ${vw-R.x-R.w}px ${vh-R.y-R.h}px ${R.x}px round ${R.r}px)\``, `hair.style.opacity = f.hairOp`
     - `paper.style.opacity = f.paperOp`
     - `top.style.transform = translate3d(0, ${s}px, 0)` and bottom with `-s`, where `s = wordShift(f.h, f.gapEm, L)`.
     When `t === 1`, go to `hold`. During `hold`, write nothing except progress.
   - **handoff test**, in reveal and hold, using `s = getFrameLoad()` and `el = now - m0`:
     ```
     go = (t === 1 && isCriticalReady(s) && (isAllFetched(s) || el >= HOLD_FOR_ALL_MS)) || el >= CAP_MS || (skip && isCriticalReady(s))
     ```
     If `go` is true, record `handoff = { at: el, blobs: s.blobs, decoded: s.decoded, critical: s.criticalDecoded, total: s.total }`, set `from = R` (the current pill rect, so a capped handoff mid-reveal expands from wherever the pill is), set `tE0 = now`, and enter `expand`.
   - **expand**: `e = min(1, (now - tE0)/EXPAND_MS)`, `{rect, wordsOp, veilOp} = expandAt(e, from, L)`. Write the veil clip-path and `root.style.opacity = veilOp`, plus the word transforms (following the hole edges, as in 5.3) and opacity. When `e === 1`:
     - `setScrollLocked(false)`
     - `markIntroSeen()`
     - `window.__introStats = { ...handoff, ttiMs: performance.now() }` (`ttiMs` is from navigation start, i.e. `performance.now()`'s origin)
     - `performance.mark('intro:done')`
     - `phase = 'done'`, `onDone()`
   - **progress** (every phase until expand): `p = 0.6*min(1, s.criticalDecoded/max(1,s.critical)) + 0.4*(s.blobs/max(1,s.total))`, written as `prog.style.transform = scaleX(p)` only when it changed by more than 0.01.
5. **Skip:** a `keydown` listener for Escape, Enter or Space, and a `pointerdown` listener on the root, set `skip = true`. If the reveal is still running, jump `tR0` so that `t = 1`. The handoff then waits only for the critical frames, capped by `CAP_MS`.
6. **Cleanup:** `removeTicker`, the listeners, and the resize timer.

### 5.5 `Intro.css` (black and ivory, values from the prototype)
```css
.intro { position: fixed; inset: 0; z-index: 3000; touch-action: none; overscroll-behavior: none;
  --ink: #f3eee3; --ink-2: rgba(243,238,227,.62); --fs: 100px; font-size: var(--fs); }
/* z 3000: above Navbar (1000) and AlbumDetail (2000), below the dev HUD (9999). */
.intro-veil { position: absolute; inset: 0; background: #030303; will-change: clip-path; }
.intro.is-waiting .intro-veil { clip-path: none !important; }
.intro-paper { position: absolute; inset: 0; opacity: 0;
  background: radial-gradient(80% 60% at 50% 40%, rgba(243,238,227,.05), transparent 70%), #0b0b0b; }
.intro-paper svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.intro-paper path { fill: none; stroke: #f6f1e6; stroke-linecap: round; }
.intro-hair { position: absolute; inset: 0; background: #6f6c66; pointer-events: none; clip-path: inset(50% 50%); }
.intro-col { position: absolute; left: 50%; top: 47%; transform: translate(-50%, -50%);
  width: var(--col-w); display: flex; flex-direction: column; align-items: stretch; gap: 0.1em; }
.intro-slot { height: var(--pill-h); }
.intro-word { font-family: var(--body); font-weight: 800; letter-spacing: -0.045em; line-height: .8;
  white-space: nowrap; color: var(--ink); will-change: transform, opacity; }
.intro-word--top { align-self: flex-start; }
.intro-word--bot { align-self: flex-end; }
.intro-by { font-family: var(--heading); font-style: italic; font-weight: 300; letter-spacing: 0;
  font-size: .34em; margin-right: .12em; color: var(--ink-2); vertical-align: .9em; }
.intro.is-waiting .intro-word { visibility: hidden; }
.intro-progress { position: absolute; left: 50%; bottom: max(28px, env(safe-area-inset-bottom)); width: 72px; height: 1px;
  transform: translateX(-50%); background: rgba(243,238,227,.12); overflow: hidden; }
.intro-progress__fill { height: 100%; background: rgba(243,238,227,.45); transform-origin: left; transform: scaleX(0); }
```
The `.intro-col` final gap is 0.1em, the prototype's end value; the timeline offsets the words from there. The column width is set while measuring at 100px, then the real size.

### 5.6 `introGate.ts`
```ts
export const INTRO_KEY = 'sbs:intro-seen';
export function shouldPlayIntro(): boolean {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(location.search);
  if (q.has('nointro')) return false;
  if (prefersReducedMotion()) return false;                       // reduced motion: skip entirely
  if (!CSS.supports('clip-path', 'path(evenodd, "M0 0H1V1Z")')) return false;
  if (q.has('intro')) return true;                                // force (testing), ignores the session flag
  if (location.hash) return false;                                // deep link: go straight to the section
  try { return sessionStorage.getItem(INTRO_KEY) !== '1'; } catch { return true; }
}
export function markIntroSeen() { try { sessionStorage.setItem(INTRO_KEY, '1'); } catch { /* private mode */ } }
```
The seen flag is written only when the intro completes, not on mount, so StrictMode's double effects and a reload mid-intro just replay it.

### 5.7 `scrollStore.ts`: scroll lock
```ts
// add to scrollStore: locked: false
export function setScrollLocked(locked: boolean) {
  scrollStore.locked = locked;
  document.documentElement.classList.toggle('intro-lock', locked);   // fallback, works before Lenis exists
  const l = scrollStore.lenis;
  if (l) locked ? l.stop() : l.start();
}
```
- In `initSmoothScroll`, right after `scrollStore.lenis = lenis`, add `if (scrollStore.locked) lenis.stop();`. It is needed because `Intro`'s layout effect (a child) runs **before** `App`'s `useEffect` creates Lenis.
- Add to `src/index.css`: `html.intro-lock, html.intro-lock body { overflow: hidden; }`.

### 5.8 `App.tsx`
```tsx
import { useEffect, useState } from 'react';
import { Intro } from './components/intro/Intro';
import { shouldPlayIntro } from './components/intro/introGate';
...
const [intro, setIntro] = useState(shouldPlayIntro);
return (
  <>
    <div className="app" inert={intro}>
      <Navbar />
      <HeroScroll revealed={!intro} />
      ...unchanged...
    </div>
    {intro && <Intro onDone={() => setIntro(false)} />}
  </>
);
```
- `inert` keeps keyboard focus and screen readers off the page while the overlay is up. The overlay itself has no focusable elements and is `aria-hidden`. `inert` is removed on the same render that unmounts the overlay.
- **What appears after the handoff:**
  - The navbar is already in place under the veil and is uncovered as the hole passes the top edge, so it needs no animation.
  - The hero brand, caption, scroll hint and dots fade in through their existing transitions, triggered by `revealed` (S6).
  - Stats, Services and the rest are below the fold and unchanged.
- Nothing from the prototype persists apart from the reveal itself.

### 5.9 `index.html` fonts
- The site loads Montserrat 200-700 and Cormorant Garamond italic 300/400 (`index.html:13`). The intro needs **Montserrat 800** (word weight) and Cormorant italic 300 (already loaded).
- Change `Montserrat:wght@200;300;400;500;600;700` to `Montserrat:wght@200;300;400;500;600;700;800`.
- No existing selector uses 800 (grep: none), so nothing else changes. Cost: one more woff2 of about 20-30 KB.
- Don't add 450/650; they were only used by the prototype's nav and footer, which are dropped.

### 5.10 Tests (`tests/introTimeline.test.ts`, `node:test`)
1. `cubicBezier(.4,0,.2,1)`: `f(0)=0`, `f(1)=1`, monotonic over 101 samples, `f(0.5)` ≈ 0.7756 ± 0.005.
2. `layoutIntro(390,844, 560)`: `H ≈ 189.19`, `colW ≈ 350`, `fs = min(350/5.6, 139.3, 132.6) = 62.5`.
3. `layoutIntro(1440,960, 560)`: `H = 441.6`, `colW ≈ 816.96`. The stack `1.8*fs + H` must be `< 0.94*vh`.
4. `revealAt` at the keyframes:
   - t=0: `w=0, h=1.5, hairOp=1, paperOp=0`
   - t=0.14: `w=colW, h=1.5`
   - t=0.30: `h=0.1H, hairOp=0`
   - t=0.58: `h=0.55H, gapEm=0.06`
   - t=0.78: `paperOp=1`
   - t=1: `h=H, gapEm=0.1`
5. `wordShift(H, 0.1, L) === 0`.
6. `expandAt(1, from, L).rect` covers `(-2,-2,vw+4,vh+4)` with `r=0`, and `veilOp=0`.
7. `holePath` contains exactly 2 `Z`s and 4 `A` arcs, and its radius never exceeds `min(w,h)/2`.
8. `paperPaths()` has length 15, and its first `d` string is stable (snapshot it).

### 5.11 Acceptance (coder runs; dev server at http://localhost:5174)
Write a Playwright probe (`scratchpad/pw/intro.js`, same launch code as `trace.js`) that, for each of {390x844 DPR 3 `isMobile:true hasTouch:true`, 1440x960 DPR 2}:
1. Goes to `/?intro` with `page.on('console')` and `page.on('pageerror')` collecting errors. **Zero errors is required.**
2. From 2.0 s, takes a screenshot every 50 ms until `window.__introStats` exists, plus 3 more after that. For each shot, compute the fraction of pixels darker than RGB 8. **No shot from expansion start onward may be more than 98% black, i.e. no blank frame.** Compare the last expansion shot with the first post-unmount shot: the mean absolute difference must be under 2/255. A larger difference means a jump.
3. Prints `__introStats`: `at` (handoff ms after mount), `ttiMs`, `blobs/total`, `decoded`, `critical`. **Report these numbers.** Expectations on localhost: `ttiMs` about 3.2-3.6 s, `blobs = total`, and `critical = 10`.
4. After the intro: `mouse.wheel(0, 600)` (touch: `page.touchscreen`, or `window.scrollBy` for the phone profile), wait 800 ms, and assert `scrollY > 0` and that the HUD frame moved (run with `&debug`).
5. Reloads in the same context: no intro (session flag). A new context with `reducedMotion: 'reduce'`: no intro, and the hero is the still.
6. Throttles the network (CDP `Network.emulateNetworkConditions`, "Slow 3G") on a fresh context: the overlay must be gone within about 4.2 s, with no errors.

Then `npx tsc -b --noEmit`, `npm run build` and `node --test "tests/*.test.ts"` must pass.

### 5.12 Risks (intro)
1. **Paint cost of the animated clip-path:** the veil (black plus a 15-path SVG) repaints each frame for about 3 s. Mitigation: SVG paths are cheap. If the trace shows more than 4 ms per frame on a mid phone, replace the SVG with a pre-rendered `<img>` of the same paths (data URL built once).
2. **Decoding during the intro on low-end phones:** fetch and `createImageBitmap` run off the main thread, but upload happens on draw. Only frame 0 is drawn during the intro, so the risk is low.
3. **The cap is hit with frame 0 still undecoded** (very slow network): the hole shows the hero shimmer, which is dark and animated, not a blank frame. The hero keeps loading normally.
4. **iOS Safari scroll lock:** `overflow:hidden` on html/body plus `touch-action:none` on the overlay. Check rubber-banding on a real device.
5. **StrictMode (dev)** runs effects twice: the frame-load store resets and refills from cache, and the intro timeline restarts once in the first milliseconds. Production is unaffected.
6. **Deep links** (`#albums`) skip the intro. That is intended.
7. **Rotation or resize mid-intro:** the layout is recomputed and the timeline continues. The prototype finished and rebuilt instead; this is a small behaviour difference.
8. **Browser support:** `clip-path: path(evenodd, ...)` needs Chrome 88+, Safari 13.1+, Firefox 97+. Older browsers fail `CSS.supports` and skip the intro.
9. **The hero reveal is gated by `revealed`:** if `onDone` were never called the brand and caption would stay hidden. `CAP_MS` guarantees `onDone` within about 4.1 s, and the effect cleanup unlocks scroll.

---

## Decisions (record with `hx decision add` once hx exists; it's not installed here)
- **D1.** Keep the 64-step crossfade instead of an integer frame snap. Snapping would visibly change the scrub, and the owner asked for identical visuals.
- **D2.** Revert the stopped 12-09 pass's phone DPR cap (1.5 back to 2), restoring the 12-08 sharpness. Raise the coarse bitmap budget to 128 MB (24 bitmaps) instead. The checklist's "±20 mobile" is met in source frames through the stride-2 set; a literal ±20 at full sharpness would cost about 216 MB, which is unsafe on phones.
- **D3.** `PX_PER_FRAME` is 14 (desktop) and 18 (phone, per playable frame), as the checklist asks. This shortens the hero scroll: desktop 3290 px against 3840 px at 960 tall; phone 2106 px against 3376 px. One constant in `frames.ts` re-tunes it.
- **D4.** The mobile frame set is a stride over the existing files (every 2nd frame), not a new asset folder. The source is already 1080 wide and ffmpeg isn't available. `MOBILE_STRIDE = 1` turns it off.
- **D5.** The intro pill is a clip-path hole onto the live hero canvas, not a copied image, so the frame-001 crop and the handoff are exact by construction. There is one loader, and the intro reads its progress from `frameLoad.ts`.
- **D6.** Handoff happens when the reveal is done **and** frames 0-9 are decoded **and** either all blobs are fetched or 2.7 s have passed, with a hard cap of 3.2 s after which the expansion starts anyway. The 0.9 s expansion keeps the total under about 4.1 s.
- **D7.** The intro uses the stacked SHOT / pill / by SHIKHAR layout at every size. The pill height is capped at 46vh on wide screens, and phones get exactly the prototype's phone geometry.
- **D8.** `?debug` HUD works in production builds too (it is opt-in). `?hud` stays dev-only, for compatibility.
