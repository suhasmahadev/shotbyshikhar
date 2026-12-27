// Decodes hero frames away from the main thread, and makes the small copy that is shown while scrolling very fast.
export type DecodeJob = { i: number; blob: Blob; small: [number, number] | null };
export type DecodeDone = { i: number; full?: ImageBitmap; small?: ImageBitmap };

const port = self as unknown as {
  onmessage: ((e: MessageEvent<DecodeJob>) => void) | null;
  postMessage(msg: DecodeDone, transfer: Transferable[]): void;
};

async function shrink(full: ImageBitmap, [w, h]: [number, number]): Promise<ImageBitmap | undefined> {
  try {
    const bm = await createImageBitmap(full, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
    if (bm.width === w) return bm;
    bm.close(); // an engine that ignores the resize options
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d')!.drawImage(full, 0, 0, w, h);
    return c.transferToImageBitmap();
  } catch {
    return undefined; // no small copy: the renderer blends the frames it has
  }
}

port.onmessage = async e => {
  const { i, blob, small } = e.data;
  try {
    const full = await createImageBitmap(blob);
    const s = small ? await shrink(full, small) : undefined;
    port.postMessage({ i, full, small: s }, s ? [full, s] : [full]);
  } catch {
    port.postMessage({ i }, []);
  }
};
