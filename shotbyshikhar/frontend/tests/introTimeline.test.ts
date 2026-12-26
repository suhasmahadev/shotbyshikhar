import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cubicBezier, layoutIntro, revealAt, wordShift, expandAt, holePath, paperPaths,
} from '../src/components/intro/introTimeline.ts';

const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} !~ ${b}`);

test('cubicBezier(.4,0,.2,1)', () => {
  const f = cubicBezier(.4, 0, .2, 1);
  assert.equal(f(0), 0);
  assert.equal(f(1), 1);
  let prev = 0;
  for (let i = 1; i <= 100; i++) {
    const v = f(i / 100);
    assert.ok(v >= prev, `not monotonic at ${i}`);
    prev = v;
  }
  near(f(0.5), 0.7756, 0.005);
});

test('layoutIntro phone 390x844', () => {
  const L = layoutIntro(390, 844, 560);
  near(L.H, 189.19, 0.01);
  near(L.colW, 350, 0.01);
  near(L.fs, 62.5, 0.01);
});

test('layoutIntro desktop 1440x960', () => {
  const L = layoutIntro(1440, 960, 560);
  near(L.H, 441.6, 0.01);
  near(L.colW, 816.96, 0.01);
  assert.ok(1.8 * L.fs + L.H < 0.94 * 960);
});

test('revealAt keyframes', () => {
  const L = layoutIntro(390, 844, 560);
  let f = revealAt(0, L);
  assert.deepEqual([f.w, f.h, f.hairOp, f.paperOp], [0, 1.5, 1, 0]);
  f = revealAt(0.14, L);
  near(f.w, L.colW); near(f.h, 1.5);
  f = revealAt(0.30, L);
  near(f.h, 0.1 * L.H); near(f.hairOp, 0);
  f = revealAt(0.58, L);
  near(f.h, 0.55 * L.H); near(f.gapEm, 0.06);
  f = revealAt(0.78, L);
  near(f.paperOp, 1);
  f = revealAt(1, L);
  near(f.h, L.H); near(f.gapEm, 0.1);
});

test('wordShift is 0 at the end', () => {
  const L = layoutIntro(390, 844, 560);
  assert.equal(wordShift(L.H, 0.1, L), 0);
});

test('expandAt(1) covers the viewport', () => {
  const L = layoutIntro(390, 844, 560);
  const from = { x: 20, y: 300, w: 350, h: 189, r: 94 };
  const { rect, veilOp } = expandAt(1, from, L);
  near(rect.x, -2); near(rect.y, -2); near(rect.w, 394); near(rect.h, 848); near(rect.r, 0);
  near(veilOp, 0);
});

test('holePath', () => {
  const p = holePath(390, 844, { x: 20, y: 300, w: 350, h: 100, r: 9999 });
  assert.equal((p.match(/Z/g) ?? []).length, 2);
  assert.equal((p.match(/A/g) ?? []).length, 4);
  for (const m of p.matchAll(/A([\d.]+) ([\d.]+)/g)) assert.ok(Number(m[1]) <= 50);
});

test('paperPaths', () => {
  const p = paperPaths();
  assert.equal(p.length, 15);
  assert.equal(
    p[0].d,
    'M-60 380.00219138339264 C 250 186.34103002321956, 420 374.71066202722056, 640 107.36913597554394 S 980 -198.3474615674221, 1080 -239.99780861660736',
  );
});
