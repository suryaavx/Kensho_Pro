#!/usr/bin/env node
/**
 * Deterministic Engineering Fixture Generator for Kensho Pro Quality System.
 * Builds repeatable valid, edge-case, and malformed fixtures for:
 *   - AutoCAD DXF (metric, inch, blocks, splines, ellipses, dimensions, Unicode)
 *   - PCB CAM (Gerber RS-274X, Excellon NC Drill, IPC-D-356 Netlist)
 *   - PDF (via pdf-lib with known text, pages, sizes, and metadata)
 *   - Excel (.xlsx & .csv with shared strings, styles, formulas, 1900/1904 dates)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { PDFDocument, StandardFonts, rgb } = require(path.join(__dirname, '..', 'lib', 'pdf-lib.min.js'));

const FIX_ROOT = path.join(__dirname, '..', 'Tests', 'fixtures');
const DIRS = {
  valid: path.join(FIX_ROOT, 'valid'),
  edge: path.join(FIX_ROOT, 'edge-cases'),
  malformed: path.join(FIX_ROOT, 'malformed')
};

for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildStoredZip(fileMap) {
  const enc = new TextEncoder();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(fileMap)) {
    const nb = enc.encode(name);
    const db = content instanceof Uint8Array ? content : enc.encode(String(content));
    const crc = crc32(db);
    const lh = new Uint8Array(30 + nb.length);
    const ldv = new DataView(lh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, db.length, true);
    ldv.setUint32(22, db.length, true);
    ldv.setUint16(26, nb.length, true);
    lh.set(nb, 30);
    locals.push(lh, db);

    const ch = new Uint8Array(46 + nb.length);
    const cdv = new DataView(ch.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, db.length, true);
    cdv.setUint32(24, db.length, true);
    cdv.setUint16(28, nb.length, true);
    cdv.setUint32(42, offset, true);
    ch.set(nb, 46);
    centrals.push(ch);
    offset += lh.length + db.length;
  }
  const cdSize = centrals.reduce((s, b) => s + b.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, centrals.length, true);
  edv.setUint16(10, centrals.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, offset, true);
  const out = new Uint8Array(offset + cdSize + 22);
  let pos = 0;
  for (const b of [...locals, ...centrals, eocd]) { out.set(b, pos); pos += b.length; }
  return out;
}

function generateDXFFixtures() {
  // Valid Rev A: Known 100x50mm bracket with hole R=10, arc R=15, ellipse, spline, block INSERT, DIMENSION, Unicode text
  const validRevA = [
    '0', 'SECTION', '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1015',
    '9', '$INSUNITS', '70', '4',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', '3',
    '0', 'LAYER', '2', '0', '70', '0', '62', '7', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'OUTLINE', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'DIMS', '70', '0', '62', '3', '6', 'CONTINUOUS',
    '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'BLOCKS',
    '0', 'BLOCK', '8', '0', '2', 'BOLT_HOLE', '70', '0', '10', '0', '20', '0', '30', '0',
    '0', 'CIRCLE', '8', 'OUTLINE', '10', '0', '20', '0', '40', '4',
    '0', 'ENDBLK',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    // 100 x 50 rectangle via 4 LINEs (perimeter = 300.000mm)
    '0', 'LINE', '8', 'OUTLINE', '10', '0', '20', '0', '11', '100', '21', '0',
    '0', 'LINE', '8', 'OUTLINE', '10', '100', '20', '0', '11', '100', '21', '50',
    '0', 'LINE', '8', 'OUTLINE', '10', '100', '20', '50', '11', '0', '21', '50',
    '0', 'LINE', '8', 'OUTLINE', '10', '0', '20', '50', '11', '0', '21', '0',
    // Center bore circle R=10 (area = pi*100 = 314.159)
    '0', 'CIRCLE', '8', 'OUTLINE', '10', '50', '20', '25', '40', '10',
    // 90-deg ARC R=15 (length = 7.5*pi = 23.562)
    '0', 'ARC', '8', 'OUTLINE', '10', '20', '20', '25', '40', '15', '50', '0', '51', '90',
    // ELLIPSE
    '0', 'ELLIPSE', '8', 'OUTLINE', '10', '80', '20', '25', '11', '8', '21', '0', '40', '0.5', '41', '0', '42', '6.2831853',
    // SPLINE with 3 fit points
    '0', 'SPLINE', '8', 'OUTLINE', '70', '8', '71', '2', '73', '3',
    '10', '10', '20', '5', '10', '25', '20', '12', '10', '40', '20', '5',
    // INSERT block
    '0', 'INSERT', '8', 'OUTLINE', '2', 'BOLT_HOLE', '10', '15', '20', '40', '41', '1', '42', '1', '50', '0',
    // DIMENSION + Unicode TEXT
    '0', 'DIMENSION', '8', 'DIMS', '10', '100', '20', '60', '11', '50', '21', '60', '13', '0', '23', '50', '14', '100', '24', '50', '1', '100.00 mm',
    '0', 'TEXT', '8', 'DIMS', '10', '5', '20', '55', '40', '3.5', '1', 'REV A Ø20±0.05 日本語',
    '0', 'ENDSEC', '0', 'EOF'
  ].join('\n');

  // Valid Rev B: Circle R changed from 10 -> 12, text changed REV A -> REV B
  const validRevB = validRevA
    .replace("'40', '10'", "'40', '12'")
    .replace('10\n50\n20\n25\n40\n10\n', '10\n50\n20\n25\n40\n12\n')
    .replace('REV A Ø20±0.05 日本語', 'REV B Ø24±0.05 日本語');

  fs.writeFileSync(path.join(DIRS.valid, 'bracket_revA.dxf'), validRevA, 'utf8');
  fs.writeFileSync(path.join(DIRS.valid, 'bracket_revB.dxf'), validRevB, 'utf8');

  // Edge case 1: Inch units ($INSUNITS=1) with extreme coordinates (1e6 offset)
  const edgeInch = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '1', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'LINE', '8', '0', '10', '1000000', '20', '1000000', '11', '1000004', '21', '1000003',
    '0', 'ENDSEC', '0', 'EOF'
  ].join('\n');
  fs.writeFileSync(path.join(DIRS.edge, 'extreme_inch.dxf'), edgeInch, 'utf8');

  // Edge case 2: Empty valid DXF (zero entities)
  const edgeEmpty = ['0', 'SECTION', '2', 'ENTITIES', '0', 'ENDSEC', '0', 'EOF'].join('\n');
  fs.writeFileSync(path.join(DIRS.edge, 'empty_valid.dxf'), edgeEmpty, 'utf8');

  // Malformed DXF: truncated mid-entity + NaN coordinates
  const malformedDxf = '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\nNOT_A_NUM\n20\n';
  fs.writeFileSync(path.join(DIRS.malformed, 'truncated_corrupt.dxf'), malformedDxf, 'utf8');
}

function generateCAMFixtures() {
  // Valid Gerber RS-274X: Metric (mm), 2.4 format, D10=0.25mm circle, D11=1.0mm pad, G36/G37 polygon
  const gerberA = [
    '%FSLAX24Y24*%',
    '%MOMM*%',
    '%ADD10C,0.2500*%',
    '%ADD11C,1.0000*%',
    'G01*',
    'D10*',
    'X000000Y000000D02*',
    'X010000Y000000D01*',
    'X010000Y005000D01*',
    'D11*',
    'X005000Y002500D03*',
    'G36*',
    'X001000Y001000D02*',
    'X003000Y001000D01*',
    'X003000Y003000D01*',
    'X001000Y003000D01*',
    'X001000Y001000D01*',
    'G37*',
    'M02*'
  ].join('\n');

  // Valid Excellon NC Drill: Metric, T01=0.50mm, 2 drill hits + 1 G85 routed slot
  const drillA = [
    'M48',
    'METRIC,TZ',
    'T01C0.500',
    '%',
    'T01',
    'X005000Y002500',
    'X010000Y005000',
    'X002000Y004000G85X004000Y004000',
    'M30'
  ].join('\n');

  // Valid IPC-D-356 Netlist
  const ipcA = [
    'P  JOB   KENSHO_QA_BOARD',
    'P  UNITS CUST 1',
    '317VCC             U1    -1     0100D0500PA00X+005000Y+002500X0100Y0100R000 S0',
    '317GND             U1    -2     0100D0500PA00X+010000Y+005000X0100Y0100R000 S0',
    '999'
  ].join('\n');

  fs.writeFileSync(path.join(DIRS.valid, 'top_copper.gbr'), gerberA, 'utf8');
  fs.writeFileSync(path.join(DIRS.valid, 'board_drill.drl'), drillA, 'utf8');
  fs.writeFileSync(path.join(DIRS.valid, 'board_netlist.ipc'), ipcA, 'utf8');

  // Edge case: Imperial inches Gerber with thin 2-mil trace (violates IPC Class 2 4-mil min trace)
  const gerberEdge = [
    '%FSLAX24Y24*%',
    '%MOIN*%',
    '%ADD10C,0.0020*%',
    'D10*',
    'X000000Y000000D02*',
    'X010000Y000000D01*',
    'M02*'
  ].join('\n');
  fs.writeFileSync(path.join(DIRS.edge, 'thin_trace_inch.gbr'), gerberEdge, 'utf8');

  // Malformed Gerber
  fs.writeFileSync(path.join(DIRS.malformed, 'corrupt_gerber.gbr'), 'THIS IS NOT A VALID GERBER FILE %%% @@@', 'utf8');
}

async function generatePDFFixtures() {
  const doc = await PDFDocument.create();
  doc.setTitle('Kensho Pro QA Engineering Drawing Rev A');
  doc.setAuthor('Kensho QA');
  const font = await doc.embedFont(StandardFonts.Helvetica);

  const p1 = doc.addPage([612, 792]);
  p1.drawText('KENSHO PRO REV A - PART 1001', { x: 50, y: 720, size: 18, font, color: rgb(0.1, 0.1, 0.1) });
  p1.drawRectangle({ x: 50, y: 500, width: 200, height: 100, borderColor: rgb(0, 0, 0), borderWidth: 1.5 });

  const p2 = doc.addPage([612, 792]);
  p2.drawText('PAGE 2 - NOTES & TOLERANCES', { x: 50, y: 720, size: 14, font });

  const bytes = await doc.save();
  fs.writeFileSync(path.join(DIRS.valid, 'drawing_revA.pdf'), bytes);

  // Edge case: Landscape A3 single-page blank PDF
  const edgeDoc = await PDFDocument.create();
  edgeDoc.addPage([1190.55, 841.89]);
  fs.writeFileSync(path.join(DIRS.edge, 'blank_a3_landscape.pdf'), await edgeDoc.save());

  // Malformed PDF: Truncated header
  fs.writeFileSync(path.join(DIRS.malformed, 'truncated.pdf'), Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog', 'utf8'));
}

function generateExcelFixtures() {
  const buildBomXlsx = (qtyR1, priceR1, dateSerial, is1904 = false) => buildStoredZip({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="${is1904 ? '1' : '0'}"/><sheets><sheet name="BOM" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="styles.xml"/><Relationship Id="rId3" Target="sharedStrings.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="6" uniqueCount="6"><si><t>RefDes</t></si><si><t>PartNumber</t></si><si><t>Qty</t></si><si><t>UnitCost</t></si><si><t>ReleaseDate</t></si><si><t>RES-10K-0603</t></si></sst>',
    'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/></font><font><b/><color rgb="FFFFFFFF"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill></fills><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0"/><xf numFmtId="0" fontId="1" fillId="2"/><xf numFmtId="14" fontId="0" fillId="0"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" s="1" t="s"><v>0</v></c><c r="B1" s="1" t="s"><v>1</v></c><c r="C1" s="1" t="s"><v>2</v></c><c r="D1" s="1" t="s"><v>3</v></c><c r="E1" s="1" t="s"><v>4</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>R1</t></is></c><c r="B2" t="s"><v>5</v></c><c r="C2"><v>${qtyR1}</v></c><c r="D2"><v>${priceR1}</v></c><c r="E2" s="2"><v>${dateSerial}</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>C1</t></is></c><c r="B3" t="inlineStr"><is><t>CAP-100N-0603</t></is></c><c r="C3"><v>10</v></c><c r="D3"><f>C3*0.05</f><v>0.50</v></c><c r="E3" s="2"><v>${dateSerial}</v></c></row></sheetData></worksheet>`
  });

  // 46022 in 1900 epoch = 2026-01-01
  fs.writeFileSync(path.join(DIRS.valid, 'bom_revA.xlsx'), buildBomXlsx(4, 0.02, 46023, false));
  fs.writeFileSync(path.join(DIRS.valid, 'bom_revB.xlsx'), buildBomXlsx(6, 0.025, 46054, false));
  fs.writeFileSync(path.join(DIRS.valid, 'bom_revA.csv'), 'RefDes,PartNumber,Qty,UnitCost\r\nR1,RES-10K,4,0.02\r\nC1,CAP-100N,10,0.05\r\n', 'utf8');

  // Edge case: 1904 Mac epoch workbook
  fs.writeFileSync(path.join(DIRS.edge, 'mac_1904_dates.xlsx'), buildBomXlsx(1, 1.0, 1462, true));

  // Malformed XLSX: corrupt non-ZIP bytes
  fs.writeFileSync(path.join(DIRS.malformed, 'corrupt.xlsx'), Buffer.from('PK\x03\x04TRUNCATED_BAD_ARCHIVE', 'utf8'));
}

async function main() {
  generateDXFFixtures();
  generateCAMFixtures();
  await generatePDFFixtures();
  generateExcelFixtures();
  console.log('[fixtures] Generated deterministic valid, edge-case, and malformed engineering fixtures.');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
