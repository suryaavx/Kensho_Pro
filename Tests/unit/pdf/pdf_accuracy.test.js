'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const { PDFDocument, degrees, StandardFonts } = require(path.join(ROOT, 'lib', 'pdf-lib.min.js'));
const FIX = path.join(ROOT, 'Tests', 'fixtures');

test('PDF: loads valid fixture, edits (rotate, insert page, add text), saves & reopens with verified changes', async () => {
  const raw = fs.readFileSync(path.join(FIX, 'valid', 'drawing_revA.pdf'));
  const doc = await PDFDocument.load(raw);
  assert.equal(doc.getPageCount(), 2);

  // Rotate page 1 by 90 deg, insert a new page 3 with text, remove page 2
  doc.getPage(0).setRotation(degrees(90));
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const p3 = doc.addPage([595, 842]);
  p3.drawText('ADDED ENGINEERING REVISION SHEET', { x: 40, y: 780, size: 12, font });
  doc.removePage(1);

  const savedBytes = await doc.save();
  assert.ok(savedBytes.length > 500, 'Saved PDF must be non-empty');

  // Reopen independently and verify exact persisted state
  const reopened = await PDFDocument.load(savedBytes);
  assert.equal(reopened.getPageCount(), 2, 'Expected 2 pages after removing page 2 and adding page 3');
  assert.equal(reopened.getPage(0).getRotation().angle, 90, 'Page 1 rotation must persist after save/reopen');
  const p2Size = reopened.getPage(1).getSize();
  assert.ok(Math.abs(p2Size.width - 595) < 1 && Math.abs(p2Size.height - 842) < 1, 'Inserted A4 page dimensions must persist');
});

test('PDF: edge-case A3 landscape dimensions & malformed truncated PDF fails safely', async () => {
  const a3Bytes = fs.readFileSync(path.join(FIX, 'edge-cases', 'blank_a3_landscape.pdf'));
  const a3Doc = await PDFDocument.load(a3Bytes);
  const sz = a3Doc.getPage(0).getSize();
  assert.ok(sz.width > sz.height && Math.abs(sz.width - 1190.55) < 1, 'Expected A3 landscape width ~1190.55pt');

  const badBytes = fs.readFileSync(path.join(FIX, 'malformed', 'truncated.pdf'));
  await assert.rejects(() => PDFDocument.load(badBytes), 'Truncated PDF must reject cleanly instead of hanging');
});
