import { useEffect, useRef } from 'react';
import { addTicker, removeTicker } from '../lib/ticker';
import { clamp } from '../lib/math';

interface UseDepthStageOptions {
  stageRef: React.RefObject<HTMLDivElement | null>;
  vigRef: React.RefObject<HTMLDivElement | null>;
  sheenRef: React.RefObject<HTMLDivElement | null>;
  getScrollVel: () => number;
  getMouseXY: () => [number, number]; // normalised -1..1
  getProgress: () => number;          // 0..1 scroll progress
  enabled?: boolean;
}

export function useDepthStage({
  stageRef,
  vigRef,
  sheenRef,
  getScrollVel,
  getMouseXY,
  getProgress,
  enabled = true,
}: UseDepthStageOptions) {
  const state = useRef({ rx: 0, ry: 0, z: 0, sheenOp: 0 });

  useEffect(() => {
    if (!enabled) return;

    const tick = (dt: number) => {
      const vel = clamp(getScrollVel() / 60, -1, 1);
      const [mx, my] = getMouseXY();
      const p = getProgress();

      const tRx = clamp(-my * 1.6 + vel * 1.4 + Math.sin(p * Math.PI * 6) * 0.9, -4, 4);
      const tRy = clamp(mx * 2.2 + Math.cos(p * Math.PI * 4) * 1.2, -4, 4);
      const tZ = 30 + p * 40 + Math.abs(vel) * 30; // Spec 5.1: (30 + p*40 + |vel|*30) px

      const a = 1 - Math.exp(-Math.min(dt * 1000, 64) / 140); // Spec 5.2: 140ms (~6.6 Hz)
      const s = state.current;
      s.rx += (tRx - s.rx) * a;
      s.ry += (tRy - s.ry) * a;
      s.z += (tZ - s.z) * a;
      s.sheenOp += (Math.abs(s.ry) / 4 - s.sheenOp) * a;

      const stage = stageRef.current;
      if (stage) {
        stage.style.transform = `perspective(1200px) rotateX(${s.rx}deg) rotateY(${s.ry}deg) translateZ(${s.z}px) scale(1.07)`;
      }
      const vig = vigRef.current;
      if (vig) {
        vig.style.transform = `translate3d(${s.ry * -6}px, ${s.rx * 6}px, 0)`;
      }
      const sheen = sheenRef.current;
      if (sheen) {
        sheen.style.transform = `translate3d(${s.ry * 40}px, ${-s.rx * 30}px, 0)`;
        sheen.style.opacity = String(clamp(s.sheenOp, 0, 0.6));
      }
    };

    addTicker(tick);
    return () => removeTicker(tick);
  }, [enabled]);
}
