// Shared rAF ticker — single loop for all subscribers.
// A subscriber that returns false has nothing left to animate; when all of them do, the loop stops until wakeTicker().
type Subscriber = (dt: number, now: number) => void | boolean;

const subs = new Set<Subscriber>();
let preTick: Subscriber | null = null;
let rafId = 0;
let last = 0; // 0 = first frame after a pause

function loop(now: number) {
  const dt = last ? Math.min((now - last) / 1000, 0.064) : 1 / 60; // cap at 64 ms per spec
  last = now;
  rafId = requestAnimationFrame(loop);
  let busy = false;
  if (preTick && preTick(dt, now) !== false) busy = true;
  for (const fn of subs) if (fn(dt, now) !== false) busy = true;
  if (!busy) stop();
}

function stop() {
  cancelAnimationFrame(rafId);
  rafId = 0;
}

/** Something changed (scroll, resize, a frame arrived): run the loop again if it is asleep. */
export function wakeTicker() {
  if (rafId || (subs.size === 0 && !preTick)) return;
  last = 0;
  rafId = requestAnimationFrame(loop);
}

function maybeStop() {
  if (rafId && subs.size === 0 && !preTick) stop();
}

export function setPreTicker(fn: Subscriber | null) {
  preTick = fn;
  if (fn) wakeTicker();
  else maybeStop();
}

export function addTicker(fn: Subscriber) {
  subs.add(fn);
  wakeTicker();
}

export function removeTicker(fn: Subscriber) {
  subs.delete(fn);
  maybeStop();
}
