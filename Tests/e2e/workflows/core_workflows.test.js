'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const DXFEngine = require(path.join(ROOT, 'dxf_engine.js'));
const CAM = require(path.join(ROOT, 'cam_engine.js'));
const XC = require(path.join(ROOT, 'excel_compare.js'));
const { PDFDocument, StandardFonts } = require(path.join(ROOT, 'lib', 'pdf-lib.min.js'));
const FIX = path.join(ROOT, 'Tests', 'fixtures');

test('Workflow Cycle (DXF): Open -> Compare -> Edit -> Save -> Close -> Reopen -> Verify', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kensho-wf-dxf-'));
  try {
    const pA = new DXFEngine.DXFParser(fs.readFileSync(path.join(FIX, 'valid', 'bracket_revA.dxf'), 'utf8')).parse();
    const pB = new DXFEngine.DXFParser(fs.readFileSync(path.join(FIX, 'valid', 'bracket_revB.dxf'), 'utf8')).parse();
    const diff = DXFEngine.compareDXFEntities(pA, pB, { tol: 0.01 });
    assert.ok((diff.added.length + diff.removed.length + (diff.modified ? diff.modified.length : 0)) > 0);

    // Edit & Save
    const cEdit = pB.entities.find(e => e.type === 'CIRCLE');
    cEdit.cx = 60; cEdit.r = 12;
    const savedPath = path.join(tmpDir, 'edited_bracket.dxf');
    fs.writeFileSync(savedPath, pB.toDXFString(), 'utf8');

    // Reopen & Verify
    const reopened = new DXFEngine.DXFParser(fs.readFileSync(savedPath, 'utf8')).parse();
    const c = reopened.entities.find(e => e.type === 'CIRCLE');
    assert.ok(c && Math.abs(c.r - 12) < 1e-3 && Math.abs(c.cx - 60) < 1e-3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Workflow Cycle (PDF): Open -> Edit -> Save -> Close -> Reopen -> Verify', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kensho-wf-pdf-'));
  try {
    const doc = await PDFDocument.load(fs.readFileSync(path.join(FIX, 'valid', 'drawing_revA.pdf')));
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.getPage(0).drawText('APPROVED QA STAMP', { x: 60, y: 650, size: 12, font });
    const outPath = path.join(tmpDir, 'approved.pdf');
    fs.writeFileSync(outPath, await doc.save());

    const reopened = await PDFDocument.load(fs.readFileSync(outPath));
    assert.equal(reopened.getPageCount(), 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Workflow Cycle (Excel): Open -> Compare -> Save 3-Sheet XLSX -> Close -> Reopen -> Verify', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kensho-wf-xls-'));
  try {
    const wbA = await XC.parseWorkbook(fs.readFileSync(path.join(FIX, 'valid', 'bom_revA.xlsx')), 'bom_revA.xlsx');
    const wbB = await XC.parseWorkbook(fs.readFileSync(path.join(FIX, 'valid', 'bom_revB.xlsx')), 'bom_revB.xlsx');
    const diff = XC.compareSheets(wbA.sheets[0], wbB.sheets[0], { keyColumn: '0' });
    const devs = XC.buildDeviationList(diff, 'BOM');
    assert.equal(devs.length, 4);

    const outPath = path.join(tmpDir, 'CS_BOM_RevA_RevB.xlsx');
    fs.writeFileSync(outPath, XC.exportDiffToXLSX(wbA.sheets[0], wbB.sheets[0], diff, 'BOM', 'bom_revA.xlsx', 'bom_revB.xlsx'));

    const reopened = await XC.parseWorkbook(fs.readFileSync(outPath), 'CS_BOM_RevA_RevB.xlsx');
    assert.equal(reopened.sheets.length, 3);
    assert.ok(reopened.sheets[2].rows.some(r => r.some(c => String(c).includes('4 -> 6'))));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Workflow Cycle (PCB CAM): Import Gerber + Drill + IPC-D-356 -> Inspect DFM -> Verify', () => {
  const g = new CAM.GerberParser(fs.readFileSync(path.join(FIX, 'valid', 'top_copper.gbr'), 'utf8')).parse();
  const d = new CAM.ExcellonParser(fs.readFileSync(path.join(FIX, 'valid', 'board_drill.drl'), 'utf8')).parse();
  const ipc = new CAM.IPCD356Parser(fs.readFileSync(path.join(FIX, 'valid', 'board_netlist.ipc'), 'utf8')).parse();
  const dfm = new CAM.CAMCompare().runDFMChecks(g, d, 2);
  assert.ok(g.commands.length > 0 && d.hits.length >= 2 && ipc.records.length >= 2);
  assert.ok(Array.isArray(dfm));
});
