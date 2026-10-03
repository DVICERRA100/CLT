# Integrated surface support contract

Authorized 2026-10-02: coherent support study for actual recessed floor plans and roof surfaces, retaining all user geometry. Broad guided-UI redesign awaits the independent audit.

## State and migration

Keep canonical assembly `supportedFloor` numeric 2..N for old interstory assemblies; allow literal `"roof"` for the roof. Roof assemblies occupy storyIndex=N-1 / occupiedStory=N. Keep-open `story` accepts 1..N. Add distinct `loads.snowPsf` nullable nonnegative psf; existing `livePsf` stays floor live load, never roof snow. Legacy valid two-load layouts migrate snow to null; explicit malformed/unknown fields still reject. Every other physical input is preserved. New target selection reuses the existing control with numeric floor options and Roof.

## One shared context and one surface pass

Core owns a new pure `support-context.mjs` exporting `createSupportContext(state,options={})`. Options may supply `layupThickness`. Return `stories` (and `storyRecords` alias), wall/floor/roofThickness, U/V/eaveZ/rise/cos/roofSlope/roofBlank, `roofPlanes` with world normal/constant plus local coefficients, `roofClips`, actual `recessGeometry`, `floorDomains`, `occupiedDomains` (world XY interior rectangles for every story), and unpanelized `roofDomains` (actual top face descriptors with source underside plane, face id, grain axes, vertical extrusion). Model and recommender consume the same producer; no second rectangular/recess/roof calculation in recommendations. Coordinate context delivery with geometry owner.

Geometry owns recess.mjs: remove roof-type gate and use supplied actual min roof planes / heightAt(u,v) for facade/return tops and roof clips across gable/shed/flat/hip. Preserve original gable output when unaffected. Recess shape, roof envelope, balcony selections and return-wall ownership remain unchanged.

Geometry consumes actual base floor/roof domains and returns replacements exactly once. Core never appends both original and replaced floors/roofs. With no applicable assembly, each base domain stays unchanged. Domains retain original grain, joints, baseDomainId/face identity and source context. Supports in a region partition only actual supported intervals; holes, balcony domains and arbitrary partition boundaries are never valid bearing lines. Do not fill removed floor area. Full covered transverse lines qualify within the particular connected domain; partial/parallel lines and isolated columns do not become general span supports.

## Physical support geometry

Validate member footprints against actual occupied interior union, including facade/return faces. Manual assembly edits outside the occupied union produce a specific reversible validation error; never silently delete or turn off recesses. Recommendations choose legal connected intervals and merge only genuinely contiguous intervals. Roof footprints use top occupied plan, so unsupported roof area over recesses remains an explicit missing-bearing/cantilever question rather than posts standing in a void or balcony.

Floor supports retain existing constant slab underside contacts. Roof wall tops follow min roof underside planes. Roof beams have chosen horizontal width and VERTICAL depth (explicit concept interpretation), raked/segmented at actual face transitions; columns have world-X/Y rectangular sections and base at top story floor datum, tops meeting beam underside. Core supports clipped/raked closed solids and actual volumes; no standard rectangular glulam section/capacity is inferred from this concept. Roof ridge/hip beam transitions need unresolved connection flags. Detect true positive volume intersections, not overlapping AABBs alone. Do not invent notches or approve transfers.

Metadata carries `supportedFloor`, `targetKind:floor|roof`, `ownerStoryIndex`, `surfaceId/baseDomainId`, and roof face/segment where relevant. Floor panel clear span is face-to-face; cut length reaches conceptual bearing centerlines; actual stock length is separate. Roof metrics explicitly distinguish projected plan distances and slope-face distances; overhang, unsupported edges, hip/ridge transitions and absent bearing are flagged. No roof edge automatically acquires an exterior bearing approval. Partition seams remain unmachined concept butt seams over actual bearing segments. Balcony remains separate and unevaluated.

## Patterns and load paths

Recommendation API preserves `{supportedFloor:2..N}` and accepts `{supportedFloor:'roof'}`; optional richer target is allowed only as an alias. Compare three bounded wall/beam/grid families, based on actual domain/grain geometry, including roof face directions. Repeat aligned supports downward through actual occupied domains to foundation datum; retain explicit unavailable/partial/floating/beam-transfer branches. Preserve existing roof assemblies in floor comparison unless intentionally reviewed replacement; Roof Apply explains which support assemblies it replaces. Candidate `state` may change assemblies only; all non-support physical inputs, zones, target and loads remain byte-equivalent. Evaluate using actual model/closed quantities. Compare never applies automatically.

Source criteria remain exact reference only. Snow and live loads distinct, panel self-weight retained, no interpolation/equations/reductions/member strengths. Every structural result NOT_EVALUATED; no geometric load chain is approved. Geometric applicability and unresolved engineering are separate.

## Viewer and minimal UI

Roof supports are owned by occupied Floor N: Whole/Through N shows them; Only slab/lower Through hides them. Roof preference controls panels and dependent seams/splines; supports can remain visible for inspection. Preserve checkbox preference, quantities and canonical save. Render actual generated footprint segments in plan, with face/target labels and tagged selection. Keep sections in inches, building positions in active units, explicit Apply, save/import/history/drafts/mobile canvas. One-story supports offer Roof while explaining no interstory floor.

## Ownership and independent evidence

Core: model/solid/materials/support-context/integration tests. Geometry: support-geometry/recess and corresponding tests. Recommendation: policy/recommendation/source review/tests. Viewer: viewer plus independent geometry/contact/ray/browser evidence. UX implementation: app/index/style/browser editing suite only minimal integration changes. Lead: contract/schema/aggregate tests/docs/package/Library. Fresh guided UX auditor is read-only and must remain unprimed.

Verify aggregate model checks and actual repeated browser flows: partial/whole/both recesses, both axes, balconies preserved, all four roofs, one and multistory roof support, shifts/transfers, Compare/Apply/undo/redo/import, roof/floor visibility, canonical units and quantities. Independently test actual domain occupancy and roof-plane contacts; isolated module tests are insufficient. Preserve source dataset hashes.
