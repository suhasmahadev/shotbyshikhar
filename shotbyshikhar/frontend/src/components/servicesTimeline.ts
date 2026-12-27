// The Services scroll animation for browsers without CSS view timelines: the keyframes and ranges of Services.css
// as paused Web Animations, moved by the scroll position. One unit of time = 1% of the section's scroll.
import { addTicker, removeTicker } from '../lib/ticker';
import { scrollStore } from '../lib/scrollStore';
import { clamp01, damp } from '../lib/math';

const TURN = [8.7, 25.3, 42, 58.7, 75.3]; // photo i+1 rises over photo i during these 10 units
const CAPS = [[4, 10.7], [15.7, 27.3], [32.3, 44], [49, 60.7], [65.7, 77.3], [82.3, 100]];

export function runWithoutTimeline(section: HTMLElement): () => void {
  const stage = section.querySelector<HTMLElement>('.svs-stage')!;
  const sticky = section.querySelector<HTMLElement>('.svs-sticky')!;
  const layers = [...section.querySelectorAll<HTMLElement>('.svs-layer')];
  const imgs = layers.map(l => l.querySelector<HTMLElement>('.svs-img')!);
  const all: Animation[] = [];
  const add = (el: Element, from: number, to: number, frames: Keyframe[], pseudoElement?: string) => {
    const a = el.animate(frames, { delay: from, duration: to - from, fill: 'both', pseudoElement });
    a.pause();
    all.push(a);
  };

  add(section.querySelector('.svs-frame')!, 0, 6, [{ clipPath: 'inset(30% 14% round 999px)' }, { clipPath: 'inset(0% 0% round 0px)' }]);
  add(imgs[0], 0, 14, [{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }]);
  TURN.forEach((t, i) => {
    add(layers[i + 1], t, t + 10, [{ transform: 'translateY(110%)' }, { transform: 'translateY(0%)' }]);
    add(imgs[i + 1], t, t + 10, [{ transform: 'translateY(-40%) scale(1.15)' }, { transform: 'translateY(0%) scale(1)' }]);
    add(layers[i], t, t + 10, [{ transform: 'translateY(-12%)' }]); // no start frame: it takes over from the rise
    add(layers[i], t, t + 10, [{ opacity: 0 }, { opacity: 0.5 }], '::after');
  });
  section.querySelectorAll('.svs-cap').forEach((cap, i) => add(cap, CAPS[i][0], CAPS[i][1], i < 5
    ? [
      { opacity: 0, transform: 'translateY(14px)' },
      { opacity: 1, transform: 'translateY(0px)', offset: 0.25 },
      { opacity: 1, transform: 'translateY(0px)', offset: 0.75 },
      { opacity: 0, transform: 'translateY(-10px)' },
    ]
    : [
      { opacity: 0, transform: 'translateY(14px)' },
      { opacity: 1, transform: 'translateY(0px)', offset: 0.35 },
      { opacity: 1, transform: 'translateY(0px)' },
    ]));

  let top = 0;
  let range = 1;
  const measure = () => {
    top = stage.getBoundingClientRect().top + window.scrollY;
    range = Math.max(1, stage.offsetHeight - sticky.offsetHeight);
  };
  const ro = new ResizeObserver(measure); // the page above can grow or shrink too
  ro.observe(document.body);
  measure();

  let at = -1;
  const tick = (dt: number) => {
    const to = clamp01((scrollStore.y - top) / range) * 100;
    if (to === at) return false;
    at = at < 0 || Math.abs(to - at) < 0.01 ? to : damp(at, to, 20, dt);
    for (const a of all) a.currentTime = at;
    return at !== to;
  };
  addTicker(tick);
  return () => {
    removeTicker(tick);
    ro.disconnect();
    all.forEach(a => a.cancel());
  };
}
