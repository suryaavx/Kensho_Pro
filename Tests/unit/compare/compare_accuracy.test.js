'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const WorkerEngine = require(path.join(ROOT, 'worker_engine.js'));
const CompareMem = require(path.join(ROOT, 'compare_memory_guard.js'));
const Measure = require(path.join(ROOT, 'measure_engine.js'));

test('Compare: pixel diff engine detects exact added/removed blocks & ignores identical pixels', () => {
  const W = 64, H = 64;
  const imgA = new Uint8ClampedArray(W * H * 4).fill(255);
  const imgB = new Uint8ClampedArray(W * H * 4).fill(255);
  // Draw a 10x10 black square in imgB at (20,20) that is absent in imgA
  for (let y = 20; y < 30; y++) {
    for (let x = 20; x < 30; x++) {
      const i = (y * W + x) * 4;
      imgB[i] = 0; imgB[i + 1] = 0; imgB[i + 2] = 0; imgB[i + 3] = 255;
    }
  }
  const wc = new WorkerEngine.WorkerClient();
  const res = wc._syncDiff({ width: W, height: H, dataA: imgA, dataB: imgB, tol: 18, minpx: 4 });
  wc.terminate();
  assert.ok(res && Array.isArray(res.regions) && res.regions.length === 1, `Expected 1 diff region, got ${res && res.regions && res.regions.length}`);
  const reg = res.regions[0];
  assert.ok(reg.x <= 20 && reg.y <= 20 && reg.x + reg.w >= 30 && reg.y + reg.h >= 30, 'Diff region bbox must enclose (20..30, 20..30)');
});

test('Compare: custom tint classifier & stepped sub-box 90-degree rotation transform', () => {
  assert.equal(CompareMem.classifyDiffPixelTint(240, 20, 20, 120, 120, 120, 18, '#ef4444', '#22c55e'), 1);
  assert.equal(CompareMem.classifyDiffPixelTint(120, 120, 120, 20, 220, 60, 18, '#ef4444', '#22c55e'), 2);
  const transformed = CompareMem.transformSubBoxes([{ x: 10, y: 20, w: 8, h: 8, kind: 'r' }], 1, 90, 100, 200, 200, 100, false, false);
  assert.equal(transformed.length, 1);
  assert.equal(transformed[0].x, 200 - (20 + 8));
  assert.equal(transformed[0].y, 10);
});

test('Compare: CalibrationManager & shoelace polygon area match independent math', () => {
  const cal = new Measure.CalibrationManager();
  cal.setCalibration(100, 25.0, 'mm');
  const dist = cal.toRealDistance(200);
  assert.ok(Math.abs(dist - 50.0) < 1e-6, `Expected 50.0mm, got ${dist}`);
  const area = Measure.calcPolygonArea([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 0, y: 6 }]);
  assert.ok(Math.abs(area - 60.0) < 1e-6, `Expected area 60, got ${area}`);
});
