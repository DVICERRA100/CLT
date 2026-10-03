# Sterling builder — audit resolution

Completed locally on October 3, 2026. This pass implements all eight findings from `STERLING-AUDIT-2026-10-03.md` and closes the additional issues found by independent first-time desktop/mobile review. It does not introduce an engineering approval claim.

## Workspace, ownership and recovery

The active application remains `.`, served at `http://127.0.0.1:4173`. The October 1 directory is the original v2.7 checkpoint. The running server's working directory was confirmed before editing; no additional app fork was created. A pre-fix source checkpoint is retained at `../producer-workspace/2026-10-02/task/sterling-checkpoints/sterling-before-audit-fixes-2026-10-03.tar.gz`.

Six Sol 6.1 extra-high workers had independent ownership for support/model, canvas/viewer, interface/mobile, assistance/persistence, defect regression QA, and first-time desktop/mobile QA. The tool does not expose a worker service-tier setting, so per-worker Fast selection is not claimed. The durable contracts and acceptance requirements are in `AUDIT-RESOLUTION-INTENT.md`; the original full builder intent remains in `REBUILD-INTENT.md`.

Browser verification used isolated contexts. Existing user drafts and named variants were not opened or replaced. Source, catalog and joint-rule checks remain active; the original manufacturer PDFs are retained in the source package.

## Resolved behaviors

| Audited finding | Implemented behavior | Main evidence |
| --- | --- | --- |
| Imported support assemblies could not be selected or edited | Physical picking resolves the original source assembly ID and occupied owner floor. The inspector exposes exact span/position, beam section and each retained post's position/material/section, or CLT bearing-wall layup. Move, drag, edit, remove and Undo use validated atomic commands. Initial import bytes, member IDs and quantities remain exact; retained supports are counted once. | `qa/audit-resolution/final/imported-support-selected-moved.png`; source/model tests and native drag assertions |
| No full inspection of the current house | Floor cutaway and Whole house are display modes of the same current project. Whole house fits the complete roof/gables on entry while keeping the view direction and editing floor. Physical roof/floor/wall/support/joint selection exposes actual stock, blank, geometry and source/joint information in the inspector. | `roofed-carriage-same-project.png`, `roof-panel-details.png` |
| Unresolved findings lacked spatial markers | Located concerns have persistent native buttons and geometry highlights, with a leader to the real affected object. Overlapping locations share a count button with a bounded accessible chooser for every original object and floor. Review locates that object/floor. Snooze and Dismiss quiet proposal cards without removing concerns. Changed candidate geometry is shown as a translucent proposal before Compare; explicit comparison takes precedence. Global findings remain textual rather than receiving an invented location. | `snoozed-spatial-support-concern.png`, `explicit-proposal-overlay.png`, `mobile-group-location-chooser.png` |
| Dismissal returned after reload | Exact dependency fingerprints and original snooze deadlines are persisted independently of the draft/variants. Relevant changes show fresh proposals; unrelated changes do not reset attention. Undo or restoring an unchanged original respects its earlier dismissal. Invalid attention data does not discard a valid house. | Regression reload/relevant-change/history/expiry checks; assistance/store tests |
| Palette column drag did nothing | The palette provides the native drag payload; the canvas previews its snapped position, dimensions and conflicts and commits the same validated command as click placement. Keep-open conflicts reject the drop; Undo restores the exact baseline. | `column-palette-exact-valid-drop.png`, `column-palette-conflict.png` |
| Mobile inspector hid edited geometry | The drawing stage and camera fit use the measured unobscured region. The selected model stays visible while construction/coordinate controls are used. Closing the panel restores the available canvas. | `mobile-live-construction-above-inspector.png`; actual projected physical vertices |
| Mobile recommendation actions were too small | Compare, Later and Dismiss have at least 44×44 CSS-pixel targets. | `mobile-44px-recommendation-actions.png`; measured control bounds |
| Recommendation explanations were vague/technical | Proposals identify actual dimensions, moved edges or room boundaries, measured stock/cut/member results and room impacts. A beam alternative that adds members without shortening floor cuts explicitly says so. Duplicate paragraphs and raw engineering status enums are removed from ordinary prose; machine statuses and provenance remain intact. | `concrete-proposal-and-evidence.png`, `qa/audit-resolution/final-language/beam-no-cut-benefit-and-member-tradeoffs.png` |

Screenshot names without a folder above are under `qa/audit-resolution/final/`.

## Integration issues found and fixed during this pass

The regression suite found a new concern marker intercepting a selected support's drag handle. Markers were offset with leaders to the true location, and an actual exact pointer drag with markers present now passes. The independent reviewer found that the first Whole house entry inherited a cutaway zoom and clipped the roof; explicit mode entry now fits the complete model. Roof-joint selection and markers also resolve the actual top occupied floor.

The independent reviewer additionally found paired imported-support section fields overflowing the desktop inspector. Input/grid minimum widths were corrected. All six mobile tools now fit a horizontal row with 44-pixel targets. Inspector and Review height limits preserve the measured model region, including Original/Alternative/Overlay; the full recommendation card stays hidden while a drawer is open rather than being squeezed over the model.

Dense mobile whole-house concern markers initially obscured the roof. Deterministic screen-space grouping now keeps the complete underlying object/finding records, original spatial anchors and selected drag-handle clearance. A native count button opens an accessible list of individual affected locations; choosing one focuses its original object and occupied floor without editing the house. The final carriage test retains 19 affected objects and three unique spatial findings in one nonoverlapping group. Its fourth Review finding has no geometric location and remains in Review. Group labels distinguish locations from unique concerns; Escape and outside dismissal are supported.

The final first-time recheck found that a grouped Floor 2 location opened the
right inspector while leaving the editing selector on Floor 1. Explicit Focus,
Locate and grouped-location choice now activate the actual owner floor while
retaining Whole house and camera orientation. Ordinary physical panel picking
still permits inspection without changing the editing floor.

Long recommendations initially covered the house on mobile and desktop.
Automatic cards are now compact on both sizes, with 44-pixel actions and complete
reason/tradeoff details in Compare. The measured usable canvas fits the house and
proposal geometry above the visible card; quieting all cards restores the full
canvas without changing the design, floor or view orientation. Leaving a
comparison restores the current tool's editing help after Close, Apply and Undo,
instead of retaining a stale comparison instruction.

## Preserved model and construction behavior

- Canonical inches, exact feet/inches entry, validated rooms and one shared wall per adjacent boundary remain intact. Different floors retain separate layouts.
- All five architectural construction choices preserve boundary identity/endpoints/room membership; bearing intent remains independent. Ordinary framed partitions do not become supports by default.
- Wall move/stretch/split, exterior widening/steps, snapping and Alt override, columns, keep-open regions, locks and room minimums remain operational. Rejected edits preserve the last valid project.
- Gable/shed/hip/flat roofs, recess/covered balcony, L/stepped footprints, actual closed solids, source-applicable joints and conservative stock accounting remain active. CLT, generic framing and timber quantities stay distinct.
- Original/Alternative/Overlay are temporary display states of a fully evaluated candidate. Apply is one history action; Undo restores the entire baseline. Save alternative retains the working house; refresh and named-original restoration are verified.
- Camera presets, free orbit and display inspection remain independent of the editable floor. Ordinary analysis/comparison changes do not silently move the architectural model.

## Verification and evidence

Before implementation, new browser assertions recorded **2 invariant passes and 10 failures**, reproducing all eight audit findings, plus separate snooze recovery and enum wording assertions. No browser JavaScript error obscured those failures. The original imported shell and four support assemblies were preserved. Focused model/build, canvas and attention tests also failed before their fixes.

Current recorded checks:

| Check | Result |
| --- | --- |
| Complete Node suite | 334 passed, 0 failed |
| Independent model/build acceptance files | 20 passed, 0 failed |
| Python foundation/schema/provenance tests | 7 passed |
| Joint semantic/schema/source audit | Passed |
| Protected dataset/joint SHA-256 checks | 10/10 unchanged |
| Existing integrated desktop/mobile interface journeys | 11 passed |
| Existing interface regressions | 4 passed |
| Existing direct canvas gesture suite | 17 checks completed; no errors |
| New integrated audit-defect, layout, grouping and plain-language journey | 61 passed; no uncaught JavaScript errors |
| Independent first-time desktop/mobile review | Completed; all reported material issues fixed and rechecked, no remaining material issue |

Logs and aggregate evidence are under `qa/audit-resolution-release/`. Detailed defect assertions, pre-fix screenshots, exact camera/project snapshots and physical viewport measurements are under `qa/audit-resolution/`. The independent reviewer owns `qa/audit-resolution-independent/`.

The final popup/help refinements changed only the application interface and CSS.
They received fresh complete browser verification. The modules present for the
334-test Node run remained byte-identical, as recorded in
`node-suite-module-snapshot.json`; the final complete runtime snapshot records
55 source/asset files for archive verification.

The portable source ZIP retains all source, tests, manufacturer PDFs and textual
QA evidence, with three current previews at `qa/builder-main.png`,
`qa/builder-comparison.png` and `qa/builder-mobile.png`, plus all 26 fresh final
regression screenshots under `qa/audit-resolution/final/`. Historical and
redundant generated screenshots remain in the local workspace to keep the ZIP
below 20 MB. Packaging
checks the protected datasets, frozen runtime bytes and original PDF bytes inside
the archive, and includes the vendored runtime so using the app needs no dependency
installation.

The actual-control journey covers the two-story gabled carriage example with an end recess/covered balcony, separate room layouts and an open ground-floor area; all construction switches; wall/exterior manipulation; selected-floor views and whole-house inspection; imported supports; persistent concerns and proposal ghosts; A/B/Apply/Undo; portable import/export; saved candidate/reload and exact restored original. Mobile checks include trusted touch drawing, fitted construction editing and measured recommendation targets. Snooze expiry was tested with controlled clocks rather than a claim to have waited five real minutes.

## Practical limits

This is a conceptual geometry/material builder. Stock fit and modeled contact do not establish structural capacity. Active load/span screening, member sizing, complete load paths, connections, foundations, fabrication approval, prices and hardware remain unverified. Generic member sections are chosen assumptions. Manufacturer data and applicable stock/joint checks are evidence for their stated scope, not whole-building approval. No engineered opening is inferred from a construction change or access flag; door/window opening design and diagonal architectural boundaries remain unsupported.

Verification uses Chrome desktop, emulated mobile viewport and synthetic trusted touch input. Native Safari, physical phones and simultaneous multi-tab editing were not evaluated. No push or public deployment was performed. The local preview remains running. Library saving and same-identity version outcomes are reported separately from the implementation/test results.
