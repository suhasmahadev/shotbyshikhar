// The darkroom print: one hand-written WebGL renderer, no library.
// A blank ivory sheet develops into the photo (shadows → midtones → colour),
// bends under the thumb like paper, and flicks away to the next sheet.
// Renders only while something moves; at rest the page does zero work.
import type { Pic } from './types';
import { bestWidth } from './types';

const VERT = `
attribute vec2 aPos;
attribute vec2 aUv;
uniform vec2 uScale;
uniform vec2 uOffset;
uniform float uRotZ;
uniform vec2 uTilt;
uniform vec2 uBendAxis;
uniform float uBend;
uniform vec2 uHalfVp;
varying vec2 vUv;
varying vec3 vN;
void main() {
  vUv = aUv;
  vec2 p = aPos * uScale;
  float d = dot(p, uBendAxis);
  float z = -uBend * d * d;
  float slope = -2.0 * uBend * d;
  vec3 n = normalize(vec3(-slope * uBendAxis, 1.0));
  vec3 pos = vec3(p, z);
  float cx = cos(uTilt.y), sx = sin(uTilt.y);
  pos = vec3(pos.x, cx*pos.y - sx*pos.z, sx*pos.y + cx*pos.z);
  n   = vec3(n.x,   cx*n.y  - sx*n.z,  sx*n.y  + cx*n.z);
  float cy = cos(uTilt.x), sy = sin(uTilt.x);
  pos = vec3(cy*pos.x + sy*pos.z, pos.y, -sy*pos.x + cy*pos.z);
  n   = vec3(cy*n.x  + sy*n.z,  n.y,  -sy*n.x  + cy*n.z);
  float c = cos(uRotZ), s = sin(uRotZ);
  pos.xy = mat2(c, -s, s, c) * pos.xy;
  pos.xy += uOffset;
  vN = n;
  gl_Position = vec4(pos.x / uHalfVp.x, -pos.y / uHalfVp.y, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
varying vec2 vUv;
varying vec3 vN;
uniform sampler2D uTex;
uniform float uP;
uniform float uHasTex;
const vec3 IVORY = vec3(0.9529, 0.9333, 0.8745);
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec3 L = normalize(vec3(0.3, 0.45, 0.83));
  float facing = max(dot(normalize(vN), L), 0.0);
  float diff = 0.9 + 0.1 * facing;
  float sheen = pow(facing, 24.0) * 0.09;
  vec3 col = IVORY;
  if (uHasTex > 0.5) {
    vec3 photo = texture2D(uTex, vUv).rgb;
    float lum = dot(photo, vec3(0.299, 0.587, 0.114));
    float n = noise(vUv * 3.0);
    float reveal = smoothstep(0.0, 0.25, uP * 1.4 - lum - 0.05 + (n - 0.5) * 0.08);
    vec3 dev = mix(vec3(lum), photo, smoothstep(0.65, 1.0, uP));
    col = mix(IVORY, dev, reveal);
  }
  gl_FragColor = vec4(col * diff + sheen, 1.0);
}`;

// Critically-damped-ish spring.
class Spring {
  v = 0;
  constructor(public x = 0, public target = 0, private k = 160, private damp = 22) {}
  step(dt: number) {
    this.v += (this.target - this.x) * this.k * dt - this.v * this.damp * dt;
    this.x += this.v * dt;
  }
  get resting() { return Math.abs(this.v) < 0.4 && Math.abs(this.target - this.x) < 0.4; }
}

export function initHero(opts: {
  canvas: HTMLCanvasElement;
  stage: HTMLElement;
  heroImg: HTMLImageElement | null;
  prints: Pic[];
  placeholder: boolean;
  reduced: boolean;
  onFirstInteract: () => void;
}) {
  const { canvas, stage, heroImg, prints, reduced } = opts;
  const COUNT = Math.max(prints.length, 1);

  // ── fallback path: no WebGL, or context lost → real <img>, buttons still work ──
  let idx = 0;
  let glDead = false;
  function fallbackShow(i: number) {
    if (!heroImg || prints.length === 0) return;
    const p = prints[i];
    heroImg.src = `/img/${p.id}-${bestWidth(p, heroImg.clientWidth || 390)}.webp`;
    heroImg.srcset = '';
    heroImg.alt = p.alt;
    heroImg.width = p.w;
    heroImg.height = p.h;
  }

  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'low-power' });
  if (!gl) {
    glDead = true;
    return { step: (d: number) => { idx = (idx + d + COUNT) % COUNT; fallbackShow(idx); } };
  }

  // ── program ──
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    glDead = true;
    return { step: (d: number) => { idx = (idx + d + COUNT) % COUNT; fallbackShow(idx); } };
  }
  gl.useProgram(prog);

  // ── plane: 24 x 32 segments ──
  const SX = 24, SY = 32;
  const verts: number[] = [], uvs: number[] = [], tris: number[] = [];
  for (let y = 0; y <= SY; y++) for (let x = 0; x <= SX; x++) {
    verts.push(x / SX - 0.5, y / SY - 0.5);
    uvs.push(x / SX, y / SY);
  }
  for (let y = 0; y < SY; y++) for (let x = 0; x < SX; x++) {
    const a = y * (SX + 1) + x, b = a + 1, c = a + SX + 1, d = c + 1;
    tris.push(a, b, c, b, d, c);
  }
  const buf = (target: number, data: Float32Array | Uint16Array) => {
    const b = gl.createBuffer();
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return b;
  };
  const posBuf = buf(gl.ARRAY_BUFFER, new Float32Array(verts));
  const uvBuf = buf(gl.ARRAY_BUFFER, new Float32Array(uvs));
  buf(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(tris));
  const aPos = gl.getAttribLocation(prog, 'aPos');
  const aUv = gl.getAttribLocation(prog, 'aUv');
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
  gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
  const U: Record<string, WebGLUniformLocation> = {};
  for (const n of ['uScale', 'uOffset', 'uRotZ', 'uTilt', 'uBendAxis', 'uBend', 'uHalfVp', 'uTex', 'uP', 'uHasTex']) {
    U[n] = gl.getUniformLocation(prog, n)!;
  }
  gl.clearColor(0, 0, 0, 1);

  // ── textures: at most two live on the GPU (current + next) ──
  const textures = new Map<string, WebGLTexture>();
  const loading = new Set<string>();
  const uploadQueue: { id: string; bmp: ImageBitmap }[] = [];
  let sheetW = 300, sheetH = 375;

  function requestTexture(p: Pic | undefined) {
    if (!p || textures.has(p.id) || loading.has(p.id)) return;
    loading.add(p.id);
    const w = bestWidth(p, sheetW);
    fetch(`/img/${p.id}-${w}.webp`)
      .then((r) => r.blob())
      .then((b) => createImageBitmap(b))
      .then((bmp) => { uploadQueue.push({ id: p.id, bmp }); wake(); })
      .catch(() => loading.delete(p.id));
  }
  function flushUploads() {
    // Never upload a texture mid-drag.
    if (dragging) return;
    let item;
    while ((item = uploadQueue.shift())) {
      const t = gl!.createTexture()!;
      gl!.bindTexture(gl!.TEXTURE_2D, t);
      gl!.pixelStorei(gl!.UNPACK_FLIP_Y_WEBGL, 1);
      gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGB, gl!.RGB, gl!.UNSIGNED_BYTE, item.bmp);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
      item.bmp.close();
      textures.set(item.id, t);
      loading.delete(item.id);
      if (prints[idx] && item.id === prints[idx].id && develop.p === 0) develop.running = true;
    }
    // Evict everything but current and next once a print has left.
    const keep = new Set([prints[idx]?.id, prints[(idx + 1) % COUNT]?.id]);
    for (const [id, t] of textures) {
      if (!keep.has(id)) { gl!.deleteTexture(t); textures.delete(id); }
    }
  }

  // ── motion state ──
  const bend = new Spring(0, 0, 120, 18);
  const offX = new Spring(0, 0, 140, 20);
  const tiltX = new Spring(0, 0, 120, 18);
  const tiltY = new Spring(0, 0, 120, 18);
  const develop = { p: prints.length ? 0 : 1, running: false };
  let bendAxis: [number, number] = [1, 0];
  let dragging = false;
  let flicking = false;
  let visible = true;
  let interacted = false;

  // ── sizing / DPR ──
  let dpr = Math.min(devicePixelRatio || 1, 2);
  let vpW = 0, vpH = 0;
  function layout() {
    const r = stage.getBoundingClientRect();
    vpW = r.width; vpH = r.height;
    canvas.width = Math.round(vpW * dpr);
    canvas.height = Math.round(vpH * dpr);
    gl!.viewport(0, 0, canvas.width, canvas.height);
    const p = prints[idx];
    const ar = p ? p.w / p.h : 0.8;
    sheetW = Math.min(vpW * 0.82, vpH * 0.66 * ar);
    sheetH = sheetW / ar;
    wake();
  }
  new ResizeObserver(layout).observe(stage);

  // ── frame loop: runs only while something moves ──
  let raf = 0, last = 0, running = false;
  const frameTimes: number[] = [];
  function wake() {
    if (running || glDead || !visible) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function sleep() { running = false; cancelAnimationFrame(raf); }

  function drawSheet(tex: WebGLTexture | null, p: number, offset: [number, number], rotZ: number, scale: [number, number]) {
    gl!.uniform2f(U.uScale, scale[0], scale[1]);
    gl!.uniform2f(U.uOffset, offset[0], offset[1]);
    gl!.uniform1f(U.uRotZ, rotZ);
    gl!.uniform2f(U.uTilt, tiltX.x, tiltY.x);
    gl!.uniform2f(U.uBendAxis, bendAxis[0], bendAxis[1]);
    gl!.uniform1f(U.uBend, tex ? bend.x : 0);
    gl!.uniform2f(U.uHalfVp, vpW / 2, vpH / 2);
    gl!.uniform1f(U.uP, p);
    gl!.uniform1f(U.uHasTex, tex ? 1 : 0);
    if (tex) { gl!.activeTexture(gl!.TEXTURE0); gl!.bindTexture(gl!.TEXTURE_2D, tex); gl!.uniform1i(U.uTex, 0); }
    gl!.drawElements(gl!.TRIANGLES, tris.length, gl!.UNSIGNED_SHORT, 0);
  }

  function frame(now: number) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;

    flushUploads();
    if (develop.running) {
      develop.p = Math.min(develop.p + dt / 1.8, 1);
      if (reduced) develop.p = 1;
      if (develop.p >= 1) develop.running = false;
    }
    if (!dragging && !flicking) { bend.step(dt); offX.step(dt); tiltX.step(dt); tiltY.step(dt); }
    if (flicking) {
      offX.v += offX.v * 2.2 * dt; // accelerate out
      offX.x += offX.v * dt;
      bend.step(dt); tiltX.step(dt); tiltY.step(dt);
      if (Math.abs(offX.x) > vpW / 2 + sheetW) finishFlick();
    }

    gl!.clear(gl!.COLOR_BUFFER_BIT);
    const base = -2.5 * Math.PI / 180;
    // the blank sheet underneath
    drawSheet(null, 0, [6, 8], base + 0.055, [sheetW, sheetH]);
    // the current print
    const cur = prints[idx];
    const tex = cur ? textures.get(cur.id) ?? null : null;
    drawSheet(tex, develop.p, [offX.x, 0], base + offX.x / (vpW * 6), [sheetW, sheetH]);

    // adapt DPR if frames run long
    frameTimes.push(performance.now() - now);
    if (frameTimes.length >= 30) {
      const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
      frameTimes.length = 0;
      if (avg > 14 && dpr > 1.5) { dpr = 1.5; layout(); }
    }

    const busy = dragging || flicking || develop.running ||
      !bend.resting || !offX.resting || !tiltX.resting || !tiltY.resting;
    if (busy && visible) raf = requestAnimationFrame(frame);
    else { sleep(); frameTimes.length = 0; }
  }

  function finishFlick() {
    flicking = false;
    offX.x = 0; offX.v = 0; offX.target = 0;
    bend.x = 0; bend.v = 0; bend.target = 0;
    idx = (idx + 1) % COUNT;
    develop.p = reduced ? 1 : 0;
    const cur = prints[idx];
    if (cur && textures.has(cur.id)) develop.running = !reduced;
    requestTexture(prints[idx]);
    requestTexture(prints[(idx + 1) % COUNT]);
    layout();
    fallbackShow(idx); // keep the <img> fallback in step
  }

  function advance(dir: number) {
    if (flicking || prints.length === 0) return;
    if (reduced) {
      idx = (idx + dir + COUNT) % COUNT;
      develop.p = 1; develop.running = false;
      requestTexture(prints[idx]);
      requestTexture(prints[(idx + 1) % COUNT]);
      layout(); fallbackShow(idx); wake();
      return;
    }
    flicking = true;
    offX.v = dir * Math.max(vpW * 2.2, 1400);
    bend.target = 0;
    wake();
  }

  // ── pointer: decide horizontal vs vertical within the first 8 px ──
  let px = 0, py = 0, decided = false, horizontal = false, lastX = 0, lastT = 0, velX = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (flicking || glDead) return;
    px = e.clientX; py = e.clientY;
    decided = false; horizontal = false;
    lastX = e.clientX; lastT = e.timeStamp; velX = 0;
  });
  stage.addEventListener('pointermove', (e) => {
    if (flicking || glDead || e.buttons === 0) return;
    const dx = e.clientX - px, dy = e.clientY - py;
    if (!decided) {
      if (Math.hypot(dx, dy) < 8) return;
      decided = true;
      horizontal = Math.abs(dx) > Math.abs(dy);
      if (horizontal) {
        dragging = true;
        stage.setPointerCapture(e.pointerId);
        if (!interacted) { interacted = true; opts.onFirstInteract(); }
      }
    }
    if (!horizontal) return;
    const dtMs = Math.max(e.timeStamp - lastT, 1);
    velX = 0.8 * velX + 0.2 * ((e.clientX - lastX) / dtMs) * 1000;
    lastX = e.clientX; lastT = e.timeStamp;

    offX.x = dx * 0.92;
    const mag = Math.hypot(dx, dy) || 1;
    bendAxis = [dx / mag, dy / mag];
    // curvature scaled to the sheet: full drag bends the edge to ~0.2 × sheet width
    bend.x = Math.max(-1, Math.min(1, dx / 240)) * (0.9 / sheetW);
    // tilt toward the touch
    const r = stage.getBoundingClientRect();
    tiltY.x = ((e.clientY - r.top) / r.height - 0.5) * -0.22;
    tiltX.x = ((e.clientX - r.left) / r.width - 0.5) * 0.22;
    wake();
  });
  const release = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    try { stage.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    const dx = e.clientX - px;
    if (prints.length && (Math.abs(velX) > 500 || Math.abs(dx) > sheetW * 0.4)) {
      flicking = true;
      const dir = (velX !== 0 ? Math.sign(velX) : Math.sign(dx)) || 1;
      offX.v = dir * Math.max(Math.abs(velX), vpW * 1.6);
    } else {
      offX.target = 0; bend.target = 0; tiltX.target = 0; tiltY.target = 0;
    }
    wake();
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', (e) => {
    if (!dragging) return;
    dragging = false;
    try { stage.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    offX.target = 0; bend.target = 0; tiltX.target = 0; tiltY.target = 0;
    wake();
  });

  // ── lifecycle ──
  new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible) wake(); else sleep();
  }).observe(stage);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sleep(); else if (visible) wake();
  });
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    glDead = true;
    canvas.classList.remove('on');
    sleep();
    fallbackShow(idx);
  });

  // ── go ──
  layout();
  requestTexture(prints[0]);
  requestTexture(prints[1]);
  canvas.classList.add('on');
  wake();

  return { step: (d: number) => advance(d) };
}
