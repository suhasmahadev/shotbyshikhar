// Fetches, decodes and scales ring photos away from the main thread: scaling one costs a phone two or three
// frames, and they all arrive while the visitor is scrolling towards the ring.
export type RingJob = { id: number; url: string; max: number };
export type RingDone = { id: number; source?: ImageBitmap; width: number; height: number };

const port = self as unknown as {
  onmessage: ((e: MessageEvent<RingJob>) => void) | null;
  postMessage(msg: RingDone, transfer: Transferable[]): void;
};

port.onmessage = async e => {
  const { id, url, max } = e.data;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`photo ${res.status}`);
    const full = await createImageBitmap(await res.blob());
    const { width, height } = full;
    const k = Math.min(1, max / Math.max(width, height));
    if (k === 1) {
      port.postMessage({ id, source: full, width, height }, [full]);
      return;
    }
    const w = Math.max(1, Math.round(width * k));
    const source = await createImageBitmap(full, {
      resizeWidth: w, resizeHeight: Math.max(1, Math.round(height * k)), resizeQuality: 'high',
    });
    full.close();
    if (source.width !== w) throw new Error('resize options ignored');
    port.postMessage({ id, source, width, height }, [source]);
  } catch {
    port.postMessage({ id, width: 0, height: 0 }, []); // the page tries its own way
  }
};
