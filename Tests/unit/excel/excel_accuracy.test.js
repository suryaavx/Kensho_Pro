'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const XC = require(path.join(ROOT, 'excel_compare.js'));
const FIX = path.join(ROOT, 'Tests', 'fixtures');

test('Excel: parses shared strings, inline strings, cached formulas, cell styles & 1900 dates', async () => {
  const wbA = await XC.parseWorkbook(fs.readFileSync(path.join(FIX, 'valid', 'bom_revA.xlsx')), 'bom_revA.xlsx');
  const sh = wbA.sheets[0];
  assert.equal(sh.name, 'BOM');
  assert.equal(sh.rows[0][0], 'RefDes');
  assert.equal(sh.rows[1][1], 'RES-10K-0603');
  assert.equal(sh.rows[2][3], '0.50', 'Formula cell cached value must be read');
  assert.equal(sh.rows[1][4], '2026-01-01', '1900-epoch date serial 46023 must decode to 2026-01-01');
  assert.equal(sh.styles[0][0].bg, '#1E3A8A', 'Header background fill color must be preserved');
  assert.equal(sh.styles[0][0].fg, '#FFFFFF', 'Header font color must be preserved');
  assert.equal(sh.styles[0][0].bold, true, 'Header bold style must be preserved');
});

test('Excel: Rev A vs Rev B diff & 3-sheet color-coded XLSX round-trip export', async () => {
  const wbA = await XC.parseWorkbook(fs.readFileSync(path.join(FIX, 'valid', 'bom_revA.xlsx')), 'bom_revA.xlsx');
  const wbB = await XC.parseWorkbook(fs.readFileSync(path.join(FIX, 'valid', 'bom_revB.xlsx')), 'bom_revB.xlsx');
  const diff = XC.compareSheets(wbA.sheets[0], wbB.sheets[0], { keyColumn: '0' });

  // R1 changed Qty (4->6), UnitCost (0.02->0.025), ReleaseDate (2026-01-01->2026-02-01); C1 changed ReleaseDate
  assert.equal(diff.stats.modifiedRows, 2);
  assert.equal(diff.stats.changedCells, 4);

  const exportedBytes = XC.exportDiffToXLSX(wbA.sheets[0], wbB.sheets[0], diff, 'BOM', 'bom_revA.xlsx', 'bom_revB.xlsx');
  const reimported = await XC.parseWorkbook(exportedBytes, 'CS_BOM_RevA_RevB.xlsx');
  assert.equal(reimported.sheets.length, 3, 'Exported workbook must contain 3 sheets (_RevA, _RevB, CS_...)');
  assert.equal(reimported.sheets[0].name, 'BOM_RevA');
  assert.equal(reimported.sheets[1].name, 'BOM_RevB');
  assert.equal(reimported.sheets[2].name, 'CS_BOM_RevA_RevB');
});

test('Excel: edge-case 1904 Mac date epoch, CSV parsing & malformed XLSX rejection', async () => {
  const wb1904 = await XC.parseWorkbook(fs.readFileSync(path.join(FIX, 'edge-cases', 'mac_1904_dates.xlsx')), 'mac_1904_dates.xlsx');
  assert.equal(wb1904.sheets[0].rows[1][4], '1908-01-02', '1904 epoch serial 1462 must decode to 1908-01-02');

  const wbCsv = await XC.parseWorkbook(fs.readFileSync(path.join(FIX, 'valid', 'bom_revA.csv')), 'bom_revA.csv');
  assert.equal(wbCsv.sheets[0].rows.length, 3);
  assert.equal(wbCsv.sheets[0].rows[1][1], 'RES-10K');

  const corrupt = fs.readFileSync(path.join(FIX, 'malformed', 'corrupt.xlsx'));
  await assert.rejects(() => XC.parseWorkbook(corrupt, 'corrupt.xlsx'), /Invalid \.xlsx archive/i);
});
