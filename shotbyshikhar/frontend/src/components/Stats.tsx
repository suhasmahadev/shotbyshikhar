// Stats / achievements section
import { useEffect, useRef } from 'react';
import './Stats.css';

const STATS = [
  { value: 12, suffix: '+', label: 'Years of Mastery' },
  { value: 1000, suffix: '+', label: 'Events Captured' },
  { value: 50, suffix: '+', label: 'Celebrity Clients' },
  { value: 100, suffix: '%', label: 'Client Satisfaction' },
];

/** Counts up by writing the text itself, so the section does not re-render on every frame. */
function countUp(el: HTMLElement, target: number, seconds: number) {
  let raf = 0;
  let t0 = 0;
  let shown = 0;
  const step = (now: number) => {
    t0 ||= now;
    const p = Math.min((now - t0) / (seconds * 1000), 1);
    const value = Math.round((1 - Math.pow(1 - p, 3)) * target);
    if (value !== shown) el.textContent = String(shown = value);
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

function StatItem({ value, suffix, label }: { value: number; suffix: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const numRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    const obs = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        obs.disconnect();
        stop = countUp(numRef.current!, value, 1.8);
      },
      { threshold: 0.5 }
    );
    if (ref.current) obs.observe(ref.current);
    return () => {
      obs.disconnect();
      stop?.();
    };
  }, [value]);

  return (
    <div ref={ref} className="stat-item">
      <div className="stat-value">
        <span ref={numRef} className="stat-num">0</span>
        <span className="stat-suffix">{suffix}</span>
      </div>
      <p className="stat-label">{label}</p>
    </div>
  );
}

export function Stats() {
  return (
    <section className="stats-section">
      <div className="stats-bg-text" aria-hidden>Shortbyshikhar</div>
      <div className="stats-grid">
        {STATS.map(s => <StatItem key={s.label} {...s} />)}
      </div>
    </section>
  );
}
