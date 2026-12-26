// GLSL for the ring. Space: the front of the rail is the origin, x right, y up, z towards the viewer;
// the ring's centre is at z = -radius. Positions along the rail are arc lengths, so straightening the
// rail is just letting its curvature (1 / radius) go to zero.

const COMMON = `#version 300 es
precision highp float;
uniform float uCurv;      // rail curvature, 0 = straight
uniform vec4 uCam;        // sin(pitch), cos(pitch), distance, vertical screen shift
uniform vec2 uTarget;     // y, z the camera looks at
uniform vec2 uProj;       // focal length / aspect, focal length

float sinc(float x) { return abs(x) < 1e-3 ? 1.0 - x * x / 6.0 : sin(x) / x; }

// point on the rail (x, z) at arc length s from the front
vec2 rail(float s, float k) {
  float h = sinc(s * k * 0.5);
  return vec2(s * sinc(s * k), -0.5 * k * s * s * h * h);
}
vec3 toView(vec3 p) {
  p.yz -= uTarget;
  return vec3(p.x, p.y * uCam.y - p.z * uCam.x, p.y * uCam.x + p.z * uCam.y - uCam.z);
}
vec4 toClip(vec3 v) {
  const float n = 0.4, f = 120.0;
  return vec4(uProj.x * v.x, uProj.y * v.y - uCam.w * v.z, (v.z * (n + f) + 2.0 * n * f) / (n - f), -v.z);
}
`;

export const PRINT_VERT = `${COMMON}
layout(location = 0) in vec2 aUv;
uniform float uS;         // arc length of this print's peg from the front
uniform vec2 uSize;
uniform vec4 uPaper;      // sway along the rail, outward flare, leading-edge curl, roll-up 0..1
uniform float uLift;      // 0 = on the rail, 1 = held up to the viewer
uniform vec4 uHeld;       // held pose in view space: x, y, z of the centre, height
uniform float uHeldW;
out vec2 vUv;
out vec3 vN;
out vec3 vV;

vec3 pose(vec2 uv) {
  float w = uSize.x, h = uSize.y;
  float len = uv.y * h;

  // rolling up: paper below the line "flat" winds onto a tube that climbs to the rail
  float flatLen = h * (1.0 - uPaper.w);
  float y = len, out_ = 0.0;
  if (len > flatLen) {
    float r = 0.04 + 0.02 * uPaper.w;
    float a = (len - flatLen) / r;
    y = flatLen + r * sin(a);
    out_ = r * (1.0 - cos(a));
  }

  // hanging paper: nothing moves at the peg, the hem moves most
  float t = uv.y, t2 = t * t;
  float along = uPaper.x * t * sqrt(t);
  float outward = uPaper.y * t2 + uPaper.z * (uv.x * 2.0 - 1.0) * t2 + out_;
  float rise = (along * along + uPaper.y * uPaper.y * t2) * 0.5 / h; // paper does not stretch: swinging lifts the hem

  // the sheet follows most of the rail's curve across its own width
  float x = (uv.x - 0.5) * w + along;
  vec2 c = rail(x, uCurv * 0.8);
  vec2 peg = rail(uS, uCurv);
  float phi = uS * uCurv, sn = sin(phi), cs = cos(phi);
  vec2 o = vec2(c.x, c.y + outward);
  vec3 p = vec3(peg.x + o.x * cs + o.y * sn, -0.045 - y + rise, peg.y - o.x * sn + o.y * cs);
  vec3 v = toView(p);

  // held up: a flat sheet facing the viewer, bowing a little while it travels
  float bow = sin(3.14159 * clamp(uLift, 0.0, 1.0)) * 0.22;
  vec3 held = vec3(uHeld.x + (uv.x - 0.5) * uHeldW, uHeld.y + (0.5 - uv.y) * uHeld.w, uHeld.z + bow * (t2 - 0.4));
  return mix(v, held, uLift);
}

void main() {
  const float e = 0.012;
  vec3 p = pose(aUv);
  // one-sided differences towards the middle of the sheet stay on the paper at every edge
  vec2 s = vec2(aUv.x > 0.5 ? -1.0 : 1.0, aUv.y > 0.5 ? -1.0 : 1.0);
  vec3 du = (pose(aUv + vec2(e * s.x, 0.0)) - p) * s.x;
  vec3 dv = (pose(aUv + vec2(0.0, e * s.y)) - p) * s.y;
  vN = cross(dv, du); // v runs downwards, so this faces out of the photo side
  vV = p;
  vUv = aUv;
  gl_Position = toClip(p);
}`;

export const PRINT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uTexIn;     // placeholder -> photo
uniform vec2 uCrop;       // cover crop
uniform vec2 uSheet;      // sheet size, for the border
uniform float uBorder;
uniform float uDim;
uniform float uFlat;      // 1 = no shading (held up)
uniform float uShow;      // how much the photo shows through the back; a rolled tube is plain paper
uniform float uAlpha;     // rolled-up prints fade off the rail
in vec2 vUv;
in vec3 vN;
in vec3 vV;
out vec4 frag;
const vec3 IVORY = vec3(0.914, 0.894, 0.847);
const vec3 LIGHT = vec3(-0.36, 0.52, 0.775);
void main() {
  vec3 n = normalize(vN);
  float side = dot(n, -vV) >= 0.0 ? 1.0 : -1.0;
  vec3 photo = texture(uTex, (vUv - 0.5) * uCrop + 0.5).rgb;
  vec3 col = mix(IVORY * 0.3, photo, uTexIn);

  vec2 d = min(vUv, 1.0 - vUv) * uSheet;
  float edge = min(d.x, d.y);
  float aa = fwidth(edge);
  float rim = uBorder > 0.0 ? 1.0 - smoothstep(uBorder - aa, uBorder + aa, edge) : 0.0;
  col = mix(col, IVORY * mix(0.34, 0.86, uTexIn), rim);

  // the back is warm paper with the photo only just showing through
  if (side < 0.0) col = mix(IVORY * 0.3, col, 0.62 * uShow);

  // soft key light from the upper left, normalised so a sheet facing the viewer keeps its true colour
  float lit = 1.0 + 0.95 * (dot(n * side, LIGHT) - LIGHT.z - 0.04);
  lit = clamp(lit, 0.3, 1.07);
  frag = vec4(col * mix(lit, 1.0, uFlat) * uDim, 1.0) * uAlpha;
}`;

export const DOT_VERT = `${COMMON}
uniform vec4 uDots;       // spacing, shift along the rail, circumference (0 = open arc), first dot
uniform vec3 uDotLook;    // size in px at distance 1, nearest distance, depth range
uniform vec2 uEnds;       // open arc: where the rail fades out
uniform float uFade;
out float vA;
void main() {
  float a = (uDots.w + float(gl_VertexID)) * uDots.x;
  float s = a - uDots.y;
  float end = 1.0;
  if (uDots.z > 0.0) s = mod(s + uDots.z * 0.5, uDots.z) - uDots.z * 0.5;
  else end = smoothstep(uEnds.x, uEnds.x + 1.3, a) * (1.0 - smoothstep(uEnds.y - 1.3, uEnds.y, a));
  vec2 p = rail(s, uCurv);
  vec3 v = toView(vec3(p.x, 0.0, p.y));
  gl_Position = toClip(v);
  float px = uDotLook.x / -v.z;
  gl_PointSize = max(px, 1.6) + 1.0;
  float depth = clamp((-v.z - uDotLook.y) / uDotLook.z, 0.0, 1.0);
  vA = mix(0.85, 0.2, sqrt(depth)) * min(px / 1.6, 1.0) * end * uFade;
}`;

export const DOT_FRAG = `#version 300 es
precision highp float;
in float vA;
out vec4 frag;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = vA * (1.0 - smoothstep(0.55, 1.0, r));
  frag = vec4(vec3(0.914, 0.894, 0.847) * a, a);
}`;
