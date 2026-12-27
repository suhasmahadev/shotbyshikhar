// V-shaped coverflow: centre card flat and forward, neighbours angled 42° and receding.
// Position is a continuous float driven by the finger, then a spring with the release velocity,
// so swipes follow direction and carry momentum. Transforms are written straight to the DOM.
import { useEffect, useRef } from 'react';
import { addTicker, removeTicker } from '../../lib/ticker';
import { coverOf, type Album } from '../../lib/albums';
import { prefersReducedMotion, TOUCH } from '../../lib/motion';

type Props = {
  albums: Album[];
  hiddenIndex: number | null;
  onActiveChange: (index: number) => void;
  /** called every rendered frame with the continuous position (for parallax layers) */
  onFrame?: (pos: number) => void;
  /** blur side cards like a shallow depth of field */
  depthBlur?: boolean;
  onOpen: (index: number, el: HTMLElement) => void;
  controlRef: React.RefObject<{ step: (d: number) => void } | null>;
};

const SIDE_ANGLE = 42;
const INTRO_MS = 1250; // per card
const INTRO_STAGGER_MS = 110; // centre first, then outwards

// Damped spring from 0 to 1 with a small overshoot (~4%): the card rises, slightly
// over-settles like a drop of liquid, then rests. No visible bounce.
function liquidEase(t: number) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.exp(-6.2 * t) * Math.cos(5.2 * t);
}

export function AlbumCarousel({ albums, hiddenIndex, onActiveChange, onFrame, depthBlur = false, onOpen, controlRef }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shadeRefs = useRef<(HTMLDivElement | null)[]>([]);
  const softRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cbRef = useRef({ onActiveChange, onOpen, onFrame, depthBlur });
  useEffect(() => {
    cbRef.current = { onActiveChange, onOpen, onFrame, depthBlur };
  });

  const n = albums.length;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || n === 0) return;
    const reduced = prefersReducedMotion();
    const lastBlur: number[] = [];
    const lastZ: number[] = [];
    const lastVis: string[] = [];
    const lastOp: string[] = [];
    const lastShade: string[] = [];
    const lastSoft: string[] = [];

    let pos = 0;
    let vel = 0;
    let target = 0;
    let running = false;
    let lastActive = -1;
    let s1 = 180; // spacing for the first neighbour (px per index)
    let s2 = 70; // spacing for cards further out
    // entrance: -1 = waiting to be seen, otherwise the time it started
    let introStart = reduced ? 0 : -1;
    let introDone = reduced;

    const measure = () => {
      const w = cardRefs.current[0]?.offsetWidth ?? 240;
      s1 = w * 0.66;
      s2 = w * 0.26;
    };

    const offsetOf = (i: number) => {
      let o = (((i - pos) % n) + n) % n;
      if (o > n / 2) o -= n;
      return o;
    };

    const render = () => {
      for (let i = 0; i < n; i++) {
        const card = cardRefs.current[i];
        if (!card) continue;
        const o = offsetOf(i);
        const a = Math.abs(o);
        const s = Math.sign(o);
        const near = Math.min(a, 1);
        const far = Math.max(0, a - 1);
        const x = s * (near * s1 + far * s2);
        const z = -(near * 150 + far * 110);
        const rot = -s * near * SIDE_ANGLE;
        let op = a <= 2 ? 1 : Math.max(0, 1 - (a - 2) * 1.7);

        // incoming motion: rise from the floor, stretched and soft, then settle
        let lift = '';
        let blur = 0;
        if (!introDone) {
          if (introStart < 0) {
            op = 0;
          } else {
            const t = (performance.now() - introStart - Math.round(a) * INTRO_STAGGER_MS) / INTRO_MS;
            const e = liquidEase(t);
            const r = 1 - e; // remaining (goes slightly negative during the overshoot)
            const sy = 1 + r * 0.14;
            const sx = 1 - r * 0.07;
            lift = ` translateY(${(Math.max(r, -0.05) * 150).toFixed(2)}px) rotateX(${(r * -16).toFixed(2)}deg) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
            op *= Math.min(1, Math.max(0, t) * 2.6);
            blur = Math.max(0, r) * 6;
          }
        }
        card.style.transform = `translate3d(${x.toFixed(2)}px,0,${z.toFixed(2)}px) rotateY(${rot.toFixed(3)}deg)${lift}`;
        // Touch: re-blurring moving cards every frame is what a phone GPU cannot do. The depth of field is a
        // copy of the photo blurred once (.ac-card__soft), faded in as the card turns away.
        if (TOUCH) blur = 0;
        else if (cbRef.current.depthBlur) blur += Math.min(Math.max(0, a - 0.35) * 2.4, 4);
        blur = Math.round(blur * 2) / 2;
        if (blur !== lastBlur[i]) {
          lastBlur[i] = blur;
          card.style.filter = blur > 0.05 ? `blur(${blur}px)` : '';
        }
        const opText = op.toFixed(3);
        if (opText !== lastOp[i]) {
          lastOp[i] = opText;
          card.style.opacity = opText;
        }
        const vis = op < 0.01 ? 'hidden' : 'visible';
        if (vis !== lastVis[i]) {
          lastVis[i] = vis;
          card.style.visibility = vis;
        }
        const zi = 100 - (TOUCH ? Math.round(a) : Math.round(a * 10)); // the 3D depth already sorts the cards
        if (zi !== lastZ[i]) {
          lastZ[i] = zi;
          card.style.zIndex = String(zi);
        }
        const shade = shadeRefs.current[i];
        const shadeText = Math.min(a * 0.5, 0.78).toFixed(3);
        if (shade && shadeText !== lastShade[i]) shade.style.opacity = lastShade[i] = shadeText;
        const soft = softRefs.current[i];
        const softText = near.toFixed(3);
        if (soft && softText !== lastSoft[i]) soft.style.opacity = lastSoft[i] = softText;
      }
      cbRef.current.onFrame?.(pos);
      const active = ((Math.round(pos) % n) + n) % n;
      if (active !== lastActive) {
        lastActive = active;
        cardRefs.current.forEach((el, k) => el?.classList.toggle('is-active', k === active));
        cbRef.current.onActiveChange(active);
      }
    };

    // ── spring loop ──
    let dragging = false;
    const tick = (dt: number) => {
      if (!dragging) {
        const k = 160;
        const c = 2 * Math.sqrt(k) * 0.86; // slightly under-damped: settles with a whisper, no bounce
        vel += ((target - pos) * k - vel * c) * dt;
        pos += vel * dt;
        if (!introDone && introStart >= 0 && performance.now() - introStart > INTRO_MS + INTRO_STAGGER_MS * 3 + 50) {
          introDone = true;
        }
        if (introDone && Math.abs(target - pos) < 0.0005 && Math.abs(vel) < 0.003) {
          pos = target;
          vel = 0;
          stop();
        }
      }
      render();
    };
    const start = () => {
      if (running) return;
      running = true;
      addTicker(tick);
    };
    const stop = () => {
      if (!running) return;
      running = false;
      removeTicker(tick);
    };
    const goTo = (t: number) => {
      target = t;
      if (reduced) {
        pos = t;
        vel = 0;
        render();
        return;
      }
      start();
    };

    controlRef.current = { step: (d: number) => goTo(Math.round(target) + d) };

    // ── pointer: follow the finger, release with momentum ──
    let pid = -1;
    let startX = 0;
    let startY = 0;
    let startPos = 0;
    let axis: 'x' | 'y' | null = null;
    let samples: { t: number; p: number }[] = [];

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || pid !== -1) return;
      pid = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startPos = pos;
      axis = null;
      samples = [{ t: e.timeStamp, p: pos }];
      dragging = true;
      vel = 0;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pid || !dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!axis) {
        if (Math.hypot(dx, dy) < 6) return;
        axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (axis === 'y') {
          // vertical intent: let the page scroll
          dragging = false;
          pid = -1;
          goTo(Math.round(pos));
          return;
        }
        stage.setPointerCapture(pid);
        stage.classList.add('is-dragging');
        start();
      }
      pos = startPos - dx / s1;
      samples.push({ t: e.timeStamp, p: pos });
      while (samples.length > 2 && e.timeStamp - samples[0].t > 90) samples.shift();
    };
    const release = (e: PointerEvent, cancelled: boolean) => {
      if (e.pointerId !== pid) return;
      pid = -1;
      stage.classList.remove('is-dragging');
      if (!dragging) return;
      dragging = false;

      if (!axis) {
        // a tap
        if (cancelled) return;
        const el = (e.target as Element | null)?.closest<HTMLElement>('[data-index]');
        if (!el) return;
        const i = Number(el.dataset.index);
        const o = offsetOf(i);
        if (Math.abs(o) < 0.5) cbRef.current.onOpen(i, el);
        else goTo(Math.round(pos + o));
        return;
      }

      const first = samples[0];
      const last = samples[samples.length - 1];
      const dt = Math.max(last.t - first.t, 1);
      const v = ((last.p - first.p) / dt) * 1000; // index per second
      vel = Math.max(-14, Math.min(14, v));
      const projected = pos + vel * 0.2;
      const base = Math.round(startPos);
      goTo(Math.max(base - 3, Math.min(base + 3, Math.round(projected))));
    };
    const onUp = (e: PointerEvent) => release(e, false);
    const onCancel = (e: PointerEvent) => release(e, true);

    // ── trackpad horizontal swipe ──
    let wheelTimer = 0;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      dragging = true;
      pos += e.deltaX / s1 * 0.7;
      start();
      window.clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => {
        dragging = false;
        goTo(Math.round(pos));
      }, 110);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); goTo(Math.round(target) + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(Math.round(target) - 1); }
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const i = ((Math.round(pos) % n) + n) % n;
        const el = cardRefs.current[i];
        if (el) cbRef.current.onOpen(i, el);
      }
    };

    const onResize = () => {
      measure();
      render();
    };

    // play the entrance once, when the carousel is properly in view
    const io = new IntersectionObserver(
      entries => {
        if (!entries.some(en => en.isIntersecting)) return;
        io.disconnect();
        if (introDone) return;
        introStart = performance.now();
        stage.closest('section')?.classList.add('is-in');
        start();
      },
      { threshold: 0.2 },
    );
    if (reduced) stage.closest('section')?.classList.add('is-in');
    else io.observe(stage);

    measure();
    render();
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onCancel);
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      stop();
      io.disconnect();
      window.clearTimeout(wheelTimer);
      controlRef.current = null;
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onCancel);
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [n, controlRef]);

  return (
    <div
      ref={stageRef}
      className="ac-stage"
      tabIndex={0}
      role="group"
      aria-roledescription="carousel"
      aria-label="Albums. Use left and right arrows to browse, Enter to open."
    >
      <div className="ac-track">
        {albums.map((album, i) => {
          const cover = coverOf(album);
          return (
            <div
              key={album.id}
              ref={el => { cardRefs.current[i] = el; }}
              data-index={i}
              className={`ac-card${hiddenIndex === i ? ' is-lifted' : ''}`}
              aria-label={`${album.title}, ${album.photos.length} photos`}
            >
              <div className="ac-card__shadow" aria-hidden="true" />
              <div className="ac-card__face">
                {cover ? (
                  <img src={cover} alt="" draggable={false} decoding="async" loading="lazy" />
                ) : (
                  <div className="ph-blank" aria-hidden="true" />
                )}
                {TOUCH && cover && (
                  <div ref={el => { softRefs.current[i] = el; }} className="ac-card__soft" aria-hidden="true">
                    <img src={cover} alt="" draggable={false} decoding="async" loading="lazy" />
                  </div>
                )}
                <div ref={el => { shadeRefs.current[i] = el; }} className="ac-card__shade" aria-hidden="true" />
                <div className="ac-card__sweep" aria-hidden="true" />
              </div>
              <div className="ac-card__reflection" aria-hidden="true">
                {cover ? <img src={cover} alt="" draggable={false} decoding="async" loading="lazy" /> : <div className="ph-blank" />}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
