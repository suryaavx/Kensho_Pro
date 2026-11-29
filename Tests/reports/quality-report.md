# Kensho Pro 1.2.3.2 (KENSHO-2026R2-1240) — Release Quality Report

Generated: 2026-11-27T04:40:14.948Z

## Release Quality Gates

| Quality Gate | Status |
| --- | --- |
| Existing regression tests (144/144) | **PASS** |
| New modular regression tests | **PASS** |
| Critical data loss / recovery integrity | **PASS** |
| File accuracy & round-trip (DXF/CAM/PDF/Excel) | **PASS** |
| Malformed input fails safely | **PASS** |
| Core end-to-end workflows | **PASS** |
| Memory stability in repeated tests | **PASS** |
| Offline operation (zero external CDN) | **PASS** |
| Packaging integrity (package_audit.js) | **PASS** |
| Windows Portable & Setup artifacts | **BUILT** |
| Linux clean-host verification | **RUN_ON_LINUX_TARGET** |

## Automated Test Suites

| Suite | Result | Duration (ms) |
| --- | --- | --- |
| Fixture Generation | PASS | 147.8 |
| Legacy Regression Suite (v21_test_suite.js) | PASS | 1058.3 |
| Modular Unit Tests (DXF/CAM/PDF/Excel/Compare) | PASS | 647.7 |
| Modular Integration Tests (Filesystem/Recovery/Export) | PASS | 488.8 |
| Modular E2E & Offline Tests (Launch/Workflows/Offline) | PASS | 1114.1 |
| Modular Performance & Memory Tests | PASS | 1441.8 |
| Packaging Integrity Audit (package_audit.js) | PASS | 89.7 |

## Performance & Memory Baseline

| Benchmark | Duration (ms) | Heap Before (MB) | Heap After (MB) | Delta (MB) | Notes |
| --- | --- | --- | --- | --- | --- |
| small_dxf_load_500 | 8.54 | 4.64 | 5.97 | 1.33 | entities=500 |
| medium_dxf_load_5000 | 38.2 | 5.97 | 13.08 | 7.11 | entities=5000 |
| medium_dxf_compare_1000 | 119.51 | 13.08 | 24.01 | 10.93 | diff_added=1000 |
| large_excel_compare_5000rows | 16.9 | 24.02 | 16.53 | -7.49 | changedCells=50 |
| repeated_pixel_diff_10x_256px | 53.42 | 16.53 | 16.77 | 0.24 | runs=10 |
| export_3d_4view_dxf | 15.98 | 16.77 | 15.52 | -1.25 | bytes=58618 |
