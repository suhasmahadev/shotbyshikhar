// Gallery — horizontal infinite marquee strip using sample frames
import { useEffect, useRef } from 'react';
import './Gallery.css';

// Sample 12 frames spread across the sequence for the mosaic
const PREVIEW_FRAMES = [1, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220].map(
  n => `/frames-webp/ezgif-frame-${String(n).padStart(3, '0')}.webp`
);

export function Gallery() {
  const stripRef = useRef<HTMLDivElement>(null);

  // Infinite marquee via CSS animation
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    // Duplicate items for seamless loop
    const kids = Array.from(strip.children);
    kids.forEach(k => strip.appendChild(k.cloneNode(true)));
  }, []);

  return (
    <section id="gallery" className="gallery-section">
      <div className="section-header">
        <p className="eyebrow">Our Work</p>
        <h2 className="section-title">The Portfolio</h2>
        <p className="section-sub">A glimpse of the stories we've told.</p>
      </div>

      <div className="gallery-marquee">
        <div ref={stripRef} className="gallery-strip">
          {PREVIEW_FRAMES.map((src, i) => (
            <div key={i} className="gallery-thumb">
              <img src={src} alt={`Portfolio frame ${i + 1}`} loading="lazy" />
              <div className="thumb-overlay" />
            </div>
          ))}
        </div>
      </div>

      <div className="gallery-cta">
        <a href="https://instagram.com/shortbyshikhar" target="_blank" rel="noreferrer" className="btn-ghost">
          View Full Portfolio →
        </a>
      </div>
    </section>
  );
}
