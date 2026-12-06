// Services section
import { useRef, useEffect } from 'react';
import './Services.css';

const SERVICES = [
  {
    icon: '💍',
    title: 'Wedding Photography',
    desc: 'From the first glance to the last dance — every emotion, every detail, forever preserved.',
    tags: ['Candid', 'Traditional', 'Pre-wedding'],
  },
  {
    icon: '🎬',
    title: 'Videography',
    desc: 'Cinematic films that replay your most treasured moments with theatre-grade quality.',
    tags: ['4K', 'Cinematic Edit', 'Reels'],
  },
  {
    icon: '🏢',
    title: 'Corporate Events',
    desc: 'Conferences, product launches, seminars — documented with professional precision.',
    tags: ['Conferences', 'Product Launches', 'CSR'],
  },
  {
    icon: '🎉',
    title: 'Social Events',
    desc: 'Birthdays, anniversaries, concerts — your celebrations deserve world-class coverage.',
    tags: ['Parties', 'Concerts', 'Receptions'],
  },
  {
    icon: '🤳',
    title: 'Candid & Lifestyle',
    desc: 'Unscripted, authentic moments — the real magic that happens between the poses.',
    tags: ['Lifestyle', 'Street', 'Portraits'],
  },
  {
    icon: '🚁',
    title: 'Drone Videography',
    desc: 'Breathtaking aerial perspectives that add cinematic scale to your story.',
    tags: ['4K Aerial', 'Mapping', 'Real Estate'],
  },
  {
    icon: '👥',
    title: 'Group Portraits',
    desc: 'Family reunions, corporate teams, school events — everyone perfectly framed.',
    tags: ['Family', 'Teams', 'Schools'],
  },
  {
    icon: '✂️',
    title: 'Highlight Reels',
    desc: 'Expertly crafted 2–5 minute films that distil your event into pure emotion.',
    tags: ['Wedding Films', 'Event Films'],
  },
];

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
            style={{ transitionDelay: `${i * 0.07}s` }}
          >
            <div className="service-icon">{s.icon}</div>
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
