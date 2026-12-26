// Runs the ring: scroll, drag, tilt and keys go in, targets for the scene come out, and once a frame
// the DOM furniture (numbers, marker, focus frame, full-size photo) is placed over the canvas.
import { clamp, posToProgress, progressToPos } from './ringMath';
import { PhotoLoader } from './ringTextures';
import { RingScene } from './ringScene';

export type RingElements = {
  section: HTMLElement;           // tall; its scroll length turns the ring
  stage: HTMLElement;             // sticky, one screen high
  scroller: HTMLElement;          // the album's own scroll container
  labels: (HTMLElement | null)[];
  marker: HTMLElement;
  frame: HTMLElement;             // keyboard focus outline around the front print
  photo: HTMLImageElement;        // full-size photo laid over the held print
};
export type RingEvents = {
  onCurrent: (index: number) => void;
  onHeld: (index: number) => void; // -1 = none
  onUnavailable: () => void;
};

const FOLLOW = 30;   // spring stiffness when the page scroll turns the ring
const HAND = 140;    // ... when a finger or mouse does
const STEP = 60;     // ... for clicks and arrow keys
const TAP_SLOP = 7;
const SWAP_MS = 120; // the full-size photo fades out before its print moves

export class RingController {
  private el: RingElements;
  private urls: string[];
  private ev: RingEvents;
  private canvas: HTMLCanvasElement;
  private scene: RingScene;
  private loader: PhotoLoader;
  private off = new AbortController();
  private observers: { disconnect(): void }[] = [];
  private timers = new Set<number>();

  private raf = 0;
  private last = 0;
  private seen = false;       // stage at least partly on screen
  private centred = false;    // ... and filling most of it, so arrow keys belong to the ring
  private current = 0;
  private expected = -1;      // scrollTop we set ourselves, to tell it apart from the visitor's scrolling
  private travelling = false; // smooth-scrolling the stage into place
  private openOnArrival = -1;
  private rest = 0;
  private shownLabels: boolean[] = [];

  private pid = -1;
  private down = { x: 0, y: 0, t: 0, pos: 0 };
  private dragging = false;
  private trail: { t: number; p: number }[] = [];
  private lostTimer = 0;

  constructor(el: RingElements, urls: string[], ev: RingEvents) {
    this.el = el;
    this.urls = urls;
    this.ev = ev;
    const canvas = document.createElement('canvas');
    canvas.className = 'ring__canvas';
    canvas.setAttribute('aria-hidden', 'true');
    this.canvas = canvas;
    this.scene = new RingScene(canvas, urls.length); // throws without WebGL2
    el.stage.prepend(canvas);

    const small = Math.min(window.innerWidth, window.innerHeight) < 600;
    const side = Math.min(small || urls.length > 30 ? 768 : 1024, this.scene.maxTextureSize);
    this.loader = new PhotoLoader(
      urls, side,
      i => Math.abs(i - this.scene.pos.x),
      photo => { this.scene.addPhoto(photo); this.wake(); },
    );
    this.listen();
    this.resize();
    this.scene.pos.x = this.scene.pos.to = this.scrollPos();
    this.loader.allow(3); // the first few are ready before the visitor gets here; the rest follow when they come near
    this.scene.step(0);
    this.scene.draw();
    this.placeDom();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.off.abort();
    this.observers.forEach(o => o.disconnect());
    this.timers.forEach(t => clearTimeout(t));
    this.lockScroll(false);
    this.loader.dispose();
    this.scene.dispose();
    this.canvas.remove();
  }

  // ── public controls ──

  /** Bring print i to the front. */
  goTo(i: number, stiffness = STEP) {
    const k = clamp(i, 0, this.urls.length - 1);
    this.scene.stiffness = stiffness;
    const already = this.scene.pos.to === k && !this.travelling;
    this.scene.pos.to = k;
    clearTimeout(this.rest);
    if (!already || !this.pinned()) this.syncScroll(k);
    this.wake();
  }

  /** Hold print i up; on an unpinned stage the page glides into place first. */
  open(i: number) {
    if (this.scene.held === i) return;
    if (this.scene.held < 0 && !this.pinned()) {
      this.openOnArrival = i;
      this.goTo(i);
      return;
    }
    this.goTo(i);
    this.scene.top.to = 0;
    this.scene.tilt.to = 0;
    this.lockScroll(true);
    this.swap(i);
    this.ev.onHeld(i);
  }
  stepHeld(by: number) {
    const i = this.scene.held + by;
    if (this.scene.held >= 0 && i >= 0 && i < this.urls.length) this.open(i);
  }
  close() {
    if (this.scene.held < 0) return;
    this.swap(-1);
    this.lockScroll(false);
    this.ev.onHeld(-1);
  }
  topView(on: boolean) {
    this.scene.top.to = on ? 1 : 0;
    this.wake();
  }
  focusFrame(on: boolean) {
    this.el.frame.classList.toggle('is-on', on);
    this.placeDom();
  }

  /** Fade the full-size photo away, then let the prints move. */
  private swap(i: number) {
    const { photo } = this.el;
    const visible = photo.classList.contains('is-in');
    photo.classList.remove('is-in');
    const go = () => {
      if (this.scene.held !== i) return; // overtaken by a later press
      photo.removeAttribute('src');
      this.scene.hold(i);
      if (i >= 0) photo.src = this.urls[i];
      this.wake();
    };
    // `held` flips at once so a second key press or click acts on the new state
    this.scene.held = i;
    if (visible) this.later(go, SWAP_MS);
    else go();
  }

  // ── page scroll ──

  private range() {
    return this.el.section.offsetHeight - this.el.stage.offsetHeight;
  }
  private sectionTop() {
    const { section, scroller } = this.el;
    return section.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  }
  private pinned() {
    const y = this.el.scroller.scrollTop - this.sectionTop();
    return y >= -2 && y <= this.range() + 2;
  }
  private scrollPos() {
    const range = this.range();
    if (range <= 0 || this.urls.length < 2) return 0;
    return progressToPos(clamp((this.el.scroller.scrollTop - this.sectionTop()) / range, 0, 1), this.urls.length);
  }
  /**
   * Keep the page in step with the ring. While the stage is pinned nothing on screen depends on the
   * exact scroll position, so it can simply be set; otherwise the page glides until the stage is in place.
   */
  private syncScroll(pos: number) {
    const { scroller } = this.el;
    const y = Math.round(this.sectionTop() + posToProgress(pos, this.urls.length) * this.range());
    if (this.pinned()) {
      scroller.scrollTop = y;
      this.expected = scroller.scrollTop;
      this.travelling = false;
    } else {
      this.expected = y;
      this.travelling = true;
      scroller.scrollTo({ top: y, behavior: 'smooth' });
    }
  }
  private onScroll = () => {
    if (this.dragging || this.scene.held >= 0) return;
    const top = this.el.scroller.scrollTop;
    if (Math.abs(top - this.expected) < 2) {
      if (this.travelling) this.arrive();
      return;
    }
    if (this.travelling) return;
    this.expected = -1;
    const pos = this.scrollPos();
    const { scene } = this;
    if (pos !== scene.pos.to) {
      scene.stiffness = FOLLOW;
      scene.pos.to = pos;
      this.wake();
    }
    // when the scrolling stops between two prints, the nearer one settles at the front
    clearTimeout(this.rest);
    this.rest = window.setTimeout(() => {
      scene.pos.to = Math.round(scene.pos.to);
      this.wake();
    }, 150);
  };
  private arrive() {
    this.travelling = false;
    const i = this.openOnArrival;
    this.openOnArrival = -1;
    if (i >= 0) this.open(i);
  }
  /** The visitor takes over from a glide that is still running. */
  private interrupt = () => {
    this.el.frame.classList.remove('is-on'); // no longer steering by keyboard
    if (!this.travelling) return;
    this.travelling = false;
    this.openOnArrival = -1;
    this.expected = -1;
  };
  private lockScroll(on: boolean) {
    const s = this.el.scroller.style;
    s.overflowY = on ? 'hidden' : '';
    s.setProperty('scrollbar-gutter', on ? 'stable' : ''); // no sideways jump where scrollbars take space
  }

  // ── pointer ──

  private at(e: PointerEvent) {
    const r = this.el.stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, h: r.height };
  }
  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.pid !== -1 || (e.target as Element).closest('button')) return;
    this.interrupt();
    this.pid = e.pointerId;
    this.down = { x: e.clientX, y: e.clientY, t: e.timeStamp, pos: this.scene.pos.x };
    this.trail = [{ t: e.timeStamp, p: this.scene.pos.x }];
  };
  private onMove = (e: PointerEvent) => {
    const { scene } = this;
    const mouse = e.pointerType === 'mouse';
    if (e.pointerId !== this.pid) {
      if (!mouse || scene.held >= 0) return;
      const p = this.at(e);
      scene.tilt.to = (0.5 - p.y / p.h) * 11; // pointer high on the stage: look a little further over the ring
      this.el.stage.classList.toggle('is-over', scene.pick(p.x, p.y) >= 0);
      this.wake();
      return;
    }
    const dx = e.clientX - this.down.x;
    const dy = e.clientY - this.down.y;
    if (!this.dragging) {
      if (Math.hypot(dx, dy) < TAP_SLOP) return;
      if (!mouse && Math.abs(dy) > Math.abs(dx)) { this.pid = -1; return; } // vertical touch scrolls the page
      this.dragging = true;
      this.down.x = e.clientX;
      this.down.y = e.clientY;
      this.el.stage.setPointerCapture(e.pointerId);
      this.el.stage.classList.add('is-dragging');
      clearTimeout(this.rest);
      return;
    }
    if (scene.held >= 0) return; // a swipe between held photos is read on release
    const last = this.urls.length - 1;
    let p = this.down.pos - dx / scene.pxPerPrint;
    if (p < 0) p *= 0.3; // past either end the ring gives a little and no more
    else if (p > last) p = last + (p - last) * 0.3;
    scene.stiffness = HAND;
    scene.pos.to = p;
    if (mouse) scene.top.to = clamp(dy / (this.el.stage.offsetHeight * 0.8), 0, 0.7);
    if (this.pinned()) this.syncScroll(p);
    this.trail.push({ t: e.timeStamp, p });
    while (this.trail.length > 2 && e.timeStamp - this.trail[0].t > 90) this.trail.shift();
    this.wake();
  };
  private onUp = (e: PointerEvent) => {
    if (e.pointerId !== this.pid) return;
    this.pid = -1;
    const { scene } = this;
    const dx = e.clientX - this.down.x;
    if (!this.dragging) {
      if (e.type === 'pointerup' && e.timeStamp - this.down.t < 600) this.tap(e);
      return;
    }
    this.dragging = false;
    this.el.stage.classList.remove('is-dragging');
    if (scene.held >= 0) {
      if (Math.abs(dx) > 40) this.stepHeld(dx < 0 ? 1 : -1);
      return;
    }
    if (e.pointerType === 'mouse') scene.top.to = 0;
    const a = this.trail[0];
    const b = this.trail[this.trail.length - 1];
    const idle = e.timeStamp - b.t > 80;
    const speed = idle ? 0 : clamp(((b.p - a.p) / Math.max(b.t - a.t, 8)) * 1000, -16, 16);
    // a flick carries on: longer for a harder throw, and always lands on a print
    const target = Math.round(scene.pos.to + speed * 0.28);
    this.goTo(target, Math.abs(speed) > 3 ? STEP : HAND);
  };
  private tap(e: PointerEvent) {
    const { scene } = this;
    const p = this.at(e);
    if (scene.held >= 0) {
      const r = scene.heldBox(scene.held);
      const inside = p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
      if (!inside) this.close();
      return;
    }
    const i = scene.pick(p.x, p.y);
    if (i < 0) return;
    if (i === Math.round(scene.pos.to)) this.open(i);
    else this.goTo(i);
  }

  // Capture phase, so Escape closes a held photo without also closing the album behind it.
  private onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const { scene } = this;
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (scene.held >= 0) {
      if (e.key === 'Escape') this.close();
      else if (by) this.stepHeld(by);
      else if (e.key === 'Tab') this.cycleFocus(e.shiftKey ? -1 : 1);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if (by && this.centred) {
      e.preventDefault();
      const next = clamp(Math.round(scene.pos.to) + by, 0, this.urls.length - 1);
      this.goTo(next);
      // keep keyboard focus on the print that is now in front, so Enter opens the one you see
      if (document.activeElement?.matches('.ring__list button')) {
        this.el.stage.querySelectorAll<HTMLElement>('.ring__list button')[next]?.focus({ preventScroll: true });
      }
    }
  };
  private cycleFocus(by: number) {
    const list = [...this.el.stage.querySelectorAll<HTMLButtonElement>('.ring__held button:not(:disabled)')];
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    list[(i + by + list.length) % list.length]?.focus();
  }

  // ── plumbing ──

  private listen() {
    const { stage, scroller, section, photo } = this.el;
    const { signal } = this.off;
    const passive = { signal, passive: true };
    scroller.addEventListener('scroll', this.onScroll, passive);
    scroller.addEventListener('wheel', this.interrupt, passive);
    scroller.addEventListener('touchstart', this.interrupt, passive);
    stage.addEventListener('pointerdown', this.onDown, { signal });
    stage.addEventListener('pointermove', this.onMove, { signal });
    stage.addEventListener('pointerup', this.onUp, { signal });
    stage.addEventListener('pointercancel', this.onUp, { signal });
    stage.addEventListener('pointerleave', () => { this.scene.tilt.to = 0; this.wake(); }, { signal });
    window.addEventListener('keydown', this.onKey, { signal, capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(); }, { signal });
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', e => {
      if (e.matches) this.ev.onUnavailable();
    }, { signal });
    photo.addEventListener('load', () => {
      if (this.scene.held < 0) return;
      this.scene.setNatural(this.scene.held, photo.naturalWidth, photo.naturalHeight);
      this.wake();
    }, { signal });

    this.canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault(); // asks the browser for a restore
      this.scene.lost();
      clearTimeout(this.lostTimer);
      this.lostTimer = this.later(() => this.ev.onUnavailable(), 4000);
    }, { signal });
    this.canvas.addEventListener('webglcontextrestored', () => {
      clearTimeout(this.lostTimer);
      try {
        this.scene.restore();
        this.loader.reload();
        this.wake();
      } catch {
        this.ev.onUnavailable();
      }
    }, { signal });

    const resize = new ResizeObserver(() => this.resize());
    resize.observe(stage);
    const view = new IntersectionObserver(entries => {
      const en = entries[entries.length - 1];
      this.seen = en.isIntersecting;
      this.centred = en.intersectionRatio > 0.55;
      if (this.seen) this.wake();
    }, { root: scroller, threshold: [0, 0.55] });
    view.observe(stage);
    const near = new IntersectionObserver(entries => {
      if (!entries.some(en => en.isIntersecting)) return;
      near.disconnect();
      this.loader.allow(Infinity);
    }, { root: scroller, rootMargin: '120% 0px' });
    near.observe(section);
    this.observers.push(resize, view, near);
  }

  private later(fn: () => void, ms: number) {
    const id = window.setTimeout(() => { this.timers.delete(id); fn(); }, ms);
    this.timers.add(id);
    return id;
  }

  private resize() {
    const { stage } = this.el;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    const cap = Math.min(w, h) < 600 ? 1.5 : 2;
    this.scene.resize(w, h, Math.min(window.devicePixelRatio || 1, cap));
    this.scene.draw(); // same frame as the resize, so the canvas never flashes empty
    this.placeDom();
    this.wake();
  }

  private wake() {
    if (this.raf || !this.seen || document.hidden) return;
    this.last = 0;
    this.raf = requestAnimationFrame(this.frame);
  }
  private frame = (now: number) => {
    this.raf = 0;
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.05) : 1 / 60;
    this.last = now;
    const busy = this.scene.step(dt);
    this.scene.draw();
    this.placeDom();
    // only while on screen and moving; otherwise the loop stops completely until something wakes it
    if (busy && this.seen && !document.hidden) this.raf = requestAnimationFrame(this.frame);
  };

  private placeDom() {
    const { scene, el } = this;
    const front = clamp(Math.round(scene.pos.x), 0, this.urls.length - 1);
    if (front !== this.current) {
      this.current = front;
      this.ev.onCurrent(front);
    }
    const calm = 1 - clamp(scene.straight.x * 2.5, 0, 1);
    for (let i = 0; i < this.urls.length; i++) {
      const label = el.labels[i];
      if (!label) continue;
      const op = clamp((scene.facing(i) - 0.35) / 0.45, 0, 1) * calm * (i === front ? 1 : 0.6);
      const on = op > 0.01;
      if (on !== this.shownLabels[i]) {
        this.shownLabels[i] = on;
        label.style.visibility = on ? 'visible' : 'hidden';
      }
      if (!on) continue;
      const p = scene.point(i, 0.5, 1);
      const k = clamp(scene.scaleAt(p.depth), 0.5, 1);
      label.style.opacity = op.toFixed(3);
      label.style.transform = `translate(${p.x.toFixed(1)}px,${(p.y + 12 + 14 * k).toFixed(1)}px) translate(-50%,-50%) scale(${k.toFixed(3)})`;
    }
    const m = scene.marker();
    el.marker.style.transform = `translate(${m.x.toFixed(1)}px,${m.y.toFixed(1)}px)`;
    el.marker.style.opacity = calm.toFixed(3);

    if (el.frame.classList.contains('is-on')) {
      const c = [scene.point(front, 0, 0), scene.point(front, 1, 0), scene.point(front, 1, 1), scene.point(front, 0, 1)];
      const x = Math.min(...c.map(p => p.x)) - 7;
      const y = Math.min(...c.map(p => p.y)) - 7;
      el.frame.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      el.frame.style.width = `${(Math.max(...c.map(p => p.x)) - x + 7).toFixed(1)}px`;
      el.frame.style.height = `${(Math.max(...c.map(p => p.y)) - y + 7).toFixed(1)}px`;
      el.frame.style.opacity = calm.toFixed(3);
    }

    if (scene.held >= 0) {
      const r = scene.heldBox(scene.held);
      const { photo } = el;
      photo.style.left = `${r.left}px`;
      photo.style.top = `${r.top}px`;
      photo.style.width = `${r.width}px`;
      photo.style.height = `${r.height}px`;
      if (scene.isHeld(scene.held) && photo.complete && photo.naturalWidth) photo.classList.add('is-in');
    }
  }
}

