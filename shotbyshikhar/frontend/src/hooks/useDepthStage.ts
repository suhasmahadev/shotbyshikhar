import { useEffect, useRef } from 'react';
import { addTicker, removeTicker } from '../lib/ticker';
import { easeDepth, lighting, PERSPECTIVE, STAGE_SCALE } from '../lib/depth';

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
      if (activeRef && !activeRef.current) return false;
      const stage = stageRef.current;
      if (stage?.classList.contains('is-gl')) return false; // the phone flipbook tilts itself
      const [mx, my] = getMouseXY();
      const s = state.current;
      const settled = easeDepth(s, getScrollVel(), mx, my, getProgress(), dt);
      const { vigX, vigY, sheenX, sheenY, sheenOp: op } = lighting(s, vw, vh);
      const l = last.current;
      if (
        Math.abs(s.rx - l.rx) < 0.005 && Math.abs(s.ry - l.ry) < 0.005 &&
        Math.abs(s.z - l.z) < 0.05 && Math.abs(op - l.op) < 0.002
      ) return !settled;
      l.rx = s.rx; l.ry = s.ry; l.z = s.z; l.op = op;

      if (stage) {
        stage.style.transform = `perspective(${PERSPECTIVE}px) rotateX(${s.rx.toFixed(3)}deg) rotateY(${s.ry.toFixed(3)}deg) translateZ(${s.z.toFixed(2)}px) scale(${STAGE_SCALE})`;
      }
      const vig = vigRef.current;
      if (vig) {
        vig.style.transform = `translate3d(${vigX.toFixed(2)}px, ${vigY.toFixed(2)}px, 0)`;
      }
      const sheen = sheenRef.current;
      if (sheen) {
        sheen.style.transform = `translate3d(${sheenX.toFixed(2)}px, ${sheenY.toFixed(2)}px, 0)`;
        sheen.style.opacity = op.toFixed(3);
      }
      return true;
    };

    addTicker(tick);
    return () => {
      removeTicker(tick);
      window.removeEventListener('resize', onResize);
    };
  }, [enabled]);
}
