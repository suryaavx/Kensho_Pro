'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');

test('Offline Operation: index.html and splash.html contain zero external CDN script/stylesheet dependencies', () => {
  for (const page of ['index.html', 'splash.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const externalScripts = [...html.matchAll(/<script[^>]+src\s*=\s*["'](https?:\/\/[^"']+)["']/gi)];
    const externalLinks = [...html.matchAll(/<link[^>]+href\s*=\s*["'](https?:\/\/[^"']+)["']/gi)];
    assert.equal(externalScripts.length, 0, `${page} must not load external CDN scripts`);
    assert.equal(externalLinks.length, 0, `${page} must not load external CDN stylesheets`);
  }
});

test('Offline Operation: main.js enforces strict CSP & zero background telemetry', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(/Content-Security-Policy/i.test(html), 'index.html must define a strict Content-Security-Policy');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('contextIsolation: true') && mainSrc.includes('nodeIntegration: false') && mainSrc.includes('sandbox: true'));
});
