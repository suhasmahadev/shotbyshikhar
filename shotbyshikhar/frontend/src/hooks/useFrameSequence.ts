import { useEffect } from 'react';
import { addTicker, removeTicker } from '../lib/ticker';
import { IS_PHONE, TOTAL_FRAMES, SRC_W, SRC_H, FOCAL_X, FOCAL_Y, CRITICAL_FRAMES, frameUrl } from '../lib/frames';
import { onFirstScreenPainted } from '../lib/firstScreen';
import { resetFrameLoad, reportFrameLoad } from '../lib/frameLoad';
import { clamp01, damp } from '../lib/math';
import { scrollStore } from '../lib/scrollStore';
import { createPhoneFlipbook } from '../lib/flipbook';
import { computeCrop, bitmapBudget, type CropGeom } from '../lib/frameGeometry';

export interface FrameDebugStats {
  pos: number;
  rawPos: number;
  base: number;
  next: number;
  alpha: number;
  decoded: number;
  total: number;
  dtMs: number;
  fps: number;
  win: number;
  blobs: number;
  fetchQ: number;
  decodeQ: number;
  dropped: number;
  late: number;
  /** draws that had to use the small copy of a frame (phone renderer only) */
  soft: number;
}

interface UseFrameSequenceOptions {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  scrollProgress: () => number; // 0–1
  enabled?: boolean;
  onFirstFrame?: () => void;
  /** Fires once when the first CRITICAL_FRAMES are decoded, or 2.5 s after frame 0 decoded. */
  onCriticalReady?: () => void;
  /** Reduced motion: decode and draw only this frame, no scrub loop. */
  stillFrame?: number;
  debugStatsRef?: React.MutableRefObject<FrameDebugStats>;
  /** When false, tick returns immediately (hero off screen). */
  activeRef?: React.RefObject<boolean>;
}

const MAX_CONCURRENT = 6;     // Spec 4.1: 6 parallel HTTP requests
const MAX_DECODE = 3;         // decodes in flight
const DECODE_LEAD_SEC = 0.12; // Spec 4.2: 120 ms lookahead
const LOOKAHEAD_MIN = 5;
const LOOKAHEAD_MAX = 10;
const CRITICAL_FALLBACK_MS = 2500;
const NATIVE_DAMP_RATE = 12;  // Spec 4.3 & 8: ~12 Hz soft when native scroll
const BUDGET_DESKTOP = 192e6;
const BUDGET_COARSE = 128e6;

// Spec 7.4: first 24 frames, then every 8th across the sequence
function buildWarmSet(): Set<number> {
  const warm = new Set<number>();
  for (let i = 0; i < Math.min(24, TOTAL_FRAMES); i++) warm.add(i);
  for (let i = 24; i < TOTAL_FRAMES; i += 8) warm.add(i);
  warm.add(TOTAL_FRAMES - 1);
  return warm;
}
const WARM_INDICES = buildWarmSet();

export function useFrameSequence({
  canvasRef,
  scrollProgress,
  enabled = true,
  onFirstFrame,
  onCriticalReady,
  stillFrame,
  debugStatsRef,
  activeRef,
}: UseFrameSequenceOptions) {
  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Phones: WebGL renderer with worker decoding. The canvas 2D path below is for desktop, and for phones without WebGL.
    if (IS_PHONE && stillFrame === undefined) {
      const book = createPhoneFlipbook(canvas, { scrollProgress, onFirstFrame, onCriticalReady, debugStatsRef });
      if (book) return book;
    }
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    // ── per-run state (StrictMode / HMR safe) ──
    let disposed = false;
    const abort = new AbortController();
    const blobs: (Blob | null)[] = Array(TOTAL_FRAMES).fill(null);
    const bitmaps: (ImageBitmap | null)[] = Array(TOTAL_FRAMES).fill(null);
    const bitmapKey: (string | null)[] = Array(TOTAL_FRAMES).fill(null);
    const fetching: boolean[] = Array(TOTAL_FRAMES).fill(false);
    const decoding: boolean[] = Array(TOTAL_FRAMES).fill(false);
    let bulkOpen = false; // only frame 0 is fetched until the first screen has painted
    let fetchedAll = false;
    let fetchedCount = 0;
    let activeFetches = 0;
    let activeDecodes = 0;
    let fetchQ: number[] = [];
    let decodeQ: number[] = [];
    let wanted = new Set<number>();
    let decodedCount = 0;
    let firstFrameReady = false;
    let lastPair: [number, number, number] = [-1, -1, -1];
    let lastLead = -1;
    let dir = 1;
    let dampedPos = 0;
    let prevPos = 0;
    let smoothFps = 60;
    let curBase = 0;
    let curNext = 1;
    let dropped = 0;
    let late = 0;
    let criticalFired = false;
    let criticalTimer: ReturnType<typeof setTimeout> | undefined;
    const still = stillFrame !== undefined;
    const critN = still ? 1 : Math.min(CRITICAL_FRAMES, TOTAL_FRAMES);
    resetFrameLoad(still ? 1 : TOTAL_FRAMES, critN);

    function criticalDecoded(): number {
      if (still) return bitmaps[stillFrame!] ? 1 : 0;
      let n = 0;
      for (let i = 0; i < critN; i++) if (bitmaps[i]) n++;
      return n;
    }
    function fireCritical() {
      if (criticalFired || disposed) return;
      criticalFired = true;
      clearTimeout(criticalTimer);
      onCriticalReady?.();
    }
    function reportDecoded() {
      const cd = criticalDecoded();
      reportFrameLoad({ criticalDecoded: cd, decoded: decodedCount });
      if (cd >= critN) fireCritical();
    }

    // ── geometry (ResizeObserver, not per tick) ──
    const coarseMq = window.matchMedia('(pointer: coarse)');
    let isCoarse = coarseMq.matches;
    const onCoarse = (e: MediaQueryListEvent) => {
      isCoarse = e.matches;
      applyGeometry(true);
    };
    coarseMq.addEventListener('change', onCoarse);

    let cssW = canvas.clientWidth || window.innerWidth;
    let cssH = canvas.clientHeight || window.innerHeight;
    let geomH = cssH; // height the current geometry was built for
    let g: CropGeom = computeCrop(SRC_W, SRC_H, cssW, cssH, Math.min(window.devicePixelRatio || 1, 2), undefined, FOCAL_X, FOCAL_Y);
    let maxBitmaps = bitmapBudget(g.W, g.H, isCoarse ? BUDGET_COARSE : BUDGET_DESKTOP);
    canvas.width = g.W;
    canvas.height = g.H;

    function applyGeometry(force = false) {
      geomH = cssH;
      const ng = computeCrop(SRC_W, SRC_H, cssW, cssH, Math.min(window.devicePixelRatio || 1, 2), undefined, FOCAL_X, FOCAL_Y);
      const nMax = bitmapBudget(ng.W, ng.H, isCoarse ? BUDGET_COARSE : BUDGET_DESKTOP);
      if (!force && ng.key === g.key) return;
      const sizeChanged = ng.W !== canvas!.width || ng.H !== canvas!.height;
      g = ng;
      maxBitmaps = nMax;
      if (sizeChanged) {
        canvas!.width = g.W;
        canvas!.height = g.H;
      }
      lastPair = [-1, -1, -1];
      rebuildDecodeQueue();
      if (still) draw(stillFrame!); // otherwise the next tick redraws (one draw per rAF)
    }

    let geomTimer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width || cssW;
      const h = e.contentRect.height || cssH;
      // A phone's address bar sliding away only changes the height. The canvas is object-fit: cover, so it
      // stays correct as is; rebuilding would re-decode every bitmap in the middle of a scroll.
      if (isCoarse && w === cssW && Math.abs(h - geomH) < geomH * 0.2) return;
      cssW = w;
      cssH = h;
      clearTimeout(geomTimer);
      geomTimer = setTimeout(() => applyGeometry(), 120);
    });
    ro.observe(canvas);

    // ── Stage A: fetch compressed blobs ──
    function fetchFrame(i: number) {
      if (fetching[i] || disposed) return;
      fetching[i] = true;
      activeFetches++;
      fetch(frameUrl(i), { signal: abort.signal, priority: i === 0 ? 'high' : i < CRITICAL_FRAMES ? 'auto' : 'low' } as RequestInit)
        .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
        .then(blob => {
          if (disposed) return;
          blobs[i] = blob;
          if (++fetchedCount >= TOTAL_FRAMES) fetchedAll = true;
          activeFetches--;
          reportFrameLoad({ blobs: fetchedCount });
          rebuildDecodeQueue();
          drainFetchQueue();
        })
        .catch(() => {
          if (disposed) return;
          fetching[i] = false;
          activeFetches--;
          drainFetchQueue();
        });
    }

    function drainFetchQueue() {
      while (!disposed && activeFetches < MAX_CONCURRENT && fetchQ.length > 0) {
        fetchFrame(fetchQ.shift()!);
      }
    }

    // Spec 4.1: priority order: warm -> near (sorted by distance from lead frame) -> far
    function buildFetchQueue(lead: number) {
      if (fetchedAll || !bulkOpen) return;
      const warm: number[] = [];
      const rest: number[] = [];
      for (let i = 0; i < TOTAL_FRAMES; i++) {
        if (fetching[i]) continue;
        if (WARM_INDICES.has(i)) warm.push(i);
        else rest.push(i);
      }
      const byDist = (a: number, b: number) => Math.abs(a - lead) - Math.abs(b - lead);
      warm.sort(byDist);
      rest.sort(byDist);
      fetchQ = [...warm, ...rest];
      drainFetchQueue();
    }

    // ── Stage B: decode cropped + resized bitmaps in a distance window ──
    function rebuildDecodeQueue() {
      if (disposed) return;
      const lead = lastLead < 0 ? 0 : lastLead;
      // cost: frames ahead of scroll direction are cheaper (~65-70% of window ahead)
      // O(maxBitmaps) merge of the ahead/behind sides (no 236-element sort per lead change)
      const order: number[] = [];
      if (lead >= 0 && lead < TOTAL_FRAMES) order.push(lead);
      let a = 1;
      let b = 1;
      const aheadCost = (n: number) => n * 0.7;
      const behindCost = (n: number) => n * 1.3;
      while (order.length < maxBitmaps && order.length < TOTAL_FRAMES) {
        const ai = lead + dir * a;
        const bi = lead - dir * b;
        const aOk = ai >= 0 && ai < TOTAL_FRAMES;
        const bOk = bi >= 0 && bi < TOTAL_FRAMES;
        if (!aOk && !bOk) break;
        if (aOk && (!bOk || aheadCost(a) <= behindCost(b))) { order.push(ai); a++; }
        else { order.push(bi); b++; }
      }
      wanted = new Set(order);
      decodeQ = order.filter(i => blobs[i] && !decoding[i] && (!bitmaps[i] || bitmapKey[i] !== g.key));
      evict();
      pumpDecode();
    }

    function evict() {
      if (decodedCount <= maxBitmaps) return;
      const cand: number[] = [];
      for (let i = 0; i < TOTAL_FRAMES; i++) {
        if (bitmaps[i] && !wanted.has(i) && i !== curBase && i !== curNext) cand.push(i);
      }
      cand.sort((a, b) => Math.abs(b - dampedPos) - Math.abs(a - dampedPos)); // farthest first
      for (const i of cand) {
        if (decodedCount <= maxBitmaps) break;
        bitmaps[i]!.close();
        bitmaps[i] = null;
        bitmapKey[i] = null;
        decodedCount--;
      }
      reportDecoded();
    }

    function pumpDecode() {
      while (!disposed && activeDecodes < MAX_DECODE && decodeQ.length > 0) {
        decodeFrame(decodeQ.shift()!);
      }
    }

    function decodeFrame(i: number) {
      const blob = blobs[i];
      if (!blob || decoding[i]) return;
      if (bitmaps[i] && bitmapKey[i] === g.key) return;
      decoding[i] = true;
      activeDecodes++;
      const geom = g;
      createImageBitmap(blob, geom.sx, geom.sy, geom.sw, geom.sh, {
        resizeWidth: geom.W,
        resizeHeight: geom.H,
        resizeQuality: 'medium',
      })
        .then(bm => {
          activeDecodes--;
          decoding[i] = false;
          if (disposed) {
            bm.close();
            return;
          }
          if (bitmaps[i]) bitmaps[i]!.close();
          else decodedCount++;
          bitmaps[i] = bm;
          bitmapKey[i] = geom.key;
          if (i === 0 && !firstFrameReady) {
            firstFrameReady = true;
            onFirstFrame?.();
            if (!criticalFired) criticalTimer = setTimeout(fireCritical, CRITICAL_FALLBACK_MS);
          }
          const [lb, ln] = lastPair;
          if (i === lb || i === ln || lb === -1) lastPair = [-1, -1, -1];
          evict();
          reportDecoded();
          if (still && i === stillFrame) draw(stillFrame);
          pumpDecode();
        })
        .catch(() => {
          activeDecodes--;
          decoding[i] = false;
          if (!disposed) pumpDecode();
        });
    }

    // Nearest decoded fallback so fast scrubbing never stalls on a missing frame
    function nearestDecoded(target: number): ImageBitmap | null {
      if (bitmaps[target]) return bitmaps[target];
      for (let d = 1; d < TOTAL_FRAMES; d++) {
        if (target - d >= 0 && bitmaps[target - d]) return bitmaps[target - d];
        if (target + d < TOTAL_FRAMES && bitmaps[target + d]) return bitmaps[target + d];
      }
      return null;
    }

    function blit(bm: ImageBitmap) {
      if (bm.width === canvas!.width && bm.height === canvas!.height) ctx!.drawImage(bm, 0, 0);
      else ctx!.drawImage(bm, 0, 0, canvas!.width, canvas!.height); // stale geometry: scale
    }

    function draw(pos: number) {
      const base = Math.min(Math.floor(pos), TOTAL_FRAMES - 1);
      const next = Math.min(base + 1, TOTAL_FRAMES - 1);
      curBase = base;
      curNext = next;
      const frac = pos - Math.floor(pos);
      const q = Math.round(frac * 64); // Spec 4.3: 64-step quantisation

      const [lb, ln, lq] = lastPair;
      if (lb === base && ln === next && lq === q) return;
      if (!bitmaps[base]) dropped++;

      const bBase = nearestDecoded(base);
      if (!bBase) return;

      lastPair = [base, next, q];

      ctx!.globalAlpha = 1;
      blit(bBase);

      const bNext = bitmaps[next];
      if (bNext && q > 0) {
        ctx!.globalAlpha = q / 64;
        blit(bNext);
        ctx!.globalAlpha = 1;
      }
    }

    // Spec 7.2: warm frame 0 immediately at high priority, then start the queue as soon as the first
    // screen has painted (idle callbacks are starved while the intro animates)
    fetchFrame(still ? stillFrame! : 0);
    const offFirstScreen = still ? undefined : onFirstScreenPainted(() => {
      bulkOpen = true;
      buildFetchQueue(Math.max(0, lastLead));
    });

    // Spec 7.7: resume fetches when tab is visible again
    const onVis = () => {
      if (!document.hidden) drainFetchQueue();
    };
    document.addEventListener('visibilitychange', onVis);

    const tick = (dt: number) => {
      if (activeRef && !activeRef.current) return;
      if (dt > 0.025) late++;

      const rawPos = clamp01(scrollProgress()) * (TOTAL_FRAMES - 1);

      // Spec 4.3: Lenis active -> target directly (rate = 0); native -> damp(rate=12)
      const isTouch = !scrollStore.isLenisActive || isCoarse;
      dampedPos = isTouch ? damp(dampedPos, rawPos, NATIVE_DAMP_RATE, dt) : rawPos;

      // Spec 4.2: 120 ms decode lead prediction; only re-sort queues when lead frame changes
      const speed = dt > 0 ? (dampedPos - prevPos) / dt : 0;
      prevPos = dampedPos;
      if (speed !== 0) dir = speed > 0 ? 1 : -1;
      const moving = Math.abs(speed) > 0.5; // frames/s
      const ahead = moving ? Math.min(LOOKAHEAD_MAX, Math.max(LOOKAHEAD_MIN, Math.abs(speed) * DECODE_LEAD_SEC)) : 0;
      const leadFrame = Math.max(0, Math.min(TOTAL_FRAMES - 1, Math.round(dampedPos + dir * ahead)));
      if (leadFrame !== lastLead) {
        lastLead = leadFrame;
        rebuildDecodeQueue();
        buildFetchQueue(leadFrame);
      }

      draw(dampedPos);

      if (debugStatsRef?.current) {
        const dtMs = dt * 1000;
        const instFps = dt > 0 ? 1 / dt : 60;
        smoothFps += (instFps - smoothFps) * 0.1;
        const pos = dampedPos;
        const base = Math.min(Math.floor(pos), TOTAL_FRAMES - 1);
        const next = Math.min(base + 1, TOTAL_FRAMES - 1);
        const alpha = Math.round((pos - Math.floor(pos)) * 64) / 64;
        debugStatsRef.current = {
          pos,
          rawPos,
          base,
          next,
          alpha,
          decoded: decodedCount,
          total: TOTAL_FRAMES,
          dtMs,
          fps: smoothFps,
          win: maxBitmaps,
          blobs: fetchedCount,
          fetchQ: fetchQ.length + activeFetches,
          decodeQ: decodeQ.length + activeDecodes,
          dropped,
          late,
          soft: 0,
        };
      }
    };

    if (still) {
      lastLead = dampedPos = stillFrame!;
    } else {
      addTicker(tick);
    }

    return () => {
      disposed = true;
      offFirstScreen?.();
      abort.abort();
      document.removeEventListener('visibilitychange', onVis);
      coarseMq.removeEventListener('change', onCoarse);
      ro.disconnect();
      clearTimeout(geomTimer);
      removeTicker(tick);
      clearTimeout(criticalTimer);
      for (let i = 0; i < TOTAL_FRAMES; i++) {
        bitmaps[i]?.close();
        bitmaps[i] = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
}
