// 3D Scroll-Scrubbed Frame Animation Section
import { useRef, useEffect, useState } from 'react';
import { useFrameSequence } from '../hooks/useFrameSequence';
import { useDepthStage } from '../hooks/useDepthStage';
import './ScrollStage.css';

const STORY_BEATS = [
  { progress: 0.0, label: 'The Moment Begins', sub: 'Every frame tells a story waiting to be told.' },
  { progress: 0.18, label: 'Eyes Open Wide', sub: 'We see what others miss — the glance, the tear, the laugh.' },
  { progress: 0.36, label: 'Light & Shadow', sub: 'Natural light sculpted into cinematic perfection.' },
  { progress: 0.54, label: 'The Human Element', sub: 'Emotion is our raw material, memory our canvas.' },
  { progress: 0.72, label: 'Motion in Still Life', sub: 'Even a photograph can hold a heartbeat.' },
  { progress: 0.90, label: 'Forever Yours', sub: '12 years, 1000+ events — every one a masterpiece.' },
];

// Global scroll velocity tracker
const scrollState = {
  velocity: 0,
  mouseX: 0,
  mouseY: 0,
};

export function ScrollStage() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const vigRef = useRef<HTMLDivElement>(null);
  const sheenRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef(0);
  const [beatIdx, setBeatIdx] = useState(0);
  const lastScrollY = useRef(0);
  const velRef = useRef(0);

  // Compute scroll progress within this section
  const getProgress = () => {
    const section = sectionRef.current;
    if (!section) return 0;
    const { top, height } = section.getBoundingClientRect();
    const vh = window.innerHeight;
    const scrollRange = height - vh;
    if (scrollRange <= 0) return 0;
    return Math.max(0, Math.min(1, -top / scrollRange));
  };

  // Scroll velocity tracking
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      const y = window.scrollY;
      velRef.current = y - lastScrollY.current;
      lastScrollY.current = y;
      scrollState.velocity = velRef.current;

      // Update active beat
      const p = getProgress();
      progressRef.current = p;
      for (let i = STORY_BEATS.length - 1; i >= 0; i--) {
        if (p >= STORY_BEATS[i].progress - 0.04) {
          setBeatIdx(i);
          break;
        }
      }
    };

    const onMouse = (e: MouseEvent) => {
      scrollState.mouseX = (e.clientX / window.innerWidth) * 2 - 1;
      scrollState.mouseY = (e.clientY / window.innerHeight) * 2 - 1;
    };
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      scrollState.mouseX = (t.clientX / window.innerWidth) * 2 - 1;
      scrollState.mouseY = (t.clientY / window.innerHeight) * 2 - 1;
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('mousemove', onMouse, { passive: true });
    window.addEventListener('touchmove', onTouch, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('mousemove', onMouse);
      window.removeEventListener('touchmove', onTouch);
      cancelAnimationFrame(frame);
    };
  }, []);

  // Frame animation
  useFrameSequence({
    canvasRef,
    scrollProgress: getProgress,
    enabled: true,
  });

  // 3D depth stage — desktop only
  const isDesktop = typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
  useDepthStage({
    stageRef,
    vigRef,
    sheenRef,
    getScrollVel: () => scrollState.velocity,
    getMouseXY: () => [scrollState.mouseX, scrollState.mouseY],
    getProgress: () => progressRef.current,
    enabled: isDesktop,
  });

  const beat = STORY_BEATS[beatIdx];

  return (
    <section id="story" ref={sectionRef} className="scroll-stage-section">
      <div ref={stickyRef} className="scroll-stage-sticky">
        {/* 3D perspective wrapper */}
        <div className="depth-perspective">
          <div ref={stageRef} className="depth-stage">
            {/* Frame canvas */}
            <canvas ref={canvasRef} className="frame-canvas" />

            {/* Vignette overlay */}
            <div ref={vigRef} className="vignette-overlay" />

            {/* Gold sheen overlay */}
            <div ref={sheenRef} className="sheen-overlay" />
          </div>
        </div>

        {/* Story beat captions */}
        <div className="beat-caption">
          <div className="beat-index">
            {String(beatIdx + 1).padStart(2, '0')} / {String(STORY_BEATS.length).padStart(2, '0')}
          </div>
          <h2 className="beat-label" key={beatIdx}>{beat.label}</h2>
          <p className="beat-sub" key={beatIdx + 'sub'}>{beat.sub}</p>
        </div>

        {/* Progress bar */}
        <div className="stage-progress-track">
          <div
            className="stage-progress-fill"
            ref={(el) => {
              if (!el) return;
              // Live update via RAF — avoids React re-renders
              const update = () => {
                el.style.transform = `scaleX(${progressRef.current})`;
                requestAnimationFrame(update);
              };
              requestAnimationFrame(update);
            }}
          />
        </div>

        {/* Beat dots */}
        <div className="beat-dots">
          {STORY_BEATS.map((_, i) => (
            <div key={i} className={`beat-dot ${i === beatIdx ? 'active' : i < beatIdx ? 'done' : ''}`} />
          ))}
        </div>
      </div>
    </section>
  );
}
