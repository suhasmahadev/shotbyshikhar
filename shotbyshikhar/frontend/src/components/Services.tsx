// Services: one full-screen photo per service. A capsule opens to full bleed as you scroll,
// then each next service rises over the last on a soft wave edge. Words are captions.
// Driven by a CSS view timeline on the section, so nothing runs in JS while scrolling.
import { useEffect, useState } from 'react';
import { fetchAlbums, coverOf, type Album } from '../lib/albums';
import './Services.css';

type Service = { title: string; desc: string; tags: string; album?: string; fallback: string };

const SERVICES: Service[] = [
  { title: 'Weddings', desc: 'From the first glance to the last dance.', tags: 'Candid, traditional, pre-wedding', album: 'alb_weddings', fallback: '/frames-webp/ezgif-frame-001.webp' },
  { title: 'Films', desc: 'Wedding and event films, graded and cut like cinema.', tags: '4K, cinematic edits, reels', fallback: '/frames-webp/ezgif-frame-060.webp' },
  { title: 'Portraits', desc: 'Families, couples and teams, framed at their best.', tags: 'Family, couples, teams', album: 'alb_portraits', fallback: '/frames-webp/ezgif-frame-120.webp' },
  { title: 'Corporate', desc: 'Conferences and launches, documented with quiet precision.', tags: 'Conferences, launches, CSR', album: 'alb_corporate', fallback: '/frames-webp/ezgif-frame-001.webp' },
  { title: 'Candid', desc: 'The real moments that happen between the poses.', tags: 'Lifestyle, street, celebrations', album: 'alb_candid', fallback: '/frames-webp/ezgif-frame-060.webp' },
  { title: 'Aerial', desc: 'Drone perspectives that give your story its full scale.', tags: '4K aerial, venues, real estate', album: 'alb_aerial', fallback: '/frames-webp/ezgif-frame-120.webp' },
];

export function Services() {
  const [albums, setAlbums] = useState<Album[]>([]);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchAlbums(ctrl.signal).then(setAlbums).catch(() => {});
    return () => ctrl.abort();
  }, []);

  const src = (s: Service) => {
    const a = s.album ? albums.find(x => x.id === s.album) : undefined;
    return (a && coverOf(a)) || s.fallback;
  };

  return (
    <section id="services" className="services-section" aria-labelledby="services-title">
      <div className="svs-stage">
        <div className="svs-sticky">
          <div className="svs-frame">
            {SERVICES.map((s, i) => (
              <div key={s.title} className={`svs-layer svs-layer--${i}`}>
                <img className="svs-img" src={src(s)} alt="" decoding="async" loading={i < 2 ? 'eager' : 'lazy'} />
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
