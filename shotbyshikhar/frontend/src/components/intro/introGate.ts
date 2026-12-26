import { prefersReducedMotion } from '../../lib/motion';

export const INTRO_KEY = 'sbs:intro-seen';

export function shouldPlayIntro(): boolean {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(location.search);
  if (q.has('nointro')) return false;
  if (prefersReducedMotion()) return false;                       // reduced motion: skip entirely
  if (!CSS.supports('clip-path', 'path(evenodd, "M0 0H1V1Z")')) return false;
  if (q.has('intro')) return true;                                // force (testing), ignores the session flag
  if (location.hash) return false;                                // deep link: go straight to the section
  try { return sessionStorage.getItem(INTRO_KEY) !== '1'; } catch { return true; }
}

export function markIntroSeen() {
  try { sessionStorage.setItem(INTRO_KEY, '1'); } catch { /* private mode */ }
}
