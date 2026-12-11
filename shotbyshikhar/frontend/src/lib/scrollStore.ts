import Lenis from 'lenis';
import { setPreTicker } from './ticker';
import { prefersReducedMotion, easeOutExpo, SCROLL_TO_DURATION } from './motion';

export const scrollStore = {
  y: typeof window !== 'undefined' ? window.scrollY : 0,
  velocity: 0,
  mouseX: 0,
  mouseY: 0,
  lenis: null as Lenis | null,
  isLenisActive: false,
  locked: false,
};

export function setScrollLocked(locked: boolean) {
  scrollStore.locked = locked;
  document.documentElement.classList.toggle('intro-lock', locked); // fallback, works before Lenis exists
  const l = scrollStore.lenis;
  if (l) { if (locked) l.stop(); else l.start(); }
}

export function initSmoothScroll() {
  if (typeof window === 'undefined' || scrollStore.lenis) return () => {};

  // Reduced motion: no Lenis, native scroll (+ keep scrollStore.y in sync for Navbar etc.)
  if (prefersReducedMotion()) {
    const onScroll = () => { scrollStore.y = window.scrollY; };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    scrollStore.isLenisActive = false;
    return () => window.removeEventListener('scroll', onScroll);
  }

  const lenis = new Lenis({
    lerp: 0.08,
    smoothWheel: true,
    syncTouch: false, // keep native mobile touch momentum responsive
    wheelMultiplier: 1,
    autoRaf: false,
  });

  scrollStore.lenis = lenis;
  scrollStore.isLenisActive = true;
  if (scrollStore.locked) lenis.stop();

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
      lenis.scrollTo(dest as HTMLElement, {
        duration: SCROLL_TO_DURATION,
        easing: easeOutExpo,
      });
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
