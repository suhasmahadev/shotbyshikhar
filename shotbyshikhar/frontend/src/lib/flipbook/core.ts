// Draws the hero flipbook on phones with WebGL, and has decode workers prepare its frames.
// It runs inside renderWorker.ts, so neither texture uploads nor a busy page can hold up a frame;
// browsers without WebGL on an OffscreenCanvas run it on the page instead. No DOM in here, for that reason.
//
// Every frame is kept as a small texture, so even the fastest flick shows the right moment; full-size textures
// are kept for the frames around the scroll position and fade in over the small ones.
// The tilt, vignette, sheen and edge fades are part of the same draw, so the hero is one GPU layer instead of six.
import type { DecodeDone, DecodeJob } from './decodeWorker';
import type { CropGeom } from '../frameGeometry';
import { easeDepth, lighting, PERSPECTIVE, STAGE_SCALE, type Depth } from '../depth';

export interface CoreConfig { n: number; srcW: number; srcH: number; critical: number; pxPerFrame: number; debug: boolean }
export type ToCore =
  | { t: 'size'; w: number; h: number; geom: CropGeom }
  | { t: 'blob'; i: number; blob: Blob }
  /** scroll position in frames */
  | { t: 'at'; raw: number }
  | { t: 'dispose' };
export interface CoreStats { pos: number; dtMs: number; fps: number; decoded: number; win: number; decodeQ: number; dropped: number; soft: number; late: number }
export type FromCore =
  | { t: 'progress'; critical: number; decoded: number }
  | { t: 'stats'; stats: CoreStats };

// 20 full frames (74 MB) + 118 small ones (57 MB): the same memory as the 42 cropped bitmaps used before
const FULL_MAX = 20;
const SMALL_W = 260;
const FOLLOW_RATE = 20;      // 1/s: takes the steps out of touch scrolling without trailing the finger
const FADE_MS = 140;         // small -> full
const UPLOAD_BUDGET_MS = 3;  // texture uploads per frame

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// The stage tilt of useDepthStage: perspective() rotateX() rotateY() translateZ() scale(), about the centre, y down.
const VERT = `
attribute vec2 p; varying vec2 v;
uniform vec2 box; uniform vec3 tilt; // rx, ry in radians, z in px
void main() {
  v = p;
  vec3 q = vec3((p - 0.5) * box * ${STAGE_SCALE.toFixed(2)}, tilt.z);
  float s = sin(tilt.y), c = cos(tilt.y);
  q.xz = vec2(q.x * c + q.z * s, q.z * c - q.x * s);
  s = sin(tilt.x); c = cos(tilt.x);
  q.yz = vec2(q.y * c - q.z * s, q.y * s + q.z * c);
  gl_Position = vec4(q.xy * vec2(2.0, -2.0) / box, 0.0, 1.0 - q.z / ${PERSPECTIVE.toFixed(1)});
}`;

// a/b = the frames either side of the scroll position, each as small + full copy.
// The lighting repeats .hero-vignette, .hero-sheen, .hero-top-fade and .hero-bottom-fade from HeroScroll.css.
const FRAG = `
precision highp float;
varying vec2 v;
uniform sampler2D aLow, aFull, bLow, bFull;
uniform vec4 crop;              // x, y, w, h in the frame, 0..1
uniform vec3 k;                 // a full, b full, a -> b
uniform vec2 box, vig, sheen;   // px
uniform float sheenOp;
void main() {
  vec2 t = crop.xy + v * crop.zw;
  vec3 a = k.x < 1.0 ? mix(texture2D(aLow, t).rgb, texture2D(aFull, t).rgb, k.x) : texture2D(aFull, t).rgb;
  vec3 b = k.y < 1.0 ? mix(texture2D(bLow, t).rgb, texture2D(bFull, t).rgb, k.y) : texture2D(bFull, t).rgb;
  vec3 c = mix(a, b, k.z);
  vec2 q = v * box;
  float r = length((q - vig - box * 0.5) / (box * 1.17));
  c *= 1.0 - 0.72 * clamp((r - 0.4) / 0.6, 0.0, 1.0);
  r = length((q - sheen - box * vec2(0.786, 0.214)) / (box * vec2(0.715, 0.455)));
  c = mix(c, vec3(0.961, 0.941, 0.902), sheenOp * 0.26 * clamp(1.0 - r / 0.65, 0.0, 1.0));
  c *= 1.0 - 0.65 * clamp(1.0 - q.y / 180.0, 0.0, 1.0);
  float s = (1.0 - v.y) / 0.55;
  c *= 1.0 - (s < 0.4 ? mix(0.88, 0.5, s / 0.4) : 0.5 * clamp((1.0 - s) / 0.6, 0.0, 1.0));
  gl_FragColor = vec4(c, 1.0);
}`;

/** 0, last, then every 32nd, 16th ... 1st: however far loading has got, the gaps between frames are even. */
function coarseToFine(n: number): number[] {
  const order = new Set([0, n - 1]);
  for (let step = 32; step >= 1; step >>= 1) for (let i = 0; i < n; i += step) order.add(i);
  return [...order];
}

export function createFlipbookCore(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  { n, srcW, srcH, critical, pxPerFrame, debug }: CoreConfig,
  emit: (msg: FromCore) => void,
): (msg: ToCore) => void {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false }) as WebGLRenderingContext;
  const SMALL_H = Math.round((SMALL_W * srcH) / srcW);
  const spread = coarseToFine(n);
  const blobs: (Blob | null)[] = Array(n).fill(null);
  let disposed = false;
  let lost = false;

  // ── GL ──
  let uni: Record<string, WebGLUniformLocation | null> = {};
  const small: (WebGLTexture | null)[] = Array(n).fill(null);
  const full: (WebGLTexture | null)[] = Array(n).fill(null);
  const fullAt = new Float64Array(n); // when the full copy arrived, for its fade
  let fullCount = 0;
  let geom: CropGeom | null = null;
  let cssW = 0;
  let cssH = 0;
  const depth: Depth = { rx: 0, ry: 0, z: 0, sheenOp: 0 };
  let dirty = true;

  function setupGl(): boolean {
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const sh = gl.createShader(type);
      if (!prog || !sh) return false;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(prog, sh);
      gl.deleteShader(sh);
    }
    gl.bindAttribLocation(prog, 0, 'p');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    uni = {};
    for (const name of ['aLow', 'aFull', 'bLow', 'bFull', 'crop', 'k', 'box', 'tilt', 'vig', 'sheen', 'sheenOp']) uni[name] = gl.getUniformLocation(prog, name);
    ['aLow', 'aFull', 'bLow', 'bFull'].forEach((name, unit) => gl.uniform1i(uni[name], unit));
    return true;
  }
  lost = !setupGl();

  function upload(bm: ImageBitmap, reuse: WebGLTexture | null): WebGLTexture | null {
    const tex = reuse ?? gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (!reuse) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bm);
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bm);
    }
    bm.close();
    return tex;
  }

  // ── position ──
  let raw = 0;   // where the scroll is, in frames
  let target = 0; // the same, as last reported by the page
  let pos = 0;   // what is on screen
  let speed = 0; // of raw, frames per second
  let shownA = 0;
  let shownB = 0;
  let dropped = 0;
  let soft = 0;
  let late = 0;
  let fps = 60;

  // ── decode ──
  const decoding: boolean[] = Array(n).fill(false);
  const broken: boolean[] = Array(n).fill(false);
  let smallOk = true;
  let decodeMs = 25; // running average, tells how fast a flick the workers can keep up with
  const arrivals: DecodeDone[] = [];
  type Lane = { worker: Worker | null; busy: boolean; since: number };
  const lanes: Lane[] = [];

  function finish(lane: Lane, done: DecodeDone) {
    if (disposed) {
      done.full?.close();
      done.small?.close();
      return;
    }
    lane.busy = false;
    decodeMs += (performance.now() - lane.since - decodeMs) * 0.1;
    if (!done.full) broken[done.i] = true;
    else if (smallOk && !small[done.i] && !done.small) smallOk = false;
    arrivals.push(done); // uploaded by the next frames, a few ms at a time
    wake();
    pumpDecode();
  }
  function run(lane: Lane, i: number) {
    decoding[i] = true;
    lane.busy = true;
    lane.since = performance.now();
    const job: DecodeJob = { i, blob: blobs[i]!, small: smallOk && !small[i] ? [SMALL_W, SMALL_H] : null };
    if (lane.worker) lane.worker.postMessage(job);
    else createImageBitmap(job.blob).then(bm => finish(lane, { i, full: bm }), () => finish(lane, { i }));
  }
  for (let w = 0; w < ((navigator.hardwareConcurrency || 4) > 4 ? 2 : 1); w++) {
    const lane: Lane = { worker: null, busy: false, since: 0 };
    try {
      const worker = new Worker(new URL('./decodeWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<DecodeDone>) => finish(lane, e.data);
      worker.onerror = () => { // the script did not load: decode on this thread instead
        worker.terminate();
        lane.worker = null;
        lane.busy = false;
        decoding.fill(false);
        pumpDecode();
      };
      lane.worker = worker;
    } catch { /* no module workers: same fallback */ }
    lanes.push(lane);
  }

  const canDecode = (i: number) => i >= 0 && i < n && blobs[i] !== null && !decoding[i] && !broken[i];
  function nextDecode(): number {
    if (fullCount < critical) for (let i = 0; i < critical; i++) if (!full[i] && canDecode(i)) return i;
    const at = Math.round(raw);
    const dir = speed < 0 ? -1 : 1;
    const chasing = Math.abs(speed) > (lanes.length * 700) / decodeMs; // faster than frames can be decoded: small copies carry it
    const ahead = Math.round(FULL_MAX * 0.6);
    const behind = FULL_MAX - ahead - 1;
    const near = (from: number, to: number) => {
      for (let d = from; d <= to; d++) {
        const f = at + d * dir;
        if (d <= ahead && !full[f] && canDecode(f)) return f;
        const b = at - d * dir;
        if (d <= behind && !full[b] && canDecode(b)) return b;
      }
      return -1;
    };
    if (!chasing) {
      const i = near(0, 3);
      if (i >= 0) return i;
    }
    if (smallOk) for (const i of spread) if (!small[i] && canDecode(i)) return i;
    return chasing ? -1 : near(4, ahead);
  }
  function pumpDecode() {
    if (disposed || lost) return;
    for (const lane of lanes) {
      if (lane.busy || arrivals.length > 3) continue;
      const i = nextDecode();
      if (i < 0) return;
      run(lane, i);
    }
  }

  // ── from decoded to texture ──
  let ready = 0;
  function takeIn(done: DecodeDone, now: number) {
    const { i } = done;
    decoding[i] = false;
    if (done.small) {
      if (small[i]) done.small.close();
      else small[i] = upload(done.small, null);
    }
    if (done.full) {
      // when all places are taken, the frame farthest from the scroll position gives up its texture
      let reuse: WebGLTexture | null = null;
      let keep = !full[i];
      if (keep && fullCount >= FULL_MAX) {
        let worst = -1;
        for (let j = 0; j < n; j++) {
          if (full[j] && j !== shownA && j !== shownB && (worst < 0 || Math.abs(j - raw) > Math.abs(worst - raw))) worst = j;
        }
        if (worst < 0 || Math.abs(worst - raw) <= Math.abs(i - raw)) keep = false;
        else {
          reuse = full[worst];
          full[worst] = null;
          fullCount--;
        }
      }
      if (keep) {
        full[i] = upload(done.full, reuse);
        fullAt[i] = small[i] ? now : 0; // nothing to fade from without a small copy
        fullCount++;
      } else {
        done.full.close();
      }
    }
    dirty = true;
    if (ready < critical) { // the intro and the loading shimmer wait for these
      ready = 0;
      for (let j = 0; j < critical; j++) if (has(j)) ready++;
      emit({ t: 'progress', critical: ready, decoded: fullCount });
    }
  }

  // ── draw ──
  const has = (i: number) => full[i] !== null || small[i] !== null;
  /** How far the full copy of frame i has faded in. */
  const sharp = (i: number, now: number) => (full[i] ? (small[i] ? clamp01((now - fullAt[i]) / FADE_MS) : 1) : 0);

  function bind(unit: number, tex: WebGLTexture | null) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }
  /** Draws the scroll position; true while something is still fading. */
  function draw(now: number): boolean {
    if (lost || !geom) return false;
    let a = Math.min(Math.floor(pos), n - 1);
    let b = Math.min(a + 1, n - 1);
    if (!has(a)) dropped++;
    // while frames are still missing, blend between the nearest ones on either side, so motion never holds and jumps
    while (a >= 0 && !has(a)) a--;
    while (b < n && !has(b)) b++;
    if (a < 0) a = b;
    if (b >= n) b = a;
    if (a < 0 || a >= n) return false; // nothing decoded yet
    shownA = a;
    shownB = b;
    const ka = sharp(a, now);
    const kb = sharp(b, now);
    if (ka < 1) soft++;
    bind(0, small[a] ?? full[a]);
    bind(1, full[a] ?? small[a]);
    bind(2, small[b] ?? full[b]);
    bind(3, full[b] ?? small[b]);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform4f(uni.crop, geom.sx / srcW, geom.sy / srcH, geom.sw / srcW, geom.sh / srcH);
    gl.uniform3f(uni.k, ka, kb, b > a ? clamp01((pos - a) / (b - a)) : 0);
    gl.uniform2f(uni.box, cssW, cssH);
    const l = lighting(depth, cssW, cssH);
    gl.uniform3f(uni.tilt, (depth.rx * Math.PI) / 180, (depth.ry * Math.PI) / 180, depth.z);
    gl.uniform2f(uni.vig, l.vigX, l.vigY);
    gl.uniform2f(uni.sheen, l.sheenX, l.sheenY);
    gl.uniform1f(uni.sheenOp, l.sheenOp);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    dirty = false;
    return (full[a] !== null && ka < 1) || (full[b] !== null && kb < 1);
  }

  // ── loop: stops when nothing is moving ──
  let raf = 0;
  let last = 0; // 0 = first frame after a pause
  function wake() {
    if (raf || disposed) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function frame(now: number) {
    const dt = last ? Math.min((now - last) / 1000, 0.064) : 1 / 60;
    last = now;
    raf = step(Math.max(dt, 0.001), now) ? requestAnimationFrame(frame) : 0;
  }
  /** True while there is more to do. */
  function step(dt: number, now: number): boolean {
    if (arrivals.length) {
      const t0 = performance.now();
      do takeIn(arrivals.shift()!, now); while (arrivals.length && performance.now() - t0 < UPLOAD_BUDGET_MS);
      pumpDecode();
    }
    if (dt > 0.025) late++;
    fps += (1 / dt - fps) * 0.1;

    speed += ((target - raw) / dt - speed) * 0.4;
    const moved = target !== raw;
    raw = target;
    let next = pos + (raw - pos) * (1 - Math.exp(-FOLLOW_RATE * dt));
    if (Math.abs(next - raw) < 0.004) next = raw;
    if (next !== pos) {
      pos = next;
      dirty = true;
    }
    if (moved) pumpDecode();
    const settled = easeDepth(depth, (speed * pxPerFrame) / 60, 0, 0, raw / (n - 1), dt); // no pointer: a scrolling finger would drag the tilt around
    if (!settled) dirty = true;
    const fading = dirty ? draw(now) : false;
    if (fading) dirty = true;

    if (debug) {
      let decodeQ = arrivals.length;
      for (const lane of lanes) if (lane.busy) decodeQ++;
      emit({ t: 'stats', stats: { pos, dtMs: dt * 1000, fps, decoded: fullCount, win: FULL_MAX, decodeQ, dropped, soft, late } });
    }
    if (Math.abs(speed) > 1) return true;
    if (speed !== 0) {
      speed = 0;
      pumpDecode(); // a slow-down after a flick makes full frames worthwhile again
    }
    return pos !== raw || !settled || fading || arrivals.length > 0;
  }

  // ── lost context: phones drop it for background tabs ──
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault(); // asks for a restore
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    small.fill(null);
    full.fill(null);
    fullCount = 0;
    lost = !setupGl();
    dirty = true;
    pumpDecode();
    wake();
  });

  return msg => {
    if (msg.t === 'at') {
      target = msg.raw;
      wake();
    } else if (msg.t === 'blob') {
      blobs[msg.i] = msg.blob;
      pumpDecode();
    } else if (msg.t === 'size') {
      ({ w: cssW, h: cssH, geom } = msg);
      if (canvas.width !== geom.W || canvas.height !== geom.H) {
        canvas.width = geom.W;
        canvas.height = geom.H;
      }
      draw(performance.now()); // at once, so the resized canvas never flashes empty
      wake();
    } else {
      disposed = true;
      cancelAnimationFrame(raf);
      lanes.forEach(l => l.worker?.terminate());
      for (const d of arrivals) {
        d.full?.close();
        d.small?.close();
      }
      for (const t of [...small, ...full]) gl.deleteTexture(t);
    }
  };
}
