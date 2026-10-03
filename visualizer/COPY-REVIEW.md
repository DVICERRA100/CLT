# UI copy review

Reviewed current index.html and app.mjs. This is a replacement deck for the UI owner; no production copy or canonical/export fields were edited. Apply the essential clarifications first. Keep source records, drawing dimensions and engineering terminology precise in expandable details.

## Essential clarifications

| DOM / context | Replacement |
| --- | --- |
| `.engineering-note` | **Stock fit covers cutting sizes only. Spans, loads, supports and connections need engineering review.** |
| `#floorNote` | **{N} occupied floors; {N−1} CLT slabs between floors. Ground-floor slab and foundations are excluded.** |
| Below floor controls | **Floor supports and joints are shown for this study. Have an engineer confirm spans, supports and connections.** |
| `#efficiencyDialog` first helper | **Compare nearby dimensions within your limits. Nothing changes until you choose Apply.** |
| `#efficiencyDialog` fixed-settings helper | **Only length and width change. Floor heights, roof, overhangs, panel types and joints stay as entered.** |
| `#splineHelp`, nominal starting value | **3/4 in is a starting thickness for the model. Confirm the plywood product, grade and actual thickness before finalizing this joint.** |
| `#splineHelp`, blank thickness | **Thickness is unknown. The strip is shown as an outline; plywood volume and sheet count are not calculated. Enter a thickness to study a solid strip.** |

The UI currently has no span/load screening. Do not use “passes,” “safe span,” “load capacity checked,” “structurally feasible,” or a green status that suggests those checks occurred. The separate lookup.py tool uses source-exact tables; its existence does not make this UI a structural check.

The floor count includes the ground-level occupied floor. Only its ground-floor slab/foundations are excluded. “Ground floor excluded” is misleading here.

The source's preferred 3/4-inch **recess depth** is distinct from a nominal 3/4-inch **plywood starting thickness**. Do not describe the latter as an established manufacturer material specification. Product/grade/actual thickness remain unknown.

## Controls and nearby definitions

| DOM / existing label | Suggested replacement / short helper |
| --- | --- |
| `#units` label, Building units | **Building dimensions**; selected option remains **Feet + inches**. |
| `#buildingUnitHint` | **Bare numbers mean feet. Try 30′ 6″, 30 ft 6 in, 30.5 ft, or 366 in. Fractions are accepted.** |
| Building group note | **Length and width are measured at the outside wall faces.** |
| `#stories`, Stories / occupied floors | **Occupied floors**; options **1 floor**, **2 floors**, **3 floors**, **4 floors**. |
| `#storyHeight{n}`, Story n clear height | **Floor {n} wall height**. Nearby: **Height to the underside of the next slab. On the top floor, height is at the low roof edge. Slab thickness is added between floors.** |
| `#floorPly`, Intermediate slab panels | **Panels between floors**. |
| `#floorAxis`, Slab strong direction | **Floor panel direction**; options **Along building width**, **Along building length**. Nearby: **Outer timber layers run in this direction. Have an engineer confirm spans and supports.** |
| `#floorView`, Floor view | **Show**; first option **Whole building**, others **Floor {n} slab**. |
| `#floorViewNote`, slab selected | **Showing the slab below Floor {n}. Quantities still cover the whole building.** |
| Roof options | **Gable · two slopes**, **Shed · one slope**, **Flat · level**, **Hip · four slopes**. |
| `#pitch`, Pitch | **Roof slope**; inline unit **in. rise / 12 in. run**. Nearby: **6 means a 6-inch rise over 12 inches horizontally.** |
| `#ridgeLabel`, gable | **Roof ridge direction**; define ridge as **the line where the roof slopes meet** in roof help. |
| `#ridgeLabel`, shed | **High-edge direction**. |
| `#ridgeLabel`, hip | **End-overhang direction**. The actual hip ridge follows the longer footprint, not necessarily this selected reference axis. |
| `#eaveOverhang`, Eave overhang | **Side overhang (eave)**. |
| `#rakeOverhang`, Gable / rake | **End overhang (rake)**. Nearby: **Overhangs are measured horizontally from the outside wall face.** |
| Panels summary, CLT layups | **Panel layers**. Nearby: **CLT is timber bonded in alternating layers. Layer count sets the panel thickness.** |
| Ply options | Keep exact **{plies}-ply · {thickness} in**; this is useful technical detail. |
| `#kerf`, Cut kerf | **Saw-cut width (kerf)**. Nearby: **Material removed by each saw cut. Enter inches.** |
| `#joint`, Panel side edges | **Joint between panel edges**. |
| Joint choices | **Plywood strip in recesses**, **Half-lap overlap**, **Butt joint · no edge cuts**; preserve manufacturer joint name in source/detail heading. |
| `#splineThickness`, Spline thickness | **Plywood strip thickness**; unit always **in**. |

Roof helpers by actual shape:

- Gable: **Two slopes meet at the ridge. Supports and joints still need design review.**
- Shed: **One slope rises across the building, perpendicular to the high edge. Supports still need design review.**
- Flat: **Shown level. Have a designer set drainage slope and supports.**
- Hip: **Four slopes meet over the building. The ridge follows the longer side; the selected direction sets the end overhang. Hip joints and supports still need design review.**

The existing “Panel-efficient dimensions” label may reflect explicit user wording. Retain it if requested; use **Compare nearby dimensions** as the dialog subtitle/action explanation. A neutral alternative for the button and heading is **Compare nearby dimensions**. Do not promise “optimized” or “best dimensions.”

## Model interaction

| Context | Replacement |
| --- | --- |
| Orbit | **Rotate** |
| Pan | **Move view** |
| Edit | **Resize** |
| Fit | **Show whole model**; use **Fit view** if toolbar space is limited. |
| Edges | **Panel edges** |
| Explode | **Separate pieces**; tooltip **Move pieces apart to inspect the joints. Dimensions and quantities stay the same.** |
| Section | **Cut-through view**; tooltip **Look inside the same model without changing its quantities.** |
| Section along length | **Cut position along building length** |
| Snap | **Resize step**; tooltip **Draw and arrow-key edits use this spacing.** |
| Default canvas help | **Drag to rotate · scroll or pinch to zoom · select a piece for details** |
| Resize canvas help | **Drag a length, width or height handle. Change roof slope and overhangs in Roof controls.** |
| Move-view canvas help | **Drag to move the view · scroll or pinch to zoom · Fit view shows the whole model** |
| `#geometryStatus`, invalid draft | **Fix the marked input. The previous model is still shown.** |
| `#geometryStatus`, plan draft | **Footprint draft: release or press Enter to apply. Escape cancels.** |
| `#geometryStatus`, valid | **Model updated** |
| `#edit-help` | **Valid edits update the preview. Enter finishes an edit · Escape restores it · Undo returns to the previous design.** |

Keep labels aligned across button text, tooltip, canvas instructions and accessible names. Long toolbar labels may need wrapping; do not truncate their meaning.

## Selected piece and quantities

| Existing term / DOM | Replacement |
| --- | --- |
| Selected-piece empty message | **Select a piece in the model or quantities list to see its size, stock panel and edge cuts.** |
| Raw blank | **Size before shaping**; nearby **The rectangular piece cut from a stock panel before slopes, laps and recesses are machined.** |
| Strong direction | **Outer-layer direction**; values **Vertical**, **Down the roof slope**, **Along building length**, **Along building width**. Keep the actual stored strongAxis unchanged. |
| Stock assignment | **Stock panel** |
| Installed area | **Covered surface area**; define **Shared overlap is counted once.** |
| Physical volume | **CLT remaining after cuts** |
| Edge profiles / operations | **Edge cuts**; detail retains **Half-depth lap** / **Recess** and exact dimensions. |
| Status, Conceptual / unapproved | **Study geometry; engineering review needed** |
| Plywood Stock, Separate plywood; sheet packing unresolved | **Separate plywood. Sheet layout and splices have not been specified.** |
| Physical CLT demanded | **CLT needed after shaping** |
| Physical CLT assigned | **CLT covered by stock assignments** |
| Physical CLT utilization | **CLT volume used**; helper **Finished CLT volume ÷ purchased CLT volume.** |
| CLT unassigned | **CLT without a stock assignment** |
| Potential CLT offcuts · uncredited | **Leftover CLT that may be reusable**; helper **Not counted as a saving unless used by another piece.** |
| CLT removed by profiles | **Removed by lap and recess cuts** |
| CLT shape trim | **Removed by slopes and bevels** |
| Eave datum | **Roof height at the low edge** |
| Roof rise | **Roof rise above the low edge** |
| Plywood stock / sheet count | **Plywood sheets**; unresolved value **Not calculated**. |

Keep **Takeoff** if familiar to the intended audience; add **Material quantities** as the dialog heading or subtitle. Main metric definitions should remain visible near their numbers:

- **Purchased stock**: full CLT panels assigned to this design.
- **Finished pieces**: pieces after shaping, including overlapping joint material only once in coverage.
- **Area used**: covered surface area divided by purchased panel area.
- **Potential leftovers**: remaining rectangles; reuse is not guaranteed.

CLT volume used and area used are different metrics. Label their denominators explicitly. A higher percentage can accompany more purchased stock; never label that alone as a saving. Source/technical sections may retain “guillotine packing,” “kerf,” “layup” and normal-thickness terminology with a definition.

## Warnings: problem and next action

| Context | Exact replacement |
| --- | --- |
| `#fitStatus`, complete | **All pieces fit stock sizes** |
| `#fitStatus`, incomplete | **{N} pieces need larger stock** |
| Complete `#failedPieces` note | **Every CLT piece fits a listed stock size. Have an engineer confirm spans, loads, supports and connections.** |
| `#takeoffFit`, incomplete | **{N} pieces do not fit the listed stock sizes. Review those pieces below and change the dimensions or obtain suitable stock. The shown purchases cover fitted pieces only; complete purchase and waste totals are unavailable.** |
| Failed width | **This piece is wider than the listed {maxWidth} stock. Reduce its width or confirm a suitable panel with the supplier.** |
| Failed length | **This piece is longer than the listed {maxLength} stock in its outer-layer direction. Reduce the required length or confirm suitable stock and an engineered connection. This study does not split pieces across that direction.** |
| `#takeoffStale` | **These quantities belong to the previous valid model. Fix the marked input before downloading.** |
| Stale efficiency results | **The design changed. Run the comparison again before applying an option.** |
| Search finds no improvement | **No option used less purchased CLT within these limits. Keep the current dimensions or widen the search limits.** |
| Spline sheets/splices | **Plywood sheet layout and end splices are not specified. Confirm them before ordering plywood.** |
| Unknown spline thickness | **Plywood thickness is unknown. Enter the actual thickness to calculate its volume.** |
| Flat drainage | **The flat roof is shown level. Specify drainage, waterproofing and the required service slope.** |
| Hip interfaces | **Hip joints and supports have not been designed. Have an engineer review them before fabrication.** |
| Conceptual floor joints | **These floor joints extend the selected detail to a new use. Confirm the floor connection and support design with the manufacturer and engineer.** |
| `#exportNote`, complete | **Study quantities · downloads use inches** |
| `#exportNote`, incomplete | **Incomplete stock fit · downloads identify pieces without stock** |

Do not replace all source-based review messages with one generic warning. Keep the specific problem and a useful action. Do not describe procurement availability as confirmed merely because a catalog size exists.

## Bounded dimension comparison

Keep an explicit **Apply dimensions** button per option and **Keep current dimensions** for dismissal. Show current and proposed length, width, footprint-area change, purchased CLT volume, stock-panel count and unassigned-piece count. Keep current dimensions until Apply; use Undo after applying.

Suggested exact strings:

- Bounds: **Largest change to length or width** and **Largest footprint-area change**.
- Current card: **Current dimensions**.
- Candidate card: **Option {n}**; action **Apply dimensions**.
- Volume improvement: **{amount} less purchased CLT**.
- Count improvement: **{N} fewer stock panels**.
- Waste improvement: **{amount} less calculated scrap**; never substitute this for purchase savings.
- Incomplete option: **{N} pieces still need stock**.
- Search detail: **Compared {N} nearby footprints within your limits. Results use the same cutting model; other layouts may perform better.**
- Search status: **Comparing nearby dimensions…**.
- Search footer: **This comparison checks stock use. Spans, loads and structural design need engineering review.**

Rank according to the actual purchase-first objective and expose tradeoffs such as a smaller/larger floor area. Do not silently turn a higher utilization percentage or a narrower footprint into “better.” Only show the “no option used less purchased CLT” message when that statement matches the actual result criteria; if an option solely resolves stock fit, say **An option fits all pieces within the search limits. Review the purchase change before applying.**

## Forthcoming end-wall setback / balcony controls

These strings are for the requested feature once its geometry and quantities are implemented; they do not imply it is already active.

| Context | Suggested copy |
| --- | --- |
| Group heading | **Recessed end wall** |
| Mode | **Wall area to move inward**; options **None**, **Whole end wall**, **Part of the end wall**. |
| Location | **Building end**; use names matching the end highlighted in the model, not an unlabeled coordinate or axis. |
| Depth | **Setback depth**; helper **Horizontal distance the wall moves inward.** |
| Partial width | **Width of recessed area**; helper **Measured across the selected end wall.** |
| Whole-wall mode helper | **The full end wall moves inward under the roof.** |
| Partial mode helper | **Only the selected portion moves inward. The rest of the end wall stays in place.** |
| Upper-floor mode | **Upper-floor wall setback**; helper **The slab left outside the wall is shown as a balcony concept.** |
| Weather/support review | **Specify waterproofing, drainage and guards for the exposed slab. Have an engineer check the balcony slab, supports and connections.** |
| Ground-level note | **Ground-floor slab and foundations are excluded from this study.** |
| Setback input error | **The setback is too deep for this floor. Reduce the depth to {limit} or less.** |
| Partial width error | **The recessed area must fit inside the end wall. Reduce its width or move it within the highlighted wall.** |

Use **wall setback** for the building feature and **edge recess** for the panel-joint cut so the two are not confused. Only state that setbacks/balconies are included in the takeoff after the model and stock assignments actually include their parts.

## Joint/source detail deck

Keep the source drawing citation beside each dimension. Where pp30/32 source interpretation is being revised, bind text to the verified record rather than hardcode a clearance. Use:

- **Nominal lap overlap: {value} in**.
- **Lap depth: equal halves of the panel thickness** when that is the verified EQ interpretation.
- **Plywood strip width: {value} in**.
- **Preferred recess depth: {value} in**.
- **Edge hold / recess extent: {value} in — see the drawing** until its exact role is verified.
- **Drawing clearance: {value} in** only for a verified clearance; otherwise **Model clearance: {value} in (assumed)** or **Clearance unknown**.
- **Plywood thickness: {value} in (starting assumption)** or **Plywood thickness unknown**.
- **Fasteners, plywood grade and end splices: not specified. Confirm before fabrication.**

Keep the literal manual p33 **x inches** depth unresolved; do not make it numeric. Keep conflicting length tolerances visible in source details. No copy should transfer WoodWorks' generic floor rankings to Sterling wall details or imply a price/approved connection.
