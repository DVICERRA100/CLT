# Guided workflow refresh contract

Authorized 2026-10-02: implement the independent first-time audit's five-step
workflow, preserving the complete v2.5 physical engine and existing designs.
The audit is `qa/ux-audit-2026-10-02/guided-workflow-review.md`.

## Ownership and source boundary

- Workflow owner: app.mjs, index.html, style.css and guided UI integration.
- Persistence owner: new pure persistence module/tests, optional file metadata
  compatibility in model.mjs and design.schema.json. No geometric changes.
- Comparison owner: new comparison renderer/controller/CSS, actual SVG plans and
  additive viewer helpers/tests. No app.mjs edits; coordinate callbacks directly.
- Efficiency owner: pure bounded search/intent adaptation and tests.
- Technical QA owner: guided browser suite and compatibility updates to existing
  browser suites. Root owns documentation, aggregate verification and delivery.

All source data, catalog facts, geometry capacities and false approval flags remain
unchanged. Geometry, packing, quantities and bounded proposals may be automatic.
User intent and proposal acceptance must be explicit. Loads, adequate layups/member
sections, bearing, connections, transfers, foundations and approval are not inferred.
No deployment, push, pricing or procurement promises.

## Guided experience

Default to **House brief → Shape → Efficient layout → Supports → Review and reuse**.
Each step has a short purpose, a live model/result summary and one primary next
action. A named starter is clearly an editable concept, not an adopted approved
house. Users can revisit steps; relevant edits invalidate old proposals and review
completion. Advanced controls expose all existing capabilities and identifiers.

1. Brief: design name, occupied floors, desired/minimum footprint, fixed dimensions
   and allowed flexibility. Starter defaults are visible and accepted explicitly.
   Important keep-open spaces are explained and marked during Supports.
2. Shape: actual dimensions, heights and illustrated roof options; setbacks and
   balconies remain available. Architectural choices stay with the user.
3. Layout: the primary action automatically compares COMBINED panel dimensions and
   internal floor/roof support concepts under the accepted constraints. Do not make
   users discover a separate support comparison. Actual post-support panelization,
   closed quantities and packing own the displayed savings. Show supported concepts
   and an existing/no-new-support alternative where appropriate, with actual CLT
   change, added wall/beam/post quantities and room impact. Spatial preview is
   reversible. One explicit action applies dimensions AND assemblies atomically,
   with one Undo and a plain explanation of replacement effects. Details expand.
4. Supports: review/refine the already proposed/applied supports, target and open
   spaces. Edits recompute the same combined study; this is not another required
   comparison engine or hidden next button. All-assembly replacement and lower
   chains remain explicit before applying. Applying exposes/highlights the result.
5. Review: coherent conceptual shell summary, purchases, potential reusable stock,
   separate timber/plywood, exclusions and grouped actionable engineering items.
   Named save/download and Create a variant close the workflow.

Main UI uses ordinary member names and “Engineering review needed.” Exact IDs,
source references and status codes remain in details/exports. Summary dimensions
use sensible architectural precision; input and exported canonical values stay exact.
The view is named Plan; drawing is an explicit Draw a rectangle action with a hint
matching the active mode. Mobile retains useful visible model area with controls open.

## Intent and design files

Physical state, engine saveState(state), quantities and model history stay canonical
in inches. Export format remains sterling-shell-v2. Optional strictly validated
top-level `intent` and `design` metadata may retain the recipe's user constraints
and name; old v1/v2 files remain accepted with explicit defaults/migration.
Unknown or malformed explicit metadata is rejected without altering the current design.

Intent semantics agreed before wiring (owners may choose exact API names together):
- desiredFootprintAreaIn2: null or a positive conceptual target, not a hard maximum.
- minFootprintAreaIn2: null or positive hard minimum for dimension proposals.
- fixedLength/fixedWidth: booleans locking the current corresponding physical axis.
- maxDimensionChangeIn: nonnegative permitted per-axis deviation; zero means exact.
- supportPreference: balanced or open_rooms; user priority, not engineering status.

Combined search uses these alongside the existing actual envelope, grain, panel choices,
cutting assumptions and stock/material evaluator. Fixed axes and minimum area
must never be violated. No permitted improvement is a valid explained outcome.
Every result records its physical-state AND intent snapshot. Stale results cannot
Apply; recomputation may be automatic, but physical changes never are. Compare a
finite bounded dimension/pattern set once, rather than circular optimization.
Prices are unknown: never call a concept cheapest. Concept supports never establish
adequacy. An advanced explicitly named dimensions-only study may remain available,
but it is not the primary guided action.

## Drafts, history and variants

The pure persistence layer accepts injected storage/clock/id/physical validation.
Save valid physical state and intent after committed edits, Apply, import and
undo/redo. Invalid drafts never overwrite the last valid recipe. View changes and
selection never alter canonical design export or material quantities.

Refresh recovers a valid draft, including name, intent and workflow position.
Corrupt data, unavailable storage, quota errors and validation failures have clear
UI status and preserve portable download. Do not silently present a reset as saved.
Variants preserve an original named snapshot and give the new design its own
identity/name; bounded local history remains selectable. Export serialization is
pure and stable; autosave timestamps are draft bookkeeping, not changing export data.

Undo/redo must keep accepted physical edits and relevant intent consistent. Imports
replace the project as one operation after complete validation, retaining view
preferences. Existing physical API hooks remain available for legacy verification.

## Preview safety and verification

Candidate plans use actual occupied domains, setbacks/returns, members, posts and
keep-open rectangles. Preview is reversible and cannot change current physical
state, saved recipe, takeoff, inventory or history. Cancel, editing, import, undo,
navigation and stale-result invalidation restore the original display. Apply uses
the candidate through the existing canonical model pipeline, then reveals/highlights
the result. Display preferences remain separate from design inputs.

Final checks cover first-time desktop/mobile completion, refresh recovery, storage
failure, variants, old-file migration, repeated edits/Compare/Apply, stale intent
and geometry, undo/redo, import/export, visibility/quantities and raw physical QA.
Legacy browser suites enter Advanced controls to verify their existing features.
A fresh reviewer gets only URL/access and brief goal, performs the entire flow
before source inspection, and reports remaining first-time problems independently.
A separate minimal-context copy reviewer predicts what every action changes before
clicking and inspects steps, buttons, empty states, errors, warnings and comparisons
in the actual desktop/mobile app. Review is an acceptance gate: fix material workflow
and copy failures in this pass rather than delivering another proposal or report.
