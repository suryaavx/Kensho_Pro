# Kensho Pro v1.2.3.2 (`KENSHO-2026R2-1240`) — Engineering Evidence Pack

**Project:** Kensho Pro — Offline Engineering Compare, PDF Studio, AutoCAD DXF, PCB CAM, SolidWorks 3D & Excel Compare Workstation
**Publisher:** Kensho Studio (`https://kensho.textportdocx.in`)
**Release Version:** `1.2.3.2 STABLE` (`Build KENSHO-2026R2-1240`)
**Date:** 2026-11-29

---

## 1. Lifecycle Stages Executed

### Stage 1 — Core Feature Delivery & Studio Hardening
- Built and verified the 7-second hardware-accelerated splash screen (`splash.html`, `main.js`, `thinking_orbs.js`) with live percentage readout and active module filenames.
- Implemented GPU-shader 3D Explode (`gpu_engine.js`, `solidworks_studio.js`), WebGL context-loss recovery, zero-copy `#sw-gl-canvas` PNG snapshot compositing, STL/OBJ 3D vertex snapping, and direct STEP → DXF projection.
- Upgraded PDF Studio Pen tool with an SVG drafting-pen nib, `0–100` size controls, and zoom-transition redraw guards (`editor.js`).
- Built 100% offline Excel/CSV Compare (`excel_compare.js`) with `xl/styles.xml` cell color/font/bold preservation, 1900 & 1904 date decoding, synchronized Split View, selectable cell text, visible **Differences & DRC** sidebar integration (`DefectState`), and color-coded 3-sheet `.xlsx` + `.csv` export.
- Moved theme switching into Settings → Appearance, redesigned the About dialog, expanded `Ctrl+K` Command Palette, and wired multi-file tabs across PDF, CAD, and SolidWorks Studios.

### Stage 2 — Deep Bug Audit & Static/Runtime Remediation
- Audited all 28 JavaScript modules, IPC channels (`main.js` ↔ `preload.js`), DOM IDs, and icon registry (`icons.js`).
- Resolved 18+ real defects across the studios, including:
  - `#xc-search` focus/cursor preservation, `<rPh>` ruby text stripping, `<b val="0"/>` non-bold parsing, XML 1.0 control-char stripping, drag-and-drop & OS "Open With" routing for `.xlsx`/`.csv`, and `DefectState` cleanup on `hideOverlay()`.
  - Unescaped filename `innerHTML` injection in `app.js`, unguarded `JSON.parse` in `cad_kernel.js` (`CADDocument.deserialize`), and `Math.min(...xs)` stack-overflow/empty-array bugs in `editor.js` and `pro.js`.
  - Multi-tab state isolation across PDF (`extras.js`), DXF (`dxf_studio.js`), and SolidWorks (`solidworks_studio.js`).

### Stage 3 — Offline Quality System & Deterministic Fixtures
- Removed unsafe `package-lock.json` deletion fallbacks from `Build-Windows-EXEs.bat` and `Build-Linux-Packages.sh`, enforcing deterministic `npm ci --no-audit --no-fund`.
- Added `tools/generate-fixtures.js` generating deterministic `valid`, `edge-cases`, and `malformed` fixtures under `Tests/fixtures/`.
- Structured modular `node:test` suites under `Tests/unit/`, `Tests/integration/`, `Tests/e2e/`, and `Tests/performance/`, orchestrated by `tools/run-quality-checks.js`, `tools/run-performance-tests.js`, and `tools/generate-quality-report.js`.

### Stage 4 — Performance & Memory Optimization
- Replaced `O(N^2)` scans in `dxf_engine.js` (`compareDXFEntities`) and `dxf_compare_core.js` (`clipSegmentAgainstPool`) with `Float64Array` sorted X-interval indices + prefix `maxX` early exits (`O(N log N + k)`).
- Added exact-RGB background fast path in `worker_engine.js` (`_syncDiff`).
- Upgraded `excel_compare.js` with a 256-entry `Uint32Array` CRC32 table, `O(1)` duplicate-key cursor, and flat XML builder.

### Stage 5 — Deterministic Packaging & Release Verification
- Verified 45/45 required runtime & installer files pre-pack and post-pack (`app.asar`) via `package_audit.js`.
- Stamped Windows executable metadata (`v1.2.3.2` / `KENSHO-2026R2-1240`) via `patch_exe.js` and built both `KenshoPro-Portable-1.2.3.2.exe` (116.43 MB) and `KenshoPro-Setup-1.2.3.2.exe` (132.28 MB via NSIS 3.08).

---

## 2. Verified Capabilities & Measured Evidence

| Verification Gate | Command | Verified Result |
| --- | --- | --- |
| Legacy Regression Suite | `npm test` | **144 / 144 PASS** (1058 ms) |
| Modular Unit Tests (`node:test`) | `npm run test:unit` | **16 / 16 PASS** (648 ms) |
| Modular Integration Tests | `npm run test:integration` | **7 / 7 PASS** (489 ms) |
| Modular E2E & Offline Tests | `npm run test:e2e` | **8 / 8 PASS** (1114 ms) |
| Performance & Memory Tests | `npm run test:quality` | **6 / 6 PASS** (1442 ms) |
| Packaging Integrity Audit | `node package_audit.js` | **45 / 45 PASS** (pre & post ASAR) |
| DXF 1,000-Line Vector Compare | `npm run test:perf` | **193.88 ms → 119.51 ms (-38.4%)** |
| Excel 5,000-Row BOM Compare | `npm run test:perf` | **16.90 ms** |

Detailed machine-readable reports are stored in:
- `Tests/reports/quality-report.md`
- `Tests/reports/quality-report.json`
- `Tests/reports/performance-baseline.csv`

---

## 3. Models, Agents & Toolchain Used

- **AI Engineering Assistant (This Build & Verification Pipeline):** Google Gemini (agentic task mode with local VM execution, static/dynamic auditing, refactoring, test engineering, and build verification).
- **Additional Local Codex / IDE Sessions (if applicable):** *(If you also ran OpenAI Codex CLI or IDE sessions during earlier planning/auditing, record the exact model name and session notes here before final submission.)*
- **Local Build & Test Toolchain (100% Offline):**
  - Node.js `v18.20.4` (`node:test` built-in runner)
  - Electron `45.4.1` (`x64`) & `electron-builder` `26.18.1`
  - NSIS (`makensis` `3.08`) for Windows Setup `.exe` compilation
  - Pure-JS offline parsers (`dxf_engine.js`, `cam_engine.js`, `cad_kernel.js`, `excel_compare.js`, `pdf-lib`)

---

## 4. Runnable Release & Setup Instructions

- **Official Project URL:** `https://kensho.textportdocx.in`
- **Windows Prebuilt Releases:**
  - `KenshoPro-Portable-1.2.3.2.exe` — No installation required; extract and launch.
  - `KenshoPro-Setup-1.2.3.2.exe` — Full Windows installer with file associations (`.dxf`, `.gbr`, `.step`, etc.) and clean uninstaller.
- **Run from Source (Windows / Linux / macOS):**
  ```bash
  npm ci --no-audit --no-fund
  npm run test:quality
  npm start
  ```
