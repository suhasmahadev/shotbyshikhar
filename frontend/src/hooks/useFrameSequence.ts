import { useEffect } from 'react';
import { addTicker, removeTicker } from '../lib/ticker';
import { TOTAL_FRAMES, SRC_W, SRC_H, frameUrl } from '../lib/frames';
import { clamp01, damp } from '../lib/math';
import { scrollStore } from '../lib/scrollStore';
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
}

interface UseFrameSequenceOptions {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  scrollProgress: () => number; // 0–1
  enabled?: boolean;
  onFirstFrame?: () => void;
  debugStatsRef?: React.MutableRefObject<FrameDebugStats>;
  /** When false, tick returns immediately (hero off screen). */
  activeRef?: React.RefObject<boolean>;
}

const MAX_CONCURRENT = 6;     // Spec 4.1: 6 parallel HTTP requests
const MAX_DECODE = 3;         // decodes in flight
const DECODE_LEAD_SEC = 0.12; // Spec 4.2: 120 ms lookahead
const NATIVE_DAMP_RATE = 12;  // Spec 4.3 & 8: ~12 Hz soft when native scroll
const BUDGET_DESKTOP = 192e6;
const BUDGET_COARSE = 96e6;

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
  debugStatsRef,
  activeRef,
}: UseFrameSequenceOptions) {
  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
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
    let g: CropGeom = computeCrop(SRC_W, SRC_H, cssW, cssH, Math.min(window.devicePixelRatio || 1, 2));
    let maxBitmaps = bitmapBudget(g.W, g.H, isCoarse ? BUDGET_COARSE : BUDGET_DESKTOP);
    canvas.width = g.W;
    canvas.height = g.H;

    function applyGeometry(force = false) {
      const ng = computeCrop(SRC_W, SRC_H, cssW, cssH, Math.min(window.devicePixelRatio || 1, 2));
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
      draw(dampedPos);
    }

    let geomTimer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(([e]) => {
      cssW = e.contentRect.width || cssW;
      cssH = e.contentRect.height || cssH;
      clearTimeout(geomTimer);
      geomTimer = setTimeout(() => applyGeometry(), 120);
    });
    ro.observe(canvas);

    // ── Stage A: fetch compressed blobs ──
    function fetchFrame(i: number) {
      if (fetching[i] || disposed) return;
      fetching[i] = true;
      activeFetches++;
      fetch(frameUrl(i), { signal: abort.signal, priority: i === 0 ? 'high' : 'auto' } as RequestInit)
        .then(r => r.blob())
        .then(blob => {
          if (disposed) return;
          blobs[i] = blob;
          activeFetches--;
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
      const cost = (i: number) => {
        const d = i - lead;
        return (d * dir >= 0 ? 0.7 : 1.3) * Math.abs(d);
      };
      const order = Array.from({ length: TOTAL_FRAMES }, (_, i) => i).sort((a, b) => cost(a) - cost(b));
      wanted = new Set(order.slice(0, maxBitmaps));
      decodeQ = order
        .slice(0, maxBitmaps)
        .filter(i => blobs[i] && !decoding[i] && (!bitmaps[i] || bitmapKey[i] !== g.key));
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
          }
          const [lb, ln] = lastPair;
          if (i === lb || i === ln || lb === -1) lastPair = [-1, -1, -1];
          evict();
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

    // Spec 7.2: warm frame 0 immediately at high priority
    fetchFrame(0);

    // Spec 4.1: start remaining queue on requestIdleCallback (500ms timeout fallback)
    const hasIdle = 'requestIdleCallback' in window;
    const idleCb = hasIdle
      ? window.requestIdleCallback(() => buildFetchQueue(0), { timeout: 500 })
      : setTimeout(() => buildFetchQueue(0), 200);

    // Spec 7.7: resume fetches when tab is visible again
    const onVis = () => {
      if (!document.hidden) drainFetchQueue();
    };
    document.addEventListener('visibilitychange', onVis);

    const tick = (dt: number) => {
      if (activeRef && !activeRef.current) return;

      const rawPos = clamp01(scrollProgress()) * (TOTAL_FRAMES - 1);

      // Spec 4.3: Lenis active -> target directly (rate = 0); native -> damp(rate=12)
      const isTouch = !scrollStore.isLenisActive || isCoarse;
      dampedPos = isTouch ? damp(dampedPos, rawPos, NATIVE_DAMP_RATE, dt) : rawPos;

      // Spec 4.2: 120 ms decode lead prediction; only re-sort queues when lead frame changes
      const speed = dt > 0 ? (dampedPos - prevPos) / dt : 0;
      prevPos = dampedPos;
      if (speed !== 0) dir = speed > 0 ? 1 : -1;
      const leadFrame = Math.max(
        0,
        Math.min(TOTAL_FRAMES - 1, Math.round(dampedPos + speed * DECODE_LEAD_SEC))
      );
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
        };
      }
    };

    addTicker(tick);

    return () => {
      disposed = true;
      abort.abort();
      document.removeEventListener('visibilitychange', onVis);
      coarseMq.removeEventListener('change', onCoarse);
      ro.disconnect();
      clearTimeout(geomTimer);
      removeTicker(tick);
      if (hasIdle) window.cancelIdleCallback(idleCb as number);
      else clearTimeout(idleCb as ReturnType<typeof setTimeout>);
      for (let i = 0; i < TOTAL_FRAMES; i++) {
        bitmaps[i]?.close();
        bitmaps[i] = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
}
