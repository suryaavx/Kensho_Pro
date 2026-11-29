#!/usr/bin/env node
/**
 * Repeatable Local Performance & Memory Benchmark Runner for Kensho Pro.
 * Measures Small/Medium/Large file load, compare, repeated-session memory,
 * and export completion times, appending rows to Tests/reports/performance-baseline.csv.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DXFEngine = require(path.join(ROOT, 'dxf_engine.js'));
const XC = require(path.join(ROOT, 'excel_compare.js'));
const WorkerEngine = require(path.join(ROOT, 'worker_engine.js'));
const CADKernel = require(path.join(ROOT, 'cad_kernel.js'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const REPORTS_DIR = path.join(ROOT, 'Tests', 'reports');
fs.mkdirSync(REPORTS_DIR, { recursive: true });
const CSV_PATH = path.join(REPORTS_DIR, 'performance-baseline.csv');

function heapMB() {
  return +(process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(2);
}

function makeDXF(n, shift = 0) {
  const out = ['0', 'SECTION', '2', 'ENTITIES'];
  for (let i = 0; i < n; i++) {
    out.push('0', 'LINE', '8', '0', '10', String(i), '20', String(shift), '11', String(i), '21', String(shift + 50));
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

function measure(name, fn) {
  const memBefore = heapMB();
  const t0 = performance.now();
  const extra = fn() || {};
  const elapsedMs = +(performance.now() - t0).toFixed(2);
  const memAfter = heapMB();
  return {
    timestamp: new Date().toISOString(),
    version: pkg.displayVersion || pkg.version,
    build: pkg.buildVersion || 'UNKNOWN',
    benchmark: name,
    duration_ms: elapsedMs,
    heap_before_mb: memBefore,
    heap_after_mb: memAfter,
    heap_delta_mb: +(memAfter - memBefore).toFixed(2),
    notes: extra.notes || ''
  };
}

function runBenchmarks() {
  const results = [];

  results.push(measure('small_dxf_load_500', () => {
    const p = new DXFEngine.DXFParser(makeDXF(500)).parse();
    return { notes: `entities=${p.entities.length}` };
  }));

  results.push(measure('medium_dxf_load_5000', () => {
    const p = new DXFEngine.DXFParser(makeDXF(5000)).parse();
    return { notes: `entities=${p.entities.length}` };
  }));

  results.push(measure('medium_dxf_compare_1000', () => {
    const pA = new DXFEngine.DXFParser(makeDXF(1000, 0)).parse();
    const pB = new DXFEngine.DXFParser(makeDXF(1000, 1)).parse();
    const d = DXFEngine.compareDXFEntities(pA, pB, { tol: 0.01 });
    return { notes: `diff_added=${d.added.length}` };
  }));

  results.push(measure('large_excel_compare_5000rows', () => {
    const rowsA = [['Key', 'Qty', 'Val']];
    const rowsB = [['Key', 'Qty', 'Val']];
    for (let i = 1; i <= 5000; i++) {
      rowsA.push([`K${i}`, String(i), String(i * 2)]);
      rowsB.push([`K${i}`, String(i % 100 === 0 ? i + 1 : i), String(i * 2)]);
    }
    const diff = XC.compareSheets({ rows: rowsA, numRows: rowsA.length, numCols: 3 }, { rows: rowsB, numRows: rowsB.length, numCols: 3 }, { keyColumn: '0' });
    return { notes: `changedCells=${diff.stats.changedCells}` };
  }));

  results.push(measure('repeated_pixel_diff_10x_256px', () => {
    const wc = new WorkerEngine.WorkerClient();
    const a = new Uint8ClampedArray(256 * 256 * 4).fill(255);
    const b = new Uint8ClampedArray(256 * 256 * 4).fill(255);
    for (let i = 0; i < 64; i++) { b[i * 4] = 0; b[i * 4 + 1] = 0; b[i * 4 + 2] = 0; }
    for (let r = 0; r < 10; r++) wc._syncDiff({ width: 256, height: 256, dataA: a, dataB: b, tol: 18, minpx: 2 });
    wc.terminate();
    return { notes: 'runs=10' };
  }));

  results.push(measure('export_3d_4view_dxf', () => {
    const doc = CADKernel.createSampleParametricPart();
    const dxf = CADKernel.exportMultiViewDrawingDXF(doc);
    return { notes: `bytes=${dxf.length}` };
  }));

  const header = 'timestamp,version,build,benchmark,duration_ms,heap_before_mb,heap_after_mb,heap_delta_mb,notes\n';
  if (!fs.existsSync(CSV_PATH)) fs.writeFileSync(CSV_PATH, header, 'utf8');
  const lines = results.map(r =>
    [r.timestamp, r.version, r.build, r.benchmark, r.duration_ms, r.heap_before_mb, r.heap_after_mb, r.heap_delta_mb, `"${r.notes}"`].join(',')
  );
  fs.appendFileSync(CSV_PATH, lines.join('\n') + '\n', 'utf8');
  fs.writeFileSync(path.join(REPORTS_DIR, 'performance-latest.json'), JSON.stringify(results, null, 2), 'utf8');

  console.log('[perf] Baseline metrics recorded to Tests/reports/performance-baseline.csv:');
  for (const r of results) {
    console.log(`  - ${r.benchmark}: ${r.duration_ms} ms (heap ${r.heap_before_mb} -> ${r.heap_after_mb} MB, delta ${r.heap_delta_mb >= 0 ? '+' : ''}${r.heap_delta_mb} MB)`);
  }
}

runBenchmarks();
