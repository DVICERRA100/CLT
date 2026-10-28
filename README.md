# Sterling CLT deterministic foundation

**Current application: Sterling House Builder v3.2 (homeowner interface), desktop only.** Run
`node server.mjs` from `visualizer` and open http://127.0.0.1:4173. The canvas
provides direct house editing, live spatial proposals and guarded automatic
panel-layout corrections. See [the builder guide](visualizer/README.md),
[the interaction intent](LIVE-DESKTOP-INTENT.md) and
[desktop verification and limits](LIVE-DESKTOP-VERIFICATION.md).

The original catalog, lookup API, source PDFs and foundation checks below remain
intact. Previous [rebuild](REBUILD-INTENT.md) and
[audit resolution](AUDIT-RESOLUTION.md) documents are historical.

Package revision 1.0.1; source datasets and schemas remain version 1.0.0. Scope: Sterling TerraLam V3+ Southern Pine, unmodified panels.
Intended project region: Austin, Texas. This package supports preliminary panel
selection and nominal material takeoff. Qualified engineering is required for
the actual structure. No site/code approval, supplier availability or quote is established.

## Complete core coverage

- Nine catalog SKUs: TL300S/TL500S/TL700S with suffixes 14/16/18, nominal finished width 92 in,
  lengths 164/186/212 in, thicknesses 4.125/6.875/9.625 in.
- All seven floor live-load grids: 40/50/60/80/100/125/150 psf, superimposed
  dead loads 20/30/40/50/60 psf; 630 cells.
- All six roof snow-load grids: 30/40/50/60/80/100 psf, superimposed dead loads
  10/20/30 psf; 324 cells.
- Discrete span columns 96/120/144/168/192/212 in and three layups per span.
- Three V3+ ASD reference-value rows, both major and minor directions.
- Separate openings dataset with ten fabrication/scope records. Opening effects
  never alter base capacities or preserve a base span result.

## Sources and traceability

`data/sources.json` retains Library identities, relative source paths and SHA-256 hashes.
All four supplied Library PDFs are included and were materialized onto this Mac.
Specification Guide footer is Issued 03_2025_V3 (filename 20250725); Design Manual is
V1 (filename 20251008); ESR-5053 is reissued August 2026. Filename dates are not assumed
to replace printed edition information. The four-page reference index is navigation
material, not a structural authority. No online freshness or Austin code check was performed.

Every panel, reference row, table and span cell carries source/page/locator provenance.
Span cells also retain their PDF-point bounding boxes for source inspection. PDF and
printed page numbers coincide for the transcribed pages. Full originals preserve
headers, footnotes, illustrative context and any source errors.

`data/conditions.json` retains self-weight handling, span definition, factors,
vibration/creep guidance and unknown limits. Span means distance between supports,
not billet length. Manufacturer tables already include panel self-weight; input dead
load is superimposed. A compliant color is published guidance for that discrete cell,
not project approval. No numeric allowable deflection, detailed vibration demand,
bearing length, explicit support model or load distribution is inferred.

`data/assumptions.json` separates user scope and implementation policy from source facts.
`data/issues.json` retains conflicts and missing inputs. Specification p9 gives
length tolerance +/-1/8 in, while spec p10/manual p8 give +/-1/4 in; do not select a
fabrication tolerance without manufacturer confirmation. Reference GA uses ESR's
million lb/ft unit; spec's printed heading differs and is retained as a conflict.
Manual p8 specifically limits the 212-inch SKUs to V3+ SP. ESR section 5.12 covers
Phoenix IL production; Lufkin TX mention does not establish certification there.
ESR section 5.5 excludes floor/roof cutting, drilling and notching from its evaluation.
Design Manual p33 contains an unfinished machining depth printed as `x inches`.
It remains unresolved and is never replaced by a guessed numeric rule. The original
`machining_placeholder` issue records an earlier, narrower pp26–29 inspection;
the confirmed p33 evidence is preserved in `visualizer/joints.json`.

## Lookup and takeoff

`lookup.py` uses exact source keys only. No structural equations, interpolation,
extrapolation, rounding to a favorable load/span or capacity-reduction factors are used.
Unsupported species, grade, axis or absent cells return `unsupported`. Any opening
returns `engineering_required` without a published compliant result. Unmodified
matches return `published_guidance` with a separate `published_cell_status` and
`structural_approval: false`, even when the source cell is compliant.
The `support='unconfirmed'` default permits source-cell retrieval only. Any specified
or changed support condition returns `engineering_required` without a cell result,
because the source does not explicitly define its support model. Unknown/non-boolean
opening conditions also require engineering review. Numeric input strings are rejected;
load arguments are psf and span arguments are inches with no implicit conversion.

Revision 1.0.1 fixes previously ignored support input and unknown opening flags.
Regression checks cover these cases, floor/roof distinction and unit behavior.

```python
from lookup import lookup, takeoff
lookup(load_kind='floor_live', load_psf=40, dead_load_psf=20,
       span_in=144, layup='TL300S')
takeoff('TL300S18', 2)
```

Takeoff performs only rectangular billet geometry using exact nominal inches.
Gross area and volume exclude machining, waste, joints and support detailing.
Price remains null. It is not a quotation or panel-layout optimizer.
Approximate prices from public online sources are kept apart in `data/pricing-approx.json` (every price traces to a dated source; see the builder guide). They never fill the null `price_usd` fields.

## Reproduce and validate

Python 3.10+ is required. A project-local virtual environment is already available
on the producing Mac, but is excluded from the deliverable ZIP.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python build_data.py
.venv/bin/python finish_data.py
.venv/bin/python -m unittest discover -s . -v
```

JSON Schemas use Draft 2020-12. Tests validate all dataset files, source hashes,
unique/full Cartesian grid coverage, independently visually read boundaries,
unsupported inputs, takeoff and opening separation. `qa/validation.txt` captures
the successful seven-test run. `data/qa_report.json` provides each table's complete
C/N matrix (C compliant; N non-compliant).

All 954 PDF vector-cell colors were independently compared with rendered center
pixels. Actual PDF renders of all relevant specification grids, catalog pages,
manual machining pages and ESR sections/tables were visually inspected. QA images
and extracted text are supporting evidence, not replacements for source PDFs.
The manual p9 60 psf grid was visually corroborated against specification p15.
Review was by one agent; no licensed engineering review has occurred.

## Remaining scope

Other species/grades and their addenda, structural opening calculations, wall/diaphragm
capacities, support/connection design, Austin loads/code applicability, fire/acoustics,
supplier machining approval and prices remain outside this foundation. Opening records
are a preliminary fabrication reference; ambiguous diagram spacing/dimensions are
flagged or omitted rather than generalized. The separate modifier dataset is not a
complete machining specification. The separately authorized local shell workbench
is documented in `visualizer/README.md`. No deployment, push or publication occurred.

## Display visibility

The local workbench offers independent Show roof and Show splines preferences, plus Whole building, Only selected slab and Through selected occupied floor views. These preferences affect rendered/pickable objects only. Physical panel recesses, pieces, quantities, packing, capacities and canonical design saves do not change. Through-floor cutaways hide roof panels and follow occupied-story ownership, including top-story roof supports. Whole building uses Show roof for roof panels and their dependent joints. Ground-floor slab/foundations remain excluded.

## Interior support concepts

The separately authorized local workbench studies editable interstory and roof bearing walls and beam/post assemblies on actual occupied recessed plans. Whole and partial end setbacks work with gable, shed, flat and hip roofs. Keep-open zones, geometric alignment through floors and three bounded comparison alternatives use the same generated geometry and quantities; Apply is explicit. CLT purchases and generic timber concept quantities remain separate. Every structural result is NOT_EVALUATED: source support/bearing applicability, member sizing, transfers, connections and foundations are unresolved. Balcony cantilever/support capacity is not evaluated. See `visualizer/SUPPORTS.md`. The nine original core dataset files and the separate opening modifiers remain unchanged.

The separately authorized v2.7 house study implements House brief → Shape →
Layout → Supports → Review and reuse. Layout exposes overall length/width,
individual exterior wall lengths, push/pull placement, and actual stepped or
L-shaped outlines. The outline drives wall, floor and roof pieces, support domains,
material quantities, comparisons and portable saves. Combined dimension/support
proposals, spatial previews, one-action Apply/Undo, local draft recovery and named
variants remain available. Source datasets and opening modifiers remain separate
and unchanged.
The original independent audit is in
`qa/ux-audit-2026-10-02/guided-workflow-review.md`; fresh UX/copy acceptance and
automated flow evidence accompany the implemented release.
