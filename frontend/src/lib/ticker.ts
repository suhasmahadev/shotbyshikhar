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

export function setPreTicker(fn: Subscriber | null) {
  preTick = fn;
}

export function addTicker(fn: Subscriber) {
  if (subs.size === 0) {
    last = performance.now();
    rafId = requestAnimationFrame(loop);
  }
  subs.add(fn);
}

export function removeTicker(fn: Subscriber) {
  subs.delete(fn);
  if (subs.size === 0) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}
