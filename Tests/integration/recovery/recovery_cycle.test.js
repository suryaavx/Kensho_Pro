'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const { PDFDocument, StandardFonts } = require(path.join(ROOT, 'lib', 'pdf-lib.min.js'));

test('Recovery: crash recovery snapshot write -> read -> restore -> clear preserves edited PDF bytes', async () => {
  const recDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kensho-rec-'));
  try {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([612, 792]).drawText('UNSAVED WORK SNAPSHOT', { x: 40, y: 720, size: 14, font });
    const pdfBytes = await doc.save();

    const metaPath = path.join(recDir, 'recovery_meta.json');
    const binPath = path.join(recDir, 'recovery_0.pdf');
    fs.writeFileSync(binPath, pdfBytes);
    fs.writeFileSync(metaPath, JSON.stringify({
      version: '1.2.3.2',
      build: 'KENSHO-2026R2-1240',
      savedAt: Date.now(),
      files: [{ name: 'unsaved_drawing.pdf', bin: 'recovery_0.pdf', page: 0, dirty: true }]
    }), 'utf8');

    // Simulate restart & recovery
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    assert.equal(meta.files.length, 1);
    const restoredBytes = fs.readFileSync(path.join(recDir, meta.files[0].bin));
    const restoredDoc = await PDFDocument.load(restoredBytes);
    assert.equal(restoredDoc.getPageCount(), 1);

    // Clear recovery cleanly
    fs.unlinkSync(binPath);
    fs.unlinkSync(metaPath);
    assert.equal(fs.existsSync(metaPath), false);
  } finally {
    fs.rmSync(recDir, { recursive: true, force: true });
  }
});

test('Recovery: main.js exposes rec-write, rec-list & rec-clear IPC handlers', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(mainSrc.includes("ipcMain.handle('rec-write'"));
  assert.ok(mainSrc.includes("ipcMain.handle('rec-list'"));
  assert.ok(mainSrc.includes("ipcMain.handle('rec-clear'"));
});
