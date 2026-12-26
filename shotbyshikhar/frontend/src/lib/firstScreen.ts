// One-shot "the first screen is on the glass" signal. Heavy work that nobody can see yet (the bulk of the
// hero frames, the sections below the fold) waits for it, so it never competes with the first paint.
let painted = false;
const waiting = new Set<() => void>();

export function markFirstScreenPainted() {
  if (painted) return;
  painted = true;
  for (const fn of waiting) fn();
  waiting.clear();
}

/** Runs fn once the first screen has painted (right away if it already has). Returns an unsubscribe. */
export function onFirstScreenPainted(fn: () => void): () => void {
  if (painted) {
    fn();
    return () => {};
  }
  waiting.add(fn);
  return () => { waiting.delete(fn); };
}
