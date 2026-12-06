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
  const barEl     = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tick = () => {
      const s = statsRef.current;
      const p = progressRef.current;

      if (frameEl.current) {
        frameEl.current.textContent = `${String(s.base + 1).padStart(3, '0')}/${s.total}`;
      }
      if (posEl.current) {
        posEl.current.textContent = `${s.pos.toFixed(2)} (${(p * 100).toFixed(1)}%)`;
      }
      if (blendEl.current) {
        blendEl.current.textContent = `${s.base}→${s.next} α${s.alpha.toFixed(2)}`;
      }
      if (timingEl.current) {
        timingEl.current.textContent = `${Math.round(s.fps)}fps · ${s.dtMs.toFixed(1)}ms · v${scrollStore.velocity.toFixed(1)}`;
      }
      if (decodedEl.current) {
        decodedEl.current.textContent = `${s.decoded}/${s.total}`;
      }
      if (barEl.current) {
        barEl.current.style.transform = `scaleX(${s.total > 0 ? (s.pos / (s.total - 1)) : 0})`;
      }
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
      </div>
      <div className="hud-bar-track">
        <div ref={barEl} className="hud-bar-fill" />
      </div>
    </aside>
  );
}
