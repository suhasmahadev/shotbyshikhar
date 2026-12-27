// The hero flipbook renderer on its own thread.
import { createFlipbookCore, type CoreConfig, type FromCore, type ToCore } from './core';

export type InitMessage = { canvas: OffscreenCanvas; config: CoreConfig };

const port = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(msg: FromCore): void };

port.onmessage = (e: MessageEvent<InitMessage>) => {
  const handle = createFlipbookCore(e.data.canvas, e.data.config, msg => port.postMessage(msg));
  port.onmessage = (m: MessageEvent<ToCore>) => handle(m.data);
};
