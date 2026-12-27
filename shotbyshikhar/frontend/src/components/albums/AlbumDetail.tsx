// Album detail, opened with a "liquid glass" morph:
// a frosted, refractive glass sheet lifts off the tapped card and stretches to fill the screen
// (width leads height, so it flows rather than scales), the cover dissolves into the blur,
// then the album content settles in through a fading SVG displacement ripple.
// Closing plays the same timeline in reverse back into the card.
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import gsap from 'gsap';
import { coverOf, type Album } from '../../lib/albums';
import { scrollStore } from '../../lib/scrollStore';
import { prefersReducedMotion, TOUCH } from '../../lib/motion';
import { Arrow } from './Arrow';
import './AlbumDetail.css';

const GRID_COUNT = 4; // photos shown as shapes; the rest hang on the ring

// Its own chunk, only fetched for albums with more than GRID_COUNT photos.
const RingGallery = lazy(() => import('./ring/RingGallery')
  .then((m): { default: typeof m.RingGallery | typeof RingUnavailable } => ({ default: m.RingGallery }))
  .catch(() => ({ default: RingUnavailable })));

/** The chunk could not be fetched: hand the photos back to the grid. */
function RingUnavailable({ onUnavailable }: { onUnavailable: () => void }) {
  useEffect(onUnavailable, [onUnavailable]);
  return null;
}

type Props = {
  album: Album;
  index: number;
  total: number;
  originRect: DOMRect;
  onClosed: () => void;
};

export function AlbumDetail({ album, index, total, originRect, onClosed }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const glassRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const tintRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const dispRef = useRef<SVGFEDisplacementMapElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const tlRef = useRef<gsap.core.Timeline | null>(null);
  const closingRef = useRef(false);
  const onClosedRef = useRef(onClosed);
  useEffect(() => {
    onClosedRef.current = onClosed;
  });

  // The ring needs WebGL2 and motion; without them every photo stays in the grid.
  const [ringOk, setRingOk] = useState(() => !prefersReducedMotion() && 'WebGL2RenderingContext' in window);
  const [opened, setOpened] = useState(false);
  const dropRing = useCallback(() => setRingOk(false), []);
  const ringPhotos = useMemo(() => album.photos.slice(GRID_COUNT), [album.photos]);
  const showRing = ringOk && ringPhotos.length > 0;

  const cover = coverOf(album);
  const filterId = `lg-liquid-${album.id}`;

  // Lock page scroll while open.
  useEffect(() => {
    const html = document.documentElement;
    const lenis = scrollStore.lenis;
    if (lenis) {
      lenis.stop(); // lenis.css (.lenis-stopped) clips the page overflow
      return () => lenis.start();
    }
    const prev = html.style.overflow;
    html.style.overflow = 'clip';
    return () => {
      html.style.overflow = prev;
    };
  }, []);

  useLayoutEffect(() => {
    const glass = glassRef.current!;
    const content = contentRef.current!;
    const reduced = prefersReducedMotion();
    const r = originRect;
    const gw = glass.offsetWidth || window.innerWidth;
    const gh = glass.offsetHeight || window.innerHeight;

    // FLIP: the sheet is full-screen and transformed down to the card rect (no layout tweens)
    gsap.set(glass, { x: r.left, y: r.top, scaleX: r.width / gw, scaleY: r.height / gh });
    gsap.set(ghostRef.current, { left: r.left, top: r.top, width: r.width, height: r.height });
    const rad = { v: 14 };
    const applyRadius = () => {
      const sx = gsap.getProperty(glass, 'scaleX') as number;
      const sy = gsap.getProperty(glass, 'scaleY') as number;
      glass.style.borderRadius = `${rad.v / sx}px / ${rad.v / sy}px`;
    };
    applyRadius();
    const flows = content.querySelectorAll<HTMLElement>('[data-flow]');
    const heroShape = content.querySelector<HTMLElement>('.ad-hero__shape');
    const titleLine = content.querySelector<HTMLElement>('.ad-title__line');
    gsap.set(content, { opacity: 0 });
    gsap.set(scrimRef.current, { opacity: 0 });
    gsap.set(tintRef.current, { opacity: 0 });

    const tl = gsap.timeline({
      paused: true,
      onUpdate: applyRadius,
      onComplete: () => {
        backRef.current?.focus({ preventScroll: true });
        setOpened(true);
        glass.classList.add('is-full');
      },
      onReverseComplete: () => onClosedRef.current(),
    });
    tl.to(scrimRef.current, { opacity: 1, duration: 0.6, ease: 'power2.out' }, 0)
      // the sheet: horizontal flow leads, vertical follows a beat later => liquid stretch
      .to(glass, { x: 0, scaleX: 1, duration: 0.72, ease: 'expo.inOut' }, 0)
      .to(glass, { y: 0, scaleY: 1, duration: 0.82, ease: 'expo.inOut' }, 0.05)
      .to(rad, { v: 0, duration: 0.62, ease: 'power3.inOut' }, 0.22)
      // the photo dissolves into the frost (outside the scaled sheet so it is never distorted)
      .to(ghostRef.current, { opacity: 0, scale: 1.12, ...(TOUCH ? null : { filter: 'blur(10px)' }), duration: 0.6, ease: 'power2.in' }, 0.04)
      .to(tintRef.current, { opacity: 1, duration: 0.55, ease: 'power1.inOut' }, 0.42)
      // content settles through a fading ripple, piece by piece
      .set(content, { opacity: 1 }, 0.56)
      .fromTo(flows,
        { opacity: 0, y: 38, scaleY: 1.06, transformOrigin: '50% 100%', ...(TOUCH ? null : { filter: 'blur(6px)' }) },
        { opacity: 1, y: 0, scaleY: 1, duration: 1.05, ease: 'expo.out', stagger: 0.075, force3D: true, ...(TOUCH ? null : { filter: 'blur(0px)' }) },
        0.58)
      // the cover pours into its shape: a soft blob that firms up into the final curve
      .fromTo(heroShape,
        { ...(TOUCH ? null : { borderRadius: '58% 42% 46% 54% / 52% 44% 56% 48%' }), scale: 0.84, rotate: -5, transformOrigin: '70% 50%' },
        { ...(TOUCH ? null : { borderRadius: '50% 0% 0% 50% / 50% 0% 0% 50%' }), scale: 1, rotate: 0, duration: 1.5, ease: 'elastic.out(1, 0.95)' },
        0.6)
      // title rises out of its baseline
      .fromTo(titleLine, { yPercent: 108, skewY: 7 }, { yPercent: 0, skewY: 0, duration: 1.1, ease: 'expo.out' }, 0.72);
    // The ripple and the blurs repaint whole photos on every frame: desktop only. Touch keeps the movement.
    if (!TOUCH) {
      tl.set(heroShape, { filter: `url(#${filterId})` }, 0.56)
        .fromTo(dispRef.current, { attr: { scale: 42 } }, { attr: { scale: 0 }, duration: 1.1, ease: 'power3.out' }, 0.56)
        .set(heroShape, { filter: 'none' }, 1.75)
        .set(flows, { filter: 'none' }, 1.75);
    }
    tlRef.current = tl;

    if (reduced) tl.progress(1);
    else tl.play();

    // photos flow in as they scroll into view
    const io = new IntersectionObserver(
      entries => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          en.target.classList.add('is-in');
          io.unobserve(en.target);
        }
      },
      { root: content, threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    );
    if (reduced) content.querySelectorAll('.ad-photo').forEach(el => el.classList.add('is-in'));
    else content.querySelectorAll('.ad-photo').forEach(el => io.observe(el));

    return () => {
      io.disconnect();
      tl.kill();
    };
    // originRect is captured once per open on purpose
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Photos that join the grid because the ring dropped out flow in like the others.
  useEffect(() => {
    if (ringOk) return;
    const io = new IntersectionObserver(
      entries => entries.forEach(en => { if (en.isIntersecting) en.target.classList.add('is-in'); }),
      { root: contentRef.current },
    );
    contentRef.current?.querySelectorAll('.ad-photo:not(.is-in)').forEach(el => io.observe(el));
    return () => io.disconnect();
  }, [ringOk]);

  const close = () => {
    const tl = tlRef.current;
    if (!tl || closingRef.current) return;
    closingRef.current = true;
    if (prefersReducedMotion()) {
      onClosedRef.current();
      return;
    }
    // Content drains away quickly, then the glass flows back into the card.
    tl.pause();
    glassRef.current?.classList.remove('is-full');
    gsap.to(contentRef.current, {
      opacity: 0,
      y: 12,
      ...(TOUCH ? null : { filter: 'blur(4px)' }),
      duration: 0.24,
      ease: 'power2.in',
      onComplete: () => {
        contentRef.current?.scrollTo({ top: 0 });
        gsap.set(contentRef.current, { y: 0 });
        tl.time(0.56).timeScale(1.15).reverse();
      },
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const photos = album.photos;
  const gridPhotos = showRing ? photos.slice(0, GRID_COUNT) : photos;
  const left = gridPhotos.filter((_, i) => i % 2 === 0);
  const right = gridPhotos.filter((_, i) => i % 2 === 1);
  const placeholders = photos.length === 0;

  return createPortal(
    <div ref={rootRef} className="ad-root" role="dialog" aria-modal="true" aria-label={`${album.title} album`}>
      <svg className="ad-svg-defs" width="0" height="0" aria-hidden="true">
        <filter id={filterId} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.008 0.012" numOctaves="2" seed="7" result="noise" />
          <feDisplacementMap ref={dispRef} in="SourceGraphic" in2="noise" scale="42" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>

      <div ref={scrimRef} className="ad-scrim" onClick={close} />

      <div ref={glassRef} className="ad-glass" aria-hidden="true">
        <div ref={tintRef} className="ad-glass__tint" />
        <div className="ad-glass__sheen" />
      </div>
      <div ref={ghostRef} className="ad-glass__ghost" aria-hidden="true">
        {cover ? <img src={cover} alt="" decoding="async" /> : <div className="ph-blank" />}
      </div>

      <div ref={contentRef} className="ad-scroll" data-lenis-prevent>
        <div className="ad-inner">
          <header className="ad-top" data-flow>
            <button ref={backRef} className="glass-pill" onClick={close}>
              <span className="glass-pill__icon"><Arrow dir="left" /></span>
              Albums
            </button>
            <span className="glass-pill glass-pill--quiet">
              {String(index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
            </span>
          </header>

          <div className="ad-hero" data-flow>
            <div className="ad-hero__shape">
              {cover ? <img src={cover} alt={`${album.title} cover`} decoding="async" /> : <div className="ph-blank" />}
            </div>
            {album.category && <span className="ad-hero__category">{album.category}</span>}
          </div>

          <h2 className="ad-title"><span className="ad-title__line">{album.title}</span></h2>
          {album.description && <p className="ad-desc" data-flow>{album.description}</p>}

          <div className="ad-stats" data-flow>
            <div className="ad-stat">
              <span className="ad-stat__num">{photos.length}</span>
              <span className="ad-stat__label">{photos.length === 1 ? 'frame' : 'frames'}</span>
            </div>
            {album.year && <div className="ad-stat ad-stat--small">{album.year}</div>}
          </div>

          <button
            className="ad-discover"
            data-flow
            onClick={() => gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            Discover all
            <span className="glass-pill__icon"><Arrow dir="down" /></span>
          </button>

          <div ref={gridRef} className="ad-grid">
            {placeholders ? (
              <>
                <div className="ad-col">
                  <Slot shape="pill" />
                  <Slot shape="soft" />
                </div>
                <div className="ad-col ad-col--offset">
                  <Slot shape="soft" />
                  <Slot shape="pill" />
                </div>
                <p className="ad-empty">Photos for this album are on their way.</p>
              </>
            ) : (
              <>
                <div className="ad-col">
                  {left.map((p, i) => <Slot key={p.id} src={p.src} caption={p.caption} shape={i % 2 ? 'soft' : 'pill'} />)}
                </div>
                <div className="ad-col ad-col--offset">
                  {right.map((p, i) => <Slot key={p.id} src={p.src} caption={p.caption} shape={i % 2 ? 'pill' : 'soft'} />)}
                </div>
              </>
            )}
          </div>
        </div>
        {showRing && (
          <Suspense fallback={null}>
            <RingGallery photos={ringPhotos} title={album.title} ready={opened} onUnavailable={dropRing} />
          </Suspense>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Slot({ src, caption, shape }: { src?: string; caption?: string; shape: 'pill' | 'soft' }) {
  return (
    <figure className={`ad-photo ad-photo--${shape}`}>
      {src ? <img src={src} alt={caption || ''} loading="lazy" decoding="async" sizes="(min-width: 600px) 270px, 45vw" /> : <div className="ph-blank" />}
      {caption && <figcaption className="glass-pill glass-pill--caption">{caption}</figcaption>}
    </figure>
  );
}
