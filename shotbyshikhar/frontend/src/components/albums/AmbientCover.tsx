// Static, pre-blurred tiny canvas: a cheap look-alike of blur(56px) greyscale cover, upscaled by the browser.
import { useEffect, useRef } from 'react';
import { coverDest } from '../../lib/math';
import { TOUCH } from '../../lib/motion';

const CW = 64;
const CH = 40;

/** The cover, decoded away from the main thread where the browser can: this runs in the middle of a swipe. */
async function loadCover(src: string): Promise<{ source: CanvasImageSource; w: number; h: number }> {
  if (TOUCH && 'createImageBitmap' in window) {
    try {
      const bm = await createImageBitmap(await (await fetch(src)).blob());
      return { source: bm, w: bm.width, h: bm.height };
    } catch { /* take the <img> route */ }
  }
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  await img.decode();
  return { source: img, w: img.naturalWidth, h: img.naturalHeight };
}

export function AmbientCover({ src }: { src: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    const canvas = ref.current;
    if (!canvas) return;
    loadCover(src).then(({ source, w, h }) => {
      if (cancelled) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      const hasFilter = typeof (ctx as { filter?: unknown }).filter === 'string';
      ctx.clearRect(0, 0, CW, CH);
      if (hasFilter) ctx.filter = 'grayscale(1) contrast(1.15) brightness(0.78) blur(2px)';
      const [dx, dy, dw, dh] = coverDest(w, h, CW, CH);
      ctx.drawImage(source, dx, dy, dw, dh);
      if (!hasFilter) {
        const data = ctx.getImageData(0, 0, CW, CH);
        const d = data.data;
        for (let i = 0; i < d.length; i += 4) {
          let y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          y = Math.max(0, Math.min(255, (y - 128) * 1.15 + 128)) * 0.78;
          d[i] = d[i + 1] = d[i + 2] = y;
        }
        ctx.putImageData(data, 0, 0);
      }
      if (TOUCH) { // the ivory cast of .albums-ambient::before, without blending a full-screen layer on every frame
        ctx.filter = 'none';
        ctx.globalCompositeOperation = 'soft-light';
        ctx.fillStyle = 'rgba(246, 241, 230, 0.10)';
        ctx.fillRect(0, 0, CW, CH);
        ctx.globalCompositeOperation = 'source-over';
      }
      if ('close' in source) source.close();
    }).catch(() => { /* cover failed to load: leave the canvas transparent */ });
    return () => { cancelled = true; };
  }, [src]);

  return <canvas key={src} ref={ref} width={CW} height={CH} className="albums-ambient__canvas" />;
}
