import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCrop, bitmapBudget } from '../src/lib/frameGeometry.ts';

const near = (a: number, b: number, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${a} !~ ${b}`);

test('desktop 1536x864@2', () => {
  const g = computeCrop(1080, 1920, 1536, 864, 2);
  assert.equal(g.sw, 1080); near(g.sh, 608); assert.equal(g.W, 1080); near(g.H, 608);
});
test('mobile 390x844@3', () => {
  const g = computeCrop(1080, 1920, 390, 844, 3);
  near(g.sw, 887); assert.equal(g.sh, 1920); near(g.W, 887); near(g.H, 1920);
});
test('4K@1', () => {
  const g = computeCrop(1080, 1920, 3840, 2160, 1);
  assert.equal(g.W, 1080); near(g.H, 608);
});
test('exact fit', () => {
  const g = computeCrop(1080, 1920, 1080, 1920, 1);
  assert.deepEqual([g.sx, g.sy, g.sw, g.sh, g.W, g.H], [0, 0, 1080, 1920, 1080, 1920]);
});
test('pixel cap', () => {
  const g = computeCrop(4000, 4000, 2000, 2000, 2, 1_000_000);
  assert.ok(g.W * g.H <= 1_000_000 * 1.01);
});
test('bitmapBudget', () => {
  assert.equal(bitmapBudget(1080, 608, 192e6), 73);
  assert.equal(bitmapBudget(887, 1920, 96e6), 16);
});
test('never exceeds source crop', () => {
  for (let w = 320; w <= 3840; w += 160)
    for (let h = 480; h <= 2160; h += 120)
      for (const dpr of [1, 1.5, 2, 3]) {
        const g = computeCrop(1080, 1920, w, h, dpr);
        assert.ok(g.W <= g.sw + 1 && g.H <= g.sh + 1, `${w}x${h}@${dpr}: ${g.W}x${g.H} vs ${g.sw}x${g.sh}`);
      }
});
test('focal point', () => {
  assert.equal(computeCrop(1080, 1920, 1440, 960, 2, 2_400_000, 0.5, 0).sy, 0);
  assert.equal(computeCrop(1080, 1920, 1440, 960, 2).sy, 600);
});
test('phone frame set 720x1280: same crop as the 1080 set, lighter bitmaps', () => {
  const g = computeCrop(720, 1280, 390, 844, 3);
  near(g.sw, 591); assert.equal(g.sh, 1280); near(g.W, 591); near(g.H, 1280);
  assert.equal(bitmapBudget(g.W, g.H, 128e6), 42);
});
