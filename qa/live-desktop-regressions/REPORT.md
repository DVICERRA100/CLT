# Live desktop regression report

The live desktop pass follows `LIVE-DESKTOP-INTENT.md` in the active October 2 project. QA owns only `qa/live-desktop-regressions/`; no production changes were made here.

## Current verification status — homeowner interface v3.2 (2026-10-03)

`homeowner-journeys.mjs` passed **8/8 journeys with 0 page errors** in desktop Chrome at 1440×900 against the live preview (`journeys/results.json`, screenshots in `journeys/`). Covered: every starter house opens buildable; front/back, full/part porches, L/stepped/box outlines and six typed resizes on a house with rooms, never refused; every slider at both ends applies and never sticks in Previewing; carriage house × gable/hip/shed/flat × 1–4 floors × back porch ends in a house or a house-terms question with Undo; a room added by type; no builder vocabulary on the design screen; all homeowner text ≥ 12 px and ≥ 4.5:1; the design package holds plans, rooms, parts and the engineer checklist; builder-view locks are listed, badged on the plan and cleared by Reset all. Unit tests: 385/385 when run one file at a time. Under heavy parallel load one solver test can flip because the construction search uses wall-clock budgets; see the audit.

## Previous: customizer with automatic construction (v3.1)

### Verification status — customizer with automatic construction (2026-10-03)

Per the user's direction, the person designs the house and the app decides how it is built (`visualizer/builder-autobuild.mjs`). The runner was rewritten around that behavior and passed **33/33 checks with 0 uncaught errors**. Journeys that tested manual construction choices (Fixed panel direction, wall-type proposals, user-placed columns) were retired, because those choices no longer exist in the main flow. Builder overrides are covered in their own journey. The runner found two real bugs, both fixed: drawing an open area over the app's own posts was rejected, and resizing could leave the app's supports in invalid positions.

## Previous: three-panel UI before automatic construction (historical)

The builder moved to three fixed regions: the **Your house** panel on the left (settings that apply immediately), the model in the middle (Whole house / Floor N tabs, floors cut at 4 ft), and the always-visible **panel order** on the right (stock panels by SKU, suggestion card, concerns, downloads). The runner was ported to those controls without dropping assertions:

- The floor dropdown and cutaway toggle became `[data-level]` tabs. The settings drawer became `#houseBody`: floors are radio buttons, settings apply without a submit button, and `select[name=floorRun]` replaces `#layoutMode` (auto, or a fixed length/width).
- The Quantities and Review drawers became `#resultsSummary` and `#resultsDetail`. Stock-fit status is asserted in `#resultsSummary`, and the wall role is a checkbox.
- The selection editor (`#selectionCard`) opens on selection, with no inspector toggle. "Save as a version" moved into the suggestion's Details panel, and opening a saved version closes the File menu.
- First launch now asserts that the canvas holds at least half the width, with the panel order beside it, instead of 95% width with a slim strip. Startup may offer only a measured stock-panel saving, never a generic panel-turning fix.

The port surfaced three real app bugs, all fixed before the final run:

- A hidden suggestion card kept stale Apply and quiet buttons in the DOM.
- Columns, posts and walls could not be clicked in floor views, because the plan cut clipped away the faces a ray from above would hit.
- Automatic-correction notices could fall below the fold when something was selected.

The final run passed **60/60 checks** with **0 uncaught JavaScript errors**, across fresh contexts at 1440×900, 1920×1080 and 1280×800, and captured 26 screenshots (not committed). All 60 tracked production/data/source-PDF files kept their hashes during the run, and all 16 fetched runtime assets matched.

| Frozen file | SHA-256 |
| --- | --- |
| `visualizer/index.html` | `0ddca728caae949bac8b16a6a8810851ce28250bdd13c626ed784543d9898de3` |
| `visualizer/builder.css` | `6a0fefde5153f2611208cfae08836bad3f4f3f8e17fd7e529dfc65743ac81a18` |
| `visualizer/builder-app.mjs` | `e9f11b694db20a99ae3cfb4eb7ba2a35d8cf71cdd4b8d5e3e0fb9dcdfda3400b` |
| `visualizer/builder-canvas.mjs` | `27a6b0b1c3c85d255f686397f1e0fb192df7c9d277cf1880ebccc05550cda6b8` |
| `visualizer/viewer.mjs` | `249edff072fcf0e77d718215cf6a71a9c555360eca159d20a368cc1a342938cd` |

## Previous UI verification (historical)

This section describes the pre-redesign drawer UI. Its `final/` result files were replaced by the run above; the originals are in git history at commit `1c46396`.

The authoritative frozen run passed **60/60 checks**, with **zero uncaught JavaScript errors or unhandled rejections**, across 16 fresh browser contexts at desktop sizes 1440×900, 1920×1080 and 1280×800. The completed runner exited 0. It captured 26 screenshots and actual portable-project/quantity downloads. No production files or user browser storage were edited by QA.

- [Final results](final/results.json), [source/runtime hashes](final/source-runtime-hashes.json) and [complete log](final.log).
- [Automatic three-panel repair](final/automatic-stock-repair-live-workspace.png), [native room creates a live measured CLT proposal](final/live-measured-clt-ghost-after-native-room.png), [same house with roof/recess/balcony/gable/joints](final/live-desktop-roof-recess-balcony-gable-joints.png).
- [Compact Overlay](final/compact-live-a-b-overlay-no-review.png), [repaired Proposed stock markers](final/manual-stock-proposed-no-baseline-failure-markers.png) and [single local placement conflict](final/native-keep-open-column-conflict.png).

All **60 tracked production/data/source-PDF files** retained their SHA-256 hashes throughout the run. All **16 directly fetched runtime assets** matched the filesystem snapshot. Every fresh context checked the original fetched app module before attaching the read-only observer. The final source snapshot exactly matches the first frozen full run; the QA assertion correction and preview restart required no production changes.

| Frozen file | SHA-256 |
| --- | --- |
| `visualizer/builder-app.mjs` | `02fbc12658a256b417d9b6c12a021d6cea1426700961d789d791b1606997951b` |
| `visualizer/builder-canvas.mjs` | `5dfe67c4629a8b070f3b2aebdf4484a75c1673840f80d3ff009b8280cc2d06fc` |
| `visualizer/viewer.mjs` | `9d41a9c1022eec70376384a6b436d176a6f1e43d2b0393619de4530b45117e09` |

Earlier calibrations are preserved separately. The first complete frozen attempt had 58 passes, one QA assertion mismatch and zero JavaScript errors: invalid placement correctly displayed a single local inline message, while the old assertion expected a separate global banner. The stronger final assertion verifies the actual message occurs once, preview is invalid, canonical project/quantities/revision/history remain unchanged, no duplicate banner/toast appears, and actual Undo/Redo recover the expected prior houses. See [preserved first frozen results](frozen-first-conflict-location-mismatch/results.json).

The next attempt was interrupted when the local preview server stopped responding during worker loading. It recorded 27 passes and a timeout before the next fresh page returned connection refused; [infrastructure evidence](frozen-preview-outage/results.json) and its [log](frozen-preview-outage.log) are preserved. That run is not acceptance evidence. The same read-only preview was restarted, and the entire suite then passed against the unchanged files.

The preview remains owned and running on port 4173 as PID **71648**, executor session **97823**, started with `node visualizer/server.mjs` from the active project. [Ownership metadata](preview-server.json) and [startup output](preview-server.log) are retained. No blockers remain.

## Real automatic correction evidence

The source-positive stock repair uses a 360×216in, two-floor project with explicit length panel direction and locked footprint. Import and initial analysis retain it exactly, including three unassigned floor panels. Native dragging creates a 10×6ft room from `[24,24]` to `[144,96]`. The actual worker chooses width direction, all three panels then fit, and the complete takeoff contains 39 stock panels. The correction notice is visible in the live workspace. Analysis does not move the camera. Downloaded quantities contain the corrected project immediately. One Undo reverses the room and correction together; Redo restores exact geometry and quantities, and refresh retains the corrected draft.

The second native room journey starts with a complete stock fit at 216×180in. Actual catalog stock purchase falls from 2,010,844 to 1,991,869in³ (18,975in³ less), and the longest floor blank falls from 207.75 to 171.75in. The correction preserves the entire architecture, requirements and support identities. It adds one cut and 99.75in aggregate floor blank length; this is a purchasing improvement with that explicit tradeoff. Exported current purchased area and full quantities reflect the correction. No capacity, price or fabrication approval is inferred.

Both fixtures use real engine builds and protected source catalog/joint data. No worker data or pipeline was fabricated. Detailed originals, initiating commands, candidates, deltas and analysis are preserved under `fixtures/`.

## Desktop journey coverage

- The opening house uses nearly the entire workspace, empty inspector stays closed, and the slim live assistance region remains outside the physical canvas. Worker start/finish preserve project, camera and usable viewport at all three desktop sizes. Global engineering uncertainty does not create spatial marker duplicates.
- An imported two-floor length layout retains three real unassigned floor panels. Floor 1 and Fixed mode show the persistent stock-fit issue and an explicit guarded Turn panels repair. Manual Apply assigns all panels, one Undo restores the exact imported project, and Later/Dismiss plus reload keep the required three-panel status visible without repeating the unchanged repair. Healthy startup has no generic axis suggestion. Whole-house stock comparison checks the actual native marker layer: Proposed has zero repaired stock failures, Original and Close have three, Apply clears them, and Undo restores them. The canonical required stock count remains three until Apply.
- Fixed direction prevents an otherwise eligible correction. Enabling automatic direction alone, explicit panel-direction choices, import, refresh, Undo/Redo and named restore preserve exact recovery.
- A real pending result is superseded by a second edit and fixed mode; it cannot correct the newer house. Selecting an actual wall during pending analysis preserves the initiating edit's same revision/signature correction and folded Undo.
- Native drawing creates adjacent rooms on both floors and a ground-floor keep-open region. One shared wall retains its ID, endpoints and room membership through framed, CLT, beam/posts, beam/CLT and mixed choices. Native body drag, endpoint stretch and Undo operate on the actual selected floor. An invalid column placement gives exactly one visible local keep-open conflict message, no duplicate global banner/toast, and preserves project, quantities, revision and actual Undo/Redo history.
- A native full-width enclosed room creates a measured closed-CLT proposal automatically. Actual translucent changed construction appears without opening Review. Choosing a genuine local support concern from another editing floor activates its owner floor and reveals a matching concise fix instead of an empty generic inspector.
- Original, Proposed and Overlay are compact live controls and preserve the working house, floor and camera. Detailed evidence expands explicitly. Native construction editing exits A/B and commits one undoable edit. Native Column palette dragging from Proposed also exits A/B, validates the actual baseline placement and restores the exact original with one Undo. Direct Use fix, Save alternative, downloads, refresh and named-original restore retain exact current/original/candidate projects.
- Real v2.7 support imports preserve the original shell and assembly/member identities through selection, exact section edit and Undo. The same carriage house retains actual roof, separate gables, recess, Floor 2 balcony, both occupied floors, keep-open garage and physical seams; real roof picking exposes source/panel/joint detail. L and stepped gable-roof outlines retain real roof and wall construction, joints, portable export and exact Undo. Custom-footprint gable closure is represented in wall geometry rather than separate `application:gable` parts.

## Limits

No mobile tests were run in this pass. Browser coverage is desktop Chrome with isolated contexts, not Safari or a hardware/device matrix. Real pending-work races exercise actual worker invalidation and focused reanalysis; lower-level transaction/assistance guard tests belong to the lead's aggregate suite. Scripted QA complements the independent first-time desktop usability review.

The engine verifies geometric stock fit and conceptual construction, not whole-building capacity or engineering approval. Load chains remain incomplete, active span screening is unavailable, and prices, hardware, opening modification and fabrication approval remain unresolved. The runner records SHA-256 hashes for production modules, styles, HTML, catalog/derived JSON, joint data and source PDFs before and after the browser run. Sixteen directly fetched runtime assets must match that filesystem snapshot; each fresh context also checks the actual fetched app module before attaching the read-only observer. Packaging belongs to the lead's release checks.
