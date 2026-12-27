// Loads the album's photos for the ring: decoded off the main thread, downscaled, nearest to the front first.

import type { RingDone, RingJob } from './ringDecodeWorker';

export type LoadedPhoto = { index: number; source: ImageBitmap | HTMLCanvasElement; width: number; height: number };

const PARALLEL = 3;

export class PhotoLoader {
  private urls: string[];
  private maxSide: number;
  private priority: (index: number) => number; // lower loads sooner
  private onLoad: (photo: LoadedPhoto) => void;
  private abort = new AbortController();
  private worker: Worker | null = null;
  private waiting = new Map<number, (done: RingDone) => void>();
  private lastId = 0;
  private todo: Set<number>;
  private active = 0;
  /** How many may be started so far; the rest wait until the ring is close to the viewport. */
  private allowance = 0;

  constructor(urls: string[], maxSide: number, priority: (i: number) => number, onLoad: (p: LoadedPhoto) => void) {
    this.urls = urls;
    this.maxSide = maxSide;
    this.priority = priority;
    this.onLoad = onLoad;
    this.todo = new Set(urls.keys());
    try {
      this.worker = new Worker(new URL('./ringDecodeWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<RingDone>) => {
        const done = this.waiting.get(e.data.id);
        this.waiting.delete(e.data.id);
        done?.(e.data);
      };
      this.worker.onerror = () => this.dropWorker();
    } catch { /* no module workers: decode on the page */ }
  }

  private dropWorker() {
    this.worker?.terminate();
    this.worker = null;
    this.waiting.forEach((done, id) => done({ id, width: 0, height: 0 }));
    this.waiting.clear();
  }

  private async load(url: string, signal: AbortSignal): Promise<Omit<LoadedPhoto, 'index'>> {
    if (this.worker) {
      const id = ++this.lastId;
      const job: RingJob = { id, url: new URL(url, location.href).href, max: this.maxSide };
      const { source, width, height } = await new Promise<RingDone>(done => {
        this.waiting.set(id, done);
        this.worker!.postMessage(job);
      });
      if (source) return { source, width, height };
    }
    return decode(url, this.maxSide, signal);
  }

  allow(count: number) {
    this.allowance = Math.max(this.allowance, count);
    this.pump();
  }

  /** Start over (after a lost WebGL context the textures are gone). */
  reload() {
    this.abort.abort();
    this.abort = new AbortController();
    this.active = 0;
    this.todo = new Set(this.urls.keys());
    this.pump();
  }

  dispose() {
    this.abort.abort();
    this.todo.clear();
    this.waiting.clear();
    this.worker?.terminate();
  }

  private pump() {
    const { signal } = this.abort;
    while (this.active < PARALLEL && this.todo.size && this.urls.length - this.todo.size < this.allowance) {
      let best = -1;
      for (const i of this.todo) if (best < 0 || this.priority(i) < this.priority(best)) best = i;
      this.todo.delete(best);
      this.active++;
      this.load(this.urls[best], signal)
        .then(p => {
          if (signal.aborted) close(p.source);
          else this.onLoad({ index: best, ...p });
        })
        .catch(() => { /* a broken photo keeps its paper placeholder */ })
        .finally(() => {
          if (signal.aborted) return;
          this.active--;
          this.pump();
        });
    }
  }
}

export function close(source: LoadedPhoto['source']) {
  if ('close' in source) source.close();
}

function fit(w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

async function decode(url: string, max: number, signal: AbortSignal): Promise<Omit<LoadedPhoto, 'index'>> {
  if ('createImageBitmap' in window) {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`photo ${res.status}`);
    const blob = await res.blob();
    try {
      const full = await createImageBitmap(blob);
      const { width, height } = full;
      const s = fit(width, height, max);
      if (s.w === width) return { source: full, width, height };
      const source = await createImageBitmap(full, { resizeWidth: s.w, resizeHeight: s.h, resizeQuality: 'high' });
      full.close();
      return { source, width, height };
    } catch { /* older engines: take the <img> route below */ }
  }
  const img = new Image();
  img.crossOrigin = 'anonymous'; // photos added in the admin may come from another domain
  img.src = url;
  await img.decode();
  const s = fit(img.naturalWidth, img.naturalHeight, max);
  const canvas = document.createElement('canvas');
  canvas.width = s.w;
  canvas.height = s.h;
  canvas.getContext('2d')?.drawImage(img, 0, 0, s.w, s.h);
  return { source: canvas, width: img.naturalWidth, height: img.naturalHeight };
}
