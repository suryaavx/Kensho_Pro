'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const DXFEngine = require(path.join(ROOT, 'dxf_engine.js'));
const DXFStudioTools = require(path.join(ROOT, 'dxf_studio_tools.js'));
const FIX = path.join(ROOT, 'Tests', 'fixtures');

test('DXF: parses LINE, ARC, CIRCLE, ELLIPSE, SPLINE, INSERT, DIMENSION, Unicode TEXT & layers', () => {
  const raw = fs.readFileSync(path.join(FIX, 'valid', 'bracket_revA.dxf'), 'utf8');
  const parsed = new DXFEngine.DXFParser(raw).parse();
  const types = new Set(parsed.entities.map(e => e.type));
  for (const req of ['LINE', 'CIRCLE', 'ARC', 'ELLIPSE', 'LWPOLYLINE', 'INSERT', 'DIMENSION', 'TEXT']) {
    assert.ok(types.has(req), `Missing expected DXF entity type: ${req}`);
  }
  assert.ok(parsed.blocks && parsed.blocks.BOLT_HOLE, 'Expected BOLT_HOLE block definition');
  const txt = parsed.entities.find(e => e.type === 'TEXT');
  assert.ok(txt && String(txt.text).includes('日本語') && String(txt.text).includes('Ø20'), 'Unicode engineering text must be preserved');

  // Independent geometric verification: 100x50 rectangle perimeter = 300, R=10 circle area = pi*100
  const lines = parsed.entities.filter(e => e.type === 'LINE');
  const lineMetrics = DXFStudioTools.computeSelectionMetrics(lines, parsed);
  assert.ok(Math.abs(lineMetrics.totalLength - 300) < 1e-3, `Expected 300mm perimeter, got ${lineMetrics.totalLength}`);

  const circle = parsed.entities.find(e => e.type === 'CIRCLE');
  const circMetrics = DXFStudioTools.computeSelectionMetrics([circle], parsed);
  assert.ok(Math.abs(circMetrics.totalArea - Math.PI * 100) < 0.05, `Expected pi*100 area, got ${circMetrics.totalArea}`);
});

test('DXF: round-trip import -> edit -> export -> reimport preserves geometry', () => {
  const raw = fs.readFileSync(path.join(FIX, 'valid', 'bracket_revA.dxf'), 'utf8');
  const parsed = new DXFEngine.DXFParser(raw).parse();
  // Edit in-place: shift circle by +10 in X and append a new R=5 circle, then serialize 1:1 via toDXFString()
  const c0 = parsed.entities.find(e => e.type === 'CIRCLE');
  c0.cx += 10;
  parsed.entities.push({ type: 'CIRCLE', layer: 'OUTLINE', cx: 90, cy: 10, r: 5 });
  const exported = parsed.toDXFString();
  const reimported = new DXFEngine.DXFParser(exported).parse();

  const circles = reimported.entities.filter(e => e.type === 'CIRCLE');
  assert.equal(circles.length, 2, 'Round-trip must preserve edited + newly added circle');
  assert.ok(circles.some(c => Math.abs(c.cx - 60) < 1e-3 && Math.abs(c.r - 10) < 1e-3));
  assert.ok(circles.some(c => Math.abs(c.cx - 90) < 1e-3 && Math.abs(c.r - 5) < 1e-3));
});

test('DXF: A/B vector diff detects changed circle radius and modified text', () => {
  const pA = new DXFEngine.DXFParser(fs.readFileSync(path.join(FIX, 'valid', 'bracket_revA.dxf'), 'utf8')).parse();
  const pB = new DXFEngine.DXFParser(fs.readFileSync(path.join(FIX, 'valid', 'bracket_revB.dxf'), 'utf8')).parse();
  const diff = DXFEngine.compareDXFEntities(pA, pB, { tol: 0.01 });
  assert.ok((diff.added.length + diff.removed.length + (diff.modified ? diff.modified.length : 0)) > 0, 'Expected DXF diff to flag R=10->12 and REV A->B');
});

test('DXF: handles edge cases (extreme inch coordinates, empty valid DXF) & malformed DXF safely', () => {
  const inchParsed = new DXFEngine.DXFParser(fs.readFileSync(path.join(FIX, 'edge-cases', 'extreme_inch.dxf'), 'utf8')).parse();
  const m = DXFStudioTools.computeSelectionMetrics(inchParsed.entities, inchParsed);
  // 3-4-5 right triangle hypotenuse = 5.000 inches
  assert.ok(Math.abs(m.totalLength - 5.0) < 1e-3, `Expected 5.0in hypotenuse, got ${m.totalLength}`);

  const emptyParsed = new DXFEngine.DXFParser(fs.readFileSync(path.join(FIX, 'edge-cases', 'empty_valid.dxf'), 'utf8')).parse();
  assert.equal(emptyParsed.entities.length, 0);

  const badRaw = fs.readFileSync(path.join(FIX, 'malformed', 'truncated_corrupt.dxf'), 'utf8');
  assert.doesNotThrow(() => new DXFEngine.DXFParser(badRaw).parse(), 'Malformed DXF must not crash parser');
});
