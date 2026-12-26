// Intro overlay: an opaque "veil" with a rounded-rect hole (clip-path) that grows from a hairline to a pill
// to the full viewport. The live hero canvas shows through the hole, so the handoff has no pixel swap.
import { useLayoutEffect, useEffect, useRef } from 'react';
import { addTicker, removeTicker } from '../../lib/ticker';
import { setScrollLocked } from '../../lib/scrollStore';
import { markFirstScreenPainted } from '../../lib/firstScreen';
import { getFrameLoad, isCriticalReady, isAllFetched } from '../../lib/frameLoad';
import { markIntroSeen } from './introGate';
import {
  REVEAL_MS, EXPAND_MS, FONT_WAIT_MAX_MS, HOLD_FOR_ALL_MS, CAP_MS,
  layoutIntro, revealAt, wordShift, pillRect, expandAt, holePath, paperPaths,
  type IntroLayout, type Rect,
} from './introTimeline';
import './Intro.css';

const PAPER = paperPaths();
/** True once the browser reports that the first words really reached the screen (a busy phone can present
 *  them long after the frame that drew them), plus a short settle. The time limit covers browsers without the entry. */
function wordsOnScreen(sinceReveal: number): boolean {
  const fcp = performance.getEntriesByName('first-contentful-paint')[0];
  return fcp ? performance.now() - fcp.startTime > 200 : sinceReveal > 1000;
}

type Phase = 'wait' | 'reveal' | 'hold' | 'expand' | 'done';

interface IntroStats { at: number; blobs: number; decoded: number; critical: number; total: number; ttiMs: number }

export function Intro({ onDone }: { onDone: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const hairRef = useRef<HTMLDivElement>(null);
  const colRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLSpanElement>(null);
  const slotRef = useRef<HTMLSpanElement>(null);
  const botRef = useRef<HTMLSpanElement>(null);
  const progRef = useRef<HTMLDivElement>(null);
  const m0Ref = useRef(0);
  const onDoneRef = useRef(onDone);
  useLayoutEffect(() => {
    onDoneRef.current = onDone;
  });

  useLayoutEffect(() => {
    const prev = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    window.scrollTo(0, 0);
    setScrollLocked(true);
    m0Ref.current = performance.now();
    return () => {
      setScrollLocked(false);
      history.scrollRestoration = prev;
    };
  }, []);

  useEffect(() => {
    const root = rootRef.current!;
    const veil = veilRef.current!;
    const paper = paperRef.current!;
    const hair = hairRef.current!;
    const top = topRef.current!;
    const bot = botRef.current!;
    const slot = slotRef.current!;
    const prog = progRef.current!;
    const m0 = m0Ref.current;

    let cancelled = false;
    let phase: Phase = 'wait';
    let fontsReady = false;
    let L: IntroLayout | null = null;
    let py = 0;
    let tR0 = 0;
    let tE0 = 0;
    let skip = false;
    let announced = false;
    let dirty = false;
    let curR: Rect = { x: 0, y: 0, w: 0, h: 0, r: 0 };
    let curShift = 0;
    let from: Rect = curR;
    let shift0 = 0;
    let handoff: Omit<IntroStats, 'ttiMs'> | null = null;
    let lastProg = -1;
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;

    const measure = () => {
      root.style.setProperty('--fs', '100px');
      const maxW = Math.max(top.getBoundingClientRect().width, bot.getBoundingClientRect().width);
      L = layoutIntro(window.innerWidth, window.innerHeight, maxW);
      root.style.setProperty('--fs', `${L.fs}px`);
      root.style.setProperty('--col-w', `${L.colW}px`);
      root.style.setProperty('--pill-h', `${L.H}px`);
      const sr = slot.getBoundingClientRect();
      py = sr.top + sr.height / 2;
    };

    const writeHole = (R: Rect) => {
      veil.style.clipPath = `path(evenodd, "${holePath(L!.vw, L!.vh, R)}")`;
    };
    const writeWords = (topDy: number, botDy: number) => {
      top.style.transform = `translate3d(0, ${topDy}px, 0)`;
      bot.style.transform = `translate3d(0, ${botDy}px, 0)`;
    };
    const renderReveal = (t: number) => {
      const lay = L!;
      const f = revealAt(t, lay);
      const R = pillRect(f.w, f.h, lay, py);
      curR = R;
      writeHole(R);
      hair.style.clipPath = `inset(${R.y}px ${lay.vw - R.x - R.w}px ${lay.vh - R.y - R.h}px ${R.x}px round ${R.r}px)`;
      hair.style.opacity = String(f.hairOp);
      paper.style.opacity = String(f.paperOp);
      curShift = wordShift(f.h, f.gapEm, lay);
      writeWords(curShift, -curShift);
    };

    const tick = (_dt: number, now: number) => {
      if (cancelled || phase === 'done') return;
      const s = getFrameLoad();
      const el = Math.max(0, now - m0);

      if (phase !== 'expand') {
        const p = 0.6 * Math.min(1, s.criticalDecoded / Math.max(1, s.critical)) + 0.4 * (s.blobs / Math.max(1, s.total));
        if (Math.abs(p - lastProg) > 0.01) {
          lastProg = p;
          prog.style.transform = `scaleX(${p})`;
        }
      }

      if (phase === 'wait') {
        if (!fontsReady || !L) return;
        tR0 = now;
        phase = 'reveal';
        renderReveal(0);
        root.classList.remove('is-waiting');
      } else if (!announced && wordsOnScreen(now - tR0)) {
        announced = true;
        markFirstScreenPainted();
      }

      if (phase === 'reveal' || phase === 'hold') {
        let reachedEnd = phase === 'hold';
        if (phase === 'reveal') {
          if (skip) tR0 = now - REVEAL_MS;
          const t = Math.min(1, (now - tR0) / REVEAL_MS);
          renderReveal(t);
          if (t >= 1) { phase = 'hold'; reachedEnd = true; }
        } else if (dirty) {
          renderReveal(1);
        }
        dirty = false;

        const ready = isCriticalReady(s);
        const go = (reachedEnd && ready && (isAllFetched(s) || el >= HOLD_FOR_ALL_MS)) || el >= CAP_MS || (skip && ready);
        if (!go) return;
        handoff = { at: Math.round(el), blobs: s.blobs, decoded: s.decoded, critical: s.criticalDecoded, total: s.total };
        from = curR;
        shift0 = curShift;
        tE0 = now;
        phase = 'expand';
      }

      if (phase === 'expand') {
        const e = Math.min(1, (now - tE0) / EXPAND_MS);
        const { rect, wordsOp, veilOp } = expandAt(e, from, L!);
        writeHole(rect);
        root.style.opacity = String(veilOp);
        writeWords(shift0 + (rect.y - from.y), -shift0 + (rect.y + rect.h - (from.y + from.h)));
        top.style.opacity = String(wordsOp);
        bot.style.opacity = String(wordsOp);
        if (e >= 1) {
          phase = 'done';
          setScrollLocked(false);
          markIntroSeen();
          (window as unknown as { __introStats?: IntroStats }).__introStats = { ...handoff!, ttiMs: performance.now() };
          performance.mark('intro:done');
          onDoneRef.current();
        }
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') skip = true;
    };
    const onPointer = () => { skip = true; };
    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (cancelled || !L) return;
        measure();
        dirty = true;
      }, 100);
    };
    window.addEventListener('keydown', onKey);
    root.addEventListener('pointerdown', onPointer);
    window.addEventListener('resize', onResize);
    addTicker(tick);

    const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
    const fonts = Promise.all([
      document.fonts.load('800 100px Montserrat'),
      document.fonts.load('italic 300 100px "Cormorant Garamond"'),
    ]).catch(() => undefined);
    Promise.race([fonts, sleep(FONT_WAIT_MAX_MS)]).then(() => {
      if (cancelled) return;
      measure();
      fontsReady = true;
    });

    return () => {
      cancelled = true;
      removeTicker(tick);
      clearTimeout(resizeTimer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      root.removeEventListener('pointerdown', onPointer);
    };
  }, []);

  return (
    <div ref={rootRef} className="intro is-waiting" aria-hidden="true">
      <div ref={veilRef} className="intro-veil">
        <div ref={paperRef} className="intro-paper">
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">
            {PAPER.map((p, i) => (
              <path key={i} d={p.d} strokeWidth={p.sw} style={{ opacity: p.op }} vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
        </div>
      </div>
      <div ref={hairRef} className="intro-hair" />
      <div ref={colRef} className="intro-col">
        <span ref={topRef} className="intro-word intro-word--top">SHOT</span>
        <span ref={slotRef} className="intro-slot" />
        <span ref={botRef} className="intro-word intro-word--bot"><span className="intro-by">by</span>SHIKHAR</span>
      </div>
      <div className="intro-progress"><div ref={progRef} className="intro-progress__fill" /></div>
    </div>
  );
}
