import { useEffect, useRef } from 'react';
import { addTicker, removeTicker } from '../lib/ticker';
import { TOTAL_FRAMES, frameUrl } from '../lib/frames';
import { clamp01, damp, coverDest } from '../lib/math';
import { scrollStore } from '../lib/scrollStore';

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
}

const MAX_CONCURRENT = 6;     // Spec 4.1: 6 parallel HTTP requests
const DECODE_LEAD_SEC = 0.12; // Spec 4.2: 120 ms lookahead
const NATIVE_DAMP_RATE = 12;  // Spec 4.3 & 8: ~12 Hz soft when native scroll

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
}: UseFrameSequenceOptions) {
  const bitmaps         = useRef<(ImageBitmap | null)[]>(Array(TOTAL_FRAMES).fill(null));
  const fetched         = useRef<boolean[]>(Array(TOTAL_FRAMES).fill(false));
  const decoding        = useRef<boolean[]>(Array(TOTAL_FRAMES).fill(false));
  const dampedPos       = useRef(0);
  const prevPos         = useRef(0);
  const lastPair        = useRef<[number, number, number]>([-1, -1, -1]);
  const activeFetches   = useRef(0);
  const fetchQ          = useRef<number[]>([]);
  const lastQueueCenter = useRef(-1);
  const firstFrameReady = useRef(false);
  const decodedCount    = useRef(0);
  const smoothFps       = useRef(60);

  function fetchFrame(i: number) {
    if (fetched.current[i] || decoding.current[i]) return;
    if (activeFetches.current >= MAX_CONCURRENT) return;
    decoding.current[i] = true;
    activeFetches.current++;

    fetch(frameUrl(i))
      .then(r => r.blob())
      .then(blob => createImageBitmap(blob)) // GPU decode, no resize options
      .then(bm => {
        bitmaps.current[i] = bm;
        fetched.current[i] = true;
        decodedCount.current++;
        activeFetches.current--;
        if (i === 0 && !firstFrameReady.current) {
          firstFrameReady.current = true;
          onFirstFrame?.();
        }
        const [lb, ln] = lastPair.current;
        if (i === lb || i === ln || lb === -1) {
          lastPair.current = [-1, -1, -1];
        }
        drainQueue();
      })
      .catch(() => {
        decoding.current[i] = false;
        activeFetches.current--;
        drainQueue();
      });
  }

  function drainQueue() {
    while (activeFetches.current < MAX_CONCURRENT && fetchQ.current.length > 0) {
      const idx = fetchQ.current.shift()!;
      fetchFrame(idx);
    }
  }

  // Spec 4.1: priority order: warm -> near (sorted by distance from lead frame) -> far
  function buildQueue(leadFrame: number) {
    const warm: number[] = [];
    const rest: number[] = [];
    for (let i = 0; i < TOTAL_FRAMES; i++) {
      if (fetched.current[i] || decoding.current[i]) continue;
      if (WARM_INDICES.has(i)) warm.push(i);
      else rest.push(i);
    }
    const byDist = (a: number, b: number) => Math.abs(a - leadFrame) - Math.abs(b - leadFrame);
    warm.sort(byDist);
    rest.sort(byDist);
    fetchQ.current = [...warm, ...rest];
    drainQueue();
  }

  // Nearest decoded fallback so fast scrubbing never stalls on a missing frame
  function nearestDecoded(target: number): ImageBitmap | null {
    if (bitmaps.current[target]) return bitmaps.current[target];
    for (let d = 1; d < TOTAL_FRAMES; d++) {
      if (target - d >= 0 && bitmaps.current[target - d]) return bitmaps.current[target - d];
      if (target + d < TOTAL_FRAMES && bitmaps.current[target + d]) return bitmaps.current[target + d];
    }
    return null;
  }

  function draw(canvas: HTMLCanvasElement, pos: number) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const base = Math.min(Math.floor(pos), TOTAL_FRAMES - 1);
    const next = Math.min(base + 1, TOTAL_FRAMES - 1);
    const frac = pos - Math.floor(pos);
    const q    = Math.round(frac * 64); // Spec 4.3: 64-step quantisation

    const [lb, ln, lq] = lastPair.current;
    if (lb === base && ln === next && lq === q) return;

    const bBase = nearestDecoded(base);
    if (!bBase) return;

    lastPair.current = [base, next, q];

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    ctx.globalAlpha = 1;
    ctx.drawImage(bBase, ...coverDest(bBase.width, bBase.height, W, H));

    const bNext = bitmaps.current[next];
    if (bNext && q > 0) {
      ctx.globalAlpha = q / 64;
      ctx.drawImage(bNext, ...coverDest(bNext.width, bNext.height, W, H));
    }
    ctx.globalAlpha = 1;
  }

  useEffect(() => {
    if (!enabled) return;

    // Spec 7.2: warm frame 0 immediately at high priority
    decoding.current[0] = true;
    activeFetches.current++;
    fetch(frameUrl(0), { priority: 'high' } as RequestInit)
      .then(r => r.blob())
      .then(blob => createImageBitmap(blob))
      .then(bm => {
        bitmaps.current[0] = bm;
        fetched.current[0] = true;
        decodedCount.current++;
        activeFetches.current--;
        firstFrameReady.current = true;
        lastPair.current = [-1, -1, -1];
        onFirstFrame?.();
        drainQueue();
      });

    // Spec 4.1: start remaining queue on requestIdleCallback (500ms timeout fallback)
    const hasIdle = 'requestIdleCallback' in window;
    const idleCb = hasIdle
      ? window.requestIdleCallback(() => buildQueue(0), { timeout: 500 })
      : setTimeout(() => buildQueue(0), 200);

    // Spec 7.7: pause fetches when tab is hidden
    const onVis = () => {
      if (!document.hidden) drainQueue();
    };
    document.addEventListener('visibilitychange', onVis);

    const tick = (dt: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const W = Math.round(canvas.clientWidth  * devicePixelRatio);
      const H = Math.round(canvas.clientHeight * devicePixelRatio);
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width  = W;
        canvas.height = H;
        lastPair.current = [-1, -1, -1];
      }

      const rawPos = clamp01(scrollProgress()) * (TOTAL_FRAMES - 1);

      // Spec 4.3: Lenis active -> target directly (rate = 0); native -> damp(rate=12)
      const isTouch = !scrollStore.isLenisActive || window.matchMedia('(pointer: coarse)').matches;
      dampedPos.current = isTouch
        ? damp(dampedPos.current, rawPos, NATIVE_DAMP_RATE, dt)
        : rawPos;

      // Spec 4.2: 120 ms decode lead prediction; only re-sort queue when lead frame changes
      const speed = dt > 0 ? (dampedPos.current - prevPos.current) / dt : 0;
      prevPos.current = dampedPos.current;
      const leadFrame = Math.max(
        0,
        Math.min(TOTAL_FRAMES - 1, Math.round(dampedPos.current + speed * DECODE_LEAD_SEC))
      );
      if (leadFrame !== lastQueueCenter.current && decodedCount.current < TOTAL_FRAMES) {
        lastQueueCenter.current = leadFrame;
        buildQueue(leadFrame);
      }

      draw(canvas, dampedPos.current);

      if (debugStatsRef?.current) {
        const dtMs = dt * 1000;
        const instFps = dt > 0 ? 1 / dt : 60;
        smoothFps.current += (instFps - smoothFps.current) * 0.1;
        const pos = dampedPos.current;
        const base = Math.min(Math.floor(pos), TOTAL_FRAMES - 1);
        const next = Math.min(base + 1, TOTAL_FRAMES - 1);
        const alpha = Math.round((pos - Math.floor(pos)) * 64) / 64;
        debugStatsRef.current = {
          pos,
          rawPos,
          base,
          next,
          alpha,
          decoded: decodedCount.current,
          total: TOTAL_FRAMES,
          dtMs,
          fps: smoothFps.current,
        };
      }
    };

    addTicker(tick);

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      removeTicker(tick);
      if (hasIdle) window.cancelIdleCallback(idleCb as number);
      else clearTimeout(idleCb as ReturnType<typeof setTimeout>);
      bitmaps.current.forEach(bm => bm?.close());
    };
  }, [enabled]);
}
