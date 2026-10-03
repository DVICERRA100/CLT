# Direct wall and footprint editing

The user requested visible house length/width controls, individual wall lengths,
and push/pull wall placement, then explicitly selected stepped and L-shaped
footprints. This expands the completed five-step guide; it does not replace the
source catalog or opening modifier datasets.

## Physical state and compatibility

- `state.footprint = null` retains the original rectangular/recessed model exactly.
- A custom outline is `{version: 1, vertices: [[x, y], ...], wallIds: [...]}`.
  Each wall ID identifies the outgoing edge at the same vertex index.
- Coordinates are canonical inches. The outline is a simple counterclockwise
  orthogonal polygon with 4–64 vertices, no holes, self-intersections, zero-length
  edges or collinear adjacent edges. IDs remain stable through edits.
- Bounds are normalized to minimum x/y zero; `state.length` and `state.width`
  equal those bounds. Strict runtime validation additionally checks wall inset,
  positive occupied space and physical support/recess compatibility.
- Missing footprint in a legacy portable/local recipe migrates to null. Explicit
  malformed values are rejected. Original named studies and physical Undo remain.
- Do not silently remove supports, keep-open zones, loads, setbacks or balconies.
  Outline-origin rebasing translates support/zone coordinates by the same delta;
  support loads/manual settings remain unchanged. An invalid edited outline is a
  draft error, leaving the last valid physical model and saved recipe available.

## Pure geometry API

`footprint.mjs` owns `cloneFootprint`, `validateFootprint`,
`effectiveFootprint(state)`, `footprintEdges(state)`,
`footprintAreaIn2(state)`, `rawFootprintAreaIn2(state)`,
`effectiveEnclosure(state)`, `footprintBounds(state)`, and
`occupiedRectangles(state, {wallInsetIn})`.

For custom outlines, footprint area is the composed gross exterior enclosure after
legacy recess cuts and before wall inset. Null legacy recipes keep their previous
length × width area semantics. `effectiveFootprint` is the requested base outline;
`effectiveEnclosure` supplies the actual setback-composed enclosure.

Edges have `{id, start, end, length, axis, inwardNormal}`. Editor functions return
a cloned complete state: `resizeFootprint(state, {length, width})`,
`pushFootprintWall(state, id, offsetIn)`,
`setFootprintWallLength(state, id, lengthIn)`,
`addFootprintStep(state, id, {startIn, lengthIn, depthIn})`, and
`footprintPreset(state, kind)`. Positive push/depth moves inward. A wall length
anchors its start and moves the following perpendicular wall line. Overall
dimension changes preserve the orthogonal shape and wall IDs through a documented
axis scaling; recommendation generation never replaces an outline with a rectangle.

## Model and interface acceptance

The actual outline drives exterior CLT walls, occupied floor domains, roof panel
domains, stock packing, quantities, support occupancy, hard footprint area limits,
plans, 3D, comparison previews and saves. Missing wings must contain no house floor,
wall or roof panels beyond the explicit overhang. Legacy recesses/balconies compose
with custom outlines through the same deterministic domains; original null-path
geometry remains unchanged. Floor partitions preserve connected strong-axis spans;
no cross-span stock splice, interpolation, structural equation or capacity factor
is invented. New corner/roof/partition connection assumptions are explicit and
remain engineering-required.

Layout has primary visible length/width controls and individual wall length/position
controls, wall selection, drag/touch/keyboard push/pull, L/stepped presets and Add
step. Geometry edits have live reversible previews and commit in one Undo. Interior
bearing-wall placement remains editable. Automatic finite comparisons are secondary
to the user's direct design controls; Apply remains explicit and reversible.

Acceptance requires real desktop/mobile wall edits, numeric and geometric boundaries,
no positive-volume material overlap, stock/quantity agreement, invalid-draft recovery,
original/variant persistence and portable import/export. All source data stays
unchanged, `structuralApproval` stays false, and Library delivery follows validation.
