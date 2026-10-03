# Sterling House Builder — first-principles intent and implementation contract

Date: 2026-10-02. This document is the durable implementation intent. The local
completion record is in BUILDER-VERIFICATION.md and qa/builder-release-evidence.json.
The implementation contract below records the original scope and ownership;
the later completion pass finished integration in the same October 2 workspace.
The October 3 audit found integration and usability gaps. The authorized fix
pass is specified in AUDIT-RESOLUTION-INTENT.md and uses Sol 6.1 extra-high.

## Outcome and operating principle

Build a house by manipulating the house. One persistent model canvas is the main workspace, with a compact palette, a floor selector, a CAD view cube, and a selected-object inspector. A person can draw enclosed rooms and individual walls, place columns and keep-open areas, move/stretch/split walls, and switch a selected architectural boundary between framed partition, CLT, beam/posts, beam/CLT and mixed construction. Spatial intent and stable identity survive construction changes. Exact feet/inches input and visible snapping make direct manipulation precise. This is a rebuild of the interaction and architectural model, not another stepper or renamed form wrapper.

Preserve the existing physical shell, recess/covered-balcony, all four roof forms, custom stepped/L footprints, source-based joint solids, conservative stock packing, and v1/v2/v2.7 imports. Existing workbench files remain available under legacy.html for detailed panel/joint inspection. The new index is the builder. No push or public deployment is authorized.

## Checkpoint and workspace

The original complete source remains at `../producer-workspace/2026-10-01/task/sterling-clt-foundation`. No concurrent edits are expected there. A source copy in `.` is the active writable workspace. The original is the recoverable v2.7 checkpoint. Source/data hashes are recorded before implementation. Generated dependencies and large historical evidence are excluded from the release ZIP; original source PDFs and source code remain included.

## Architecture and ownership

The original October 2 workstreams used Astra (`gpt-6-astra`) at `xhigh`. The current October 3 fix and independent-review workers use Sol 6.1 (`gpt-6.1-sol`) at `xhigh`, as requested by the user. Worker tooling has no service-tier argument, so a per-worker Fast tier cannot be explicitly selected. No quota-reset timing is assumed. Six independently owned workstreams use the available useful concurrency. Shared contracts below are settled before implementation; changes require a message to dependent owners and lead.

1. Architecture worker: `builder-model.mjs`, `builder-model.test.mjs`. Pure canonical room/wall topology, commands, constraints, snapping, deterministic IDs and migration.
2. Construction worker: `builder-build.mjs`, `builder-build.test.mjs`; minimal additive exports in `model.mjs` if needed. Architectural assemblies → real pieces/solids/quantities/support relationships, preserving source integrity and legacy shell behavior.
3. Canvas worker: `builder-canvas.mjs`, `builder-canvas.test.mjs`, additive backward-compatible changes in `viewer.mjs`. Direct gestures, previews, selection, dimensions, floor cutaway, camera and cube presets. No UI shell edits.
4. UI worker: `builder-app.mjs`, `builder.css`, `index.html` (copy old index to `legacy.html` first). Persistent canvas, compact palette, contextual inspector, settings/review/takeoff drawers, proposal UI, navigation and accessible responsive interaction. No model/viewer edits.
5. Assistance worker: `builder-assist.mjs`, `builder-assist.test.mjs`. Deterministic bounded coordinated alternatives, signatures, deltas, evidence, hard constraint checks and snooze/dismiss lifecycle.
6. Independent QA worker: `qa/builder-source-review/*` initially; source and provenance audit, independent adversarial model/interaction test plan. Later first-time browser review with minimal implementation context. No production edits until explicitly reassigned.
7. Lead: this intent, `builder-store.mjs`, persistence tests, integration fixes after ownership handoff, packaging, server, integrated browser journey, review-fix closure, Library writeback. Parent owns delivery of native attachments.

## Shared canonical interfaces

All geometry uses finite inches. Floor levels are occupied-floor numbers starting at 1; zero-based storyIndex remains only in the legacy physical engine. Camera state is display-only and never determines the editable floor.

`BuilderProject = {version:3, shell:<validated legacy state>, architecture:{version:1,nextId:integer,floors:[Floor]}, requirements:{minAreaFt2:number,lockFootprint:boolean}}`.

`Floor = {id:'floor-N',level:N,rooms:[],walls:[],columns:[],zones:[]}`.

`Room = {id,name,polygon:[[x,y],...],minAreaFt2:0,locked:false}`.

`Wall = {id,a:[x,y],b:[x,y],construction:'framed'|'clt'|'beam_posts'|'beam_clt'|'mixed',bearing:'nonbearing'|'candidate',locked:false,roomIds:[],source:'exterior'|'room'|'drawn',exteriorId:null|string,segments:[]}`. Mixed intervals are `{t0:0,t1:1,construction:<non-mixed kind>}`. Type is independent of bearing. Ordinary new room/drawn boundaries default to framed/nonbearing. Exterior boundaries initially mirror sourced shell CLT/candidate. A type switch preserves id/endpoints/room membership. Room adjacency splits collinear overlap into one shared wall, not two coincident purchases. IDs persist for unchanged geometry and type changes; split segments retain explicit lineage where possible.

`Column = {id,point:[x,y],width:6,depth:6,locked:false}`. Section values are editable concepts, not sizing results.

`Zone = {id,name,polygon:[[x,y],...],minHeadroomIn:null,locked:true}`. Zones are hard keep-open constraints. Walls, columns and room minimum areas are checked before committing a command or proposing changes; a conflict retains the previous valid project and a visible preview/error.

The model module exports `createBuilderProject(shell=defaults)`, `validateBuilderProject(project)`, `applyBuilderCommand(project,command) -> newProject` (throws actionable error on rejected changes), `getFloor(project,level)`, `builderSignature(project)`, `snapBuilderPoint(project,level,point,{grid:12,enabled:true,altKey:false,tolerance:6}) -> {point,guides}`, `serializeBuilderProject(project) -> string`, `parseBuilderProject(text) -> project`. Model worker may add helper exports; inform others of exact additions.

Commands use `{type,...}`: `addRoom {level,a,b,name}`, `addWall {level,a,b}`, `addColumn {level,point}`, `addZone {level,a,b,name}`, `moveWall {level,id,delta:[dx,dy]}`, `stretchWall {level,id,end:'a'|'b',point}`, `splitWall {level,id,t}`, `setWall {level,id,patch}`, `moveColumn {level,id,point}`, `remove {level,id}`, `setShell {shell}`, `setRequirements {patch}`. Pure commands are atomic. Exterior edits use existing footprint functions through `setShell`, with architecture synchronization and constraints enforced. Rooms retain complete polygons; rectangular drawing is the initial creation gesture, subsequent boundary moves support stepped polygons. Diagonal boundaries may be rejected explicitly if unavailable; never silently straighten.

Construction exports `buildBuilderProject(project,catalog,joints) -> {project,model,solids,quantities,findings,relationships}`. `model` and `solids` satisfy the existing viewer. Model state stays the legacy physical state; architectural IDs are attached as `architecturalId` and/or supportAssemblyId for pick mapping. Quantities distinguish CLT stock, framed partition area, timber beam/post volume and member counts. Never count generic framing as catalog CLT. Every geometric architecture object must be visible and represented honestly in the accounting. The same adapter evaluates both alternatives. Add fields for stable comparison; do not fake catalog purchases or price.

Canvas exports `async createBuilderCanvas(canvas,{onSelect,onCommand,onPreview,onError,onViewChange}={})` returning `setProject(project,built)`, `setFloor(level,{lowerContext:false})`, `setTool('select'|'room'|'wall'|'column'|'zone'|'orbit')`, `setSelection({kind,id,level}|null)`, `setSnap({enabled,grid})`, `setPreset(name)`, `setComparison(built|null,{changedIds:[]})`, `getState()`, `fit()`, `dispose()`. Add helper APIs such as project/screen transforms for evidence if useful. `onCommand` emits canonical commands, one per completed gesture. Preview `{kind,valid,message,dimensions,points}` never mutates baseline. Selection kinds are wall/room/column/zone/exterior. Exterior drag can emit `{type:'moveExterior',id,offsetIn}` for UI to convert with the legacy footprint helper. Presets include iso, top, front, back, left, right and named corners/edges. Selected-floor visibility hides roof and higher stories while retaining optional lower context; changing view leaves floor unchanged. Implement on-canvas transient dimensions/handles with safe pointer capture and Escape cancellation; touch targets remain usable.

Assistance exports `analyzeBuilderProject(project,catalog,joints,{baselineBuild}={}) -> {signature,findings,proposals}`, `compareBuilderProjects(baseline,candidate,catalog,joints) -> {baseline,candidate,deltas,changedIds}`, `createRecommendationSession({clock=Date.now}={})`. Session exposes `update(result)`, `dismiss(id)`, `snooze(id,durationMs=300000)`, `visible()`, `review()`. Proposal `{id,signature,title,reason,evidence:[],tradeoffs:[],project,changedIds:[],deltas}` contains a fully validated candidate. Findings `{id,severity:'required'|'optional'|'unverified',title,message,objectIds:[],provenance:[]}` persist in review; snooze changes popup attention only. Signature includes all physical geometry, layouts and requirements; stale candidates cannot apply. Stable dismissed suggestions do not reappear unchanged. Alternatives consider CLT and beam/post impacts together and reject minimum-area/locked/keep-open violations before material comparison. Unknown engineering remains unverified, never a fabricated optimal safe solution.

Lead persistence exports `createBuilderStore({storage,key='sterling-house-builder-v3',clock=Date.now}={})`, with `load()`, `saveDraft(project)`, `saveVariant(name,project)`, `listVariants()`, `restoreVariant(id)`, `removeVariant(id)`. Storage errors are visible and cannot destroy a last-valid project. Portable serializer includes all architecture and requirements. Legacy import uses the existing strict legacy reader. History and alternative apply are atomic in UI, preserving baseline, camera, floor and original saved variants.

## Interaction and recommendation invariants

- Default angled overhead view. Home gives isometric; Top gives orthographic; cube face/edge/corner and free orbit are independent from floor selection.
- Draw by pointer drag, show translucent preview and live dimensions/conflicts, commit once. Select directly on visible architectural objects. Drag a wall body to move, endpoint handles to stretch, and explicit split command to divide it. Columns can be placed and moved. Every pointer operation has exact inspector equivalents.
- Grid/alignment/panel snapping is visible, with toggle and Alt override. Feet/inches input uses existing parser; no hidden feet-vs-inches coercion.
- No wizard gates. Settings and quantities are secondary to the house. Mobile keeps the canvas reachable while inspector/drawers are open.
- Construction switches retain boundary geometry. Framed partitions have no implied bearing. Beam, CLT and mixed boundaries are candidate support geometry only.
- Relevant edits recompute assistance; changed/affected parts get spatial highlights and ghost candidate geometry. Small nonblocking proposal includes reason, source/policy evidence and beam/room/material tradeoffs.
- Compare is temporary. A/B retains original, same camera/floor, changed-part highlights and actual area/panel/cut/member deltas. Apply is one history action; Undo restores baseline exactly. Save alternative preserves both. Dismiss/snooze never erase unresolved structural concerns.
- Imports and shape changes fail visibly on unsupported/conflicting input. No silent removal of original joints, roofs, balcony, custom outline, supports, rooms, data or variants.

## Engineering and source boundaries

The manufacturer dataset is verified input, not building approval. Stock fit is not structural capacity. Existing support alternatives are bounded concepts, assumed sections and `loadChainComplete:false`; they have no active load/span screening. Prices, hardware, fabrication approval, foundations and complete load paths are unknown. Do not claim quote-ready, safe, engineered or supplier-approved output. Show geometric contacts/alignment and unresolved transfers honestly. Source-applicable joint/stock checks remain active and documented. Openings stay explicit separate modifications: do not infer that a room, access flag or construction switch creates an engineered opening or retains a source span result.

## Acceptance and evidence

1. Fresh desktop session starts in the canvas, with palette/floor/cube and no wizard. Mobile is also independently tested.
2. Make a two-story gabled carriage house, recess an end for a covered balcony, retain the original shell/recess/roof functionality and stepped/L shapes.
3. Draw enclosed rooms on separate floors and a keep-open ground zone. Shared adjacent room boundary is counted once. Floors do not share room arrays or accidental edits.
4. Select one stable boundary; switch framed → CLT → beam/posts → beam/CLT → mixed. Endpoints/id remain; physical geometry and actual material quantities change. Bearing is separately editable.
5. Move, stretch, split, exact-size and delete walls; place and move columns; see previews, conflicts, snapping and overrides. Drag an exterior wall to widen or step the outline. Invalid edits preserve the last valid model.
6. Exercise floor cutaway with optional lower context, roof obstruction suppression, all cube controls, Home/Top/free orbit, and camera independence.
7. After edits show coordinated geometric/material/support proposals and required/optional/unverified review with provenance. Keep-open, locks and room minima reject harmful optimization.
8. A/B retains baseline and view. Apply/Undo is exact; save alternative/refresh/restore original works. Changed relevant geometry invalidates stale proposals; dismiss does not nag; snooze retains unresolved review markers.
9. Import actual v2.7 examples plus older supported formats, and verify unchanged quantities where architecture is unchanged. Run existing model/solid/source integrity suites and new topology/construction/assistance/persistence tests. Inspect actual closed solids and purchase accounting.
10. Independent minimal-context first-time desktop/mobile and plain-language reviews must find material issues, with fixes implemented and reverified this pass. Preserve screenshots and a concise evidence manifest. No release-ready declaration before integration tests pass.

## Deliverables

Updated local builder at the existing local URL where possible; runnable source ZIP under 20 MB, meaningful main/comparison screenshots replacing the supplied Library identities, this Markdown intent as a new Library deliverable, and a tested capabilities/limits report. Parent delivers native attachments. Existing ZIP identity: `libfile_a105394f7b4c81918c2a099f7d8d022c` v6; main preview `libfile_65007f704fac8191bba15e90bcbe2ae6` v5; comparison `libfile_0eea8fe825408191b417ac86c1e39f15` v2. Verify current versions before guarded replacement.
