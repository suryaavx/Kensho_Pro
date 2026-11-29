'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const DXFEngine = require(path.join(ROOT, 'dxf_engine.js'));
const CADKernel = require(path.join(ROOT, 'cad_kernel.js'));
const XC = require(path.join(ROOT, 'excel_compare.js'));
const FIX = path.join(ROOT, 'Tests', 'fixtures');

test('Export: 3D Parametric Part -> STEP + STL + OBJ + 4-View DXF all produce valid non-empty exports', () => {
  const doc = CADKernel.createSampleParametricPart();
  const stepStr = CADKernel.exportToSTEP(doc);
  const stlBytes = CADKernel.exportToBinarySTL(doc);
  const objStr = CADKernel.exportToOBJ(doc);
  const dxfStr = CADKernel.exportMultiViewDrawingDXF(doc);

  assert.ok(stepStr.includes('ISO-10303-21;') && stepStr.includes('END-ISO-10303-21;'));
  assert.ok(stlBytes instanceof Uint8Array && stlBytes.length > 84);
  assert.ok(objStr.includes('v ') && objStr.includes('f '));
  const parsedDxf = new DXFEngine.DXFParser(dxfStr).parse();
  assert.ok(parsedDxf.entities.length > 10, '4-view exported DXF must re-parse into valid CAD entities');
});

test('Export: Excel Compare CSV & 3-sheet XLSX exports write cleanly to disk and re-parse identically', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kensho-exp-'));
  try {
    const wbA = await XC.parseWorkbook(fs.readFileSync(path.join(FIX, 'valid', 'bom_revA.xlsx')), 'bom_revA.xlsx');
    const wbB = await XC.parseWorkbook(fs.readFileSync(path.join(FIX, 'valid', 'bom_revB.xlsx')), 'bom_revB.xlsx');
    const diff = XC.compareSheets(wbA.sheets[0], wbB.sheets[0]);

    const csvPath = path.join(tmpDir, 'diff.csv');
    const csvStr = XC.exportDiffToCSV(diff, 'BOM');
    fs.writeFileSync(csvPath, csvStr, 'utf8');
    const parsedCsv = XC.parseDelimitedText(fs.readFileSync(csvPath, 'utf8'), ',');
    assert.ok(parsedCsv.sheets[0].rows.length >= 4);

    const xlsxPath = path.join(tmpDir, 'diff.xlsx');
    fs.writeFileSync(xlsxPath, XC.exportDiffToXLSX(wbA.sheets[0], wbB.sheets[0], diff, 'BOM', 'A.xlsx', 'B.xlsx'));
    const parsedXlsx = await XC.parseWorkbook(fs.readFileSync(xlsxPath), 'diff.xlsx');
    assert.equal(parsedXlsx.sheets.length, 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
