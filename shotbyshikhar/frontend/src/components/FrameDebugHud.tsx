import { useEffect, useRef } from 'react';
import type { FrameDebugStats } from '../hooks/useFrameSequence';
import { addTicker, removeTicker } from '../lib/ticker';
import { scrollStore } from '../lib/scrollStore';
import './FrameDebugHud.css';

interface FrameDebugHudProps {
  statsRef: React.MutableRefObject<FrameDebugStats>;
  progressRef: React.MutableRefObject<number>;
}

export function FrameDebugHud({ statsRef, progressRef }: FrameDebugHudProps) {
  const frameEl   = useRef<HTMLSpanElement>(null);
  const posEl     = useRef<HTMLSpanElement>(null);
  const blendEl   = useRef<HTMLSpanElement>(null);
  const timingEl  = useRef<HTMLSpanElement>(null);
  const decodedEl = useRef<HTMLSpanElement>(null);
  const winEl     = useRef<HTMLSpanElement>(null);
  const queueEl   = useRef<HTMLSpanElement>(null);
  const barEl     = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let acc = 0;
    const lastTxt = ['', '', '', '', '', '', ''];
    const setText = (el: HTMLSpanElement | null, idx: number, txt: string) => {
      if (el && lastTxt[idx] !== txt) {
        lastTxt[idx] = txt;
        el.textContent = txt;
      }
    };
    const tick = (dt: number) => {
      const s = statsRef.current;
      if (barEl.current) {
        barEl.current.style.transform = `scaleX(${s.total > 0 ? (s.pos / (s.total - 1)) : 0})`;
      }
      acc += dt;
      if (acc < 0.25) return false;
      acc = 0;
      const p = progressRef.current;
      setText(frameEl.current, 0, `${String(s.base + 1).padStart(3, '0')}/${s.total}`);
      setText(posEl.current, 1, `${s.pos.toFixed(2)} (${(p * 100).toFixed(1)}%)`);
      setText(blendEl.current, 2, `${s.base}→${s.next} α${s.alpha.toFixed(2)}`);
      setText(timingEl.current, 3, `${Math.round(s.fps)}fps · ${s.dtMs.toFixed(1)}ms · v${scrollStore.velocity.toFixed(1)}`);
      setText(decodedEl.current, 4, `${s.decoded}/${s.total}`);
      setText(winEl.current, 5, `${s.win} · blobs ${s.blobs}/${s.total}`);
      setText(queueEl.current, 6, `f${s.fetchQ} d${s.decodeQ} · drop ${s.dropped} · soft ${s.soft} · late ${s.late}`);
      return false;
    };

    addTicker(tick);
    return () => removeTicker(tick);
  }, [statsRef, progressRef]);

  return (
    <aside className="frame-debug-hud" aria-label="Frame debug telemetry">
      <div className="hud-row">
        <span className="hud-badge">DEV</span>
        <div className="hud-cell">
          <span className="hud-k">FRAME</span>
          <span ref={frameEl} className="hud-v">001/236</span>
        </div>
        <div className="hud-cell">
          <span className="hud-k">POS</span>
          <span ref={posEl} className="hud-v">0.00 (0.0%)</span>
        </div>
        <div className="hud-cell">
          <span className="hud-k">BLEND</span>
          <span ref={blendEl} className="hud-v">0→1 α0.00</span>
        </div>
        <div className="hud-cell">
          <span className="hud-k">TIMING</span>
          <span ref={timingEl} className="hud-v">60fps · 16.7ms · v0.0</span>
        </div>
        <div className="hud-cell">
          <span className="hud-k">GPU</span>
          <span ref={decodedEl} className="hud-v">0/236</span>
        </div>
        <div className="hud-cell">
          <span className="hud-k">WIN</span>
          <span ref={winEl} className="hud-v">0 · blobs 0/236</span>
        </div>
        <div className="hud-cell">
          <span className="hud-k">QUEUE</span>
          <span ref={queueEl} className="hud-v">f0 d0 · drop 0 · late 0</span>
        </div>
      </div>
      <div className="hud-bar-track">
        <div ref={barEl} className="hud-bar-fill" />
      </div>
    </aside>
  );
}
