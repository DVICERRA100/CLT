# Rebuild integration contract

Implementation approved 2026-10-01. Worker ownership: model worker owns model.mjs/model.test.mjs; solid worker owns solid.mjs/solid.test.mjs; viewer worker owns viewer.mjs/vendor/ and package dependency updates; UI worker owns app.mjs/index.html/style.css. Lead owns integration, browser QA and documentation. Do not edit another owner's files; message interface issues promptly.

## State and model

V2 canonical state: length,width,storyHeights:[108] (clear wall heights),floorPly:'TL500S',floorAxis:'width',roof:'gable',pitch:6,eaveOverhang:12,rakeOverhang:12,ridge:'length',wallPly:'TL300S',roofPly:'TL500S',kerf:0.125,joint:'recessed_spline',splineThickness:null. Canonical units inches. Floor count is storyHeights.length; slabs between stories only. Roof kinds gable/shed/flat/hip; slab/support/roof interfaces remain conceptual, not approved. V1 height becomes one story; overhang becomes both overhangs. Saved format sterling-shell-v2; preserve catalogVersion1.0.0. Strict fields and finite/range/cross-field validation. Numeric unknown spline thickness remains null; user-supplied thickness explicitly conceptual. No structural equations or capacity changes.

Model exports defaults, validate, build(state,catalog,jointRules), saveState, loadState, csv. jointRules is the parsed joints.json object and is required for build. Keep legacy exports where harmless. build returns state,pieces,stocks,bad,seams,joint,totals,review,assumptions,t,rt,U,V,rise,roofSlope,roofBlank,cos,eaveZ,catalogVersion,lookupRevision,structuralApproval:false. Preserve stock fields cutWidth,cutLength,area,stockId,sku and totals installedFt2,purchasedFt2,blankFt2,reusableFt2,scrapFt2,kerfFt2,unassignedInstalledFt2,utilization. Add floor/spline/operation quantities distinctly; unsupported spline volume/stock count stays null. Build must be deterministic.

## Piece solid input

Each piece has id,application (wall/gable/roof/floor),layup,thickness,strongAxis,polygon (world coverage/outer surface),solidPolygon (world raw outer surface including overlap; defaults to polygon),extrusion:[x,y,z] inward, widthAxis:[x,y,z] unit vector, operations:[], clipPlanes:[], regionId and source/status metadata. Walls extrude inward, roofs vertically downward by thickness/cos, floor slabs vertically down thickness. This roof shear has correct normal thickness; do not replace it arbitrarily. widthAxis coordinate is dot(worldPosition,widthAxis). Raw polygons plus clip planes describe the final pre-machining solid. Roof support/bevel interpretations are explicit conceptual assumptions.

clipPlanes retain world dot(normal,position) <= constant. Convex clipping may set wall tops to roof underside; corner ownership must avoid positive-volume overlaps. Use conservative blank bounds for these shaped parts. Do not silently leave a contact gap; report unsupported interface and the conceptual geometry used. All normals of output solid faces point outward.

operations are strip cuts {id,kind:'half_lap'|'recess',start,end,depthStart,depthEnd,source,status} where start/end are widthAxis coordinates and depth fractions are measured along extrusion (0 external face,1 internal face). Same-thickness lap profiles are complementary. Recess depth comes from the source rule; strip allocation/assembly clearance stays explicitly conceptual. Do not infer unknown spline thickness from recess depth.

seams identify participant piece IDs/local edges, application, length, points, source/status, and splineSpec if applicable. splineSpec has id,jointId,polygon,extrusion,widthAxis,thickness (nullable),source/status. With unknown thickness, render outline/unknown state; never assign a physical volume or plywood sheet count. Known user-supplied thickness creates a separate conceptual plywood solid, outside CLT packing.

## Solid layer

solid.mjs exports buildSolids(model) -> {parts,totals,warnings}; validateSolid(part) -> diagnostics. Each part {id,pieceId,application,material,vertices:[[x,y,z]],triangles:[[a,b,c]],faces:[index polygon],volumeIn3,source,status}; include physical spline parts only when specified, retain unresolved spline outlines separately. Derive cuts and volume from these same solids. totals include cltVolumeIn3,removedVolumeIn3,splineVolumeIn3 nullable, and per-part stats. Build a closed surface for each panel, not a globally welded building. Clean duplicate vertices/zero-area faces, consistent winding, handle clipped profile cells and internal boundaries. Section/exploded viewer consumes these same parts.

## Viewer

viewer.mjs exports async createViewer(canvas,{onSelect,onDimensionChange,onError}={}) returning setModel(model,solidResult),fit(),setPreset('iso'|'top'|'front'|'end'),setMode('orbit'|'pan'|'edit'),setOptions({seams,exploded,section,selectedId}),zoom(factor),getState(),pickAt(clientX,clientY),dispose(). Viewer must use proper depth-tested solids/edges; nearest hit includes thickness faces. onSelect sends owning panel/spline ID or null. onDimensionChange sends a patch to canonical state; axis-constrained world dragging and numeric UI are equivalent. section boolean or slider clips the same solids; exploded changes display transforms only. Include visible dimension controls or coordinate with UI numeric alternatives. Vendor Three.js and OrbitControls locally; server needs .js MIME support. No CDN/network runtime.

## UI

app imports model,solid,viewer; fetches panels and joints once; builds model with joint rules, solid result, attaches geometry quantities to takeoff and passes both to viewer. Expose window.shellStudy getters state/model/solids/view, setState(s),save(),load(text),csv() for QA. Model-first desktop/mobile, grouped Building/Roof/Panels/Joints, contextual inspector and takeoff drawer. Unknown thickness and conceptual details remain visible. Import/download exact semantics; last valid preview on invalid drafts; inline errors/Enter/Escape/undo. No stale successful export. Floors/roof selectors enabled when supported by model. UI display units separate from canonical inches.

Test contracts through real browser plus model/solid suites. Catalog/span data remain unchanged. Lead will integrate interface deviations and run complete checks.
