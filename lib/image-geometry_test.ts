// @ts-nocheck -- runs under Deno: deno test lib/image-geometry_test.ts
import assert from 'node:assert/strict';
import {
  fitAspect, clampRect, moveRect, resizeRect, applyAspect, toImageRect, scaleToMax, rotatedSize,
  filterValue, watermarkRect, watermarkFontSize, clampOpacity, aspectRatio, isWatermarkPosition,
} from './image-geometry.ts';

const near = (a: number, b: number, eps = 0.5) => assert.ok(Math.abs(a - b) <= eps, `${a} is not near ${b}`);

Deno.test('rotation by odd quarter turns swaps the sides', () => {
  assert.deepEqual(rotatedSize({ w: 800, h: 600 }, 1), { w: 600, h: 800 });
  assert.deepEqual(rotatedSize({ w: 800, h: 600 }, -1), { w: 600, h: 800 });
  assert.deepEqual(rotatedSize({ w: 800, h: 600 }, 2), { w: 800, h: 600 });
  assert.deepEqual(rotatedSize({ w: 800, h: 600 }, 7), { w: 600, h: 800 });
});

Deno.test('fitAspect gives the largest centred box', () => {
  assert.deepEqual(fitAspect({ w: 1000, h: 500 }, 1), { x: 250, y: 0, w: 500, h: 500 });
  const r = fitAspect({ w: 1000, h: 1000 }, 16 / 9);
  near(r.w, 1000); near(r.h, 562.5); near(r.y, 218.75);
  assert.deepEqual(fitAspect({ w: 300, h: 200 }, null), { x: 0, y: 0, w: 300, h: 200 });
  const p = fitAspect({ w: 1000, h: 1000 }, aspectRatio('9:16'));
  near(p.h, 1000); near(p.w, 562.5);
});

Deno.test('clampRect keeps the box inside and not too small', () => {
  assert.deepEqual(clampRect({ x: -20, y: 950, w: 100, h: 100 }, { w: 1000, h: 1000 }), { x: 0, y: 900, w: 100, h: 100 });
  assert.deepEqual(clampRect({ x: 0, y: 0, w: 5000, h: 5000 }, { w: 400, h: 300 }), { x: 0, y: 0, w: 400, h: 300 });
  const small = clampRect({ x: 10, y: 10, w: 1, h: 1 }, { w: 400, h: 300 });
  assert.equal(small.w, 16); assert.equal(small.h, 16);
});

Deno.test('moveRect stops at the edges', () => {
  assert.deepEqual(moveRect({ x: 10, y: 10, w: 100, h: 50 }, 5000, -5000, { w: 400, h: 300 }), { x: 300, y: 0, w: 100, h: 50 });
});

Deno.test('resizeRect free: the opposite corner stays put', () => {
  const b = { w: 400, h: 300 };
  const r = resizeRect({ x: 100, y: 100, w: 100, h: 100 }, 'se', 50, 20, b, null);
  assert.deepEqual(r, { x: 100, y: 100, w: 150, h: 120 });
  const n = resizeRect({ x: 100, y: 100, w: 100, h: 100 }, 'nw', -30, -40, b, null);
  assert.deepEqual(n, { x: 70, y: 60, w: 130, h: 140 });
});

Deno.test('resizeRect cannot leave the image or become tiny', () => {
  const b = { w: 400, h: 300 };
  const big = resizeRect({ x: 100, y: 100, w: 100, h: 100 }, 'se', 9999, 9999, b, null);
  assert.equal(big.x + big.w, 400); assert.equal(big.y + big.h, 300);
  const tiny = resizeRect({ x: 100, y: 100, w: 100, h: 100 }, 'se', -9999, -9999, b, null);
  assert.equal(tiny.w, 16); assert.equal(tiny.h, 16);
});

Deno.test('resizeRect keeps the ratio', () => {
  const b = { w: 1000, h: 1000 };
  const r = resizeRect({ x: 100, y: 100, w: 160, h: 90 }, 'se', 80, 3, b, 16 / 9);
  near(r.w / r.h, 16 / 9, 0.01);
  assert.equal(r.x, 100); assert.equal(r.y, 100);
  const edge = resizeRect({ x: 800, y: 100, w: 100, h: 100 }, 'se', 500, 500, b, 1);
  near(edge.w, edge.h, 0.01);
  assert.ok(edge.x + edge.w <= 1000.001);
});

Deno.test('applyAspect keeps the centre and fits the image', () => {
  const b = { w: 1000, h: 800 };
  const r = applyAspect({ x: 100, y: 100, w: 400, h: 200 }, b, 1);
  near(r.w, r.h, 0.01);
  near(r.x + r.w / 2, 300, 1); near(r.y + r.h / 2, 200, 1);
  const f = applyAspect({ x: 0, y: 0, w: 1000, h: 800 }, b, 9 / 16);
  near(f.w / f.h, 9 / 16, 0.01);
  assert.ok(f.h <= 800.001 && f.w <= 1000);
});

Deno.test('toImageRect converts screen pixels to image pixels', () => {
  assert.deepEqual(toImageRect({ x: 50, y: 25, w: 100, h: 50 }, 0.5, { w: 1000, h: 500 }), { x: 100, y: 50, w: 200, h: 100 });
  const edge = toImageRect({ x: 480, y: 0, w: 100, h: 100 }, 0.5, { w: 1000, h: 500 });
  assert.ok(edge.x + edge.w <= 1000);
  assert.deepEqual(toImageRect({ x: 0, y: 0, w: 10, h: 10 }, 0, { w: 40, h: 30 }), { x: 0, y: 0, w: 40, h: 30 });
});

Deno.test('scaleToMax only shrinks', () => {
  assert.deepEqual(scaleToMax({ w: 4000, h: 2000 }, 2000), { w: 2000, h: 1000 });
  assert.deepEqual(scaleToMax({ w: 800, h: 600 }, 2000), { w: 800, h: 600 });
});

Deno.test('filterValue is neutral at 0 and clamped', () => {
  assert.equal(filterValue(0, 0), 'brightness(1.00) contrast(1.00)');
  assert.equal(filterValue(500, -500), 'brightness(2.00) contrast(0.00)');
});

Deno.test('watermarkRect: nine spots, inside the image', () => {
  const base = { w: 1000, h: 500 };
  const mark = { w: 200, h: 100 };
  const tl = watermarkRect(base, mark, 'top-left', 20);
  assert.deepEqual(tl, { x: 10, y: 10, w: 200, h: 100 });
  const br = watermarkRect(base, mark, 'bottom-right', 20);
  assert.deepEqual(br, { x: 790, y: 390, w: 200, h: 100 });
  const c = watermarkRect(base, mark, 'center', 20);
  assert.deepEqual(c, { x: 400, y: 200, w: 200, h: 100 });
  const tc = watermarkRect(base, mark, 'top-center', 20);
  assert.equal(tc.x, 400); assert.equal(tc.y, 10);
  const ml = watermarkRect(base, mark, 'middle-left', 20);
  assert.equal(ml.x, 10); assert.equal(ml.y, 200);
  for (const p of ['top-right', 'bottom-left', 'bottom-center', 'middle-right']) {
    const r = watermarkRect(base, mark, p, 30);
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1000 && r.y + r.h <= 500, p);
  }
});

Deno.test('watermarkRect: a tall mark is reduced to fit, size is bounded', () => {
  const r = watermarkRect({ w: 1000, h: 300 }, { w: 100, h: 400 }, 'center', 50);
  assert.ok(r.h <= 300 && r.y >= 0);
  near(r.w / r.h, 100 / 400, 0.02);
  const huge = watermarkRect({ w: 1000, h: 1000 }, { w: 100, h: 100 }, 'top-left', 999);
  assert.ok(huge.w <= 1000);
});

Deno.test('text watermark size, opacity and position names', () => {
  assert.ok(watermarkFontSize({ w: 1000, h: 1000 }, 10, 20) > watermarkFontSize({ w: 1000, h: 1000 }, 20, 20));
  assert.ok(watermarkFontSize({ w: 10, h: 10 }, 50, 1) >= 8);
  assert.equal(clampOpacity(50), 0.5);
  assert.equal(clampOpacity(0), 0.05);
  assert.equal(clampOpacity(500), 1);
  assert.equal(isWatermarkPosition('center'), true);
  assert.equal(isWatermarkPosition('left'), false);
});
