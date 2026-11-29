'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const XC = require(path.join(ROOT, 'excel_compare.js'));
const DXFEngine = require(path.join(ROOT, 'dxf_engine.js'));

test('Filesystem: handles long filenames, Unicode characters, spaces & safe round-trip save/read', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kensho-fs-'));
  try {
    const weirdName = 'Rev_B [Final] — 日本語_BOM (2026-11-26) #1240_' + 'A'.repeat(60) + '.xlsx';
    const fullPath = path.join(tmpDir, weirdName);
    const shA = { rows: [['Part', 'Qty'], ['U1', '2']], numRows: 2, numCols: 2 };
    const shB = { rows: [['Part', 'Qty'], ['U1', '4']], numRows: 2, numCols: 2 };
    const diff = XC.compareSheets(shA, shB);
    const bytes = XC.exportDiffToXLSX(shA, shB, diff, 'BOM', 'A.xlsx', 'B.xlsx');
    fs.writeFileSync(fullPath, bytes);
    assert.ok(fs.existsSync(fullPath));
    const readBack = fs.readFileSync(fullPath);
    const parsed = await XC.parseWorkbook(readBack, weirdName);
    assert.equal(parsed.sheets.length, 3);
    assert.equal(parsed.sheets[1].rows[3][2], '4');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Filesystem: missing or non-existent file reads fail cleanly without process crash', () => {
  const missing = path.join(os.tmpdir(), 'kensho_definitely_missing_99999.dxf');
  assert.throws(() => fs.readFileSync(missing, 'utf8'), /ENOENT/);
  // Also ensure DXFWriter produces valid non-empty UTF-8 output for disk persistence
  const w = new DXFEngine.DXFWriter({ units: 4 });
  w.addLine(0, 0, 10, 10, '0');
  assert.ok(w.toDXFString().includes('EOF'));
});

test('Filesystem: corrupt .kensho3d payload fails cleanly with descriptive error', () => {
  const CADKernel = require(path.join(ROOT, 'cad_kernel.js'));
  assert.throws(() => CADKernel.CADDocument.deserialize('{bad-json'), /Invalid \.kensho3d parametric file/i);
  assert.throws(() => CADKernel.CADDocument.deserialize(null), /Invalid \.kensho3d parametric file/i);
});
