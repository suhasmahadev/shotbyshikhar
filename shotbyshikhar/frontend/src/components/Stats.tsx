// Stats / achievements section
import { useEffect, useRef, useState } from 'react';
import './Stats.css';

const STATS = [
  { value: 12, suffix: '+', label: 'Years of Mastery' },
  { value: 1000, suffix: '+', label: 'Events Captured' },
  { value: 50, suffix: '+', label: 'Celebrity Clients' },
  { value: 100, suffix: '%', label: 'Client Satisfaction' },
];

function useCountUp(target: number, duration: number, start: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!start) return;
    let startTime: number | null = null;
    const raf = requestAnimationFrame(function step(ts) {
      if (!startTime) startTime = ts;
      const prog = Math.min((ts - startTime) / (duration * 1000), 1);
      const eased = 1 - Math.pow(1 - prog, 3);
      setCount(Math.round(eased * target));
      if (prog < 1) requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [start]);
  return count;
}

function StatItem({ value, suffix, label }: { value: number; suffix: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  const count = useCountUp(value, 1.8, started);

  useEffect(() => {
    const obs = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) setStarted(true); },
      { threshold: 0.5 }
    );
    if (ref.current) obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);

  return (
    <div ref={ref} className="stat-item">
      <div className="stat-value">
        <span className="stat-num">{count}</span>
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
