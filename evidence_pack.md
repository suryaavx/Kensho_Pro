# Kensho Pro 1.2.3.2 — Engineering & AI Lifecycle Evidence Pack

**Project:** Kensho Pro (`1.2.3.2 Stable`, Build `o42r6a5nbgxe002026`)  
**Repository / Publisher:** Kensho Studio (`textportdocx.in`)  
**Platform:** Windows x64 (Portable EXE & NSIS Setup EXE) & Linux x64  
**Verification Status:** **137 / 137** automated tests passing · **44 / 44** packaged files verified in `app.asar`

---

## 1. Development Lifecycle Stages

| Stage | Focus Area | Key Engineering Deliverables | Verification |
| :--- | :--- | :--- | :--- |
| **Stage 1: Architecture & Baseline** | Re-base from `1.2.3` source, preserve UI themes & all 31 SolidWorks controls | Organized SolidWorks CommandManager into 5 functional tabs + `All Tools`; created `package_audit.js` automated pre-build & post-pack ASAR auditor | `SUITE 56–57` passing |
| **Stage 2: GPU & 3D CAD Acceleration** | Fix 9 FPS lag, z-fighting color overlap, and missing STEP AP214/AP242 colors | Built `gpu_engine.js` with zero-copy WebGL2 (`#sw-gl-canvas`), NVIDIA/AMD high-performance D3D11/Vulkan backend, `POLYGON_OFFSET_FILL`, 3-point lighting, VBO caching, live FPS HUD, deep STEP color chain traversal, and 3D right-click menu | `SUITE 58–61` passing |
| **Stage 3: Deep Audit — PDF Zoom, Compare & Conversions** | Eliminate PDF zoom buffering/glitching and audit all Compare & Conversion pipelines | Fixed 21 verified bugs across `editor.js`, `pro.js`, `app.js`, `ui_ribbon.js`, `worker.js`, `dxf_compare_core.js`, `dxf_engine.js`, `cam_engine.js`, `cad_kernel.js`, `cad3d_engine.js` (ultra-HD 2.5×–3.5× `#ehq` vector tile with 120 px overscan, full-coverage mipmap diff scan, Curtain pan sync, Blink mip cache, PDF→DXF clip-rect/CTM fixes, DXF→PDF HATCH/CIRCLE/TEXT fixes, EXIF+14,400 pt Image→PDF, Gerber polygon/rotation fixes, 3D→DXF deduplication) | `SUITE 62` passing |
| **Stage 4: Day-1 Security Hardening Sprint** | Remediate all 7 findings from independent static security audit | Restored Linux Chromium sandbox by default; added centralized `assertTrustedIpcSender(e)` & read/write path allowlists; enforced `sandbox: true`, `webSecurity: true`, navigation lockdown & strict CSP; eliminated DXF `innerHTML` injection; added HTTPS host-allowlist & schema validation on `check-update`; enforced 250 MB & 2-job concurrency quotas on external converters; committed `package-lock.json` | `SUITE 63` passing |
| **Stage 5: UI/UX Loading Animations** | Integrate dotted thought-orb indicators | Ported `Jakubantalik/thinking-orbs` (v0.3.2, MIT) into standalone offline `thinking_orbs.js` (9 states × 2 tuned sizes, theme-aware, 0% idle CPU); wired into `splash.html`, `#rp-load`, and `#rp-stage-loader` | `SUITE 64` passing |
| **Stage 6: Boot Speed & Pen Tool Fixes** | Cut Portable boot latency and fix zoomed Pen drawing | Fixed `#ehq`/`#eov` z-index stacking (`1 < 2 < 4`); upgraded PDF & Compare Pen tools to midpoint quadratic Bezier curves with point thinning, right-click guard, pointer capture & `pointercancel`; switched Portable EXE to fast `normal` compression, non-transparent splash, 120 ms hold, and `defer` script loading | `SUITE 65` passing |
| **Stage 7: Packaging & Release Readiness** | Windows Portable + NSIS Setup + Source Repo + `AGENTS.md` | Fixed `patch_exe.js` (`resedit` v2 ESM/CJS), `build_setup.js` (`makensis` cache + `NSISDIR`), verified `app.asar` contents, and compiled signed-structure Windows x64 Portable (`117 MB`) and Setup (`133 MB`) executables | `137 / 137` tests + `44 / 44` ASAR audit |

---

## 2. Capabilities Demonstrated
- **Cross-Domain Engineering Kernels (100% Offline):** PDF.js + pdf-lib vector editing, AutoCAD ASCII/Binary DXF & DWG bridge, RS-274X Gerber / Excellon / IPC-D-356 PCB CAM + IPC DFM, and native STEP AP214/AP242 + parametric 3D CAD.
- **Hardware-Accelerated Rendering:** Zero-copy WebGL2 3D viewport (`gpu_engine.js`) with native ANGLE D3D11 (Windows) / Vulkan (Linux & `--vulkan`) plus viewport-tiled ultra-HD PDF vector sharpening (`#ehq` / `#hq`).
- **Defense-in-Depth Desktop Security:** Sandboxed Electron renderer, strict CSP, IPC origin/frame/path allowlists, XSS-safe DOM construction for untrusted engineering metadata, SSRF-hardened update checks, and bounded conversion subprocesses.
- **Automated Quality Gates:** 137-suite regression harness (`tests/v21_test_suite.js`), syntax verification across all JS modules, and pre-build / post-pack ASAR integrity auditing (`package_audit.js`).

---

## 3. Models & AI Tooling Used
This project was engineered and audited using a multi-model AI-assisted workflow:
- **Architecture, Implementation, Debugging, Optimization & Release Packaging:** Codex (autonomous agentic coding, multi-file static/runtime auditing, automated test authoring, and Windows x64 Electron/NSIS compilation in Linux VM).
- **Independent Day-1 Security Assessment:** GPT / Codex static security audit report (7 findings across Electron sandbox, IPC authorization, CSP, DXF XSS, SSRF, conversion DoS quotas, and lockfile reproducibility — all 7 remediated and covered by `SUITE 63`).
- **Verification & Tooling:** Node.js v18, Electron `45.4.1`, `electron-builder` `26.18.1`, NSIS `3.0.4.1`, `resedit` `2.0.3`, `pdfjs-dist` `6.5.438`, `pdf-lib` `1.17.1`, and `thinking-orbs` `0.3.2` (MIT).

---

## 4. Runnable Release & Setup Instructions

### Option A: Windows Installer (Recommended — 1–2s Boot)
1. Download and unzip `KenshoPro-Setup-1.2.3.2-win-x64.zip`.
2. Run `KenshoPro-Setup-1.2.3.2.exe` and complete the setup wizard.
3. Launch **Kensho Pro** from the Start Menu or Desktop shortcut.

### Option B: Windows Portable Executable (No Install Required)
1. Download and unzip `KenshoPro-Portable-1.2.3.2-win-x64.zip`.
2. Run `KenshoPro-Portable-1.2.3.2.exe` directly from any folder or USB drive.

### Option C: Run & Verify From Source
```bash
git clone <your-public-github-repo-url>
cd kensho-pro
npm ci
npm test                  # Runs all 137 automated verification suites
node package_audit.js     # Verifies all 44 required runtime & installer files
npm start                 # Launches Kensho Pro in Electron
```
