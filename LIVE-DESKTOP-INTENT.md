# Live desktop house builder: product and implementation intent

This pass follows the user's explicit rejection of dense text and passive recommendations. The target is a desktop building workspace. Future mobile design and testing are outside scope. Historical mobile evidence is retained only as history.

## What we are building

A house is the primary interface. A user draws, selects and reshapes it on a persistent canvas; the underlying architectural model generates real construction geometry and deterministic quantities. The software reacts to edits, indicates their consequences where they occur, and performs bounded material-layout corrections that preserve the architecture. It must feel like building, rather than completing forms or reviewing a report.

Passing regression checks does not establish that this experience works. Acceptance requires observing an actual desktop build, identifying distracting or ambiguous behavior, fixing it, and repeating the affected interaction. Screenshots are evidence of final behavior, not substitutes for implementation.

## Failure of the current product loop

The present app exposes an empty inspector, long technical explanations, a recommendation card, a separate Compare action and a dense Review drawer before a change can be understood. The card also changes the camera's usable area when analysis arrives. Broad engineering uncertainty appears as many alert markers even though the software cannot resolve it. The user does the assistant's coordination work.

The revised loop is edit → immediate geometry and local conflict feedback → background coordinated analysis → visible spatial proposal or bounded automatic material correction. The model remains central; explanatory reports and source records remain available on demand.

## Desktop interaction contract

- The opening canvas uses nearly the entire workspace. The inspector is closed until an object is selected or requested. The small palette, floor selector and camera controls stay available.
- Ordinary controls and selected-object inspectors use short labels and visual choices. Exact measurements, construction types, bearing role, mixed sections, wall split/stretch, locks and deletion remain available. Extended coordinates, assumptions, source IDs and technical explanations are collapsed under explicitly requested detail.
- Snap-enabled new-object placement always resolves each axis to a nearby alignment/panel-module guide or the selected grid; it must not silently retain arbitrary pointer coordinates. Native palette drops and canvas clicks use the same precision. Existing-object movement/stretch keeps magnetic snapping and preserves off-grid source anchors on untouched axes. Alt and disabling Snap retain free placement. Panel-module guides are nominal layout guides, not an assertion of an actual joint seam.
- Live suggestions must target the exact selected/edited boundary. Focused analysis prioritizes that boundary before its bounded proposal cap. An incomplete edge does not rotate unrelated floor panels or claim a complete support bay. Enclosed-room boundaries prefer closed CLT proposals; opening swaps without a measured layout/material benefit remain requested design options.
- Assistance is persistent and automatic. A slim status/fix strip presents one action and a short concrete result, without moving or refitting the camera whenever analysis starts or finishes.
- Actionable geometric conflicts are spatially marked. A proposal's changed construction is drawn immediately as translucent geometry. Picking its location reveals the relevant concise fix, not a generic technical inspector. Groups remain selectable and exact IDs remain accessible.
- Broad whole-building engineering uncertainty is summarized once and remains available in detailed review; it must not create a forest of alerts on every wall. Local unresolved support relationships remain spatially marked. No capacity or approval is inferred from stock fit.
- Accepting an architectural proposal is a direct, undoable action from the live workspace. A/B Original / Proposed / Overlay and material/member/area deltas are available in a compact comparison strip, with full evidence explicitly expandable. Selecting or moving objects must not be blocked by an accidentally persistent comparison mode.
- Save alternative, dismiss and snooze retain their existing semantics. Relevant edits invalidate proposals. Unchanged dismissals do not nag. Quieting a suggestion does not erase a real unresolved geometric concern.
- A required source-stock failure stays visible regardless of the active floor or a dismissed suggestion. Imported and Fixed designs offer an explicit verified panel-direction repair instead of being rewritten automatically. Switching to a drawing tool clears stale selected-object controls.

## Automatic correction boundary

The assistant may automatically choose a strictly better floor-panel orientation after a new user geometry/construction edit, provided it preserves every room, wall, support, column, zone, opening, boundary, lock, source record and requirement. It must improve verified stock assignment/purchase or cuts without increasing longest modeled floor blanks, support members, construction conflicts or known unresolved findings. A stock-assignment or purchase improvement may require additional modeled cuts or a greater sum of blank lengths; these remain visible measured tradeoffs, with no invented labor price. A cuts-only correction must not worsen the other cut metrics. The current engine does not verify capacity; the resulting layout remains a concept and receives no safety/engineering claim.

Automatic correction is opt-out and visible. It is folded into the initiating edit's Undo transaction, with a short activity notification and immediate quantity update. Stale worker output cannot apply it. Undo/Redo, refresh, import, named-variant restore, initial loading, explicit panel-axis selection and A/B exploration do not trigger automatic project rewriting. This preserves exact recovery and source imports. The interface exposes fixed versus automatic layout without a wizard.

Architecture changes (moving walls, reducing rooms, changing framed partitions into load-bearing construction, adding beams/posts) remain spatially proposed. They require a direct user choice because the engine lacks the source-applicable whole-building engineering checks needed to establish an automatic structural fix. The new user request authorizes routine automatic correction, not fabricated engineering results. Room area is gross polygon area; unchanged outlines do not prove unchanged clear usable area after wall thickness or member changes.

## Model invariants and retained scope

The existing canonical per-floor rooms/shared-wall topology, stable architectural identities, source support identities, construction-versus-bearing distinction, nonrectangular outlines, shell wall edits, gables, recesses, balconies, roof/floor panels, physical joints, stock packing, imports, drafts and alternatives remain authoritative. Every accepted edit builds before committing; invalid commands preserve the last valid model. Architectural transformations preserve hard keep-open and locked intent. Opening modification logic remains separate and unimplemented where no applicable source rule exists. Prices and hardware remain unknown.

Sterling catalog and joint data and bundled source PDFs are protected. Stock fit is a geometric check. Concept supports use assumed sections; loadChainComplete is false and no active load/span screening establishes whole-building capacity.

## Independent ownership and shared interfaces

All implementation is in the active October 2 project. The October 1 project and pre-pass checkpoint remain recoverable.

1. Interface owner: visualizer/builder-app.mjs, builder.css, index.html and builder-feedback.mjs. Owns desktop presentation, live assistance controller, worker integration, automatic-correction gating and short activity state. No model edits.
2. Assistance owner: builder-assist.mjs, builder-assist-worker.mjs and assistance tests. Owns explicit proposal descriptor/UI metadata, pure guarded automatic-correction selection, separated actionable/global findings. No UI or canvas edits.
3. Canvas owner: builder-canvas.mjs, viewer.mjs and related tests. Owns immediate spatial preview, local finding treatment and onFinding callback. No app/CSS edits.
4. Transaction owner: builder-session.mjs and tests. Owns stale-checked automatic-correction commit folded into initiating history. No app/model/assistance edits.
5. Independent desktop UX reviewer: qa/live-desktop-independent only. Starts from the running browser with minimal implementation context; reports friction/material issues and retests fixes. No production edits; no mobile testing.
6. Lead: this intent, integration, release evidence, desktop acceptance runner and packaging/delivery. Coordinates APIs before edits, scrutinizes rendered outcomes and lands every material fix.

Shared APIs:
- Proposal metadata adds descriptor kind/construction/axis/wall IDs/levels and a concise presentation object, without dropping detailed evidence/provenance.
- Assistance exports selectBuilderAutoCorrection(project, analysis), returning an eligible current proposal or null. It is pure and does not mutate project/attention state.
- Session exposes applyAutoCorrection(proposal, {expectedSignature, mergeWithPrevious}), where mergeWithPrevious is the captured transaction token, validating current signature/revision and allowed correction. It preserves atomic build-before-commit and merges only with the initiating edit's history entry.
- Canvas accepts onFinding({objectId, findingIds, selection}) when a concern location is chosen, after synchronizing its owner floor. Existing onSelect and selection behavior remain intact. setSuggestion remains the immediate ghost-preview API.

## Acceptance and calibration

Desktop sizes: 1440×900 and 1920×1080 (plus a practical laptop viewport if needed). No mobile work.

- First launch: blank/default house dominates; no instruction essay, empty inspector or large popup. Building begins without opening a drawer.
- Draw adjacent enclosed rooms on two floors, keep the ground floor open, and change a boundary through framed / CLT / beam-post / beam-CLT / mixed. Shared walls count once and exact IDs remain stable.
- Drag and stretch walls; widen or step the exterior. During placement, see dimensions and conflicts. After an accepted edit, local findings and ghost changes update automatically; no Review click is needed to discover them.
- Verify native column drag from a Proposed A/B state returns to the baseline before placement, preserves camera/floor, uses the same snapped coordinates as a click, and reverses with one Undo. Verify enabled, disabled and Alt snapping at a point outside alignment tolerance.
- Demonstrate at least one real strictly improving automatic material-layout correction; exported quantities reflect it. Undo reverses the whole initiating edit plus correction; Redo restores it. Fixed mode prevents automation. Stale results and rapidly successive edits cannot alter the wrong model.
- Observe architectural proposals directly, inspect A/B while retaining camera/floor, accept from the live workspace, Undo, save an alternative, refresh and restore exact original.
- Engineering uncertainty is concise and honest. Local actionable problems remain findable; no fake safe/quote-ready status and no global-marker avalanche.
- Preserve v2.7 support imports, roof/recess/balcony/gable/L-step/joints, exact takeoff and protected source hashes.
- Independent first-time desktop and plain-language review must find and resolve material friction this pass. Record before/after rendered evidence and remaining actual engine limits.

## Delivery

Keep the existing local preview running; no push or public deployment. Produce source ZIP under 20 MB, this intent artifact, concise tested-capability/limit report and meaningful desktop screenshots. Replace existing source and desktop preview Library identities when final integrated evidence is current. Historical ready reports are stale for this pass until explicitly superseded by new evidence.
