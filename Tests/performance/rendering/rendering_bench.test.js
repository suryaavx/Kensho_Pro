'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const WorkerEngine = require(path.join(ROOT, 'worker_engine.js'));
const CADKernel = require(path.join(ROOT, 'cad_kernel.js'));

test('Performance Rendering: VirtualTileManager computes visible tiles & evicts off-screen tiles rapidly', () => {
  const vtm = new WorkerEngine.VirtualTileManager(512, 64);
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) {
    const tiles = vtm.getVisibleTiles(-i * 10, -i * 5, 1920, 1080, 4096, 4096, 1.5);
    assert.ok(Array.isArray(tiles) && tiles.length > 0);
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 1000, `200 viewport pan/zoom tile calculations too slow: ${elapsed.toFixed(1)}ms`);
});

test('Performance Rendering: 3D Parametric mesh generation & 4-View DXF projection complete swiftly', () => {
  const t0 = performance.now();
  const doc = CADKernel.createSampleParametricPart();
  const dxf = CADKernel.exportMultiViewDrawingDXF(doc);
  const elapsed = performance.now() - t0;
  assert.ok(dxf.length > 500);
  assert.ok(elapsed < 2000, `3D part + 4-view DXF projection too slow: ${elapsed.toFixed(1)}ms`);
});
