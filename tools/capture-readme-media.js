#!/usr/bin/env node
/**
 * 1-Click Offline README Media Capturer for Kensho Pro (runs via bundled Electron).
 * Usage: npm run capture:media
 * Captures 1280x720 PNG screenshots of the live desktop UI across:
 *   1. Compare Workbench (Pro CAD Start Panel)
 *   2. Excel Compare Split View (Rev A vs Rev B BOM)
 *   3. AutoCAD DXF Studio (Vector Bracket Drawing)
 *   4. SolidWorks 3D Studio (Parametric 3D Part)
 * Saves all PNGs into docs/media/ and stitches docs/media/kensho-pro-demo.gif
 * automatically if ffmpeg is available on PATH.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { app, BrowserWindow } = require('electron');

const ROOT = path.join(__dirname, '..');
const MEDIA_DIR = path.join(ROOT, 'docs', 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function captureAll() {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    show: true,
    backgroundColor: '#141619',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(ROOT, 'preload.js')
    }
  });
  win.setMenuBarVisibility(false);
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1600);

  const snap = async (filename) => {
    const img = await win.webContents.capturePage();
    const outPath = path.join(MEDIA_DIR, filename);
    fs.writeFileSync(outPath, img.toPNG());
    console.log(`[capture:media] Saved docs/media/${filename}`);
    return outPath;
  };

  // Ensure default Pro Obsidian Dark theme & hide any startup modal
  await win.webContents.executeJavaScript(`
    (function () {
      try { localStorage.setItem('theme', 'dark'); } catch (_) {}
      if (window.setTheme) window.setTheme('dark');
      document.querySelectorAll('.rp-modal, #modal, #dlg').forEach(el => el.hidden = true);
    })();
  `);
  await sleep(400);
  const f1 = await snap('kensho-pro-compare.png');

  // Load real Rev A & Rev B Excel BOM fixtures in Split View
  const bA = fs.readFileSync(path.join(ROOT, 'Tests', 'fixtures', 'valid', 'bom_revA.xlsx')).toString('base64');
  const bB = fs.readFileSync(path.join(ROOT, 'Tests', 'fixtures', 'valid', 'bom_revB.xlsx')).toString('base64');
  await win.webContents.executeJavaScript(`
    (async function () {
      const dec = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
      if (window.ExcelCompare) {
        await window.ExcelCompare.loadSlot('A', dec('${bA}'), 'BOM_RevA.xlsx');
        await window.ExcelCompare.loadSlot('B', dec('${bB}'), 'BOM_RevB.xlsx');
        window.ExcelCompare.State.viewMode = 'side';
        window.ExcelCompare.renderCompareUI();
      }
    })();
  `);
  await sleep(600);
  const f2 = await snap('kensho-pro-excel.png');

  // Load real AutoCAD DXF fixture in DXF Studio
  const dxfTxt = JSON.stringify(fs.readFileSync(path.join(ROOT, 'Tests', 'fixtures', 'valid', 'bracket_revA.dxf'), 'utf8'));
  await win.webContents.executeJavaScript(`
    (async function () {
      if (window.setView) window.setView('dxf');
      if (window.DXFStudio && window.DXFStudio.handleDroppedFiles) {
        await window.DXFStudio.handleDroppedFiles([{ name: 'Bracket_RevA.dxf', text: ${dxfTxt} }], 'B');
      }
    })();
  `);
  await sleep(700);
  const f3 = await snap('kensho-pro-dxf.png');

  // Open SolidWorks 3D Studio with sample parametric 3D model
  await win.webContents.executeJavaScript(`
    (async function () {
      if (window.setView) window.setView('solidworks');
      await new Promise(r => setTimeout(r, 350));
      const btn = document.getElementById('sw-new-part-btn') || document.getElementById('sw-sample-btn');
      if (btn) btn.click();
    })();
  `);
  await sleep(800);
  const f4 = await snap('kensho-pro-3d.png');

  // Stitch a 10-second animated GIF if ffmpeg is installed
  const listFile = path.join(MEDIA_DIR, '_concat.txt');
  const frames = [f1, f2, f3, f4];
  fs.writeFileSync(listFile, frames.map(f => `file '${path.basename(f)}'\nduration 2.5`).join('\n') + `\nfile '${path.basename(frames[frames.length - 1])}'\n`, 'utf8');
  try {
    execFileSync('ffmpeg', [
      '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
      '-vf', 'fps=1,scale=1080:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse',
      path.join(MEDIA_DIR, 'kensho-pro-demo.gif')
    ], { cwd: MEDIA_DIR, stdio: 'ignore' });
    console.log('[capture:media] Generated 10-second demo GIF: docs/media/kensho-pro-demo.gif');
  } catch (_) {
    console.log('[capture:media] PNG screenshots saved! Install ffmpeg (or record with Win+Alt+R / ScreenToGif) to build docs/media/kensho-pro-demo.gif.');
  } finally {
    try { fs.unlinkSync(listFile); } catch (_) {}
  }

  app.quit();
}

app.whenReady().then(captureAll).catch(err => {
  console.error(err);
  app.exit(1);
});
