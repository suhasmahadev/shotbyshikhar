// The ring itself: camera, paper physics and WebGL2 drawing. Knows nothing about scrolling or the DOM
// beyond its canvas; RingController feeds it targets and reads projected positions back.
import { DOT_FRAG, DOT_VERT, PRINT_FRAG, PRINT_VERT } from './ringShaders';
import {
  PITCH, PRINT_H, clamp, inQuad, layoutRing, mix, offsetFrom, smooth, spring, stepSpring, unsettled,
  type RingLayout, type Spring,
} from './ringMath';
import { close, type LoadedPhoto } from './ringTextures';

const COLS = 14;
const ROWS = 56; // enough to wind the sheet onto its tube smoothly
const TAN = Math.tan((15 * Math.PI) / 180); // half of a 30 degree vertical field of view
const DOTS_PER_PRINT = 17;
const DEG = Math.PI / 180;

type Print = {
  aspect: number;        // shown width / height, eases to `natural` when the photo arrives
  natural: number;
  tex: WebGLTexture | null;
  texIn: number;         // 0 paper placeholder .. 1 photo
  sway: Spring;
  flare: Spring;
  curl: Spring;
  roll: Spring;
  lift: Spring;
  // refreshed by place() every frame
  d: number;             // prints from the front
  s: number;             // arc length from the front
  w: number;
  h: number;
};

type Pt = { x: number; y: number; depth: number };
export type Rect = { left: number; top: number; width: number; height: number };
type Uniforms = Record<string, WebGLUniformLocation | null>;
type Gl = {
  gl: WebGL2RenderingContext;
  print: WebGLProgram;
  dots: WebGLProgram;
  pu: Uniforms;
  du: Uniforms;
  buffers: WebGLBuffer[];
  vao: WebGLVertexArrayObject;
  blank: WebGLVertexArrayObject;
  paper: WebGLTexture;
  aniso: EXT_texture_filter_anisotropic | null;
};

export class RingScene {
  readonly count: number;
  readonly layout: RingLayout;
  readonly pos: Spring = spring(0);       // which print is at the front (fractional while turning)
  readonly tilt: Spring = spring(0);      // small pointer-driven camera tilt, in degrees
  readonly top: Spring = spring(0);       // 0 = front view, 1 = looking down on the whole ring
  readonly straight: Spring = spring(0);  // 1 = the rail is a straight line
  stiffness = 30;
  held = -1;

  private canvas: HTMLCanvasElement;
  private g: Gl | null = null;
  private prints: Print[];
  private uploads: LoadedPhoto[] = [];
  private energy = 0;      // fades to 0 after movement; carries the idle breath so the loop can stop
  private time = 0;
  private W = 1;
  private H = 1;

  // camera, refreshed by aim()
  private sin = 0;
  private cos = 1;
  private dist = 5;
  private lookY = 0;
  private lookZ = 0;
  private shift = 0;
  private curv = 0;
  private frontW = 1.5;    // how wide a landscape print may grow at the front
  private frontDist = 5;

  constructor(canvas: HTMLCanvasElement, count: number) {
    this.canvas = canvas;
    this.count = count;
    this.layout = layoutRing(count);
    this.prints = Array.from({ length: count }, () => ({
      aspect: 2 / 3, natural: 2 / 3, tex: null, texIn: 0,
      sway: spring(), flare: spring(), curl: spring(), roll: spring(), lift: spring(),
      d: 0, s: 0, w: 1, h: PRINT_H,
    }));
    this.g = createGl(canvas);
  }

  /** Throws if the context cannot be rebuilt. */
  restore() {
    for (const p of this.prints) { p.tex = null; p.texIn = 0; }
    this.g = createGl(this.canvas);
  }
  lost() {
    this.g = null;
    this.uploads.forEach(u => close(u.source));
    this.uploads = [];
  }

  dispose() {
    this.uploads.forEach(u => close(u.source));
    this.uploads = [];
    const g = this.g;
    this.g = null;
    if (!g) return;
    const { gl } = g;
    for (const p of this.prints) gl.deleteTexture(p.tex);
    gl.deleteTexture(g.paper);
    g.buffers.forEach(b => gl.deleteBuffer(b));
    gl.deleteVertexArray(g.vao);
    gl.deleteVertexArray(g.blank);
    gl.deleteProgram(g.print);
    gl.deleteProgram(g.dots);
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // hand the GPU memory back now, not at the next GC
  }

  get maxTextureSize(): number {
    return this.g ? (this.g.gl.getParameter(this.g.gl.MAX_TEXTURE_SIZE) as number) : 1024;
  }

  resize(w: number, h: number, dpr: number) {
    this.W = w;
    this.H = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.place();
  }

  addPhoto(photo: LoadedPhoto) {
    this.setNatural(photo.index, photo.width, photo.height);
    this.uploads.push(photo);
  }
  setNatural(i: number, w: number, h: number) {
    if (w > 0 && h > 0) this.prints[i].natural = w / h;
  }

  /** Hold print i up to the viewer (-1 puts everything back on the ring). */
  hold(i: number) {
    this.held = i;
    this.straight.to = i >= 0 ? 1 : 0;
    this.prints.forEach((p, k) => {
      p.lift.to = k === i ? 1 : 0;
      p.roll.to = i >= 0 && k !== i ? 1 : 0;
    });
  }
  isHeld(i: number) {
    return this.prints[i].lift.x > 0.992;
  }

  // ── simulation ──

  /** Advance by dt seconds. Returns true while anything is still moving. */
  step(dt: number): boolean {
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) this.tick(h);

    let busy = this.uploads.length > 0;
    const main = [unsettled(this.pos, 0.0004), unsettled(this.tilt, 0.01), unsettled(this.top), unsettled(this.straight)];
    if (main.includes(true)) busy = true;
    for (const p of this.prints) {
      const own = [unsettled(p.sway), unsettled(p.flare), unsettled(p.curl), unsettled(p.roll, 0.002), unsettled(p.lift)];
      if (own.includes(true)) busy = true;
      if (p.tex && p.texIn < 1) { p.texIn = Math.min(1, p.texIn + dt / 0.6); busy = true; }
      if (Math.abs(p.natural - p.aspect) > 0.001) { p.aspect += (p.natural - p.aspect) * (1 - Math.exp(-dt * 9)); busy = true; }
      else p.aspect = p.natural;
    }
    if (this.energy < 0.015) this.energy = 0;
    this.place();
    return busy || this.energy > 0;
  }

  private tick(dt: number) {
    this.time += dt;
    stepSpring(this.pos, this.stiffness, 0.92, dt);
    stepSpring(this.tilt, 46, 1, dt);
    stepSpring(this.top, 26, 1, dt);
    stepSpring(this.straight, 34, 1, dt);

    // the rail drags the pegs; the paper follows late, flares with speed and swings itself quiet
    const speed = this.pos.v * PITCH;
    const sway = Math.tanh(speed * 0.13) * 0.4;
    const flare = Math.tanh(speed * speed * 0.012) * 0.42;
    const curl = Math.tanh(speed * 0.16) * 0.1;
    this.energy = Math.max(this.energy * Math.exp(-dt / 1.1), Math.min(1, Math.abs(speed) * 0.6));
    for (let i = 0; i < this.count; i++) {
      const p = this.prints[i];
      const k = 1 + 0.16 * Math.sin(i * 2.4); // no two sheets swing alike
      p.sway.to = sway;
      p.flare.to = flare;
      p.curl.to = curl;
      stepSpring(p.sway, 58 * k, 0.3, dt);
      stepSpring(p.flare, 44 * k, 0.42, dt);
      stepSpring(p.curl, 50 * k, 0.5, dt);
      stepSpring(p.roll, 30 * k, 1, dt);
      stepSpring(p.lift, 30, 1, dt);
    }
  }

  // ── geometry on the CPU: sizes, camera and projected points for the DOM overlay ──

  private place() {
    this.aim();
    const { closed, radius } = this.layout;
    const flat = 1 - clamp(this.top.x, 0, 1);
    let left = 0;
    // sizes first: a landscape print grows as it reaches the front ...
    const grow: number[] = [];
    this.prints.forEach((p, i) => {
      p.d = offsetFrom(i, this.pos.x, this.count, closed);
      const a = clamp(p.aspect, 0.56, 1.9);
      const near = smooth(1 - Math.abs(p.d)) * flat;
      const rest = Math.min(PRINT_H * a, 1.1);
      const front = Math.max(rest, Math.min(PRINT_H * a, this.frontW));
      p.w = mix(rest, front, near);
      p.h = p.w / a;
      grow[i] = (p.w - rest) / 2;
      left += grow[i];
    });
    // ... and its neighbours step aside for it, less and less towards the far side
    for (const p of this.prints) {
      let push = 0;
      if (left > 0.001) this.prints.forEach((q, j) => { push += grow[j] * clamp(p.d - q.d, -1, 1); });
      const c = Math.cos(Math.min(Math.PI, Math.abs(p.d * PITCH) / radius) / 2);
      p.s = p.d * PITCH + push * c * c;
    }
  }

  private aim() {
    const aspect = this.W / this.H;
    const phone = smooth((1.15 - aspect) / 0.6); // 0 = landscape stage, 1 = phone portrait
    const visH = 2 * TAN;
    const front = Math.max(PRINT_H / (mix(0.57, 0.6, phone) * visH), 1 / (0.64 * visH * aspect));
    const visW = front * visH * aspect;
    this.frontW = Math.min(1.72, visW * 0.84);
    this.frontDist = front;

    const { radius, closed } = this.layout;
    const span = radius + 0.75;
    const above = Math.max(span / (TAN * mix(0.92, 1.06, phone) * aspect), (radius * 0.86 + 0.7) / (TAN * 0.86));
    const t = this.top.x;
    const s = clamp(this.straight.x, 0, 1);

    const pitch = (mix(mix(16, 16.5, phone), 54, t) + this.tilt.x) * (1 - 0.75 * s) * DEG;
    this.sin = Math.sin(pitch);
    this.cos = Math.cos(pitch);
    this.dist = mix(front, Math.max(above, front), t);
    this.lookY = mix(-PRINT_H / 2, -PRINT_H * 0.4, t);
    this.lookZ = mix(0, closed ? -radius : -radius * 0.6, t);
    this.shift = mix(mix(-0.05, -0.02, phone), 0, t);
    this.curv = (1 - s) / radius;
  }

  /** Curved rail point (x, z) at arc length s. Mirrors rail() in the shader. */
  private rail(s: number, k: number) {
    if (Math.abs(k) < 1e-4) return { x: s, z: 0 };
    return { x: Math.sin(s * k) / k, z: (Math.cos(s * k) - 1) / k };
  }
  private project(x: number, y: number, z: number): Pt {
    const py = y - this.lookY;
    const pz = z - this.lookZ;
    const vy = py * this.cos - pz * this.sin;
    const depth = this.dist - (py * this.sin + pz * this.cos);
    const f = 1 / TAN;
    const nx = (f * x) / (this.W / this.H) / depth;
    const ny = (f * vy) / depth + this.shift;
    return { x: (nx * 0.5 + 0.5) * this.W, y: (0.5 - ny * 0.5) * this.H, depth };
  }
  /** Screen position of a spot on print i; u and v run 0..1 across and down the sheet. */
  point(i: number, u: number, v: number): Pt {
    const p = this.prints[i];
    const phi = p.s * this.curv;
    const peg = this.rail(p.s, this.curv);
    const along = p.sway.x * (p.h / PRINT_H) * v ** 1.5;
    const rise = ((along * along + (p.flare.x * v) ** 2) * 0.5) / p.h;
    const x = (u - 0.5) * p.w + along;
    const c = this.rail(x, this.curv * 0.8);
    const out = c.z + p.flare.x * v * v;
    return this.project(
      peg.x + c.x * Math.cos(phi) + out * Math.sin(phi),
      -0.045 - v * p.h + rise,
      peg.z - c.x * Math.sin(phi) + out * Math.cos(phi),
    );
  }
  marker(): Pt {
    return this.project(0, 0.05, 0);
  }
  /** 1 facing the viewer, 0 edge-on, negative on the far side. */
  facing(i: number) {
    return Math.cos(this.prints[i].s * this.curv);
  }
  /** Size of things at print i relative to the front of the ring in front view. */
  scaleAt(depth: number) {
    return this.frontDist / depth;
  }
  /** Screen pixels the ring's front travels per print; makes a drag stick to the pointer. */
  get pxPerPrint() {
    return (PITCH / (2 * TAN * this.dist)) * this.H;
  }

  pick(x: number, y: number): number {
    let best = -1;
    let depth = Infinity;
    for (let i = 0; i < this.count; i++) {
      const mid = this.point(i, 0.5, 0.5);
      if (mid.depth >= depth) continue;
      if (inQuad(x, y, [this.point(i, 0, 0), this.point(i, 1, 0), this.point(i, 1, 1), this.point(i, 0, 1)])) {
        best = i;
        depth = mid.depth;
      }
    }
    return best;
  }

  /** Where a held print sits: uncropped, centred between the stage's controls. */
  heldBox(i: number): Rect {
    const small = this.W < 720;
    const padX = small ? 18 : 96;
    const padTop = small ? 76 : 44;
    const padBottom = small ? 92 : 44;
    const availW = Math.max(80, this.W - padX * 2);
    const availH = Math.max(80, this.H - padTop - padBottom);
    const a = this.prints[i].aspect;
    const width = Math.min(availW, availH * a);
    const height = width / a;
    return { left: (this.W - width) / 2, top: padTop + (availH - height) / 2, width, height };
  }

  // ── drawing ──

  draw() {
    const g = this.g;
    if (!g) return;
    const { gl } = g;
    if (gl.isContextLost()) return;
    this.upload(g); // at most one texture a frame, so arrivals never cost more than one

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const aspect = this.W / this.H;
    const f = 1 / TAN;
    const camera = (u: Uniforms) => {
      gl.uniform1f(u.uCurv, this.curv);
      gl.uniform4f(u.uCam, this.sin, this.cos, this.dist, this.shift);
      gl.uniform2f(u.uTarget, this.lookY, this.lookZ);
      gl.uniform2f(u.uProj, f / aspect, f);
    };
    const { radius, closed } = this.layout;
    const s = clamp(this.straight.x, 0, 1);
    const topView = clamp(this.top.x, 0, 1);

    gl.useProgram(g.print);
    gl.bindVertexArray(g.vao);
    camera(g.pu);
    const pu = g.pu;
    const heldZ = this.frontDist * 0.6;
    const unit = (2 * heldZ * TAN) / this.H; // scene units per css pixel at the held distance
    this.prints.forEach((p, i) => {
      const lift = p.lift.x;
      const alpha = 1 - smooth((p.roll.x - 0.55) / 0.42) * (1 - clamp(lift, 0, 1));
      if (alpha < 0.01) return;
      const r = this.heldBox(i);
      const cx = r.left + r.width / 2 - this.W / 2;
      const cy = this.H / 2 - (r.top + r.height / 2);
      const breath = this.energy * Math.sin(this.time * 1.3 + i * 1.7) * 0.012;
      const depth = clamp((this.point(i, 0.5, 0.5).depth - this.dist) / (2 * radius), -1, 1);
      // the far side falls back into the dark; from above everything stays readable
      const dim = mix(mix(1, 0.62, smooth(depth * 1.15)), mix(1, 0.8, smooth(depth + 0.5)), topView);
      const reach = p.h / PRINT_H; // a short sheet swings less far
      const shown = clamp(p.aspect, 0.56, 1.9);
      const sheet = mix(shown, p.aspect, clamp(lift, 0, 1)); // held up, the photo is shown uncropped

      gl.uniform1f(pu.uS, p.s);
      gl.uniform2f(pu.uSize, p.w, p.h);
      gl.uniform4f(pu.uPaper, (p.sway.x + breath) * reach, p.flare.x + breath, p.curl.x, clamp(p.roll.x, 0, 0.985));
      gl.uniform1f(pu.uLift, lift);
      gl.uniform4f(pu.uHeld, cx * unit, cy * unit - this.shift * heldZ * TAN, -heldZ, r.height * unit);
      gl.uniform1f(pu.uHeldW, r.width * unit);
      gl.uniform2f(pu.uCrop, Math.min(1, sheet / p.natural), Math.min(1, p.natural / sheet));
      gl.uniform2f(pu.uSheet, p.w, p.h);
      gl.uniform1f(pu.uBorder, 0.017 * (1 - clamp(lift, 0, 1)));
      gl.uniform1f(pu.uDim, mix(dim, 1, clamp(lift, 0, 1)));
      gl.uniform1f(pu.uFlat, Math.max(clamp(lift, 0, 1) ** 2, topView * 0.75));
      gl.uniform1f(pu.uAlpha, alpha);
      gl.uniform1f(pu.uShow, 1 - smooth(p.roll.x * 4));
      gl.uniform1f(pu.uTexIn, smooth(p.texIn));
      gl.bindTexture(gl.TEXTURE_2D, p.tex ?? g.paper);
      gl.drawElements(gl.TRIANGLES, COLS * ROWS * 6, gl.UNSIGNED_SHORT, 0);
    });

    // the rail: dots riding with the prints
    gl.useProgram(g.dots);
    gl.bindVertexArray(g.blank);
    camera(g.du);
    const du = g.du;
    const spacing = PITCH / DOTS_PER_PRINT;
    const margin = closed ? 0 : 3 * DOTS_PER_PRINT;
    const dots = closed ? this.count * DOTS_PER_PRINT : (this.count - 1) * DOTS_PER_PRINT + margin * 2 + 1;
    gl.uniform4f(du.uDots, spacing, this.pos.x * PITCH, closed ? this.count * PITCH : 0, -margin);
    gl.uniform3f(du.uDotLook, 0.0118 * (this.canvas.height / (2 * TAN)), this.dist - (topView > 0.01 ? radius : 0), 2 * radius);
    gl.uniform2f(du.uEnds, -margin * spacing, (dots - margin) * spacing);
    gl.uniform1f(du.uFade, mix(1, 0.4, s));
    gl.drawArrays(gl.POINTS, 0, dots);
    gl.bindVertexArray(null);
  }

  private upload(g: Gl) {
    const photo = this.uploads.shift();
    if (!photo) return;
    const { gl, aniso } = g;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, photo.source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    close(photo.source);
    const p = this.prints[photo.index];
    if (p.tex) gl.deleteTexture(p.tex);
    p.tex = tex;
  }
}

function createGl(canvas: HTMLCanvasElement): Gl {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  if (!gl || gl.isContextLost()) throw new Error('WebGL2 is not available');
  const print = link(gl, PRINT_VERT, PRINT_FRAG);
  const dots = link(gl, DOT_VERT, DOT_FRAG);

  const uv: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) uv.push(c / COLS, r / ROWS);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const a = r * (COLS + 1) + c;
      const b = a + COLS + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  const paper = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, paper);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([233, 228, 216, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  return {
    gl, print, dots, paper, vao, blank: gl.createVertexArray(), buffers: [vb, ib],
    pu: uniforms(gl, print), du: uniforms(gl, dots),
    aniso: gl.getExtension('EXT_texture_filter_anisotropic'),
  };
}

function link(gl: WebGL2RenderingContext, vert: string, frag: string): WebGLProgram {
  const program = gl.createProgram();
  const shaders = ([[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const).map(([type, src]) => {
    const sh = gl.createShader(type);
    if (!sh) throw new Error('WebGL2 context lost');
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(program, sh);
    return sh;
  });
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`ring shader: ${gl.getProgramInfoLog(program)} ${shaders.map(s => gl.getShaderInfoLog(s)).join(' ')}`);
  }
  shaders.forEach(s => gl.deleteShader(s));
  return program;
}

function uniforms(gl: WebGL2RenderingContext, program: WebGLProgram): Uniforms {
  const out: Uniforms = {};
  const n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) out[info.name] = gl.getUniformLocation(program, info.name);
  }
  return out;
}
