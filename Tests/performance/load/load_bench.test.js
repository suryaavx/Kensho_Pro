'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const DXFEngine = require(path.join(ROOT, 'dxf_engine.js'));
const XC = require(path.join(ROOT, 'excel_compare.js'));

function makeSyntheticDXF(entityCount) {
  const lines = ['0', 'SECTION', '2', 'ENTITIES'];
  for (let i = 0; i < entityCount; i++) {
    lines.push('0', 'LINE', '8', '0', '10', String(i), '20', '0', '11', String(i), '21', '100');
  }
  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

test('Performance Load: Small (500) & Medium (5000) DXF files parse within sane bounds', () => {
  const t0 = performance.now();
  const small = new DXFEngine.DXFParser(makeSyntheticDXF(500)).parse();
  const smallMs = performance.now() - t0;
  assert.equal(small.entities.length, 500);
  assert.ok(smallMs < 2000, `Small DXF parse too slow: ${smallMs.toFixed(1)}ms`);

  const t1 = performance.now();
  const med = new DXFEngine.DXFParser(makeSyntheticDXF(5000)).parse();
  const medMs = performance.now() - t1;
  assert.equal(med.entities.length, 5000);
  assert.ok(medMs < 5000, `Medium DXF parse too slow: ${medMs.toFixed(1)}ms`);
});

test('Performance Load: Large 5000-row Excel sheet compares & exports cleanly', () => {
  const rowsA = [['Part', 'Qty', 'Price']];
  const rowsB = [['Part', 'Qty', 'Price']];
  for (let i = 1; i <= 5000; i++) {
    rowsA.push([`P-${i}`, String(i % 20), (i * 0.1).toFixed(2)]);
    rowsB.push([`P-${i}`, String(i % 50 === 0 ? (i % 20) + 1 : i % 20), (i * 0.1).toFixed(2)]);
  }
  const t0 = performance.now();
  const diff = XC.compareSheets({ rows: rowsA, numRows: rowsA.length, numCols: 3 }, { rows: rowsB, numRows: rowsB.length, numCols: 3 }, { keyColumn: '0' });
  const elapsed = performance.now() - t0;
  assert.equal(diff.stats.modifiedRows, 100);
  assert.ok(elapsed < 5000, `5000-row Excel compare too slow: ${elapsed.toFixed(1)}ms`);
});
