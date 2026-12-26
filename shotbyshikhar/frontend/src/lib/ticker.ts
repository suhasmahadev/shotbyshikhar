// Shared rAF ticker — single loop for all subscribers
type Subscriber = (dt: number, now: number) => void;

const subs = new Set<Subscriber>();
let preTick: Subscriber | null = null;
let rafId = 0;
let last = 0;

function loop(now: number) {
  const dt = Math.min((now - last) / 1000, 0.064); // cap at 64 ms per spec
  last = now;
  if (preTick) preTick(dt, now);
  for (const fn of subs) fn(dt, now);
  rafId = requestAnimationFrame(loop);
}

function ensureRunning() {
  if (!rafId) {
    last = performance.now();
    rafId = requestAnimationFrame(loop);
  }
}

function maybeStop() {
  if (rafId && subs.size === 0 && !preTick) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

export function setPreTicker(fn: Subscriber | null) {
  preTick = fn;
  if (fn) ensureRunning();
  else maybeStop();
}

export function addTicker(fn: Subscriber) {
  subs.add(fn);
  ensureRunning();
}

export function removeTicker(fn: Subscriber) {
  subs.delete(fn);
  maybeStop();
}
