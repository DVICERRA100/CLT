# Sterling House Builder v3.1 — desktop live building

Run `node server.mjs` here, then open http://127.0.0.1:4173. Node 20+ and a
WebGL desktop browser are needed. Runtime Three.js assets are included; using
the app does not require dependency installation or a CDN.

The canvas is the workspace. Draw rooms, walls and keep-open areas, place
columns, select a floor and change a selected boundary's construction. Exact
measurements, mixed sections, splits, stretches, locks and source records remain
available through contextual controls and expanded detail. Building contains
roof, floor, recess, balcony, shell and joint settings.

Live assistance reacts to edits with local concerns and proposed geometry.
Eligible floor-panel layout corrections preserve the architecture and fold into
the initiating edit's Undo. Fixed layout disables those corrections. Loading,
importing, restoring, Undo/Redo and comparisons preserve the exact saved design.
Architectural changes remain visible proposals with a direct acceptance action;
stock fit does not establish structural capacity. Full evidence is available
through requested details.

Use Floor cutaway to draw, Whole house to inspect this same house's roof,
panels and joints, Top for plan and Home for angled view. Right drag pans,
scrolling zooms, Alt overrides snap and Escape cancels. Save & files keeps
named alternatives and portable JSON. The carriage-house example has two
floors, an open garage, workshop, living room, bedroom and covered balcony.

New placement uses grid/alignment/module snapping. Moving or stretching existing
objects uses magnetic guides; exact fields preserve precise off-grid geometry.

The retained panel workbench is at /visualizer/legacy.html. Import its v1/v2 JSON
to retain the shell, recesses, roof, support layouts and metadata. Builder v3
exports include interior architecture and reopen in the builder. Source support
assemblies retain their exact IDs and editable beam/post geometry.

This product is desktop only. See [the live interaction intent](../LIVE-DESKTOP-INTENT.md)
and [desktop verification](../LIVE-DESKTOP-VERIFICATION.md). The older
[audit resolution](../AUDIT-RESOLUTION.md) is historical evidence. The engine
details below describe the retained v2.7 workbench.

## Retained v2.7 workbench

A local conceptual CLT geometry and cutting study, backed by the separate Sterling
V3+ Southern Pine catalog. It supports preliminary selection and takeoff. Qualified
engineering and supplier review are required for the actual structure. No capacity
calculation, site/code approval, supplier quote or fabrication approval is produced.
Every model and material result retains `structuralApproval: false`.

## Run

From this directory, run `node server.mjs` and open http://127.0.0.1:4173.
Node 20+ is recommended. Runtime browser dependencies are vendored locally, including
Three.js 0.186.1 and its MIT license; using the app needs no npm install or CDN access.
WebGL is required. The server binds to loopback only. No deployment was performed.

## Implemented behavior

- Building length/width, one through four stories with independent clear heights,
  and inset slabs between stories. The lower exterior wall continues through the
  slab edge. Ground floor and foundation are excluded.
- Actual gable, shed, flat and hip roof panelization. Eave and rake overhangs are
  independent and accept zero, on both reference axes. Hip planes use equal pitch;
  the physical ridge follows the longer footprint. The reference-axis setting
  orients its overhang directions rather than promising a hip ridge direction.
- Closed, consistently oriented physical CLT solids; complementary half-lap cuts,
  recessed spline cuts and separate plywood solids when thickness is explicitly
  supplied. Unknown thickness produces a selectable outline and null volume.
- Depth-tested Three.js rendering and nearest-face picking, Fit and camera presets,
  orbit/pan/zoom, touch navigation, world-axis length/width/top-story-height handles,
  section caps and exploded views. Display transforms do not alter takeoff quantities.
- Stable-world 2D drawing/resizing, snap and keyboard editing; inline numeric errors,
  last-valid preview, cancel, undo/redo; exact canonical-inch save/import and migration
  of v1 `height`/`overhang` saves. Building dimensions default to feet and inches, with fraction/decimal input. Panel thickness, joint groove depths and saw-cut width stay in inches. Facade setback and segment dimensions use the building display units. Canonical calculations stay exact; metric is also available.
- Model-first desktop and mobile layouts, mobile controls dock, contextual piece
  provenance, stock assignments/cut maps, JSON and CSV downloads, and explicit
  unassigned pieces when catalog blanks are insufficient.

- A five-step guide: House brief, Shape, Layout, Supports, Review and
  reuse. The brief records desired and minimum footprint area, fixed dimensions,
  allowed dimension changes and an interior-space preference. Advanced controls
  retain the detailed geometry, joint, support and source tools.
- Automatic complete-house comparisons evaluate dimensions and interior supports
  together. Each proposal uses its final panelization, stock packing and physical
  material quantities. Plans and temporary 3D previews show support locations,
  room impact and separate timber quantities. Applying a proposal changes dimensions
  and support assemblies in one action; one Undo restores the preceding house.
- Last-valid local draft recovery, named house recipes and variants. Downloads
  remain available when browser storage is unavailable. A variant retains the
  original named recipe. Physical design exports keep the existing v2 format with
  optional strict intent/name metadata; older designs remain importable.

## Direct wall layout

Layout exposes overall length and width and each actual exterior wall's length
and position. Rectangle, L-shaped and stepped starting shapes are editable;
Add a step creates more individual wall segments. Select a wall in the list,
Plan or 3D and push or pull its handle, use the numeric fields or move it with
arrow keys. Drag previews commit as one Undo; Escape restores the previous layout.
Moving a left/bottom edge rebases the canonical origin. Display compensation keeps
the wall under the pointer; Undo/Redo reverses that coordinate shift without
resetting the user's camera or adding view fields to the physical recipe.
Overall dimensions scale the existing outline along each axis while preserving
its wall IDs. A wall-length edit keeps its starting corner and moves the following
perpendicular wall. Coordinates are inches internally and use the selected display
units in the controls. The smallest x/y corner is the current outline origin.

The actual orthogonal outline drives exterior walls, occupied slabs, roof panels,
support placement, stock packing and quantities. Custom footprint area is the
actual enclosure after inset-wall cuts, before wall thickness; missing wings do
not count as floor area. Roof overhangs remain explicit. Existing inset walls,
balconies, reserved areas and loads compose with the outline. New concave corners,
partition boundaries and roof connections remain conceptual and require engineering.

An incompatible support or reserved area leaves the last valid house available.
For a support conflict, an explicit action removes interior support assemblies
and applies the proposed outline in one undoable change. It preserves loads,
reserved areas, inset walls and balconies; remaining invalid placements still
block the change. Comparisons preserve the custom shape and evaluate their final
physical quantities. They remain separate from direct editing.

Portable v2 designs include an optional strict `footprint` object with stable wall
IDs. Old designs without it retain the original rectangular/setback path through
`footprint: null`. Original recipes and variants remain available. The earlier
verified v2.6 guided release is preserved separately as a checkpoint.

## Geometry and material policy

Wall/roof contact is an ideal conceptual bevel/seat. Roof thickness is normal to
slope, represented by vertical shear extrusion and ideal ridge/hip miters. These
provide geometric contact without an engineered bearing, roof connection or
manufacturing tolerance. Floor supports, horizontal story joints, ridge/eave,
corner connections, hardware, drainage and clearances remain unresolved.

Strong directions are vertical for walls, down-slope for roofs, and the selected
axis for intermediate slabs. Each panel blank keeps its strong direction; no
unsupported cross-span splice is added to make stock fit. Shaped parts receive conservative blanks; triangle nesting is
excluded. Best-found guillotine packing compares two seam distributions, three
piece orders and three stock-length preferences. It is deterministic but does not
claim a global optimum. Only assigned reuse reduces purchases. Remaining rectangles
at least 12 by 12 inches are potential, uncredited inventory.

Actual manual pp30/32 drawing dimensions are transcribed into `joints.json`. Half-lap profiles are four inches wide with two horizontal quarter-inch shoulder clearances, giving 3.75-inch assembled overlap. Each spline recess is four inches wide (the source HOLD dimension), with 0.75-inch preferred depth and a centered 7.75-inch strip. A configurable panel gap defaults to 0.125 inch as a chosen assumption within the source maximum; the default side clearance is 0.1875 inch. Plywood defaults to nominal 0.75 inch as an explicit assumption, producing zero nominal depth clearance; actual product thickness, grade and fit require confirmation. Explicit null still produces an unknown-thickness outline. Front-flush placement and mirrored assembly are geometric interpretations. Depth does not establish actual plywood thickness. Sheet packing, spline splices and
fastener quantities are unknown. The manual p33 `x inches` placeholder is retained
and excluded from numeric rules. WoodWorks generic floor comparisons are separate
from Sterling product facts and do not become prices or wall-installation rankings.

`materials.mjs` accounts from the same closed solids used by the viewer, in cubic
inches: physical demand/assignment, stock, profile chips, shape trim, potential
offcuts and residual scrap. Unknown plywood volume is null. Incomplete stock fit
withholds complete purchase/waste/utilization fields and labels assigned-only partial
amounts. Prices and hardware counts are null. Catalog fit alone is not span approval.

The nine original `data/*.json` files, including every core span cell and the separate
opening modifier dataset, are unchanged from the pre-rebuild audit. The workbench
does not calculate structural capacity or cut openings. `lookup.py` remains the
separate exact-key, fail-closed source lookup; no interpolation, extrapolation,
capacity reductions or structural equations were added.

## Verify

```sh
npm test
../.venv/bin/python audit_joints.py
```

The first command needs only Node and runs the model, solids, material
accounting, integrated support and independent assembly tests. For the original foundation, run
`python -m unittest discover -s . -v` from the project root in an environment with
`requirements.txt` installed. The producing Mac's `.venv` is excluded from the ZIP.

Browser QA needs the development dependencies (`npm ci`) and a running server. Open
the local URL with `node_modules/.bin/agent-browser`, obtain its CDP URL with
`get cdp-url`, then run `node browser-v2-check.mjs '<CDP URL>'`. `browser-check.mjs`
forwards to this v2 suite. Run `browser-extension-check.mjs`, `browser-recess-check.mjs`, `browser-visibility-check.mjs`, `browser-support-check.mjs` and `browser-support-view-check.mjs` against the same CDP URL sequentially for units, efficiency, floor, inset, display and support controls. Run `node support-view-check.mjs` and `node support-integrated-view-check.mjs` for independent support mesh/contact, section and visibility checks. Run `browser-integrated-support-check.mjs` and `browser-integrated-support-view-check.mjs` for the combined recessed-floor/roof browser flows. From the project root, `python validate_workbench.py` validates the captured exports and rejecting schema boundaries. `design.schema.json` validates v2 exports; model validation
also enforces cross-field constraints. `qa/rebuild` contains the actual exported
design, CSV, logs, screenshots and machine-readable verification records.

For the custom outline, run `node browser-footprint-edit-check.mjs '<CDP URL>'`
and `node custom-footprint-view-check.mjs`. The first uses actual desktop/mobile
controls and touch, original/variant recovery and portable downloads. The second
independently checks 16 outline/roof/axis viewer cases and origin-rebase gestures.
`node --test footprint.test.mjs` also runs 24 final-mesh intersection cases with
volume-reconciled concave-part partitions and zero skipped pairs. Its finite proof
scope is described in `qa/rebuild/footprint-geometry-validation.md`.
`node run-browser-regressions.mjs` runs all eight legacy browser harnesses using
fresh isolated local Chrome profiles. Set `STERLING_QA_CHROME` for another local
Chrome executable. These commands never attach to the user's saved browser tab.

Verification results and exact counts are recorded in `qa/rebuild/release-verification.json`.
The combined tests cover all four roof types, both reference/grain axes, whole and
partial insets, retained balconies, one through several occupied stories, roof/floor
support chains, missing contacts and source-reference boundaries. Independent
physical tests inspect raw closed meshes, full-contact patches, roof transition
roots, occupied-footprint unions, positive solid intersections, volumes, section
caps, visibility and nearest-face picking. Browser tests use actual controls,
Compare/Apply, repeated edits, invalid-placement recovery, save/import/history,
units, mobile layouts, section/explosion and picking. Source hashes, schema exports,
foundation tests and source-joint checks are verified separately. Finite probes are
not an exhaustive structural or collision proof. No licensed structural or
manufacturing review occurred.

Unresolved engineering, stock availability, unsupported
span conditions, opening effects, supplier tolerances and pricing remain explicit.

## Efficiency proposals and floor views

Layout offers a secondary material comparison of up to six dimension states, including the
exact current house, crossed once with existing supports and three support families.
The entire study uses at most 24 physical model evaluations, including the baseline;
it does not run a separate 80-model dimension search first. A proposal is the best
found among those finite concepts within the accepted brief. It is not a global
cost, structural or layout optimum. The existing-support alternative is evaluated
separately and can change dimensions without adding supports; keeping the exact
house is also explicit.

The hard minimum area, locked dimensions and zero flexibility are enforced exactly.
Selected panel types, roof/floor settings, heights, recesses, balconies, joints,
loads, manual target and keep-open conditions remain fixed. Support proposals
replace the whole roof-to-foundation concept chain with an explicit replacement
scope. Actual post-support CLT purchases include bearing walls. Added glulam,
other timber, wall/post footprints and material changes are displayed separately;
prices and adequate member sizes are unknown. The room preference participates
in comparison ranking and does not promise an open floor plan.

When an inherited support pattern prevents a manual resize, Shape provides an
explicit Remove interior supports to resize action. It removes the floor and roof
walls, beams and posts and accepts valid typed dimensions in one undoable change,
while retaining room reservations and loads. The original named house remains
available. The next complete-house comparison builds new support patterns for the
new dimensions. A changed pattern is never treated as preserving span approval.

Previewing changes the display only. Return, Escape, navigation, edits, import and
history restore the current house. A changed physical design or brief invalidates
prior proposals. Comparisons yield between evaluations and can be paused. Supports
reviews the applied house and allows room reservations or detailed edits; the same
complete-house study updates afterward. The Advanced dimension-only and support-only
comparisons remain available with their narrower, explicit scopes.

Building controls expose occupied-floor count, each clear height, intermediate panel type and direction. A floor-view selector isolates actual slab panels/splines in 3D and 2D while whole-building quantities stay unchanged. The ground-level occupied floor is included in the count; its slab and foundations are excluded.

See `SOURCE-VALIDATION.md` for manufacturer facts, geometric assumptions and unsupported engineering conditions. Optional exact span/load cells are source references only; the workbench does not check structural capacity or approve modeled supports.

## Inset end walls and balconies

Gable, shed, flat and hip roofs support whole or partial front/back facade setbacks, on either reference axis and one through four occupied floors. Setbacks apply to every story; the roof and outer sidewalls retain their envelope. Partial setbacks add short return walls, and interstory slabs follow the revised enclosure. An optional balcony deck belongs to a selected existing upper floor, uses the selected floor panel/grain setting, appears in that floor’s 3D/2D view and contributes separately to balcony surface and complete stock/material totals.

Partial-segment dimensions include any return-wall thickness; the interface reports the remaining clear recess width. Guard outlines mark an exposed edge at slab level with unknown height, material volume and hardware. Access remains an explicit requirement flag; no door/window opening is generated. Roof/support geometry follows actual recessed domains; return/facade and floor/roof partition boundary connections, balcony exposure/supports/fasteners, guards, waterproofing, drainage and access require engineering. Floor partition boundaries carry an unmodeled-connection status. Active setbacks reject intersecting or out-of-footprint dimensions; all four roof types are allowed. Earlier v2 imports missing the recess field migrate to disabled recesses. Exact canonical-inch saves include the new field.

## Visibility preferences

Show roof and Show splines default on. Hiding splines removes physical plywood strips and unknown-thickness outlines while keeping CLT recess geometry. Guards remain separately visible requirements. Whole building uses the chosen roof preference; Only selected slab isolates its slab/deck; Through selected occupied floor shows walls and slabs at that floor and below, with roof supports included at the top story and roof panels hidden. The roof checkbox is disabled in slab/through views while its whole-building preference is retained. Only selected slab excludes roof supports. Hidden panels and dependent seams, splines, outlines and section caps leave picking and Fit bounds. Explosion offsets stay tied to the original physical model. The view clamps when the occupied-floor count changes.

These are session view preferences, retained while importing a design but excluded from canonical physical-design JSON. Material quantities, optimization, core datasets, profile cuts and structural status remain unchanged. The plan displays the highest relevant slab where floors overlap, or wall outlines when there is no modeled slab; its note explains this choice. Ground-floor slab/foundations remain excluded. Run `browser-visibility-check.mjs` against the dedicated CDP browser after the prior browser suites for the combined visibility regression.

## Interior support layouts

Editable CLT bearing walls, generic glulam/timber beams and posts, keep-open rectangles and optional headroom constraints are available per interstory floor or roof, including actual recessed occupied plans and single-story roofs. The comparison preserves the envelope and evaluates actual panel bays, stock fit, concept quantities and geometric support chains. Apply is explicit. The manual target bay and rectangular member sections are chosen assumptions, never engineered sizes. Every structural result remains NOT_EVALUATED. See `SUPPORTS.md` for exact units, source boundaries, visibility, unsupported geometry and save semantics. The support browser suites exercise actual editing, comparison, Apply, import/history, plan and 3D picking, while `support-view-check.mjs` independently checks support solids and viewer geometry.

## Local recovery and reusable designs

The browser stores valid committed designs under `sterling-shell-project-v1`, with
a last-valid backup and up to twelve named designs. Invalid edits never replace the
last valid draft. A corrupted or denied store is disclosed. Clearing browser data
removes local recipes, so download the design for a portable copy. Portable JSON
contains exact canonical inches and stable metadata, without autosave timestamps.
Review and reuse downloads both the design and its material-review JSON. These are
preliminary study artifacts, not purchasing or construction approvals.

Run `browser-guided-workflow-check.mjs` against the same CDP endpoint for the guide,
combined proposals, atomic history, spatial previews, stale studies, old-file imports,
desktop/mobile flow, storage failures, refresh recovery and named variants. Browser
suites use independent contexts so test designs do not replace the user's local draft.

## Independent guided-workflow acceptance

The original first-time audit and screenshots are in
`qa/ux-audit-2026-10-02/guided-workflow-review.md`. Its 27-page PDF with nineteen
screenshots was delivered separately to Library. It covers the captured v2.4
baseline. This release implements the five-step route, combined recommendations,
spatial previews, draft recovery and reuse. Fresh goal-based UX and separate copy
walkthroughs check the implemented desktop/mobile experience; acceptance evidence
is retained with the release checks. Material findings are fixed before packaging.
