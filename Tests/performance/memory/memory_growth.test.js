'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const DXFEngine = require(path.join(ROOT, 'dxf_engine.js'));
const WorkerEngine = require(path.join(ROOT, 'worker_engine.js'));

test('Performance Memory: Repeated DXF compare cycles show no runaway heap growth', () => {
  const makeDxf = (shift) => {
    const out = ['0', 'SECTION', '2', 'ENTITIES'];
    for (let i = 0; i < 600; i++) {
      out.push('0', 'LINE', '8', '0', '10', String(i), '20', String(shift), '11', String(i + 1), '21', String(shift + 10));
    }
    out.push('0', 'ENDSEC', '0', 'EOF');
    return out.join('\n');
  };
  const dA = makeDxf(0);
  const dB = makeDxf(1);
  // Warmup
  for (let i = 0; i < 3; i++) {
    DXFEngine.compareDXFEntities(new DXFEngine.DXFParser(dA).parse(), new DXFEngine.DXFParser(dB).parse(), { tol: 0.01 });
  }
  const beforeMB = process.memoryUsage().heapUsed / (1024 * 1024);
  for (let i = 0; i < 15; i++) {
    DXFEngine.compareDXFEntities(new DXFEngine.DXFParser(dA).parse(), new DXFEngine.DXFParser(dB).parse(), { tol: 0.01 });
  }
  const afterMB = process.memoryUsage().heapUsed / (1024 * 1024);
  const deltaMB = afterMB - beforeMB;
  assert.ok(deltaMB < 120, `Unexpected heap growth after 15 repeated DXF comparisons: +${deltaMB.toFixed(1)} MB`);
});

test('Performance Memory: WorkerClient._syncDiff repeated runs stay bounded', () => {
  const wc = new WorkerEngine.WorkerClient();
  const W = 256, H = 256;
  const a = new Uint8ClampedArray(W * H * 4).fill(255);
  const b = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let i = 0; i < 100; i++) { b[i * 4] = 0; b[i * 4 + 1] = 0; b[i * 4 + 2] = 0; }
  const beforeMB = process.memoryUsage().heapUsed / (1024 * 1024);
  for (let r = 0; r < 10; r++) {
    const res = wc._syncDiff({ width: W, height: H, dataA: a, dataB: b, tol: 18, minpx: 2 });
    assert.ok(res && Array.isArray(res.regions));
  }
  wc.terminate();
  const deltaMB = (process.memoryUsage().heapUsed / (1024 * 1024)) - beforeMB;
  assert.ok(deltaMB < 80, `Unexpected heap growth in pixel diff loop: +${deltaMB.toFixed(1)} MB`);
});
