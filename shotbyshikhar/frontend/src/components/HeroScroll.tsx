// HeroScroll — Full-screen scroll-scrubbed frame animation (THE hero page)
// Canvas covers 100% of viewport and stays pinned until all 236 frames finish.
import { useRef, useState, useEffect, useCallback } from 'react';
import { useFrameSequence, type FrameDebugStats } from '../hooks/useFrameSequence';
import { useDepthStage } from '../hooks/useDepthStage';
import { TOTAL_FRAMES, SCRUB_PX, KEY_STILL_FRAME } from '../lib/frames';
import { scrollStore } from '../lib/scrollStore';
import { addTicker, removeTicker } from '../lib/ticker';
import { prefersReducedMotion } from '../lib/motion';
import { FrameDebugHud } from './FrameDebugHud';
import './HeroScroll.css';

// Story beats shown as caption overlays while scrolling through the 236 frames
const BEATS = [
  { p: 0.00, line1: 'Freeze',      line2: 'the Feeling',   sub: 'Premium photography & videography' },
  { p: 0.18, line1: 'Every',       line2: 'Glance',        sub: 'The look that says a thousand words' },
  { p: 0.35, line1: 'Every',       line2: 'Tear',          sub: 'Raw emotion, beautifully preserved' },
  { p: 0.52, line1: 'Every',       line2: 'Laugh',         sub: 'Joy captured in its purest form' },
  { p: 0.70, line1: '12 Years',    line2: 'of Mastery',    sub: '1000+ events · Celebrity collaborations' },
  { p: 0.87, line1: 'Your',        line2: 'Story Next',    sub: 'Book your session with Shortbyshikhar' },
];

const REDUCED = prefersReducedMotion();
const _q = new URLSearchParams(location.search);
const showHud = _q.has('debug') || (import.meta.env.DEV && _q.has('hud'));

export function HeroScroll({ revealed = true }: { revealed?: boolean } = {}) {
  const sectionRef  = useRef<HTMLDivElement>(null);
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const stageRef    = useRef<HTMLDivElement>(null);
  const vigRef      = useRef<HTMLDivElement>(null);
  const sheenRef    = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef(-1);
  const geomRef     = useRef({ top: 0, range: 1 });
  const beatIdxRef  = useRef(0);
  const activeRef   = useRef(true);
  const scrolledRef = useRef(false);
  const debugStatsRef = useRef<FrameDebugStats>({
    pos: 0,
    rawPos: 0,
    base: 0,
    next: 1,
    alpha: 0,
    decoded: 0,
    total: TOTAL_FRAMES,
    dtMs: 16.7,
    fps: 60,
    win: 0,
    blobs: 0,
    fetchQ: 0,
    decodeQ: 0,
    dropped: 0,
    late: 0,
  });

  const [beatIdx, setBeatIdx]   = useState(0);
  const [loaded, setLoaded]     = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // Cache section top & scroll range on mount/resize (zero layout read per tick)
  useEffect(() => {
    const measure = () => {
      const el = sectionRef.current;
      if (!el) return;
      geomRef.current = {
        top: el.offsetTop,
        range: Math.max(1, el.offsetHeight - window.innerHeight),
      };
    };
    measure();
    window.addEventListener('resize', measure, { passive: true });
    return () => window.removeEventListener('resize', measure);
  }, []);

  const getProgress = useCallback(() => {
    const { top, range } = geomRef.current;
    return Math.max(0, Math.min(1, (scrollStore.y - top) / range));
  }, []);

  // Pause per-frame hero work while the hero is off screen
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => { activeRef.current = entry.isIntersecting; },
      { rootMargin: '200px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Track progress, beat captions, progress bar & pointer position on shared ticker
  useEffect(() => {
    if (REDUCED) return;
    const onMouse = (e: MouseEvent) => {
      scrollStore.mouseX = (e.clientX / window.innerWidth)  * 2 - 1;
      scrollStore.mouseY = (e.clientY / window.innerHeight) * 2 - 1;
    };
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      scrollStore.mouseX = (t.clientX / window.innerWidth)  * 2 - 1;
      scrollStore.mouseY = (t.clientY / window.innerHeight) * 2 - 1;
    };

    let wasActive = true;
    const tick = () => {
      const isActive = activeRef.current;
      if (!isActive && !wasActive) return;
      wasActive = isActive; // one final pass on the transition frame so the bar ends at 1
      const p = getProgress();
      if (p === progressRef.current) return; // nothing scrolled: no style writes
      progressRef.current = p;

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${p})`;
      }

      if (p > 0.01 && !scrolledRef.current) {
        scrolledRef.current = true;
        setScrolled(true);
      }

      let nextBeat = 0;
      for (let i = BEATS.length - 1; i >= 0; i--) {
        if (p >= BEATS[i].p - 0.04) {
          nextBeat = i;
          break;
        }
      }
      if (nextBeat !== beatIdxRef.current) {
        beatIdxRef.current = nextBeat;
        setBeatIdx(nextBeat);
      }
    };

    addTicker(tick);
    window.addEventListener('mousemove', onMouse, { passive: true });
    window.addEventListener('touchmove', onTouch, { passive: true });
    return () => {
      removeTicker(tick);
      window.removeEventListener('mousemove', onMouse);
      window.removeEventListener('touchmove', onTouch);
    };
  }, [getProgress]);

  // Frame sequence engine
  useFrameSequence({
    canvasRef,
    scrollProgress: getProgress,
    enabled: true,
    onCriticalReady: () => setLoaded(true),
    stillFrame: REDUCED ? KEY_STILL_FRAME : undefined,
    debugStatsRef: showHud ? debugStatsRef : undefined,
    activeRef,
  });

  // 3D depth stage (enabled across devices unless reduced motion is preferred)
  useDepthStage({
    stageRef,
    vigRef,
    sheenRef,
    getScrollVel: () => scrollStore.velocity,
    getMouseXY:  () => [scrollStore.mouseX, scrollStore.mouseY],
    getProgress: () => Math.max(0, progressRef.current),
    enabled: !REDUCED,
    activeRef,
  });

  const beat = BEATS[beatIdx];
  const shown = loaded && revealed;

  return (
    <>
      {/* Sticky scroll driver: stays pinned for 600vh until all 236 frames finish */}
      <section
        id="home"
        ref={sectionRef}
        className="hero-scroll-section"
        style={{ height: REDUCED ? '100dvh' : `calc(100dvh + ${SCRUB_PX}px)` }}
      >
        <div className="hero-sticky">
          {/* Full-viewport 3D stage */}
          <div ref={stageRef} className="hero-stage">
            <canvas ref={canvasRef} className="hero-canvas" />

            {/* Loading shimmer */}
            <div className={`hero-shimmer ${loaded ? 'hidden' : ''}`} />

            {/* Vignette — darkens edges, shifts with tilt */}
            <div ref={vigRef} className="hero-vignette" />

            {/* Gold sheen */}
            <div ref={sheenRef} className="hero-sheen" />

            {/* Dark gradient at top for nav readability */}
            <div className="hero-top-fade" />

            {/* Dark gradient at bottom for caption readability */}
            <div className="hero-bottom-fade" />
          </div>

          {/* Brand name — top left */}
          <div className={`hero-brand ${shown ? 'visible' : ''}`}>
            <span className="brand-script">Short</span>
            <span className="brand-serif">byShikhar</span>
          </div>

          {/* Story beat captions — bottom */}
          <div className={`hero-caption ${shown ? 'visible' : ''}`}>
            <p className="caption-eyebrow">
              {String(beatIdx + 1).padStart(2, '0')} · {String(BEATS.length).padStart(2, '0')}
            </p>
            <h1 className="caption-heading" key={beatIdx}>
              <span>{beat.line1}</span>
              <em>{beat.line2}</em>
            </h1>
            <p className="caption-sub" key={beatIdx + 's'}>{beat.sub}</p>
          </div>

          {/* Scroll hint — before user scrolls */}
          <div className={`hero-scroll-hint ${scrolled ? 'gone' : shown ? 'visible' : ''}`}>
            <div className="hint-line" />
            <span>Scroll</span>
          </div>

          {/* Progress dots */}
          {!REDUCED && (
            <div className={`hero-dots ${revealed ? '' : 'pre'}`}>
              {BEATS.map((_, i) => (
                <div key={i} className={`hero-dot ${i === beatIdx ? 'active' : i < beatIdx ? 'done' : ''}`} />
              ))}
            </div>
          )}

          {/* Progress bar — bottom edge */}
          {!REDUCED && (
            <div className="hero-progress-track">
              <div ref={progressBarRef} className="hero-progress-fill" />
            </div>
          )}
        </div>
      </section>

      {/* Transition cue after all frames finish */}
      <div className="hero-after-arrow">
        <div className="after-line" />
        <span>↓ Our Services</span>
      </div>

      {showHud && (
        <FrameDebugHud statsRef={debugStatsRef} progressRef={progressRef} />
      )}
    </>
  );
}
