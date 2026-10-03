# Sterling House Builder — current-state audit

**Historical pre-fix audit.** All eight findings below were subsequently
implemented and independently rechecked on October 3. See
[the resolution and final evidence](AUDIT-RESOLUTION.md). The original findings
and reproductions remain here as the record of the state before those fixes.

Audit date: October 3, 2026. Scope: read-only investigation of the current on-disk application and live local browser. No implementation or production-source changes were made during this audit. New files are audit scripts, logs, screenshots, and this report. Browser work used isolated contexts/sessions so existing user studies were not replaced.

## Current state

The app boots and is a substantial, functioning v3 builder, not an unfinished HTML shell or a labels-only refresh. It is running at **http://127.0.0.1:4173** from `./visualizer`. The original October 1 source remains a separate recoverable checkpoint.

All planned main modules are present: architecture, construction bridge, canvas, interface, assistance worker, persistence, and a later atomic-session module. The interface and completion artifacts have later October 2 modification times than the interrupted implementation-worker messages. The current disk contents therefore supersede the assumption that the usage-limit interruption left the entrypoint missing.

`REBUILD-INTENT.md` exists (about 15 KB) and records goals, ownership, schemas/APIs, constraints, engineering limits and acceptance journeys. `BUILDER-VERIFICATION.md` and `qa/builder-release-evidence.json` also exist and call the release complete/ready. Fresh testing confirms their implemented core, but the eight findings below mean that the **full agreed experience is not complete**. Green tests cover the implemented subset; they do not prove every original acceptance requirement.

## Severity-ranked findings

Priorities here concern completion of the agreed product experience. P1 means a material missing integration or acceptance capability; P2 means a narrower behavior gap; P3 means a usability or clarity defect. No P0 boot failure or demonstrated corruption of a valid saved house was found.

### P1 · Imported support assemblies are preserved but cannot be selected or edited

**Reproduce:** Import `qa/rebuild/design-support.json`, choose Floor 1 and Top, then click a visible beam/post. The source contains four legacy support assemblies. The new inspector lists only the four exterior walls; clicking the tested imported post leaves the title “Build in the model” and selects no object.

**Observed:** The entire imported shell exactly matches the original fixture, and the quantities are preserved. The problem is editing integration, not lost import bytes. The legacy members stay in `shell.supportLayout`; they do not become selectable architectural objects. Canvas physical picking handles architectural IDs and exterior edges, then falls back to rooms/zones. It does not resolve these legacy support IDs.

**Impact:** An existing v2.7 study can be opened and counted but cannot be continued coherently in the new selected-assembly workflow. Retaining useful legacy support editing is only partial.

**Evidence:** `qa/audit-2026-10-03/import-probe-results.json`, `legacy-support-import-not-selectable.png`; `visualizer/builder-canvas.mjs:199–210`, `builder-app.mjs:103–107`.

### P1 · The current house has no complete roofed/whole-building inspection mode

**Reproduce:** Load the two-floor carriage example, edit the roof/recess, select Floor 2 with lower-floor context, and try Home/cube views. The roof and gables remain hidden. Building → “Open detailed panel workbench” opens a separate study: in the isolated audit it showed the default one-story shell instead of the current two-story recessed carriage house.

**Observed:** Builder mode always suppresses roof/gable pieces; its setters always use builder-floor mode with `roofVisible:false`. Roof, recess, balcony, custom-footprint and joint geometry still exist and contribute to actual quantities. The legacy workbench has separate storage and receives no current-project transfer. Its reader also rejects the new `sterling-house-builder-v3` export, so downloading the current house does not provide a direct manual handoff.

**Impact:** The user can change roof settings and quantities but cannot visually inspect the complete resulting house and retained joint details as the same model in the promised persistent workspace. The fallback does not inspect the current builder study.

**Evidence:** `carriage-cutaway.png`, `legacy-opens-different-house.png`, `probe-results.json` (`legacy_inspection_handoff.sameShell:false`; builder two floors, legacy one); `visualizer/viewer.mjs:29–35`, `builder-canvas.mjs:316–329`, `builder-app.mjs:115–117`.

### P1 · Unresolved structural findings lack persistent spatial markers

**Reproduce:** Load the carriage example, select the shared Floor 2 boundary, switch to Beam + posts and set bearing intent to Candidate support. Clear selection, open Review, and snooze the recommendation cards. Review correctly retains “Candidate support needs a transfer strategy,” with the specific wall ID and unresolved panel spans/load transfer. The model has no persistent marker identifying that unresolved location.

**Observed:** Findings flow into the review count and drawer, not into canvas annotations. The canvas draws rooms, zones, snapping, transient invalid-placement feedback and manually requested comparison ghosts. It has no finding/concern annotation interface. After the targeted repro, overlay text contained only the Living/Bedroom labels despite the specific unresolved support finding. Automatic recommendation arrival also does not itself show a spatial proposal; ghost geometry appears after Compare.

**Impact:** Snooze preserves textual review but fails the explicit requirement that unresolved structural concerns remain spatially marked. The user must reopen Review and manually select a boundary to locate a concern. Invalid-placement red previews and stock-failure coloring should not be confused with a persistent structural review layer.

**Evidence:** `support-concern-unmarked.png`, `marker-probe-results.json` (`wallId:wall-17`, popup hidden, support finding retained); `visualizer/builder-app.mjs:119–164`, `builder-canvas.mjs:89–119,338`.

### P2 · Dismissed recommendations reappear unchanged after reload

**Reproduce:** Dismiss all three nearby-footprint recommendations, verify the popup disappears, then reload without editing the house.

**Observed:** The saved physical project was byte-equivalent before/after reload, but the same proposal ID (`assist-dimensions-n7ncd7`) and title reappeared. Dismissal/snooze maps exist only in the in-memory recommendation session; the project store saves the draft and variants but not attention state. Same-session dismissal across unrelated edits is tested and works.

**Impact:** The promised “unchanged dismissed suggestions don’t nag” behavior does not survive normal recovery/reload.

**Evidence:** `dismissed-proposal-returned.png`, `probe-results.json`; `visualizer/builder-app.mjs:16`, `builder-assist.mjs:285–306`, `builder-store.mjs:8,38–45`.

### P2 · Palette-to-canvas column drag/drop is not connected

**Reproduce:** Drag the Column palette button into the house. No column is added. Clicking Column and then clicking a placement point works, and the placed column can be moved.

**Observed:** The canvas has a drop receiver for `application/x-sterling-tool`, but the palette button is not draggable and the app supplies no drag-start payload. Audit counts stayed at zero columns after the palette drag.

**Impact:** The requested game-like palette drag/drop mode is missing, although the alternative placement/editing path is functional. This is a disconnected feature fragment rather than a completely unimplemented column model.

**Evidence:** `probe-results.json` (`draggable:null`, columns 0→0), `after-column-palette-drag.png`; `visualizer/index.html:19`, `builder-canvas.mjs:302–313`.

### P2 · Mobile inspector covers the geometry being edited

**Reproduce:** At 390×844, choose Top and select the right exterior wall. The fitted footprint spans approximately y=383–573; the inspector begins at y=412 and occupies 397px of a 662px-high canvas. Change the wall to Beam + posts.

**Observed:** Most of the selected wall and room interior are beneath the inspector. The model does not refit to the unobscured area. Closing the inspector reveals the result, but interrupts direct visual editing.

**Impact:** The mobile controls function, but the persistent model loses its practical role as immediate feedback while the user changes construction.

**Evidence:** Independent first-time review, `independent/22-mobile-top.png`, `independent/23-mobile-selected-wall.png`, `independent/24-mobile-construction-edit.png`. This was narrow Chromium viewport testing, not a physical phone.

### P3 · Mobile recommendation action targets are too small

**Observed:** At 390×844, Compare measures about 43×20px, Later 26×20px, and Dismiss 37×20px. These actions demand much more precise pointing than the neighboring drawing tools.

**Evidence:** Independent rendered-button measurements and `independent/22-mobile-top.png`. Physical touch accuracy was not evaluated.

### P3 · Recommendations need a clearer design explanation

**Observed:** The initial stock recommendation omits proposed dimensions, the edge that would move, and the expected benefit until comparison is opened. Beam comparison feedback includes technical language about an applicable transverse bearing line and repeats a paragraph in the tested two-room case. Review exposes `NOT_EVALUATED` directly.

**Impact:** First-time users must interpret calculation terminology before understanding what would change and why. The tested beam comparison honestly disclosed no floor-bay or cut-length benefit and additional members; the recommendation did not make the reason for considering that tradeoff clear.

**Evidence:** Independent review and `independent/01-first-desktop.png`, `independent/11-review.png`, `independent/12-comparison.png`. This is a clarity finding, not evidence of incorrect quantities.

## Capability classification

| Requested capability | Current classification | Evidence / practical scope |
| --- | --- | --- |
| Persistent canvas, compact tools, contextual inspector | Functional | Fresh boot and independent UI journey; no wizard gate. |
| Rooms and individual walls; shared-wall topology | Functional | Real drag and exact-entry journeys; one shared boundary; independent numeric material checks. |
| Different layouts per floor | Functional | Separate room arrays/IDs; edits do not change the other floor. |
| Framing / CLT / beam-post / beam-CLT / mixed toggles | Functional for new architectural boundaries | Identity/endpoints/room membership preserved; actual solids and material classes change. Imported support entities are the P1 exception. |
| Move/stretch/split, exact dimensions, snapping/Alt, columns/zones | Functional core, partial requested input modes | Mouse/touch and exact commands pass; palette column drop is missing. |
| Floor cutaway, lower context, cube presets, free orbit | Functional | Display does not change physical project or selected editing floor; whole-building inspection is missing. |
| Roof/recess/balcony/L/stepped geometry, stock/joint engine | Functional engine, incomplete new inspection UI | Existing physical tests and imports pass; roof is hidden in all builder views and detailed legacy inspection is a separate study. |
| Automatic alternatives | Functional bounded worker analysis | Recomputes off the main thread; actual CLT/framing/timber/panel deltas. Full transverse candidate bearing lines can change real panel bays; arbitrary partial boundaries do not imply span reduction. |
| Spatial assistance | Partial | Manual changed-part ghost comparison and conflict previews work; persistent unresolved-finding markers and automatic affected-location highlighting are missing. |
| A/B, Apply, Undo, Save alternative | Functional | Baseline preserved during preview/save; Apply is atomic; Undo restores original. Current-signature guards reject stale proposals. |
| Snooze / Dismiss | Functional within the current session, incomplete recovery behavior | Findings remain in Review; dismissal returns after reload and concerns lack the promised spatial markers. |
| Variants, refresh, restore original, JSON import/export | Functional | Fresh isolated browser and storage tests pass; actual v2.7 physical shell imports remain exact. |
| Source integrity and honest engineering limits | Functional | Protected data unchanged; stock fit is separate from capacity; structural approval false. No price or hardware basis invented. |
| First-time mobile usability | Partial | Controls function without horizontal overflow, but the inspector hides the edited geometry and recommendation targets are small. |

## Fresh verification results

| Check run on October 3 | Result |
| --- | --- |
| `npm test` | 300 passed, 0 failed |
| Independent model/build acceptance files | 20 passed, 0 failed |
| Python foundation/schema tests | 7 passed |
| Joint schema/semantic/source audit | Passed |
| Protected dataset and joint-rule SHA-256 comparison | 10/10 unchanged |
| Integrated desktop/mobile browser journey | 11 checks passed |
| Additional interface regressions | 4 checks passed |
| Isolated canvas gesture suite | 17 checks passed |
| Targeted audit probes | Five integration/behavior gaps reproduced; actual legacy shell import exact |
| Independent first-time desktop/mobile and plain-language review | Three additional usability findings; core desktop editing and compare/apply/Undo independently worked |
| Uncaught JavaScript exceptions in those browser journeys/probes | None observed |

Existing source PDF provenance hashes are also exercised by the foundation suite. No new online source-freshness, site/code, or licensed engineering assessment was performed or claimed.

Logs and fresh screenshots are under `qa/audit-2026-10-03/`. The browser suites exercised visible controls in isolated contexts, and the canvas suite used its separate harness for exact pointer/camera assertions. Audit probes deliberately checked behaviors outside the release suite rather than inferring completion from test totals.

## Independent review

A separate Astra extra-high reviewer used fresh browser sessions and minimal task context to check the first-time desktop/mobile experience and plain-language feedback. It independently exercised room drawing, shared boundaries, all five construction types, shared-wall movement, column placement/movement, floor/view independence, named variants, reload/export, and recommendation compare/apply/Undo. Those desktop paths worked. It found the mobile occlusion, small action targets, and unclear recommendation language recorded above.

Its full report, coverage limits, screenshots and UI-created house export are under `qa/audit-2026-10-03/independent/REPORT.md`. Both isolated reviewer sessions were closed. There was no usage-limit blocker. Per-worker Fast selection is not exposed by the delegation tool and was not claimed.

## Intentional limits, not newly discovered failures

This remains a conceptual geometry/material builder. Capacity, active load/span screening, member sizing, connections, foundations, complete load paths, fabrication approval, prices and hardware are unverified. Stock fit is not safety or quote readiness. Diagonal boundaries and door/window opening design are unsupported. Generic framing/beam/post sections are explicit assumptions; source-applicable catalog/joint rules remain distinct. Native Safari, real touch hardware and simultaneous multi-tab editing were not evaluated by this audit.

## Recommended next implementation order

1. Integrate imported supports and whole-house inspection with the same current project.
2. Add the persistent spatial finding layer and proposal-location highlighting.
3. Fit mobile geometry to the visible editing area; enlarge recommendation actions and explain spatial changes in plain language.
4. Persist recommendation attention state and connect the column palette drag interaction.
5. Add regression tests for these original-intent gaps and independent UX findings.

These are audit recommendations only. No fixes were applied in this pass.
