# AGENTS.md — Kensho Pro Engineering & Agent Guidelines

This repository contains **Kensho Pro v1.2.3.2** (`Build KENSHO-2026R2-1240`), a 100% offline Electron desktop engineering workstation for PDF Compare & Studio, AutoCAD DXF Studio, PCB CAM (Gerber RS-274X / Excellon / IPC-D-356), SolidWorks 3D (STEP / STL / OBJ), and Offline Excel/CSV Compare.

## Core Invariants & Constraints

1. **100% Offline & Zero Telemetry:** Never introduce external CDN scripts, external fonts, remote API calls, or background telemetry. All parsing, rendering, comparison, and export must run locally.
2. **Electron Security Baseline:** Preserve `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP in `index.html`, and IPC sender/path validation in `main.js` and `preload.js`.
3. **Deterministic Builds Only:** Both `Build-Windows-EXEs.bat` and `Build-Linux-Packages.sh` must use `npm ci --no-audit --no-fund` and fail fast if `package-lock.json` is invalid. Never delete `package-lock.json` automatically.
4. **Copyright-Safe Naming:** Never introduce trademarked third-party CAM tool brand strings in source or test files.
5. **Module Structure:** Keep `[MODULE SECTION: ...]` headers intact across core JS modules and keep public UMD exports backward-compatible.

## Architecture & Module Map

- **Shell & IPC:** `main.js`, `preload.js`, `pre.js`, `splash.html`, `index.html`, `style.css`
- **Compare & Memory Engine:** `app.js`, `pro.js`, `worker.js`, `worker_engine.js`, `compare_memory_guard.js`, `measure_engine.js`
- **PDF Studio:** `editor.js`, `extras.js`, `lib/pdf.min.js`, `lib/pdf-lib.min.js`
- **AutoCAD DXF Studio:** `dxf_engine.js`, `dxf_compare_core.js`, `dxf_studio.js`, `dxf_studio_tools.js`
- **PCB CAM Engine:** `cam_engine.js`
- **3D CAD / SolidWorks Studio & GPU:** `cad_kernel.js`, `cad3d_engine.js`, `solidworks_studio.js`, `gpu_engine.js`
- **Offline Excel/CSV Compare:** `excel_compare.js`
- **Workstation UI & Ribbon:** `ui_ribbon.js`, `ui_workstation_polish.js`, `ui_i18n_catalog.js`, `menu.js`, `icons.js`, `thinking_orbs.js`
- **Quality & Release Tooling:** `package_audit.js`, `patch_exe.js`, `build_setup.js`, `build_linux_setup.js`, `tools/*.js`, `Tests/`

## Verification & Quality Commands

Run all commands from the repository root:

```bash
# 1. Install locked dependencies deterministically
npm ci --no-audit --no-fund

# 2. Run the full offline quality gate suite (fixtures + 144 legacy + 37 modular node:test + package audit)
npm run test:quality

# 3. Run individual test groups
npm test                  # Legacy 144-test regression suite (Tests/v21_test_suite.js)
npm run test:unit         # Modular unit accuracy tests (DXF, CAM, PDF, Excel, Compare)
npm run test:integration  # Filesystem, crash recovery, and round-trip export tests
npm run test:e2e          # Launch, core workflows, and offline verification tests

# 4. Run performance & memory benchmarks (appends to Tests/reports/performance-baseline.csv)
npm run test:perf

# 5. Generate release candidate quality reports (Markdown & JSON)
npm run report:quality

# 6. Audit packaging manifests & build Windows/Linux releases
node package_audit.js
npm run dist:dir && npm run patch:exe && npm run dist:portable && npm run dist:setup
```

## Change Rules for Agents

- Every bug fix must include a focused regression test in `Tests/unit/`, `Tests/integration/`, or `Tests/e2e/` that reproduces the failure before the fix and passes afterward.
- Never claim a build or test passed without executing it and observing exit code `0`.
- When optimizing hot paths, record before/after measurements using `npm run test:perf` and confirm 100% pass on `npm run test:quality`.
