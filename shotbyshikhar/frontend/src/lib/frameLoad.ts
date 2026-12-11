// Progress of the frame loader (single loader lives in useFrameSequence; consumers only read).
export interface FrameLoadState { total: number; critical: number; blobs: number; criticalDecoded: number; decoded: number }

const state: FrameLoadState = { total: 0, critical: 0, blobs: 0, criticalDecoded: 0, decoded: 0 };
const subs = new Set<(s: Readonly<FrameLoadState>) => void>();

function emit() { for (const fn of subs) fn(state); }

export function getFrameLoad(): Readonly<FrameLoadState> { return state; }
export function resetFrameLoad(total: number, critical: number) {
  Object.assign(state, { total, critical, blobs: 0, criticalDecoded: 0, decoded: 0 });
  emit();
}
export function reportFrameLoad(p: Partial<FrameLoadState>) { Object.assign(state, p); emit(); }
export function onFrameLoad(fn: (s: Readonly<FrameLoadState>) => void): () => void {
  subs.add(fn);
  return () => { subs.delete(fn); };
}
export const isCriticalReady = (s: Readonly<FrameLoadState> = state) => s.critical > 0 && s.criticalDecoded >= s.critical;
export const isAllFetched = (s: Readonly<FrameLoadState> = state) => s.total > 0 && s.blobs >= s.total;

/** Resolves true when critical frames are decoded, false on timeout. */
export function whenCriticalReady(timeoutMs: number): Promise<boolean> {
  return new Promise(resolve => {
    if (isCriticalReady()) { resolve(true); return; }
    const off = onFrameLoad(s => { if (isCriticalReady(s)) settle(true); });
    const timer = setTimeout(() => settle(false), timeoutMs);
    function settle(v: boolean) { clearTimeout(timer); off(); resolve(v); }
  });
}
