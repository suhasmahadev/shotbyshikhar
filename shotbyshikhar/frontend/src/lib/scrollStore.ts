import Lenis from 'lenis';
import { setPreTicker, wakeTicker } from './ticker';
import { prefersReducedMotion, easeOutExpo, SCROLL_TO_DURATION, TOUCH } from './motion';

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

/** The section an in-page link points at, or null when the click is something else. */
function anchorTarget(e: MouseEvent): HTMLElement | null {
  const hash = (e.target as HTMLElement | null)?.closest('a[href^="#"]')?.getAttribute('href');
  return hash && hash !== '#' ? document.querySelector<HTMLElement>(hash) : null;
}

export function initSmoothScroll() {
  if (typeof window === 'undefined' || scrollStore.lenis) return () => {};

  // Touch and reduced motion: no Lenis, native scroll. Lenis would not smooth touch anyway, but its
  // non-passive touch listeners make the browser wait for the main thread before every scroll starts.
  if (TOUCH || prefersReducedMotion()) {
    const onScroll = () => {
      scrollStore.y = window.scrollY;
      wakeTicker();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', wakeTicker, { passive: true });
    onScroll();
    scrollStore.isLenisActive = false;
    let lastY = scrollStore.y;
    setPreTicker(dt => {
      const v = (scrollStore.y - lastY) / Math.max(dt * 60, 0.5); // px per 60 Hz frame, the unit Lenis reports
      lastY = scrollStore.y;
      scrollStore.velocity += (v - scrollStore.velocity) * Math.min(1, dt * 12); // touch scrolling is uneven frame to frame
      if (Math.abs(scrollStore.velocity) > 0.05) return true;
      scrollStore.velocity = 0;
      return false;
    });
    const onClick = (e: MouseEvent) => {
      const dest = anchorTarget(e);
      if (!dest) return;
      e.preventDefault();
      dest.scrollIntoView({ behavior: 'smooth' });
    };
    if (!prefersReducedMotion()) document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', wakeTicker);
      document.removeEventListener('click', onClick);
      setPreTicker(null);
    };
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
    const dest = anchorTarget(e);
    if (!dest) return;
    e.preventDefault();
    lenis.scrollTo(dest, {
      duration: SCROLL_TO_DURATION,
      easing: easeOutExpo,
    });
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
