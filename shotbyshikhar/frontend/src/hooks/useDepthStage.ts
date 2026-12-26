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
  activeRef?: React.RefObject<boolean>;
}

export function useDepthStage({
  stageRef,
  vigRef,
  sheenRef,
  getScrollVel,
  getMouseXY,
  getProgress,
  enabled = true,
  activeRef,
}: UseDepthStageOptions) {
  const state = useRef({ rx: 0, ry: 0, z: 0, sheenOp: 0 });
  const last = useRef({ rx: 1e9, ry: 1e9, z: 1e9, op: 1e9 });

  useEffect(() => {
    if (!enabled) return;

    let vw = window.innerWidth;
    let vh = window.innerHeight;
    const onResize = () => { vw = window.innerWidth; vh = window.innerHeight; };
    window.addEventListener('resize', onResize, { passive: true });

    const tick = (dt: number) => {
      if (activeRef && !activeRef.current) return;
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

      const op = clamp(s.sheenOp, 0, 0.6);
      const l = last.current;
      if (
        Math.abs(s.rx - l.rx) < 0.005 && Math.abs(s.ry - l.ry) < 0.005 &&
        Math.abs(s.z - l.z) < 0.05 && Math.abs(op - l.op) < 0.002
      ) return;
      l.rx = s.rx; l.ry = s.ry; l.z = s.z; l.op = op;

      const stage = stageRef.current;
      if (stage) {
        stage.style.transform = `perspective(1200px) rotateX(${s.rx.toFixed(3)}deg) rotateY(${s.ry.toFixed(3)}deg) translateZ(${s.z.toFixed(2)}px) scale(1.07)`;
      }
      const vig = vigRef.current;
      if (vig) {
        vig.style.transform = `translate3d(${(s.ry * -6).toFixed(2)}px, ${(s.rx * 6).toFixed(2)}px, 0)`;
      }
      const sheen = sheenRef.current;
      if (sheen) {
        const tx = clamp(s.ry * 40, -0.15 * vw, 0.15 * vw);
        const ty = clamp(-s.rx * 30, -0.15 * vh, 0.15 * vh);
        sheen.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
        sheen.style.opacity = op.toFixed(3);
      }
    };

    addTicker(tick);
    return () => {
      removeTicker(tick);
      window.removeEventListener('resize', onResize);
    };
  }, [enabled]);
}
