// Hero — full-screen cinematic opener with tagline
import { useEffect, useRef } from 'react';
import './Hero.css';

export function Hero() {
  const tagRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    // Stagger letters
    const el = tagRef.current;
    if (!el) return;
    const text = el.textContent || '';
    el.innerHTML = text.split('').map(ch =>
      ch === ' '
        ? ' '
        : `<span class="letter">${ch}</span>`
    ).join('');

    const letters = el.querySelectorAll<HTMLElement>('.letter');
    letters.forEach((l, i) => {
      l.style.transitionDelay = `${0.05 + i * 0.03}s`;
      l.style.opacity = '0';
      l.style.transform = 'translateY(24px)';
    });

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        letters.forEach(l => {
          l.style.opacity = '1';
          l.style.transform = 'translateY(0)';
        });
      });
    });
  }, []);

  return (
    <section id="home" className="hero-section">
      <div className="hero-bg">
        <div className="hero-gradient" />
        <div className="hero-grain" />
      </div>

      <div className="hero-content">
        <p className="hero-eyebrow">Premium Photography &amp; Videography</p>
        <h1 className="hero-title">
          <span className="title-line">Freeze</span>
          <span className="title-line italic">the Feeling</span>
        </h1>
        <p className="hero-sub">
          <span ref={tagRef}>Visual storytelling that transcends the moment</span>
        </p>
        <div className="hero-badges">
          <span className="badge">12+ Years</span>
          <span className="badge-divider">·</span>
          <span className="badge">1000+ Events</span>
          <span className="badge-divider">·</span>
          <span className="badge">Celebrity Collaborations</span>
        </div>
        <div className="hero-cta-row">
          <a href="#story" className="btn-primary">Our Story</a>
          <a href="#contact" className="btn-ghost">Book a Session</a>
        </div>
      </div>

      <div className="hero-scroll-hint">
        <div className="scroll-line" />
        <span>Scroll</span>
      </div>
    </section>
  );
}
