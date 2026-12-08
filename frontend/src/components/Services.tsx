// Services section
import { useRef, useEffect, type ReactElement } from 'react';
import './Services.css';

const svgProps = {
  width: 28,
  height: 28,
  viewBox: '0 0 32 32',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.25,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

const RingIcon = () => (
  <svg {...svgProps}>
    <circle cx="16" cy="20" r="7.5" />
    <path d="M12.5 8.5 16 4l3.5 4.5L16 12z" />
  </svg>
);
const FilmIcon = () => (
  <svg {...svgProps}>
    <rect x="4" y="12" width="24" height="15" rx="1.5" />
    <path d="M4 12l2.5-6 5 1.5L9 12M13 7.5l5 1.5-2.5 3M19.5 9l5 1.5-2 1.5" />
  </svg>
);
const BuildingIcon = () => (
  <svg {...svgProps}>
    <path d="M7 28V6h12v22M19 14h6v14M3 28h26M11 11h4M11 16h4M11 21h4" />
  </svg>
);
const BurstIcon = () => (
  <svg {...svgProps}>
    <path d="M16 4v7M16 21v7M4 16h7M21 16h7M8 8l4.5 4.5M19.5 19.5 24 24M24 8l-4.5 4.5M12.5 19.5 8 24" />
  </svg>
);
const ApertureIcon = () => (
  <svg {...svgProps}>
    <circle cx="16" cy="16" r="12" />
    <path d="M16 4l5 9M27.4 11.5H17M24 25l-5-9M8 25l5-9M4.6 11.5H15M12 5.5l4 7" />
  </svg>
);
const DroneIcon = () => (
  <svg {...svgProps}>
    <rect x="12.5" y="13" width="7" height="6" rx="1.5" />
    <path d="M12.5 13 7.5 8M19.5 13l5-5M12.5 19l-5 5M19.5 19l5 5" />
    <circle cx="6" cy="6.5" r="2.5" />
    <circle cx="26" cy="6.5" r="2.5" />
    <circle cx="6" cy="25.5" r="2.5" />
    <circle cx="26" cy="25.5" r="2.5" />
  </svg>
);
const PeopleIcon = () => (
  <svg {...svgProps}>
    <circle cx="12" cy="11" r="4" />
    <path d="M4 27c0-5 3.5-8 8-8s8 3 8 8" />
    <circle cx="23" cy="12" r="3" />
    <path d="M23 19c3 .4 5 2.8 5 8" />
  </svg>
);
const ScissorsIcon = () => (
  <svg {...svgProps}>
    <circle cx="8" cy="23" r="3.5" />
    <circle cx="8" cy="9" r="3.5" />
    <path d="M11 11l16 12M11 21 27 9" />
  </svg>
);

const SERVICES: { icon: () => ReactElement; title: string; desc: string; tags: string[] }[] = [
  {
    icon: RingIcon,
    title: 'Wedding Photography',
    desc: 'From the first glance to the last dance — every emotion, every detail, forever preserved.',
    tags: ['Candid', 'Traditional', 'Pre-wedding'],
  },
  {
    icon: FilmIcon,
    title: 'Videography',
    desc: 'Cinematic films that replay your most treasured moments with theatre-grade quality.',
    tags: ['4K', 'Cinematic Edit', 'Reels'],
  },
  {
    icon: BuildingIcon,
    title: 'Corporate Events',
    desc: 'Conferences, product launches, seminars — documented with professional precision.',
    tags: ['Conferences', 'Product Launches', 'CSR'],
  },
  {
    icon: BurstIcon,
    title: 'Social Events',
    desc: 'Birthdays, anniversaries, concerts — your celebrations deserve world-class coverage.',
    tags: ['Parties', 'Concerts', 'Receptions'],
  },
  {
    icon: ApertureIcon,
    title: 'Candid & Lifestyle',
    desc: 'Unscripted, authentic moments — the real magic that happens between the poses.',
    tags: ['Lifestyle', 'Street', 'Portraits'],
  },
  {
    icon: DroneIcon,
    title: 'Drone Videography',
    desc: 'Breathtaking aerial perspectives that add cinematic scale to your story.',
    tags: ['4K Aerial', 'Mapping', 'Real Estate'],
  },
  {
    icon: PeopleIcon,
    title: 'Group Portraits',
    desc: 'Family reunions, corporate teams, school events — everyone perfectly framed.',
    tags: ['Family', 'Teams', 'Schools'],
  },
  {
    icon: ScissorsIcon,
    title: 'Highlight Reels',
    desc: 'Expertly crafted 2–5 minute films that distil your event into pure emotion.',
    tags: ['Wedding Films', 'Event Films'],
  },
];

const rectCache = new WeakMap<Element, DOMRect>();
const sheenRaf = new WeakMap<Element, number>();

export function Services() {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -60px 0px' }
    );
    sectionRef.current?.querySelectorAll('.service-card').forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <section id="services" ref={sectionRef} className="services-section">
      <div className="section-header">
        <p className="eyebrow">What We Do</p>
        <h2 className="section-title">Services</h2>
        <p className="section-sub">
          Every gathering is a universe of stories. We capture all of them.
        </p>
      </div>

      <div className="services-grid">
        {SERVICES.map((s, i) => (
          <div
            key={s.title}
            className="service-card"
            onMouseEnter={e => {
              rectCache.set(e.currentTarget, e.currentTarget.getBoundingClientRect());
            }}
            onMouseMove={e => {
              const el = e.currentTarget;
              const cx = e.clientX;
              if (sheenRaf.has(el)) return;
              sheenRaf.set(el, requestAnimationFrame(() => {
                sheenRaf.delete(el);
                const r = rectCache.get(el) ?? el.getBoundingClientRect();
                el.style.setProperty('--sheen-x', `${cx - r.left}px`);
              }));
            }}
            style={{ transitionDelay: `${i * 0.07}s` }}
          >
            <span className="service-index">{String(i + 1).padStart(2, '0')}</span>
            <div className="service-icon"><s.icon /></div>
            <h3 className="service-name">{s.title}</h3>
            <p className="service-desc">{s.desc}</p>
            <div className="service-tags">
              {s.tags.map(t => <span key={t} className="tag">{t}</span>)}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
