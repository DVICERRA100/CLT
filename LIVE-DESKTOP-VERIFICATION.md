# Desktop live builder: verification and limits

Status: desktop acceptance passed on the frozen v3.1 build. Independent desktop and plain-language reviews report no remaining material issues.

## Implemented interaction

The canvas stays central, with no empty inspector or startup material-saving popup. Selected boundaries use compact construction and support-role controls; exact movement, stretch, split, mixed sections and source detail remain available. Drawing tools expose Exact… and Enter directly. Local concerns use small markers; translucent changes carry a selectable Proposed label. General structural uncertainty appears once as Structure unverified, with a direct route to its actual explanation.

Live assistance evaluates the edited/selected boundary. A partial boundary no longer turns unrelated floor panels. Closed rooms prefer closed CLT proposals; construction swaps with no measured layout/material benefit remain requested options. The fixed live strip and asynchronous analysis retain the camera. Architectural choices expose material/member/room-outline tradeoffs, temporary Original/Proposed/Overlay, direct acceptance, Save, Later and Dismiss.

Eligible automatic corrections change only floor-panel direction after a genuine new geometry/construction edit. They preserve all architecture, room outlines, source support identities, requirements and locks; they cannot add members, lengthen the longest floor blanks or introduce unresolved relationships/conflicts. Assignment/purchase improvements may add modeled cuts, which are displayed. The session rebuilds proof before accepting and folds the correction into the initiating edit's Undo. Rapid edits and selections are guarded by current signature, revision and transaction token.

Initial loading, imports, restored alternatives, Undo/Redo, explicit panel-axis choices and Fixed mode preserve exact design state. Required source stock-fit concerns remain visible even on a different editing floor. An independently verified panel-direction correction can be accepted directly; it does not silently rewrite an imported or fixed design.

Proposed comparison displays the candidate's own findings. A repaired candidate has no original red stock-failure markers; Original, Overlay and cancellation restore current-house findings. The current-house failure count stays explicitly labeled until acceptance. Apply clears the actual failure; Undo restores the exact original and its concerns.

New placement resolves each enabled-snap axis to an alignment/nominal panel-module guide or the chosen grid. Native drop and click at the independently reported pointer position both export exactly [108, 184] inches; disabled/Alt placement remains free. Existing movement/stretch keeps magnetic guides so an untouched imported support anchor is not rounded to a different grid line. Native column drag from Proposed returns to the actual baseline before placement and preserves the camera/floor; one Undo restores that baseline.

## Concrete measurements

- Real stock-fit correction: a 30×18 ft, two-floor Length layout has three unassigned floor blanks. Adding a 10×6 ft room triggers Width layout; the three blanks fit sourced stock, longest blank falls from 351.75 to 207.75 inches and actual stock cut count rises by five. One Undo restores the pre-room project and original direction; Redo restores corrected geometry and quantities.
- Real purchase comparison: a 216×180 inch, two-floor layout reduces sourced purchase volume by 18,975 in³ (10.98 ft³) with unchanged stock-panel count, one additional cut and unchanged architecture/member counts. No labor, hardware or dollar saving is inferred.
- Real architectural proposal: a 30×9 ft enclosed room across a 30×18 ft, two-floor house offers a closed CLT boundary. The modeled longest floor blank falls from 207.75 to 103.875 inches, with seven additional stock panels and ten additional cuts. This is a geometric construction tradeoff, not a verified structural solution.

## Acceptance evidence

Final real desktop regression: **60/60 passed**, with zero JavaScript/unhandled errors. Canvas/native snapping/retained gestures: **37/37 passed**. Independent fresh desktop review: **12 recorded journeys passed**, with zero page/console errors and all owned browser contexts closed. Plain-language review independently verified automatic correction, Fixed/imported status, candidate markers, concise context and conflicts. See [final release evidence](qa/live-desktop-release/results.json), [first-time review](qa/live-desktop-independent/REPORT.md) and [language review](qa/live-desktop-language/review.md). Evidence is collected in:

- `qa/live-desktop-regressions/`: real desktop controls, automatic material corrections, exact source imports, local relevance, A/B, native palette drag, attention, drafts and alternatives.
- `qa/live-desktop-independent/`: first-time desktop interaction, before/after screenshots and exported project comparisons.
- `qa/live-desktop-language/`: independent plain-language review and rendered context/error/limits checks.
- `qa/live-desktop-release/`: full underlying Node suite, source/foundation audits, frozen runtime hashes and selected final screenshots.

The full 361-test Node suite passed after the model/assistance/session work. The subsequent new-placement snapping change passed a focused 50-test canvas/viewer suite; the final app comparison/status changes receive fresh browser checks. Seven foundation tests and the joint-source audit passed. All ten protected JSON/joint hashes and five bundled source PDFs are preserved. The final browser run verified 60 production/data/PDF hashes unchanged and 16 directly served runtime assets matching disk; the portable release additionally pins 58 runtime/source files.

The portable ZIP retains source, tests, data, original PDFs, JSON/text evidence and selected current screenshots. The full historical/current screenshot gallery remains in the producing workspace; it is excluded from the bundle to keep the source ZIP below 20 MB.

No mobile implementation or browser testing was performed in this pass. The local preview remains http://127.0.0.1:4173; no public deployment or push is authorized.

## Limits that remain

Stock fit is geometric compatibility with the sourced catalog, not structural capacity. Beams, posts and framing use stated concept assumptions unless an exact imported source section is retained. LoadChainComplete remains false; no active whole-building load/span screening verifies strength, bearing, transfers, connections or foundations. Proposals remain unverified engineering concepts.

Room areas are gross polygons. Unchanged outlines do not establish unchanged clear usable area after wall-thickness or member changes. Hard locked/minimum-area and keep-open intent is preserved using the current model's defined geometry, not a new usable-area solver.

Openings require separate source-applicable modification logic. Recess/balcony access flags do not fabricate doors or machining rules. Hardware, timber procurement, fabrication approval and prices remain unknown. Quantity/cut changes are actual model results; blank lengths are not saw travel. Bounded comparisons are not a claim of a global optimum or supplier quote.

The Sterling catalog, joint records and original PDFs remain intact. Their verified provenance does not approve this whole building, establish local code compliance or verify supplier availability.

## Selected current screenshots

- [Roofed carriage house](qa/live-desktop-release/builder-main.png): persistent whole-house canvas, covered balcony, no empty inspector.
- [Local CLT comparison](qa/live-desktop-release/builder-comparison.png): actual shared Y6 boundary, longest floor blank 17′ 3¾″ → 11′ 7⅞″, +6 stock panels / +10 cuts, unchanged members and room outlines. This differs from the full-width 30×9 ft comparison above; both are actual measured cases.
- [Automatic correction](qa/live-desktop-release/builder-automatic.png): three blanks now fit stock, with five additional cuts visible after drawing.
- [Selected boundary](qa/live-desktop-release/builder-selected-wall.png): contextual construction controls with advanced detail collapsed.
- [Repaired Proposed layout](qa/live-desktop-release/builder-stock-repair-proposed.png): candidate markers clear while current-house status remains until acceptance.

A selected retained-support canvas tag still exposes its exact source ID; the independent desktop reviewer records this as a minor observation. Type/floor and exact source fields remain available in the contextual inspector. No material experience blockers remain.
