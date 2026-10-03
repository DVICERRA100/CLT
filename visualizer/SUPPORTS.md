# Integrated support study

This implementation combines interstory and roof supports with actual occupied
floor polygons, whole/partial front/back setbacks, return walls and balcony boundaries.
Gable, shed, flat and hip roofs work on both reference axes, including single-story
roof concepts. The Advanced support-only study preserves the building envelope. The guided
complete-house study also compares dimensions within the accepted brief. Balcony cantilever/support
capacity, foundations and ground-floor slabs remain unresolved.

The support state is canonical inches. A bearing wall uses one of the nine sourced
CLT panel SKUs and the selected layup's actual thickness. Beam-and-column assemblies
use editable rectangular concept dimensions. The initial 6 by 12 inch beam and
6 by 6 inch posts are chosen assumptions, not recommended or engineered sizes.
Glulam procurement through Sterling's trusted US partners is separate from the
Sterling-manufactured CLT catalog. Generic timber has no claimed product catalog.
Member stock counts, grade, strengths, connections, prices and procurement remain
unknown. Timber quantities use actual closed profiled solids, separate from CLT
stock purchases and physical machined CLT quantities. A roof beam follows roof
faces with horizontal width and vertical depth, splitting at face transitions;
this raked concept is not an engineered standard glulam section.

A complete transverse floor wall or beam creates a bearing line across its actual
connected interior domain. One-way floor panel bays end at these lines, with
conceptual butt end seams over the bearing center. Partial or parallel floor lines
do not shorten global bays. Roof splitting can cover the local width strip actually
occupied by a transverse beam; neighboring strips retain their original intervals
and unresolved bearing status. Roof strip lateral interfaces remain unmodeled
connection requirements. Columns, artificial partition edges, guards and balcony
edges never create panel bearings. True positive solid intersections are rejected;
the app does not invent notches, crossing joints or transfer details.

`support-context.mjs` supplies common occupied-plan, floor-domain and roof-plane
geometry to the model and recommendations. Each floor and roof has one replacement
panelization pass. Entire member footprints must lie in the occupied rectangle
union, including return-wall and recess-void exclusions; corner checks alone are
insufficient. Invalid placement edits report the offending footprint and retain
the last valid state. They never silently alter recesses or user placements.

Panel clear span is the distance between modeled bearing faces. Cut-panel length
extends to bearing centers. Source stock length is a separate catalog dimension.
Roof projected/slope/surface intervals and required panel cut length remain distinct;
actual cut length includes ideal bevel blank allowance. Roof bays without two
modeled end bearings have unknown clear span even when interval and cut length
are known. Rake/eave/recess-edge conditions stay unresolved. Beam projected/profile
lengths and post-face clear spans are separate. A geometric bearing overlap does
not establish an adequate bearing length, local capacity or connection. Exterior
slab edges are still inset against wall faces; an actual exterior bearing seat
has not been designed.

Keep-open zones reserve a rectangle on the occupied story below a slab. Walls and
posts with positive footprint overlap are conflicts. Beams can cross overhead
unless their underside fails a zone's optional minimum headroom. Manual conflicts
remain inspectable. Recommendations compare bounded central-wall, beam-and-post
and parallel-line alternatives; a geometric target bay length is an explicit
manual assumption. Ranking never establishes that a support is needed or safe.
Advanced support-only Compare leaves the design unchanged; its Apply is explicit
and changes assemblies only.
Floor Apply preserves roof and higher-floor assemblies. Roof Apply clearly replaces
all assemblies with the selected roof concept and lower aligned chain. All other
inputs, including loads, zones, target assumptions, recesses and balconies, remain
unchanged. Real panel stock fit and
quantities come from the same panelization, packing and closed solids as the model.

The guided Efficient layout action compares panels and supports together. Up to
six dimension states cross existing supports and three complete support families
once, with no more than 24 actual physical evaluations including the baseline.
Final post-support CLT purchases, physical wall/post footprints and separate glulam
or timber quantities drive the comparison. It honors fixed dimensions, hard minimum
rectangle area, flexibility and keep-open conditions. The existing arrangement is
a separate evaluated alternative, and the exact current house can be retained.
Temporary plan/3D previews do not alter the physical design or takeoff. Combined
Apply changes dimensions and assemblies atomically, with one Undo; any replaced
assemblies are disclosed. Other physical settings and source status remain fixed.
Supports then reviews that applied concept rather than requiring a separate hidden
optimization. Detailed support-only editing and source review remain in Advanced.


Repeated lower-floor support patterns show a geometric chain. Missing alignments
and transfer conditions remain flagged. Geometric alignment does not approve load
transfer through a slab, local bearing, stability or the foundation. Supports under
Floor N occupy Floor N-1; roof supports occupy the top story. Whole-building and
Through-floor views follow that owner, including roof supports through the top story.
Through views hide roof panels while including top-story roof supports. In whole
building, Show roof hides panels/dependent joints while supports stay inspectable. Only
selected slab remains a slab/deck-only view. Display controls never change
physical quantities, stock fit or canonical design saves.

The plan can annotate the selected slab with support footprints and keep-open
rectangles beneath it. These selectable assembly annotations are separate from
physical 3D members; they add no material volume or stock quantity.

Every structural result is **NOT_EVALUATED**. The retrieved CLT span tables do not
define the complete support boundary model or bearing detail. Optional load inputs
and exact source-cell references cannot cure those omissions. No interpolation,
extrapolation, structural equations, strengths, capacity factors or engineering
approval flags are used. Floor live, roof snow and superimposed dead load remain
distinct nullable inputs; only valid legacy two-load objects migrate snow to null.
manufacturer panel self-weight is already included in the published tables.

No published balcony/backspan/three-edge-support table was found in the retrieved
guides. Manual p35's conditional roof cantilever concepts are not balcony allowances.
A balcony may conceptually span between real bearing side walls when its strong
axis bridges those supports, but counting three walls does not establish a capacity.
Connections, exposure, all applicable loads and ESR dry-service requirements remain
unresolved. Roof cover alone does not establish equilibrium moisture below 16%.

The state/save schema is in design.schema.json; strict runtime validation additionally
checks story ownership, dimensions, true solid intersections and actual occupied footprints.
Legacy saves missing supportLayout migrate to an empty layout; explicit malformed
support state is rejected. Existing source datasets and separate opening modifiers
remain unchanged. This tool supports preliminary selection and takeoff. Qualified
engineering and supplier review are required for the actual structure.
