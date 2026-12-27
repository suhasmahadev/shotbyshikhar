// Page side of the phone flipbook: downloads the frames, and tells the renderer where the scroll is.
import { addTicker, removeTicker, wakeTicker } from '../ticker';
import { PX_PER_FRAME, TOTAL_FRAMES, SRC_W, SRC_H, FOCAL_X, FOCAL_Y, CRITICAL_FRAMES, frameUrl } from '../frames';
import { onFirstScreenPainted } from '../firstScreen';
import { resetFrameLoad, reportFrameLoad } from '../frameLoad';
import { clamp01 } from '../math';
import { computeCrop } from '../frameGeometry';
import type { CoreConfig, FromCore, ToCore } from './core';
import type { InitMessage } from './renderWorker';
import type { FrameDebugStats } from '../../hooks/useFrameSequence';

interface Options {
  scrollProgress: () => number;
  onFirstFrame?: () => void;
  onCriticalReady?: () => void;
  debugStatsRef?: { current: FrameDebugStats };
}
type Dispose = () => void;

const FETCHES = 6;
const CRITICAL_FALLBACK_MS = 2500;

function hasWebGL(canvas: HTMLCanvasElement | OffscreenCanvas): boolean {
  const gl = canvas.getContext('webgl') as WebGLRenderingContext | null;
  gl?.getExtension('WEBGL_lose_context')?.loseContext(); // phones allow only a few live contexts
  return gl !== null;
}

/** Starts the renderer on its own thread, or on this one where WebGL cannot run in a worker (Safari before 17). */
function startRenderer(canvas: HTMLCanvasElement, config: CoreConfig, onMessage: (msg: FromCore) => void): (msg: ToCore) => void {
  if ('transferControlToOffscreen' in canvas && hasWebGL(new OffscreenCanvas(1, 1))) {
    const worker = new Worker(new URL('./renderWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FromCore>) => onMessage(e.data);
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage({ canvas: offscreen, config } satisfies InitMessage, [offscreen]);
    return msg => {
      if (msg.t === 'dispose') worker.terminate();
      else worker.postMessage(msg);
    };
  }
  let handle: ((msg: ToCore) => void) | null = null;
  let queue: ToCore[] = [];
  import('./core').then(({ createFlipbookCore }) => {
    if (queue.some(m => m.t === 'dispose')) return;
    handle = createFlipbookCore(canvas, config, onMessage);
    queue.forEach(handle);
    queue = [];
  }).catch(() => { /* offline: the hero keeps its dark ground */ });
  return msg => { if (handle) handle(msg); else queue.push(msg); };
}

// A canvas can be handed to a worker only once, but React's StrictMode mounts twice in development:
// closing waits a moment, and a second mount picks the running flipbook up again.
const closing = new WeakMap<HTMLCanvasElement, { timer: ReturnType<typeof setTimeout>; reopen: (opts: Options) => Dispose }>();

/** Returns its cleanup. Null when the browser has no WebGL; the canvas is then untouched and free for a 2D context. */
export function createPhoneFlipbook(canvas: HTMLCanvasElement, opts: Options): Dispose | null {
  const open = closing.get(canvas);
  if (open) {
    clearTimeout(open.timer);
    closing.delete(canvas);
    return open.reopen(opts);
  }
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  if (!hasWebGL(document.createElement('canvas'))) return null;

  const n = TOTAL_FRAMES;
  const abort = new AbortController();
  let disposed = false;

  let criticalDone = false;
  let criticalTimer: ReturnType<typeof setTimeout> | undefined;
  const fireCritical = () => {
    if (criticalDone || disposed) return;
    criticalDone = true;
    clearTimeout(criticalTimer);
    opts.onCriticalReady?.();
  };
  const send = startRenderer(canvas, { n, srcW: SRC_W, srcH: SRC_H, critical: CRITICAL_FRAMES, pxPerFrame: PX_PER_FRAME, debug: !!opts.debugStatsRef }, msg => {
    if (disposed) return;
    if (msg.t === 'progress') {
      if (!criticalTimer) {
        criticalTimer = setTimeout(fireCritical, CRITICAL_FALLBACK_MS);
        opts.onFirstFrame?.();
      }
      reportFrameLoad({ criticalDecoded: msg.critical, decoded: msg.decoded });
      if (msg.critical >= CRITICAL_FRAMES) fireCritical();
    } else if (opts.debugStatsRef) {
      const base = Math.min(Math.floor(msg.stats.pos), n - 1);
      opts.debugStatsRef.current = {
        ...msg.stats, rawPos: raw, base, next: Math.min(base + 1, n - 1), alpha: msg.stats.pos - base,
        total: n, blobs: fetched, fetchQ: n - fetched,
      };
      wakeTicker(); // the HUD reads it
    }
  });

  // ── size ──
  const resize = (w: number, h: number) => {
    if (!w || !h) return;
    send({ t: 'size', w, h, geom: computeCrop(SRC_W, SRC_H, w, h, Math.min(window.devicePixelRatio || 1, 2), undefined, FOCAL_X, FOCAL_Y) });
  };
  const ro = new ResizeObserver(([e]) => resize(e.contentRect.width, e.contentRect.height)); // also reports the first size
  ro.observe(canvas);

  // ── download ──
  const asked: boolean[] = Array(n).fill(false);
  const spread: number[] = [];
  for (let step = 32; step >= 1; step >>= 1) for (let i = 0; i < n; i += step) spread.push(i); // evenly over the whole scroll first
  let raw = 0;
  let fetched = 0;
  let fetching = 0;
  let bulkOpen = false; // only frame 0 until the first screen has painted

  function nextFetch(): number {
    for (let i = 0; i < CRITICAL_FRAMES; i++) if (!asked[i]) return i;
    const at = Math.round(raw);
    for (let d = 0; d < 5; d++) { // where the visitor is
      if (at + d < n && !asked[at + d]) return at + d;
      if (at - d >= 0 && !asked[at - d]) return at - d;
    }
    for (const i of spread) if (!asked[i]) return i;
    return -1;
  }
  function pumpFetch() {
    while (!disposed && fetching < FETCHES) {
      const i = bulkOpen ? nextFetch() : asked[0] ? -1 : 0;
      if (i < 0) return;
      asked[i] = true;
      fetching++;
      fetch(frameUrl(i), { signal: abort.signal, priority: i === 0 ? 'high' : i < CRITICAL_FRAMES ? 'auto' : 'low' } as RequestInit)
        .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
        .then(blob => {
          if (disposed) return;
          fetching--;
          send({ t: 'blob', i, blob });
          reportFrameLoad({ blobs: ++fetched });
          pumpFetch();
        })
        .catch(() => {
          if (disposed) return;
          fetching--;
          setTimeout(() => { asked[i] = false; pumpFetch(); }, 1500); // offline for a moment: try again, but not in a tight loop
        });
    }
  }

  const tick = () => {
    const at = clamp01(opts.scrollProgress()) * (n - 1);
    if (at !== raw) {
      raw = at;
      send({ t: 'at', raw });
    }
    return false; // the renderer has its own loop; scrolling wakes this one
  };

  const stage = canvas.parentElement;
  stage?.classList.add('is-gl'); // hides the CSS lighting layers and stops the CSS tilt: the shader does both
  resetFrameLoad(n, CRITICAL_FRAMES);
  pumpFetch();
  const offFirstScreen = onFirstScreenPainted(() => {
    bulkOpen = true;
    pumpFetch();
  });
  addTicker(tick);

  const close = () => {
    closing.delete(canvas);
    disposed = true;
    offFirstScreen();
    abort.abort();
    ro.disconnect();
    removeTicker(tick);
    clearTimeout(criticalTimer);
    send({ t: 'dispose' });
    stage?.classList.remove('is-gl');
  };
  const dispose = () => {
    const reopen = (next: Options) => {
      opts = next;
      return dispose;
    };
    closing.set(canvas, { timer: setTimeout(close), reopen });
  };
  return dispose;
}
