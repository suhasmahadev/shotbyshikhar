import Lenis from 'lenis';
import { setPreTicker } from './ticker';

export const scrollStore = {
  y: typeof window !== 'undefined' ? window.scrollY : 0,
  velocity: 0,
  mouseX: 0,
  mouseY: 0,
  lenis: null as Lenis | null,
  isLenisActive: false,
};

export function initSmoothScroll() {
  if (typeof window === 'undefined' || scrollStore.lenis) return () => {};

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lenis = new Lenis({
    lerp: prefersReduced ? 1 : 0.12,
    smoothWheel: !prefersReduced,
    syncTouch: false, // keep native mobile touch momentum responsive
    wheelMultiplier: 1,
  });

  scrollStore.lenis = lenis;
  scrollStore.isLenisActive = !prefersReduced;

  lenis.on('scroll', ({ scroll, velocity }: { scroll: number; velocity: number }) => {
    scrollStore.y = scroll;
    scrollStore.velocity = velocity;
  });

  // Run Lenis before frame/depth subscribers in the same rAF tick (0 ms scroll-to-frame latency)
  setPreTicker((_dt, now) => {
    lenis.raf(now);
  });

  // Smooth anchor link navigation via Lenis
  const onClick = (e: MouseEvent) => {
    const target = (e.target as HTMLElement | null)?.closest('a[href^="#"]') as HTMLAnchorElement | null;
    if (!target) return;
    const hash = target.getAttribute('href');
    if (!hash || hash === '#') return;
    const dest = document.querySelector(hash);
    if (dest) {
      e.preventDefault();
      lenis.scrollTo(dest as HTMLElement, { duration: 1.0 });
    }
  };
  document.addEventListener('click', onClick);

  return () => {
    document.removeEventListener('click', onClick);
    setPreTicker(null);
    lenis.destroy();
    scrollStore.lenis = null;
    scrollStore.isLenisActive = false;
  };
}
