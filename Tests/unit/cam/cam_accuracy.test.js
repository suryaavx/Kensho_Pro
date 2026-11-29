'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const CAM = require(path.join(ROOT, 'cam_engine.js'));
const FIX = path.join(ROOT, 'Tests', 'fixtures');

test('PCB CAM: Gerber RS-274X parses metric units, apertures, draws, flashes & G36/G37 polygon', () => {
  const raw = fs.readFileSync(path.join(FIX, 'valid', 'top_copper.gbr'), 'utf8');
  const g = new CAM.GerberParser(raw).parse();
  assert.equal(String(g.units).toUpperCase(), 'MM');
  const apCount = g.apertures instanceof Map ? g.apertures.size : Object.keys(g.apertures || {}).length;
  assert.ok(apCount >= 2, 'Expected D10 and D11 apertures');
  assert.ok(g.commands.some(c => c.op === 'DRAW'), 'Expected copper draw segments');
  assert.ok(g.commands.some(c => c.op === 'FLASH'), 'Expected pad flash');
  assert.ok(g.commands.some(c => c.op === 'REGION'), 'Expected G36/G37 copper polygon region');
});

test('PCB CAM: Excellon NC Drill parses tool diameters, drill hits & G85 routed slots', () => {
  const raw = fs.readFileSync(path.join(FIX, 'valid', 'board_drill.drl'), 'utf8');
  const drl = new CAM.ExcellonParser(raw).parse();
  assert.ok(drl.hits && drl.hits.length >= 2, 'Expected at least 2 drill hits');
  assert.ok(drl.slots && drl.slots.length >= 1, 'Expected G85 routed slot');
});

test('PCB CAM: IPC-D-356 netlist parser extracts VCC and GND test points', () => {
  const raw = fs.readFileSync(path.join(FIX, 'valid', 'board_netlist.ipc'), 'utf8');
  const ipc = new CAM.IPCD356Parser(raw).parse();
  assert.ok(ipc.records && ipc.records.length >= 2, 'Expected 2 IPC-D-356 records');
  const nets = new Set(ipc.records.map(r => r.net));
  assert.ok(nets.has('VCC') && nets.has('GND'), 'Expected VCC and GND nets');
});

test('PCB CAM: IPC Class 2 DFM flags 2-mil thin trace violation & malformed Gerber fails safely', () => {
  const thinRaw = fs.readFileSync(path.join(FIX, 'edge-cases', 'thin_trace_inch.gbr'), 'utf8');
  const gThin = new CAM.GerberParser(thinRaw).parse();
  const dfm = new CAM.CAMCompare().runDFMChecks(gThin, null, 2);
  assert.ok(Array.isArray(dfm) && dfm.some(v => v.category === 'MIN_TRACE_WIDTH'), '2-mil trace must trigger IPC Class 2 min trace width violation');

  const badRaw = fs.readFileSync(path.join(FIX, 'malformed', 'corrupt_gerber.gbr'), 'utf8');
  assert.throws(() => new CAM.GerberParser(badRaw).parse(), /Invalid or corrupt Gerber/i, 'Corrupt Gerber must throw descriptive error');
});
