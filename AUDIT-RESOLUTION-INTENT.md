# Sterling builder — October 3 audit resolution intent

The user authorizes implementation of all eight findings in `STERLING-AUDIT-2026-10-03.md`. This document supplements the original `REBUILD-INTENT.md` and supersedes its model choice for this pass. All new workers use Sol 6.1 (`gpt-6.1-sol`) at extra-high (`xhigh`). The worker tool does not expose a service-tier field; no per-worker Fast tier is claimed.

## Active project and recovery

The current app and the server on port 4173 use `.`. The October 1 directory is the recoverable original v2.7 copy, not the current study. Work stays in the October 2 copy without creating another app fork. No repository or ancestor `AGENTS.md` was found. A source checkpoint before these fixes is `../producer-workspace/2026-10-02/task/sterling-checkpoints/sterling-before-audit-fixes-2026-10-03.tar.gz`; dependencies and generated PNG/MP4/ZIP evidence are excluded, source/data/tests retained. Browser QA uses isolated storage contexts and must not replace the user's saved draft or variants.

## Goals and scope

1. Make retained legacy support assemblies selectable, movable and exactly editable in the current builder while preserving source assembly/member identities and initial geometry/quantities. Imports must not silently migrate to approximate replacement geometry.
2. Add a complete roofed-house inspection mode in the same canvas and current project, retaining editing-floor cutaways, camera independence and access to actual panel/joint information. A link to a separately stored legacy study cannot satisfy this requirement.
3. Keep unresolved geometric/structural concerns spatially visible even when suggestion popups are snoozed or dismissed. Show affected locations and proposed geometry without applying architectural changes; comparison still preserves the baseline and camera/floor.
4. Keep the edited model visible while the mobile inspector is open. Fit or position it in the usable canvas region, with reachable controls and sufficiently sized recommendation actions.
5. Persist dismissal and snooze across reload. Unchanged fingerprints remain quiet; relevant changes produce fresh proposals; snooze expiry restores attention without deleting review concerns.
6. Connect desktop column palette drag/drop to the same validated command path used by click placement. Show placement/conflict feedback and preserve exact placement and Undo.
7. State each recommendation's concrete spatial change, reason, measured benefit and member/room tradeoffs in plain language. Keep engineering uncertainty, provenance and unchanged/no-benefit outcomes explicit; do not duplicate diagnostic paragraphs or expose raw status enums in ordinary prose.

No unrelated features, public deployment, push, invented prices or structural approval are in scope.

The independent first-time review also exposed cramped paired support inputs,
hidden mobile tools, a recommendation card clipped by an open drawer, and
overlapping concern markers in the compact whole-house view. This pass closes
those defects within the same ownership boundaries. Overlapping markers are
grouped by projected location with an accessible chooser for every affected
object; grouping must preserve finding identity, spatial anchors and Review.
Explicit Locate or grouped-location focus activates the affected object's owner
floor even in Whole house. Ordinary physical panel inspection may retain the
editing floor. Neither operation forces a new camera orientation. A recommendation
must leave the actual model unobscured on both desktop and mobile: use a compact
card, measured usable canvas and full details in Review. Comparison exits restore
the actual current editing tool's instructions.

## Independent ownership and contracts

Implementation begins after this shared contract is recorded. Owners edit only the listed files until they hand off. Contract changes are messaged to affected owners and the lead before dependent edits.

- **Support/model owner:** `visualizer/builder-model.mjs`, `builder-build.mjs`, their tests. Selection is `{kind:'support',id:<unchanged shell assembly id>,level:<occupied owner floor>}`. Export `getFloorSupports(project,level)` returning original source assemblies, and `builderSupportLevel(project,assembly)` for floor ownership. Commands `moveSupport {level,id,delta:[dx,dy]}`, `setSupport {level,id,patch}`, and `removeSupport {level,id}` are validated and atomic. Exact supported fields follow existing support schema, not invented assembly fields. Physical picking metadata retains `supportAssemblyId`; source supports remain in `shell.supportLayout` and are counted exactly once.
- **Canvas/viewer owner:** `builder-canvas.mjs`, `viewer.mjs`, their tests. Add `setInspection('floor'|'house')`, leaving active editing floor independent; house mode shows all roof/gable/floor/support/joint pieces. Physical non-architectural inspection uses `{kind:'part',id,level}`. Add `setFindings(findings,{affectedIds=[]})` for persistent spatial markers and `setSuggestion(built|null,{changedIds=[]})` for automatic proposal ghosts, independent from popup attention; explicit comparison takes visual precedence. Imported support picking/drag emits the commands above. Pointer cancel/conflicts preserve baseline. Root/UI will connect these APIs.
- **Interface owner:** `builder-app.mjs`, `builder.css`, `index.html`. Integrate support selection/inspector/forms, same-project house inspection/details, canvas findings/suggestion calls, recommendation persistence, palette drag payload and mobile usable canvas. Retain existing tool/inspector controls and source caveats. Marker focus and Review selection must locate actual affected objects. No data/model edits.
- **Assistance/persistence owner:** `builder-assist.mjs`, `builder-store.mjs`, their tests. Recommendation session accepts `{state}` and exports `exportState()` and `nextWakeAt()`; persisted fingerprint keys and snooze deadlines use bounded validated data. Store `load()` includes optional attention state and `saveAttention(state)` preserves drafts/variants/backup recovery. Old v3 records remain readable. Keep current relevant-dependency fingerprint and stale-apply guards. Improve proposal reasons/evidence/tradeoffs with concrete dimensions/locations and no duplicate paragraphs.
- **Regression QA owner:** new `qa/audit-resolution/*` defect scripts/tests only. Run pre-fix audit reproductions, record failures, then convert to assertions and verify all resolved defects through real controls. Own integrated regression script; do not alter production or existing acceptance suites.
- **Independent first-time QA owner:** new `qa/audit-resolution-independent/*` only, minimal implementation context. Independently test desktop/mobile and plain-language flows after integration. Report material issues to owners; fixes must land and be rechecked before completion.
- **Lead:** this intent, integration after handoffs, final aggregate verification, source integrity, resolution report, packaging and Library delivery. Existing local URL remains running. No concurrent edit ownership overlap.

## Invariants

Canonical inches, validated per-floor layouts, one shared wall per adjacent boundary, stable architecture/legacy identities, distinct bearing intent, all five assembly toggles, preserved room minima/locks/keep-open constraints, actual CLT/framing/timber accounting, physical roof/recess/balcony/custom-outline/joint behavior, atomic Apply/Undo and recoverable originals/variants remain intact. Camera and inspection are display state, not physical edits. A proposal never silently changes architecture. Source/catalog/joint hashes must match the pre-rebuild baseline. Stock fit does not establish capacity; assumed members, incomplete load paths, unknown hardware/prices and inactive span/load screening remain explicit.

## Acceptance and verification

Before fixes, regression QA must reproduce imported support non-selection, roofed inspection absence, missing persistent concern markers, reload dismissal recurrence, palette drag failure and mobile occlusion/tiny targets. Existing audit probes are evidence, but new regression assertions must demonstrate current behavior.

After implementation, run the complete Node suite, independent construction/model tests, Python foundation/schema checks, joint/source audit and protected hashes. Run actual desktop/mobile browser journeys only after all owners hand off: two-story gabled carriage house, covered-balcony recess, separate floor rooms and open ground zone; all construction toggles; room/shared-wall and exterior moves; exact entry/stretch/split; cube/orbit/house/cutaway; imported support select/move/edit/Undo; spatial findings with snoozed popup; proposal Original/Alternative/Overlay, Apply/Undo, saved alternative/reload/restored original; column drag with valid and conflict placement; mobile inspector editing with geometry visible. Independent reviewers must assess wording and first-time usability rather than substituting aggregate test totals.

Deliver a resolution report mapping each finding to changed behavior and evidence, meaningful desktop/mobile screenshots, updated source ZIP below 20MB retaining source PDFs/tests and excluding dependencies/generated evidence, and supported Library updates with existing ZIP/preview identities and guarded versions. Verify actual delivery results; report exact Library blockers if saving is unavailable.
