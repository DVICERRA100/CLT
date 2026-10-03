# Live desktop browser regression QA

This is the current desktop journey runner for the live building pass. Historical audit/mobile probes remain under their original directories and are not run here.

Run against the existing preview on port 4173 from the repository root:

```sh
node qa/live-desktop-regressions/browser-regressions.mjs
```

Or run `npm run test:browser` from `visualizer/`. Chrome needs the authorized sandbox escalation in this execution environment. The runner exits nonzero on failed assertions, uncaught JavaScript errors or recorded unhandled rejections. Output defaults to `final/`; use `STERLING_QA_OUTPUT='./calibration-name/'` to preserve a separate run. `STERLING_QA_ONLY` selects matching suite titles.

Every browser context is fresh. Existing user profiles, local drafts and alternatives are never opened. A Playwright route adds read-only lexical observers to the actual fetched app module; it does not replace UI logic, the worker, analysis replies, catalog, joints or construction builds. All project changes, layout mode choices, attention, A/B, applying/saving fixes, downloads and history use actual visible controls. Optional collapsed exact details are opened through native summary controls.

Desktop sizes are 1440×900, 1920×1080 and 1280×800. This pass contains no mobile tests. Assertions cover first-launch geometry and stationary analysis, real automatic panel correction and quantity downloads, atomic Undo/Redo, fixed/explicit-axis/refresh exclusions, real pending-worker races, native two-floor rooms and shared boundaries, construction choices and wall gestures, immediate conflicts, imported/Fixed manual stock-fit status and persisted quiet attention, spatial local fixes, compact A/B, evidence, direct acceptance and recovery, legacy source supports and complete current-house roof/recess/balcony/gable/joint/nonrectangular geometry.

`find-auto-correction-fixture.mjs` rebuilds three source-positive fixtures using the actual `data/panels.json` and `visualizer/joints.json`. The browser uses portable originals and creates the initiating room by native dragging. Those fixtures are not fake worker replies or test-only proposals:

- `fixtures/positive-stock-repair.json`: 360×216in, two occupied floors, length panel direction and locked footprint. Adding a room from `[24,24]` to `[144,96]` provides a real width-direction correction: three unassigned panels become assigned, longest blank 351.75→207.75in, complete 39-panel stock takeoff. Baseline purchase is unavailable; no purchase saving is claimed.
- `fixtures/positive-purchase-improvement.json`: 216×180in with the same initiating room. Both layouts fit stock; actual purchase is 2,010,844→1,991,869in³. Longest blank falls 207.75→171.75in. One additional cut and 99.75in more aggregate floor blank length are explicit tradeoffs.
- `fixtures/positive-purchase-and-blank-improvement.json`: additional bounded engine exploration at 216×144in. It is retained as source-positive engine evidence, not counted as a separate browser journey.

`fixtures/history/` preserves the initial exploratory artifact. Calibration directories preserve preliminary results. `frozen-first-conflict-location-mismatch/` retains the initial frozen attempt with the old conflict-message assertion; `frozen-preview-outage/` retains the interrupted preview-server run. They are not final acceptance evidence.

**Final acceptance: 60/60 checks, zero uncaught JavaScript errors or unhandled rejections, 26 screenshots.** See [REPORT.md](REPORT.md) and [final/results.json](final/results.json). All 60 production/data/source-PDF hashes remained unchanged; all 16 directly served runtime assets matched. The immutable snapshot is [final/source-runtime-hashes.json](final/source-runtime-hashes.json). The runner exits nonzero if tracked production changes during verification. No mobile tests are included in this pass.
