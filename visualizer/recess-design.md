# Gable-end recess integration

`recess.mjs` is a pure geometry-domain factory. Shared core integration consumes its descriptors before panelization.

## Canonical state

All dimensions remain inches. `front` is ridge-local `u = 0`; `back` is `u = U`, independent of the world roof direction.

```js
recess: {
  front: null,
  back: {
    depth: 36,
    segment: {start: 48, width: 108}, // null means the whole end
    balconyFloor: 2,                // null means no balcony; otherwise 2..storyCount
    accessRequired: true,
  },
}
```

The exterior cross-ridge datum is `v = 0`, and the segment occupies `[start, start + width]`. The setback applies to every story, including the top gable infill. Partial segments include their return-wall thicknesses; the factory exposes the resulting `clearRecess` and `clearWidthIn`. Segments meeting an original side wall use that side wall instead of another return.

Active recesses support gable roofs only. Other roof kinds produce an explicit validation error. Disabled recesses are a no-op for all roof kinds. Selected upper floor 2 maps to slab/story index 0, floor 3 to index 1, and floor 4 to index 2. One-story shells allow a recess without a balcony and have no ground slab.

Validation requires positive depth, positive clear width, and room between the relocated wall and the opposite original wall. Overlapping nominal front/back segment intervals require `front.depth + back.depth + 2 * wallThickness < U`. Disjoint segments may have larger combined depths because their wall/void footprints remain separate. A partial segment must reach the side boundary or leave at least a wall thickness between it and that boundary.

## Geometry API

```js
import {emptyRecess, cloneRecess, validateRecess, createRecessDomains} from './recess.mjs';

validateRecess(state, actualWallThickness);
const recessGeometry = createRecessDomains(state, {
  wallThickness: t,
  floorThickness: ft,
  stories: storyRecords,
  eaveZ,
  roofClips,
});
```

`wallDomains` replaces the complete end-wall/gable group, including the untouched opposite end when only one end is recessed. `floorDomains` replaces all interior interstory slabs. `balconyDomains` adds only the selected exterior recess strips. Each entry contains `polygon` and the existing `panelize` descriptor fields, including `rawDomain` where a return wall requires a top blank for the roof bevel.

The factory also returns `ends`, `guardOutlines`, `review`, `floorAreaPerLevelIn2`, `floorAreaRemovedPerLevelIn2`, `balconyAreaIn2`, and `structuralApproval: false`.

## Minimal core hook

```js
// After storyRecords/eaveZ/roofClips exist:
const recessGeometry = createRecessDomains(s, {
  wallThickness: t, floorThickness: ft,
  stories: storyRecords, eaveZ, roofClips,
});

for (const st of storyRecords) {
  // Existing original side-wall generation stays unchanged.
  // Gate the existing end-wall/gable loop with !recessGeometry.active.
  // Gate the existing slab generation with !recessGeometry.active.
}
if (recessGeometry.active) {
  for (const domain of [
    ...recessGeometry.wallDomains,
    ...recessGeometry.floorDomains,
    ...recessGeometry.balconyDomains,
  ]) panelize(domain.polygon, domain);
}
// Existing roof generation stays unchanged.
```

Add `balcony: 'B'` to the panel ID prefix map. Preserve the domain metadata needed by views (`storyIndex`, and optionally `floorNumber`) in pieces/regions. Return recess metadata and add its review strings to the model review list. Keep interior `floorFt2` separate from new `balconyFt2`; stock/installed/physical totals already include every generated piece exactly once. Balcony joints should carry the same explicit conceptual extension status used for floor joints, without asserting a sourced balcony application or support capacity.

Add `recess: emptyRecess` to defaults and call `validateRecess(s, FIXED_THICKNESS[s.wallPly])` after layup validation. Use `cloneRecess` in build/save/load/suggest state copies. For earlier saved states missing only new fields, migrate to the disabled recess before strict canonical validation. Keep unknown field rejection intact; do not infer a balcony for legacy floors.

## Exact ownership and floor spans

Original side walls keep the full footprint along `u`, with plan ownership `v in [0,t]` and `[V-t,V]`.

For an interior partial front segment `[a,b]`, the lower return occupies `v in [a,a+t]`, the upper return occupies `[b-t,b]`, and both extend `u = 0..depth+t`. End wings stop at `a` and begin at `b`. The recessed facade occupies `u = depth..depth+t`, between the two return inner faces. The rear end mirrors these bounds. Those ranges touch but have disjoint interiors. Top return walls are clipped to the existing roof underside planes; their raw blanks contain the highest underside across the wall thickness, including the ridge peak when the thickness crosses it.

Every slab loses the nominal recess segment rectangle through the facade interior plane. A selected balcony extends from the original exterior plane to the facade exterior plane only between the clear recess faces, ending against the facade and return walls. It does not occupy a retained interior floor, wall footprint, or another deck volume.

Floor partitioning breaks only across the selected strong axis. Each resulting domain spans the full connected interval in that strong direction. The existing panelizer may divide widths to fit sourced stocks, but the factory does not introduce a cross-span cut or rotate a blank. Touching floor-domain boundaries have no automatic profile; their connections remain unmodeled and require explicit design. Selected source joint profiles apply only to seams within an individual panelized domain. The factory's plan boundaries, return ownership and directions remain identical for butt, half-lap and recessed-spline selections.

## Viewer and engineering metadata

Balcony pieces use `application: 'balcony'`, `storyIndex = balconyFloor - 2`, and region IDs `balcony-front-floor-N` / `balcony-back-floor-N`. Floor views should include both `floor` and `balcony` at the selected slab index, with a distinct balcony color.

Guard outlines represent only the exposed edge at the slab datum. `heightIn`, `volumeIn3`, and `hardwareCount` are `null`; no guard section or code height is invented. Roof support above the recess, weather-exposed CLT suitability, balcony supports/fasteners, guard design, waterproofing, drainage, and safe access require engineering. `accessRequired: true` is a requirement flag, and `accessOpeningGenerated: false` confirms no door/window cut is made.

## Independent validation

Run `node --test recess.test.mjs`. The 12 tests cover whole and partial ends; front, back, and both ends; side-attached partials; invalid segments and intersecting setbacks; one and four stories; every upper-floor choice; both ridge and floor directions; zero overhangs; maximal strong-axis floor spans; deterministic state/source behavior; analytical disjoint domain bounds; manifold solids; finite sampled envelope collision checks; ridge-crossing return thicknesses for all wall layups; and invariance across every source joint mode, supported gap and known/unknown spline-thickness selections. The analytical bounds establish separation for the new wall/slab/deck domains, and roof clip inequalities establish separation from the existing roof; the sampled collision probes add finite verification, rather than a general collision proof.
