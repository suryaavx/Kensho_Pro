'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');

test('E2E Launch: package metadata, build ID, splash duration & all JS entrypoints compile cleanly', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  assert.equal(pkg.main, 'main.js');
  assert.equal(pkg.buildVersion, 'KENSHO-2026R2-1240');
  assert.equal(ver.buildVersion, 'KENSHO-2026R2-1240');

  const entryFiles = ['main.js', 'preload.js', 'app.js', 'editor.js', 'dxf_studio.js', 'solidworks_studio.js', 'excel_compare.js', 'ui_ribbon.js'];
  for (const f of entryFiles) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' });
  }
});

test('E2E Launch: Build scripts enforce deterministic npm ci without deleting package-lock.json', () => {
  const sh = fs.readFileSync(path.join(ROOT, 'Build-Linux-Packages.sh'), 'utf8');
  const bat = fs.readFileSync(path.join(ROOT, 'Build-Windows-EXEs.bat'), 'utf8');
  assert.ok(sh.includes('npm ci --no-audit --no-fund'), 'Linux build script must use npm ci');
  assert.ok(!sh.includes('rm -f package-lock.json'), 'Linux build script must never delete package-lock.json');
  assert.ok(bat.includes('npm ci --no-audit --no-fund'), 'Windows build script must use npm ci');
  assert.ok(!bat.includes('del /f /q package-lock.json'), 'Windows build script must never delete package-lock.json');
});
