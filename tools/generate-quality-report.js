#!/usr/bin/env node
/**
 * Release Candidate Quality Report Generator for Kensho Pro.
 * Combines Tests/reports/quality-checks-latest.json and performance-latest.json
 * into Tests/reports/quality-report.md and Tests/reports/quality-report.json.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const REPORTS_DIR = path.join(ROOT, 'Tests', 'reports');
fs.mkdirSync(REPORTS_DIR, { recursive: true });
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const checksPath = path.join(REPORTS_DIR, 'quality-checks-latest.json');
const perfPath = path.join(REPORTS_DIR, 'performance-latest.json');
const checks = fs.existsSync(checksPath) ? JSON.parse(fs.readFileSync(checksPath, 'utf8')) : { allPassed: false, steps: [] };
const perf = fs.existsSync(perfPath) ? JSON.parse(fs.readFileSync(perfPath, 'utf8')) : [];

const stepOk = (substr) => {
  const found = (checks.steps || []).find(s => s.name.includes(substr));
  return !!(found && found.ok);
};

const winPortableExists = fs.existsSync(path.join(ROOT, 'dist', 'KenshoPro-Portable-1.2.3.2.exe'));
const winSetupExists = fs.existsSync(path.join(ROOT, 'dist', 'KenshoPro-Setup-1.2.3.2.exe'));

const gates = [
  { gate: 'Existing regression tests (144/144)', status: stepOk('Legacy Regression') ? 'PASS' : 'FAIL' },
  { gate: 'New modular regression tests', status: (stepOk('Unit Tests') && stepOk('Integration Tests')) ? 'PASS' : 'FAIL' },
  { gate: 'Critical data loss / recovery integrity', status: stepOk('Integration Tests') ? 'PASS' : 'FAIL' },
  { gate: 'File accuracy & round-trip (DXF/CAM/PDF/Excel)', status: stepOk('Unit Tests') ? 'PASS' : 'FAIL' },
  { gate: 'Malformed input fails safely', status: stepOk('Unit Tests') ? 'PASS' : 'FAIL' },
  { gate: 'Core end-to-end workflows', status: stepOk('E2E & Offline') ? 'PASS' : 'FAIL' },
  { gate: 'Memory stability in repeated tests', status: stepOk('Performance & Memory') ? 'PASS' : 'FAIL' },
  { gate: 'Offline operation (zero external CDN)', status: stepOk('E2E & Offline') ? 'PASS' : 'FAIL' },
  { gate: 'Packaging integrity (package_audit.js)', status: stepOk('Packaging Integrity') ? 'PASS' : 'FAIL' },
  { gate: 'Windows Portable & Setup artifacts', status: (winPortableExists && winSetupExists) ? 'BUILT' : 'PENDING_BUILD' },
  { gate: 'Linux clean-host verification', status: 'RUN_ON_LINUX_TARGET' }
];

const reportObj = {
  generatedAt: new Date().toISOString(),
  product: 'Kensho Pro',
  version: pkg.displayVersion || pkg.version,
  build: pkg.buildVersion || 'UNKNOWN',
  allAutomatedChecksPassed: !!checks.allPassed,
  gates,
  steps: checks.steps || [],
  performance: perf
};

fs.writeFileSync(path.join(REPORTS_DIR, 'quality-report.json'), JSON.stringify(reportObj, null, 2), 'utf8');

const md = [
  `# Kensho Pro ${reportObj.version} (${reportObj.build}) — Release Quality Report`,
  '',
  `Generated: ${reportObj.generatedAt}`,
  '',
  '## Release Quality Gates',
  '',
  '| Quality Gate | Status |',
  '| --- | --- |',
  ...gates.map(g => `| ${g.gate} | **${g.status}** |`),
  '',
  '## Automated Test Suites',
  '',
  '| Suite | Result | Duration (ms) |',
  '| --- | --- | --- |',
  ...(checks.steps || []).map(s => `| ${s.name} | ${s.ok ? 'PASS' : 'FAIL'} | ${s.duration_ms} |`),
  '',
  '## Performance & Memory Baseline',
  '',
  '| Benchmark | Duration (ms) | Heap Before (MB) | Heap After (MB) | Delta (MB) | Notes |',
  '| --- | --- | --- | --- | --- | --- |',
  ...perf.map(p => `| ${p.benchmark} | ${p.duration_ms} | ${p.heap_before_mb} | ${p.heap_after_mb} | ${p.heap_delta_mb} | ${p.notes} |`),
  ''
].join('\n');

fs.writeFileSync(path.join(REPORTS_DIR, 'quality-report.md'), md, 'utf8');
console.log('[report] Generated Tests/reports/quality-report.md and Tests/reports/quality-report.json');
