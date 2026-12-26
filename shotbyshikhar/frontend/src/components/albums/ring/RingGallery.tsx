// The rest of an album as prints pegged to a ring: scrolling turns it, a tap holds a print up.
// Lazy-loaded by AlbumDetail, which shows the plain two-column list instead whenever this cannot run.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Photo } from '../../../lib/albums';
import { Arrow } from '../Arrow';
import { RingController } from './ringController';
import { scrollTurns } from './ringMath';
import './RingGallery.css';

type Props = {
  photos: Photo[];
  title: string;
  /** The album's open animation has finished, so the WebGL context may be created. */
  ready: boolean;
  onUnavailable: () => void;
};

const two = (n: number) => String(n).padStart(2, '0');

export function RingGallery({ photos, title, ready, onUnavailable }: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const frameRef = useRef<HTMLSpanElement>(null);
  const photoRef = useRef<HTMLImageElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const labelRefs = useRef<(HTMLElement | null)[]>([]);
  const ring = useRef<RingController | null>(null);
  const wasHeld = useRef(-1);

  const [near, setNear] = useState(false);
  const [current, setCurrent] = useState(0);
  const [held, setHeld] = useState(-1);
  const [top, setTop] = useState(false);
  const count = photos.length;
  const start = ready || near;

  // A visitor who scrolls straight down gets the ring even if the open animation is still finishing.
  useEffect(() => {
    if (start) return;
    const io = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) setNear(true); },
      { root: sectionRef.current!.closest('.ad-scroll'), rootMargin: '40% 0px' },
    );
    io.observe(sectionRef.current!);
    return () => io.disconnect();
  }, [start]);

  useEffect(() => {
    if (!start) return;
    try {
      ring.current = new RingController(
        {
          section: sectionRef.current!,
          stage: stageRef.current!,
          scroller: sectionRef.current!.closest<HTMLElement>('.ad-scroll')!,
          labels: labelRefs.current,
          marker: markerRef.current!,
          frame: frameRef.current!,
          photo: photoRef.current!,
        },
        photos.map(p => p.src),
        {
          onCurrent: setCurrent,
          onHeld: i => { setHeld(i); if (i >= 0) setTop(false); },
          onUnavailable,
        },
      );
    } catch {
      onUnavailable();
    }
    return () => {
      ring.current?.dispose();
      ring.current = null;
    };
  }, [start, photos, onUnavailable]);

  // Focus goes to the close button with the photo, and back to its print afterwards.
  useEffect(() => {
    const before = wasHeld.current;
    wasHeld.current = held;
    if (held >= 0 && before < 0) closeRef.current?.focus({ preventScroll: true });
    else if (held < 0 && before >= 0) {
      stageRef.current?.querySelectorAll<HTMLElement>('.ring__list button')[before]?.focus({ preventScroll: true });
    }
  }, [held]);

  const shown = held >= 0 ? held : current;
  const name = (i: number) => photos[i].caption || `Photo ${i + 1} of ${count}`;

  return (
    <section
      ref={sectionRef}
      className="ring"
      style={{ '--turns': scrollTurns(count) } as CSSProperties}
    >
      <div
        ref={stageRef}
        className={`ring__stage${held >= 0 ? ' is-held' : ''}`}
        role="group"
        aria-label={`${title}, ${count} more ${count === 1 ? 'photo' : 'photos'} on a turning ring. Scroll, drag or use the left and right arrow keys.`}
      >
        <div className="ring__labels" aria-hidden="true">
          {count > 1 && photos.map((p, i) => (
            <span key={p.id} ref={el => { labelRefs.current[i] = el; }} className={i === current ? 'is-front' : ''}>{two(i + 1)}</span>
          ))}
        </div>
        <span ref={markerRef} className="ring__marker" aria-hidden="true" />
        <span ref={frameRef} className="ring__frame" aria-hidden="true" />

        <ul className="ring__list sr-only" inert={held >= 0}>
          {photos.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                onFocus={e => {
                  if (!e.currentTarget.matches(':focus-visible')) return;
                  ring.current?.goTo(i);
                  ring.current?.focusFrame(true);
                }}
                onBlur={() => ring.current?.focusFrame(false)}
                onClick={() => ring.current?.open(i)}
              >
                {name(i)}
              </button>
            </li>
          ))}
        </ul>

        <img ref={photoRef} className="ring__photo" alt={held >= 0 ? name(held) : ''} decoding="async" draggable={false} />

        <div className="ring__foot">
          {count > 1 && (
            <p className="ring__count">
              <span className="ring__now">{two(shown + 1)}</span> / {two(count)}
            </p>
          )}
          {photos[shown].caption && <p className="ring__caption">{photos[shown].caption}</p>}
        </div>

        {held < 0 && count > 1 && (
          <button
            type="button"
            className="ring__view"
            onClick={() => { ring.current?.topView(!top); setTop(!top); }}
          >
            {top ? 'Front view' : 'Top view'}
          </button>
        )}

        {held >= 0 && (
          <div className="ring__held">
            <button ref={closeRef} type="button" className="ring__btn ring__close" aria-label="Close photo" onClick={() => ring.current?.close()}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="m3.5 3.5 9 9m0-9-9 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            </button>
            {count > 1 && (
              <div className="ring__steps">
                <button type="button" className="ring__btn" aria-label="Previous photo" disabled={held === 0} onClick={() => ring.current?.stepHeld(-1)}>
                  <Arrow dir="left" />
                </button>
                <button type="button" className="ring__btn" aria-label="Next photo" disabled={held === count - 1} onClick={() => ring.current?.stepHeld(1)}>
                  <Arrow dir="right" />
                </button>
              </div>
            )}
          </div>
        )}
        <p className="sr-only" aria-live="polite">{held >= 0 ? name(held) : ''}</p>
      </div>
    </section>
  );
}
