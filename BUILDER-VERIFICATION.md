# Sterling House Builder v3 — completion and verification

This is the historical v3 implementation report. Current desktop-only v3.1 behavior and acceptance are recorded in [LIVE-DESKTOP-VERIFICATION.md](LIVE-DESKTOP-VERIFICATION.md); earlier mobile work below is historical and is not a current requirement.

Rebuilt locally on October 2, 2026; audit fixes completed on October 3. This is a conceptual house geometry and
material study. It does not perform structural engineering or fabrication approval.

## What is available

- Persistent 3D canvas with plan/angled/cube views, floor selection, optional lower
  floor context, orbit/pan/zoom, snapping and precise feet/inches or inch entry.
- Floor cutaway and Whole house inspect the same current design. Whole house
  includes its actual roof, gables, panels and joints; selecting a physical part
  exposes its stock, geometry, applicable joint and source details.
- Draw enclosed rooms, straight walls and keep-open zones. Place and move columns.
  Move, stretch and split boundaries. Room adjacency shares construction once.
- Switch a selected boundary among framing, CLT, beam/posts, beam/CLT ends and
  mixed construction. Identity and room membership survive the change; bearing
  intent remains independently editable.
- Building dimensions, 1–4 floors and clear heights, four roof types, panel
  direction, CLT layups, overhangs, end recesses, partial setbacks and balconies.
  Rectangle/L/stepped footprints and full exterior-edge push/resize are retained.
- Exact, atomic edits with last-valid rejection, undo/redo, locks, room minima,
  keep-open constraints and combined building settings.
- Imported support assemblies retain their original IDs and geometry. Select,
  drag, edit exact bearing-wall/beam/post fields, or remove them through validated
  commands. Undo restores the original assembly; material totals count it once.
- Bounded material alternatives with original/alternative/overlay views, room,
  stock, cut, framing and timber deltas, and candidate evidence/source records.
  Apply is one history entry; stale candidates cannot apply. Dismiss and snooze
  affect proposal attention, while unresolved review findings remain.
- Located concerns remain marked in the canvas, with proposed changes shown as
  translucent geometry before comparison. Exact dismissals and snooze deadlines
  survive reload. Relevant changes produce fresh proposals; unchanged restored
  originals keep their previous attention choices.
- Overlapping concern locations share a count button. Its accessible chooser
  retains every original object/floor and focuses the selected location. Global
  concerns stay in Review without invented spatial anchors.
  Explicit focus activates the location's owner floor; ordinary physical panel
  inspection may retain the editing floor.
- Desktop column drag/drop previews snapped coordinates and conflicts. Mobile
  tools, inspectors and Review preserve an unobscured fitted model region;
  recommendation actions have at least 44-pixel targets.
  Compact recommendation cards on desktop and mobile reserve measured space so
  they do not cover the house. Full details remain in Compare; comparison exits
  restore the current editing tool's help.
- Local draft recovery, named alternatives, portable house JSON import/export,
  material JSON and CSV. Browser storage failures retain the open design and
  explain that an export is needed. Strict legacy imports preserve the physical
  shell and supplied metadata.
- Retained detailed legacy panel workbench at /visualizer/legacy.html. It has its
  own saved work. Original source PDFs, data and joint definitions are preserved.

## Verification

The release evidence JSON contains the actual final counts and command results.

- Full Node test suite covers canonical geometry, topology, closed solids,
  material accounting, recommendations, migration, storage, viewport/section
  behavior and the new atomic editing session.
- Twenty independent model/build acceptance tests additionally check shared
  walls, locks, legacy supports, keep-open conflicts, import integrity and material
  comparisons.
- Seven Python foundation/schema tests and the source-based joint audit pass.
  Ten protected JSON/source-rule hashes match the original checkpoint; the source
  PDFs retain their registered hashes.
- The integrated Chrome journey uses actual visible controls at 1440×1000 and
  390×844: construction cycles, lock/unlock, move/stretch/split, bad-input rejection,
  undo/redo, pointer overlap rejection, variants, download/import, reload, building
  settings/units, comparison/apply/undo and trusted touch room drawing.
- Separate canvas checks exercise body and endpoint dragging, column movement,
  keep-open rejection, Escape, Alt snapping override, floor cutaway, cube presets,
  free orbit, exterior dragging and touch.
- An independent code review found four interface issues. Regression tests now
  cover full-edge sizing after construction splits, combined requirements and
  dimensions, displayed comparison evidence/cut metrics and focused-canvas Escape.
- The October 3 audit-defect journey reproduces the eight original findings
  before fixes and verifies them through real controls afterward. A separate
  first-time desktop/mobile reviewer found additional layout and marker issues;
  their fixes and final rechecks are recorded in [the resolution report](AUDIT-RESOLUTION.md).

## Scope and limits

Structural capacity, member strength, engineering connections, foundations,
complete load paths, fabrication tolerances, site/code approval, supplier
availability, prices and hardware quantities remain unevaluated.

Framing and beam/post sections are explicit concept assumptions. CLT quantities
use the retained sourced catalog; unavailable stock withholds complete purchase
metrics. Blank-length totals are not saw travel. The bounded search is not a
global optimization or a safety ranking.

Floor editing hides the roof and higher floors. Whole house shows the current
model's complete shell for physical panel/joint inspection. The legacy workbench
retains a separate study and is not needed to inspect the current design.
Splitting an exterior boundary splits its
construction; the labeled full-edge geometry controls act on the entire exterior
edge. Adding a footprint step is exposed on complete, unrecessed exterior edges.
Diagonal boundaries, room openings and door/window fabrication are not supported.

Browser testing used local Chrome and trusted touch emulation. Native Safari,
other browser engines, real touch devices and multi-tab simultaneous editing were
not verified. Browser storage is tied to its browser/origin; download JSON backups
for durable transfer.

## Run and reproduce

From visualizer:

    node server.mjs

Open http://127.0.0.1:4173. Node 20+ is recommended. Runtime assets are bundled;
using the app requires no npm installation or network access.

For automated checks:

    npm test
    npm run test:builder

Browser development checks require the package's dev dependencies and a running
server. Set STERLING_QA_CHROME to the Chrome executable on another machine and
STERLING_QA_OUTPUT to the desired evidence directory, then run:

    npm run test:browser

Run the audit-defect journey from the project root:

    node qa/audit-resolution/browser-regressions.mjs

From the project root, in a Python environment with requirements.txt installed:

    python -m unittest discover -s . -v
    python visualizer/audit_joints.py

The original October 1 workspace remains the recoverable v2.7 checkpoint.
No public deployment was performed.
