// Services: one full-screen photo per service. A capsule opens to full bleed as you scroll,
// then each next service rises over the last on a soft wave edge. Words are captions.
// Driven by a CSS view timeline on the section, so nothing runs in JS while scrolling.
// Browsers without view timelines (Safari before 26) run the same keyframes from servicesTimeline.ts.
import { useEffect, useRef, useState } from 'react';
import { fetchAlbums, coverOf, type Album } from '../lib/albums';
import { frameFileUrl } from '../lib/frames';
import { prefersReducedMotion } from '../lib/motion';
import { runWithoutTimeline } from './servicesTimeline';
import './Services.css';

type Service = { title: string; desc: string; tags: string; album?: string; fallback: string };

const SERVICES: Service[] = [
  { title: 'Weddings', desc: 'From the first glance to the last dance.', tags: 'Candid, traditional, pre-wedding', album: 'alb_weddings', fallback: frameFileUrl(1) },
  { title: 'Films', desc: 'Wedding and event films, graded and cut like cinema.', tags: '4K, cinematic edits, reels', fallback: frameFileUrl(61) },
  { title: 'Portraits', desc: 'Families, couples and teams, framed at their best.', tags: 'Family, couples, teams', album: 'alb_portraits', fallback: frameFileUrl(121) },
  { title: 'Corporate', desc: 'Conferences and launches, documented with quiet precision.', tags: 'Conferences, launches, CSR', album: 'alb_corporate', fallback: frameFileUrl(1) },
  { title: 'Candid', desc: 'The real moments that happen between the poses.', tags: 'Lifestyle, street, celebrations', album: 'alb_candid', fallback: frameFileUrl(61) },
  { title: 'Aerial', desc: 'Drone perspectives that give your story its full scale.', tags: '4K aerial, venues, real estate', album: 'alb_aerial', fallback: frameFileUrl(121) },
];

const SCRIPTED = typeof window !== 'undefined' && !CSS.supports('animation-timeline: view()') && !prefersReducedMotion();

export function Services() {
  const [albums, setAlbums] = useState<Album[]>([]);
  const sectionRef = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);

  // Photos load a screen and a half before the section arrives: clear of the first paint, but never late.
  // (Plain lazy loading would fetch each clipped layer only as it rises into view.)
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNear(true);
        io.disconnect();
      },
      { rootMargin: '150% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchAlbums(ctrl.signal).then(setAlbums).catch(() => {});
    return () => ctrl.abort();
  }, []);

  useEffect(() => (SCRIPTED && sectionRef.current ? runWithoutTimeline(sectionRef.current) : undefined), []);

  const src = (s: Service) => {
    const a = s.album ? albums.find(x => x.id === s.album) : undefined;
    return (a && coverOf(a)) || s.fallback;
  };

  return (
    <section id="services" ref={sectionRef} className={`services-section${SCRIPTED ? ' is-scripted' : ''}`} aria-labelledby="services-title">
      <div className="svs-stage">
        <div className="svs-sticky">
          <div className="svs-frame">
            {SERVICES.map((s, i) => (
              <div key={s.title} className={`svs-layer svs-layer--${i}`}>
                <div className="svs-img"><img src={src(s)} alt="" decoding="async" loading={near ? 'eager' : 'lazy'} /></div>
              </div>
            ))}
            <div className="svs-shade" aria-hidden="true" />
            <h2 id="services-title" className="svs-label">Services</h2>
            <ul className="svs-caps">
              {SERVICES.map((s, i) => (
                <li key={s.title} className={`svs-cap svs-cap--${i}`}>
                  <h3>{s.title}</h3>
                  <p>{s.desc}</p>
                  <p>{s.tags}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
