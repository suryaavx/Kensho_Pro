#!/usr/bin/env node
/**
 * Unified Offline Quality Gate Runner for Kensho Pro.
 * Executes:
 *   1. Deterministic fixture generation
 *   2. Legacy regression suite (Tests/v21_test_suite.js — 144/144)
 *   3. Modular node:test suites (unit, integration, e2e, performance)
 *   4. Package integrity audit (package_audit.js)
 * Writes machine-readable summary to Tests/reports/quality-checks-latest.json.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const REPORTS_DIR = path.join(ROOT, 'Tests', 'reports');
fs.mkdirSync(REPORTS_DIR, { recursive: true });
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function runStep(name, args) {
  const t0 = performance.now();
  const res = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const ms = +(performance.now() - t0).toFixed(1);
  const ok = res.status === 0;
  console.log(`[quality] ${ok ? 'PASS' : 'FAIL'} ${name} (${ms} ms)`);
  if (!ok) {
    console.error(res.stdout || '');
    console.error(res.stderr || '');
  }
  return { name, ok, duration_ms: ms, exitCode: res.status };
}

function collectTestFiles(relDir) {
  const out = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.test.js')) out.push(path.relative(ROOT, full));
    }
  };
  walk(path.join(ROOT, relDir));
  return out.sort();
}

const steps = [];
steps.push(runStep('Fixture Generation', ['tools/generate-fixtures.js']));
steps.push(runStep('Legacy Regression Suite (v21_test_suite.js)', ['Tests/v21_test_suite.js']));
steps.push(runStep('Modular Unit Tests (DXF/CAM/PDF/Excel/Compare)', ['--test', ...collectTestFiles('Tests/unit')]));
steps.push(runStep('Modular Integration Tests (Filesystem/Recovery/Export)', ['--test', ...collectTestFiles('Tests/integration')]));
steps.push(runStep('Modular E2E & Offline Tests (Launch/Workflows/Offline)', ['--test', ...collectTestFiles('Tests/e2e')]));
steps.push(runStep('Modular Performance & Memory Tests', ['--test', ...collectTestFiles('Tests/performance')]));
steps.push(runStep('Packaging Integrity Audit (package_audit.js)', ['package_audit.js']));

const allPassed = steps.every(s => s.ok);
const summary = {
  generatedAt: new Date().toISOString(),
  version: pkg.displayVersion || pkg.version,
  build: pkg.buildVersion || 'UNKNOWN',
  allPassed,
  steps
};
fs.writeFileSync(path.join(REPORTS_DIR, 'quality-checks-latest.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(`\n[quality] Overall Quality Gate Status: ${allPassed ? 'PASS' : 'FAIL'}`);
if (!allPassed) process.exit(1);
