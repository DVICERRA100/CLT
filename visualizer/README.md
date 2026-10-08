# Sterling House Builder v3.2 — desktop, for homeowners

Run `node server.mjs` here, then open http://127.0.0.1:4173. Node 20+ and a
WebGL desktop browser are needed. Runtime Three.js assets are included; using
the app does not require dependency installation or a CDN.

The builder is for **homeowners** and works like a game character customizer. **You design the house; the app works out how to build it, quietly, in the background.** You leave with your design and its parts list.

- **Start screen:** a first visit (or File → Choose a starter house) offers complete starters: Cabin, Backyard cottage, Two-storey family home, L-shaped ranch, Carriage house, or Start from scratch (`builder-starters.mjs`). Each has named, typed rooms, a front door and windows.
- **Design steps (left rail):** Shape (length, width, outline) · Floors (count, ceiling heights, stairs) · Roof (style, steepness, ridge, eaves up to 5′, gable ends up to 3′) · Porch (front/back, full or part width, balcony above) · Look (the outside finishes, see Look step below) · Rooms (draw walls; every space they close in is a room, and clicking it gives it a name and type: the name is only a label). Every size slider (length, width, each ceiling height, steepness, eaves, gable ends, porch depth and width) rounds to whole panels, in words, under the track (`builder-guidance.mjs`, `builder-sliders.mjs`): "↓ 34′ 6″ · 2 fewer panels" is the nearest smaller size that needs fewer Sterling panels (the largest size at that lower count), and "↑ 37′ 0″ · same panels" is the largest size that needs the panels you already have; at that size the row reads "✓ 37′ 0″ · panels fully used". Each is one click and one Undo. A background worker finds them by building the house: from the thumb it strides outward in doubling steps and bisects every change it passes to the slider's own step (about 1–3 s a slider on a two-storey house; the slider you just moved goes first). The app's current posts and beams follow the house through each trial size, as in the live preview, and a size the solver had no time to try is left unknown rather than called unbuildable. Builder view runs a fuller sweep and shades the track by panel count. "Same" and "fewer" are decided by purchased CLT volume and shown as panel counts, not prices (the summary card has its own approximate cost line, below).
- **Roof wings (`roof-wings.mjs`, `roof-wing-supports.mjs`, `builder-roof-wings-ui.mjs`):** an L, stepped, T or U outline gets a main roof and a roof over each wing instead of one roof over its bounding box. The outline is split into rectangles from the footprint alone (a wing is named after the outside wall at its tip, so it keeps its settings while the house is reshaped); a wing's ridge runs out from the roof it joins, and the main roof's ridge runs along the sides its wings join, so a gable L is a cross-gable and a hip L is the equal-pitch hip roof of the whole outline. Each wing runs into the roof it joins until it is buried under it, so roofs meet in valleys; panels follow each plane and are cut only along their slope. The Roof step shows such a house as parts (Main roof, Wing…): pick one from its picture tile or by clicking it on the house; a wing has **Match the main roof** (on by default) or its own style, steepness, ridge direction, eaves and gable ends (`shell.roofWings`, slider keys `wing:<id>:<field>`, so previews and slider guidance work per wing). Eaves that would drop below the ground are held to the most that fits, with a receipt, and the solver can make a wing gentler like the main roof. Every gable wing gets a ridge beam (a wing's ridge rests on the main ridge beam or the nearest roof beam across its way, else on a post); porch beams follow the wing roof above (an eave-side porch gets one beam along its edge). Valley and hip framing, and a lower roof meeting a gable wall, are not modelled and need design. Rectangles build exactly as before (`roof-wings-rectangles.test.mjs`).
- **Camera (Fusion 360 style):** middle-drag pans, Shift + middle-drag orbits, the wheel zooms toward the cursor and a double middle-click fits. Left-click selects and never moves the view. On a trackpad, pinch zooms, two-finger drag pans and Shift + two-finger drag orbits. O and H make a plain left-drag orbit or pan; F fits; T switches 3D and plan. A "Moving around the house" card shows these once, and again from ? in the tool dock.
- **View bar (top centre):** **3D | Plan**, a side-view menu (3D corner, Front, Side, From above) and floor chips that are always there. In the plan a chip picks the floor; in 3D it cuts the house open just under that floor's ceiling, so its walls show at full height (All closes it). Each step frames what it changes: Porch looks at the front, Roof at a corner with a gable end, Rooms goes to the plan and remembers your 3D view. The camera refits after a size change unless you just moved it, and picking a tool never moves it.
- **Tool dock (bottom centre), in every step:** Select · Box · Wall · Door · Garage · Window (Keep open in builder view) with their keys, then zoom and fit. Any tool switches to the plan. Door and Window stay picked until Esc, one click per wall. While a tool is on, a **mode bar** says what is happening, with Snap, Type exact… and Done.
- **Summary card (top right):** your floor area, bedrooms, bathrooms, rooms, doors and windows, and how many Sterling panels the house needs. While a slider or picture tile previews a change, the panel count shows the difference beside it (+3 / −5), like a stat in a character customizer. In the plan it shrinks to one line so the floor gets the room. Nothing about spans or loads.
- **Things to look at (`builder-notices.mjs`):** plain design facts from the plan, never code or engineering: a room you can't walk into from the front door (or, upstairs, from the stairs) through doors and open edges, a house with no front door, stairs that come up in a bathroom, closet or garage. Each shows as a badge on the plan, in the room's card and in a pill above the dock, with Show and a one-click fix ("Add a door", "Add 3 doors" for one Undo step). Starters open with a door into every room. Nothing here ever blocks an edit.
- **Background construction (`builder-autobuild.mjs`):** after every change the app picks panels from Sterling's published span tables, panel directions that fit stock, and supports when spans are too long (a room wall made load-bearing, then a beam with posts, then a CLT wall). Roof panels may overhang a support by about 3′ sideways and 5′ along their span (Sterling Design Manual p.35, confirmed by the engineer of record), so a beam carries the roof strip beside its end and collinear beams across a wall act as one line; floors keep full-width bearing. Open porches deeper than that overhang get porch posts and beams automatically (under each eave, a gable ridge and any interior roof beam line), with posts from the ground to the roof. The search does a fixed amount of work rather than running to a timer, so the same house always gets the same construction. Every gable roof gets a ridge beam along the ridge with posts at the gable walls, because its panels' spans end there; every hip roof is framed along its real roof lines (`hip-framing.mjs`, read from the compound roof's faces): a beam under each hip from the corner of the outside walls to the peak, under each valley that touches a hip roof, and along each hip-roof ridge, with a post where lines meet inside the house; the ridge is sized like a gable ridge when nothing lands on it part-way, and hips, valleys, such ridges and those posts carry stated placeholder sections (size needs design); their connections, the outward push at the corners, what carries the posts down, and valleys between two non-hip roofs are left to the engineer. Posts and load-bearing walls above the ground floor must land on an outside wall, a load-bearing room wall or a post or beam below; otherwise the solver stacks matching supports underneath or asks for a change. Steep roofs whose panels are too long for stock get roof beams before their pitch is lowered. Where Sterling's documents leave a convention open, the app follows their wording and says so in builder view and the design package: span is measured centreline to centreline ("distance between supports", Spec Guide p14, with the grid examples on Design Manual pp16–17), cut pieces keep ¼″ in reserve for the ±¼″ length tolerance (Design Manual p8), and floors are hung between walls on ledgers or brackets. Posts stay out of living rooms, kitchens, dining rooms and garages, and beams are moved onto a nearby room wall where that works, so posts sit inside walls. When posts or beams are added, the app shows them with a brief look inside the house and a one-line note. If no construction can build what you asked for, the summary card asks one question in house terms with picture choices ("Switch to a gable roof", "Make it 19′ wide · −600 ft²") and Undo. Engine messages never reach the homeowner.
- **Wall looks are the owner's (`wallFinish`, `drywallDisplayParts`):** an inside wall's card offers **Painted / Wood / Open**; an outside wall offers its **inside face: Wood / Painted**. A wood wall is exposed CLT; a painted inside wall is studs unless the app needs it to carry load, when it is CLT shown painted; a painted outside wall gets a ½″ drywall layer on its inside face, cut to that room's stretch of the wall and the panels' outline. Builder view shows the true construction.
- **Placing doors and windows (`placeOpening` in `builder-model.mjs`):** with the Door, Garage or Window tool, the nearest wall within 3′ shows a live preview of the opening where it would land, with the distance to each end of the wall and its width. The side of the wall you point from is the room a door opens into; the hinge goes on the end nearer a corner (the card flips it). The opening follows the pointer to the inch, snaps to the middle of the wall within 6″, keeps 4″ clear of the wall's ends and of every other opening, and slides to the nearest free spot; where nothing fits, the preview says so in red, and clicking away from any wall just says "Point at a wall". Dragging an existing door or window uses the same rule, and a drop where it does not fit puts it back.
- **Garage doors:** a **Garage** tool in the dock (G), **Garage** next to Single/Double in a door's card, and **Add a garage door** on a room labelled Garage. Ground floor, outside walls only; 8′, 9′ or 16′ wide by 7′ or 8′ tall; drawn as a sectional door. Like other openings, it is cut out of its wall and given a header (below).
- **Openings are cut out, headed and styled (`openings-cut.mjs`, `builder-headers.mjs`, `opening-styles.mjs`):** every door, window and garage door is a real void in its wall. A CLT panel is still ordered whole; the opening is a fabrication operation on it (solid kernel `cutout` operation), so the 3D view shows the hole, net panel area and CLT volume drop, an opening across a seam is cut in each piece, a panel wholly inside a wide opening is not ordered, and each cut records its offcut (12″ × 12″ or more is noted as potential, never credited). Doors carry the Design Manual's 2½″ shipping base (field cut) as a note; corner radius, edge distances and spacing are shop-drawing details and are not checked (`data/openings_modifiers.json`). A stud wall opens up around the opening with king and jack studs, a header and cripples, counted in the framing; a CLT wall (and a load-bearing stud wall) gets a glulam header recessed into its inside face, sized by `beam-sizing.mjs` for the strip of floor and roof the wall carries (the panels' span direction decides which walls carry what) in the headroom above the opening. An opening too wide for any header there is made the widest that works (or lowered just enough) in the same edit, with a receipt and Undo (`fitOpenings`, run in `builder-session.mjs`). Header sizes are conceptual, shown in builder view (Build → Parts → Openings) and the design package. The card offers picture tiles: doors Single, Double, Sliding, French (and Garage); windows Fixed, Casement, Double-hung, Wide picture. A style is a look plus default sizes (`setOpeningStyle`), drawn distinctly in 3D and with its own plan symbol (`builder-opening-draw.mjs`); an opening with no style keeps the original look (single, double, fixed). Drywall and plan walls are open where the openings are.
- **Beams and posts (`builder-beams.mjs`):** selecting a beam shows tiles for 0–4 posts, each with the beam depth it needs (sized like the app's own supports, hidden or explained when it would not fit the headroom), where its ends rest (an outside wall, a CLT wall, or a stud wall with a post built into it), **Flush with the wall / Wider than the wall** where a wall runs under it (flush allows a 3⅛″ glulam), and **Hidden connectors / Exposed hangers** (Sterling Design Manual p.23; the part and capacity come from the engineer). Dragging a beam, sliding a post or changing any of these makes the beam the owner's (`keepSupport`, one Undo step): the solver keeps it, drops any of its own supports on the same line, and plans the rest around it. **Let the app place it** hands it back. A beam the owner keeps adapts to every edit the way walls do (`refitOwnerBeams`, run on every commit and every live-preview frame): an end on an inside wall follows that wall wherever it moves, an end on an outside wall stays on its inside face as the house grows or shrinks, a beam on the ridge follows the ridge, and posts near an end stay beside it. Its size is re-checked for the new spans: a size that still passes is kept, one that fails is re-sized, and posts are added only when no beam within the headroom can span; anything that grew or was added is said in the change's receipt. **Held up by Beam / Wall** (`beamWallPlan`): one click turns a beam into ordinary painted walls along its line on the floor below (an Open edge there is closed; the owner's own beam is removed in the same Undo step), and the solver makes them load-bearing. A stairwell beam becomes the stair's own side wall, beside the stair and its stairwell only, so the rooms it reached over stay open; a beam across the stair's path stays a beam and says why (a wall there would block the way up), and an owner beam that crosses a stair becomes walls up to the stair with a beam left only over it, so the stair keeps its headroom. Porch beams and the ridge beam stay beams, with the reason shown. The other direction is the wall's **Open, beam above** look (shown on load-bearing walls): the wall opens and a beam takes over. On floor plans beams are drawn as architects draw overhead beams, dashed with posts as solid dots, and picked by their line; their 3D solids are left out of the plan cut so they no longer read as walls. One beam path: a load-bearing floor wall built as a beam on posts or on CLT ends is built by the support engine as a derived beam assembly (`deriveWallBeams`, id `architecture-<level>-<wallId>`), with the same section, ends and posts as before; nothing is saved differently. A beam the owner draws, drags or runs across the floor may not cross a stairwell or hang lower than 6′ 8″ over a step (`stairBeamConflict`, `beamStairCheck`): the drag says so in words and the receipt offers the nearest fix in one click (move it to the stairwell's edge or just clear of the headroom, stop it before the stair, or draw it beside the stairwell), with posts off the treads and one Undo step; the beam card shows the same for a beam already over a stair, and post choices whose beam would be too deep for the headroom are not offered. The app's own stair headers are exempt.
- **Look step (`builder-look.mjs`, `builder-look-parts.mjs`, `builder-look-ui.mjs`, `viewer-look.mjs`):** the outside of the house as picture tiles and colour swatches, after Porch in the rail: wall cladding (natural wood, smooth paint, board and batten, stucco) with a colour, roof material (metal, shingles, wood shakes) with a colour, trim, door and window-frame colours, porch post style (square, round, tapered) and porch/balcony railing (none, simple, picket, cable). It is the optional `project.look` (old files and the blank start use `DEFAULT_LOOK`; each starter has its own) and is display only: it is left out of `builderSignature`, the solver never reads it, and one click is one Undo step (`setLook`, `commitLook`). Hovering a tile or swatch redraws the 3D house with it (no rebuild); moving away puts the picked look back. In the homeowner 3D view the look is thin layers over the CLT: cladding over each outside wall (cut around doors and windows, and on the porch face of porch side walls), roofing over each roof panel, corner boards, fascia, door and window casings, the app's own porch posts restyled in place (same spot and height) and non-structural railings along the open porch or balcony edge, with a walkway gap by the front door that never has a post in it. Patterns are painted on a canvas at run time (no image files). Builder view shows the true CLT with none of it, and floor plans stay clean. `finishQuantities(project, built)` returns cladding area net of openings, roof surface, trim length (corner boards, roof edges, casings), railing length and porch posts from that same geometry: plain measurements before waste, no prices or brands; the design package lists them as "Finishes", apart from the Sterling panels. Nothing here adds supports: a shallow porch has no posts, so its roof still overhangs from the house wall.
- **Inside walls look finished:** a stud wall is drawn as one wall faced with ½″ drywall on both sides; builder view shows its studs and plates, and the parts list counts them either way (`drywallDisplayParts` in `builder-canvas.mjs`).
- **Rooms come from walls:** you draw walls; every space they close in (with the outside walls) is a room. A wall across a room splits it (the bigger part keeps the name and type), removing a wall joins two rooms, and Delete on a room opens it into the neighbour it shares the most wall with. The **Box** tool (R) is a shortcut that draws four walls at once; the space it closes in is an unlabelled room until you name it. An inside wall can be set to **Open, no wall**: it still divides two rooms (an open-plan kitchen and living room) but nothing is built there and no door fits. A room drawn in the middle of an empty floor leaves a ring around it, so the app divides that ring with an automatic open edge and removes it again when it is no longer needed. Gaps under 2′ between walls are not rooms. Names, types and "keep this size" survive edits and Undo because each space keeps the identity of the room it overlaps most.
- **Supports use your walls first:** support lines for every floor and the roof are planned together. A wall you drew that runs the full width where a line is needed becomes load-bearing (every piece on that line together); otherwise a beam with posts goes in. Every line above the ground floor stands on a line or wall below, and a stairwell edge right beside a load-bearing wall needs no extra beam. Porch beams rest on the house wall at their inner end. Doors and windows can be dragged along their wall or onto another wall.
- **Beams and posts are sized (`beam-sizing.mjs`, `builder-sizing.mjs`):** every beam the app places carries the floor or roof halfway to the next support on each side plus anything standing on it from above, and is sized as a glulam beam (24F-V4 reference values) for bending, shear and deflection (floors span/360 live and span/240 total, roofs span/240 and span/180), keeping 7′ clear under it (24″ deepest; 36″ for a ridge). Posts are spaced as far apart as the deepest allowed beam can span, so a bigger beam replaces posts; each post is sized for the load on it with column buckling, and a post built into a wall is braced by it so it can stay as thin as the wall. A stair header is held to 12″ only where the climb passes under it; one running alongside a straight flight sits beside the stairwell and gets the room's headroom (`maxDepthFor`, `withStairHeaders`). A ground-floor beam that even the deepest allowed section can't carry gets a post at the middle of its longest span, clear of any stair; a beam that still can't be carried (an upper-floor ridge under heavy snow, say) is never passed off as built: the house counts as needing a change, the summary card asks the house-terms question ("One of the beams would be too long to hold up without a post along the way") with checked fixes, and "Before you send" says so. Builder view lists every beam's size, span and post loads, and the design package has a Beams and posts table with the assumptions. These are preliminary sizes from basic mechanics; an engineer confirms them and designs the connections.
- **Redo the construction (Build → Overrides):** works out the panels, beams and posts again from the design. Drafts saved in this browser are re-solved automatically when they open; an imported file keeps the construction saved in it until you choose Redo or a builder lets the app decide.
- **Supports wait in Rooms (`builder-app.mjs`, user direction 2026-10-05):** while the Rooms step is open, edits neither remove nor re-plan the app's supports, so the owner can place walls and beams first; the step's Supports box says when the plan is out of date and **Plan supports** runs the planner as its own Undo step (the owner's beams stay and the rest is planned around them). An edit in any other step plans as usual. **Draw a beam** (dock Beam tool, B; `drawnBeam`/`sizedDrawnBeam` in `builder-beams.mjs`, model command `addSupport`) drags a beam on the plan: it holds up the floor above (the roof from the top floor), stops at the outside walls' inside faces (an end within a foot snaps to them), gets the fewest posts a beam within the headroom needs (posts only where its ends rest on nothing), becomes the owner's, and replaces any of the app's beams it would cross; crossing one of the owner's beams is refused in words, because crossing or overlapping beams are not supported (support validation rejects members that overlap in volume).
- **What panels rest on (`supportCarries`, `ignoredSupportWalls`):** floor panels rest only on a support line that runs across them and reaches across the whole floor, wall to wall: a load-bearing wall, a beam, or both on one line. A load-bearing wall is built as its look says: painted is a load-bearing stud wall (its studs and plates are in the framing count, no CLT is added; bearing width 3½″, `FRAMED_BEARING_IN`), wood is CLT. Any wall that isn't load-bearing is an ordinary partition. A wall's card has **Holds up the floor above: If needed / Always** (model `support: true`): Always builds it load-bearing at once, so the panels above count it even while supports wait in Rooms, and the planner must keep it as a line (a forced line in the search; plans that ignore an owner's wall rank below ones that honour it), turning the panels if that is the only way. Walls made from a beam get Always. The wall and beam cards say plainly whether panels overhead rest on them and, if not, why (it runs the same way as the panels, or doesn't reach across); a beam that stops short is drawn faded on the plan as "Not carrying yet" and its card offers **Reach across the floor**, which runs it wall to wall and re-sizes it. Posts placed for a drawn or extended beam move off any stair (`postsClearOfStairs`).
- **Supports on one line count together (`lineCoverage`, `SUPPORT_LINE_TOLERANCE_IN`):** beams and load-bearing walls on the same line (within 1″) that meet end to end (gaps of 1″ or less) reach across together, so the floor panels above rest on all of them. A load-bearing wall that stops short joins the support layout when other supports carry on along its line (`joinPartialLines`); a stud wall running on under a beam counts only where the beam isn't, and members that would overlap never combine. A beam drawn toward a load-bearing wall on its line stops at the wall's end and rests on it with no post (`drawnBeam` `wallStop`, `beamEndRest` `'wall_end'`), follows that end when the wall changes, and its card's **Reach across the floor** offers just the stretch to the wall. Planning treats an owner's beam that reaches across with walls as a support line and adds no beam beside it. Roof lines keep their own rules.
- **Stair tool (dock Stair, S; `stairAt`):** click where a stair should go: a straight stair centred there, running whichever way fits, slid to the nearest spot that fits; it then drags, turns and reshapes from its card. The Rooms step also offers Place a stair / Add a stair below the top floor.
- **Balcony over rooms (recess `startFloor`, `shellAtLevel`):** in the Porch step, a front or back setback on a house of two or more floors has **Below it: Open porch / Rooms, balcony above**, and on three or more floors **Steps back on: Floor 2/3/4**. The floors below keep that end (their rooms grow into the old porch), the chosen floor steps back, and the slab under the strip is a balcony deck on top of the rooms, running under the stepped-back walls, with a Look railing along the open walls below (`deckEdges`, `guardOutlines`). It works on box, L and stepped outlines and on part-width setbacks; on a drawn outline each storey builds its walls from its own outline and each slab is the part both floors share (`slabParts`). The planner puts a beam under the stepped-back wall on the floor below, wall to wall (several runs on an L), with a post wherever it stops over a room (`withSetbackSupports`), or makes the owner's wall or beam on that line the support. Removing floors moves the balcony down to the new top floor; at one floor it is an open porch again.
- **Floor outlines (`shell.floorOutlines`, `floor-outlines.mjs`):** on the plan of floor 2 or above, drag an outside wall in or out and only that floor changes (`pushFloorOutlineWall`). A floor smaller than the one below leaves an open top: a balcony deck with a Look railing by default, or a low flat roof when the owner picks **Roof** on its card in 3D or in the Floors step (`lowRoofs`, `setExposedUse`). A floor bigger than the one below overhangs: the slab reaches out under it, the overall size grows to the box around every floor, and the app puts a beam under each open edge of the overhang with a post at each outer corner (floors cannot cantilever under the published rules). The app also puts a beam (or uses the owner's wall) under every upper outside wall that stands over rooms. The main roof, including roof wings and hip framing, covers the top floor's own outline. **Match floor 1** in the Floors step puts a floor back; a house back on one rectangle is the box plan again. Each entry is `{level, vertices, wallIds, lowRoofs?}`, absent when every floor follows the ground floor; every per-floor consumer reads its floor through `shellAtLevel`, and houses without it build byte-identically (`qa/live-desktop-regressions/floors-fingerprint.mjs`). Porch setbacks are still stored as recesses; low roofs are flat panels shown in the plain roof colour; overhang beams and posts are placeholder sizes for design.
- **Drawing snaps to walls (`builderCanvasSnapPoint`):** a point for a new wall, box, open area or beam that lands outside the house comes back onto the outside wall (so clicking the outer half of a drawn outside wall works), then snaps onto any wall line within 14 px at any zoom, ahead of the grid; the grid never pushes a point back outside. Alt still places freely, inside the house.
- **Panels above on floor plans (`builder-canvas.mjs`):** a Panels above check (on by default in plan view) outlines every panel of the floor or roof just above the floor shown, with its two ends drawn solid since each must land on a wall or beam. A floor panel whose clear span is longer than any Sterling layup is published as compliant for at the house's loads (`longestPublishedSpanIn`) is red with its span and that limit, so it is clear where another support is needed.
- **Stairs (`builder-stairs.mjs`):** every house with more than one floor gets a stair up from each floor, placed automatically against a wall in a hall or living space, inside one room on each floor and clear of walls on both. It is sized from the floor-to-floor height using residential stair rules as design rules: risers at most 7¾″, 10½″ treads, 3′ wide by default, 6′ 8″ headroom under the stairwell beam, and a 3′ landing when one flight would rise more than 12′ 7″. Four shapes: Straight, Landing (a flat landing partway up the same run), and Turn left / Turn right (a quarter turn at a square landing, so the stair arrives 90° from where it starts). With a landing, Lower/Higher moves it a step at a time, keeping two steps either side and each flight within 12′ 7″; Straight removes it. Shapes the rise rules out are greyed with the reason; when a ceiling is too tall for one straight flight (over 12′ 7″ of climb), the card offers **Lower the ceiling to 11′ 9″ and go straight** (low enough for any floor panel the app may choose), one Undo step. The floor panels above are cut around the stairwell (an L for a turning stair, leaving the corner beside the lower flight as floor), and the solver adds a beam along each stairwell edge that crosses the panels' span, running to the nearest wall below with a post at each end, so the cut panel ends are carried. A wall drawn along a stairwell edge (within 12″) carries it instead and becomes load-bearing; the beam then only bridges what the walls leave, resting on their ends without posts. At the inside corner of an L that beam moves to sit beside the stairwell and stops at it on a post in the corner, so no beam crosses the stair's headroom. Floors lists each stair (Show or Add a stair); its menu has Shape, Landing, Width (3′, 3′ 6″, 4′), Turn, Reverse and Delete, and a stair can be dragged. Reverse walks a turning stair the other way (it turns the other way and keeps the same floor space). Reshaping, turning, widening, dragging or a later wall, size or height change moves the stair to the nearest spot where it fits rather than refusing, keeping its shape when it can. Plans show each tread and the landing with an Up arrow that follows the turn on the floor below, and the dashed stairwell and Down above. The design package lists risers, rise and tread, shape, width, floor space and stairwell size (an L's area and outer size).
- **A bigger house grows at the back (`resizeMaps` in `builder-resize.mjs`):** length and width change the band of rooms behind the last cross wall at the back (or the far side); the front, porch, entry, stairs, doors and windows stay where you put them. Shrinking past a 6′ band frees the next band forward too, and only when no band can take it does everything stretch evenly. Dragging an outside wall grows the rooms beside that wall instead. Panels follow the same rule: every wall, floor and roof run is laid from the front at full 92″ width with its partial panel at the back (both roof slopes too, so their seams line up across the ridge), so growing the house only widens the last panel in each run until a new one appears.
- **Live, smooth previews (`builder-preview-worker.mjs`):** while a slider drags or a tile is hovered, the house is rebuilt in a worker (newest value only, at most one in flight) and the canvas only redraws, so the slider and camera stay at 60 fps on a two-storey house. A preview keeps the seam layout the house has, reuses the solids of pieces that did not change or only moved (`solid.mjs` kernel cache), and the 3D view keeps every mesh whose shape is unchanged, with shared materials and one redraw per update (`viewer.batch`). The change you let go of is built in full, exactly as before; an unchanged piece reuses its solid only when it is byte-identical.
- **Changes never get stuck (`builder-resize.mjs`, `reshapeBuilderProject`):** sizes, porches, roof direction and L/stepped outlines carry rooms, walls, doors and windows into the new outline; anything that no longer fits is trimmed and named in a short note with Undo. Only a room marked "Keep this size when the house changes" can refuse. An L or step is cut as big as its tile shows, at the corner that trims the least room area; it steps down a size only where the big cut would remove a room or leave one with under half its area, and a cut that would land mostly on a porch is a last resort (`fitShape`). A room that vanishes into its neighbour once rooms are rebuilt from the walls is reported as removed, not trimmed. When the outline grows back (an L or step filled in, a full porch made part-width), the old outline line keeps a wall beside each room except one, which grows into the regained space, so neighbouring rooms never dissolve into one (`keepOldOutline`); a full porch made part-width leaves the rooms where they are. Room walls the new outline doesn't cut are kept however short.
- **One card per selection:** clicking a room, wall, door, window or stair opens a card beside it that never covers it (if no side fits, it docks top left with a line to the object). Rooms: a room-type picture picker, name, keep size, delete. Walls: Wall or Open, what deleting it joins, Door, Window, Split, Delete. Doors: Single or Double, width, hinge, swing, position. Exact numbers open inside the card. Right-click gives the same verbs at the pointer; Delete or Backspace deletes the selection.
- **Nothing is held back without saying so (`builder-holds.mjs`):** a padlock shows on locked walls and on rooms that keep their size, on the plan and in the Rooms list. A selected object lists what holds it, with Show (it pulses on the plan) and a one-click release, and Delete reads "Delete…". If an edit is held, its card says what holds it and offers "Let Kitchen resize and delete" or "Unlock and delete" as one Undo step; only the pins that are actually in the way are released.
- **Receipts and History:** every edit's receipt says what happened, including what the app did as a result (rooms joined, posts added, a gentler roof), in one line with Undo. It stays while the pointer is on it. "Saved · History" in the header lists every Undo step in words; picking one moves Undo there.
- **Get my design:** "Before you send" lists anything still open with Show and its fix (nothing blocks printing), then the package for an engineer and a supplier: renders, a plan of each floor, room schedule, doors and windows, Sterling panels by product, beams and posts, and the list of what still needs engineering and a supplier quote. Print or save as PDF; download the panel order (CSV), the house file and the full technical report.
- **Builder view (File → Builder view, or click the badge to leave):** a **Build** step joins the rail, so the model keeps its full width. Its tabs (Decisions, Overrides, Parts, Loads, Notes) hold everything the app decided and how: build status, panel count, "How it's built", every wall's construction with Auto or 🔒 and Unlock, Reset all to Auto, panel-type and direction locks (`project.construction.locks`, wall `locked`), design loads, joints, ideas that save panels, parts, and what the model doesn't check. Locked walls get a badge on the plan and a wall-type legend. Seams and splines show only here.
- **Approximate cost (the design package section is headed "Approximate materials cost" with "Not included: tax, delivery, labour and engineering." above the table; `builder-pricing.mjs`, `builder-pricing-ui.mjs`, `data/pricing-approx.json`, user direction 2026-10-05):** the summary card has one quiet line, "about $X to $Y" with *approximate* beside it, recomputed after every edit and shown with its change (+$ / −$) while a slider or tile previews, like the panel count. "How we estimated this" lists what is and is not counted, the date prices were read, and links to every source. The design package has an *Approximate cost* table (quantity, low, middle, high, numbered sources) headed "Approximate, from public online prices retrieved <date>; not a quote", and builder view's Parts tab has the breakdown with unit prices and a confidence note. Every price is a low, typical (median) and high derived from recorded public observations (retail listings, a cost guide, one industry report) with URL, publisher and retrieval date; nothing is invented: an item with no sourced price is left out of every total and listed as not counted. Quantities come from the builder's own takeoff: full stock panels bought (priced by volume), glulam beams and timber posts (board feet of the sized sections), 2 x 4 studs and plates (length), ½″ drywall (both faces of stud walls plus the inside face of painted outside walls, gross area), joint plywood (area), doors by kind and wall, windows (area) and garage doors by width. Stairs, connectors, foundation, delivery, crane and labor, roof covering, railings, cladding, finishes, tax and fees are not counted (roofing and railing prices are held in the table for when the builder counts them). The CLT price is a modeled industry figure (Mass Timber Performance Index 2025, $42 to $44 per ft³, plant price without transport), not Sterling's; no regional multiplier is applied because none was sourced. Nothing about price blocks an edit. `node browser-pricing-check.mjs` (with `STERLING_QA_URL`) drives the journey in headless Chrome. **By part (user direction 2026-10-06):** `estimateCost` also groups its lines into the categories the owner thinks in: CLT panels (with joint plywood), Beams, Posts, Framed walls (studs, plates, king, jack and header framing and drywall as one category priced for the whole wall, area shown, components listed beneath it in builder view and the package), Doors and windows (garage doors included) and Cutouts. The categories add up to the total exactly (a test checks it) and the line items are unchanged. The summary card shows the total and a breakdown of at most six rows, "label  $low to $high", rows with no cost in the house hidden, an unpriced row shown plainly as "not priced"; while a slider or tile previews, each row carries its own change (nearest $10, or $100 from $1,000). In the plan the card is one line and carries the total; the breakdown opens with the card. A selected door, window, garage door, beam, post or stud wall shows one quiet "about $X to $Y" line on its card (`builder-pricing-objects.mjs`, the same table and rules; a stair says "Not priced"). **Cutouts are not priced:** a search of public sources (the International Mass Timber Report's Mass Timber Performance Index, CLT manufacturing papers, a machining-tool maker's case study, WoodWorks slides and general cost guides) found no per-cutout, per-foot or per-square-foot price for CNC machining of CLT openings (the Index says only that CNC fabrication is part of its modeled panel price), so the Cutouts row shows how many cutouts and how many ft² are removed (wall openings; a stairwell is counted separately) with "not priced: ask Sterling", and they are excluded from every total. A sourced price recorded as `cutout_wall` (ft²) or `cutout_stairwell` (ft²) in `data/pricing-approx.json` would be picked up with no code change. `qa/live-desktop-regressions/price-breakdown-journey.mjs` drives the breakdown in Chrome.

Imported files keep their saved construction until a builder chooses "Let the app decide". The File menu downloads or opens house files, saves named versions (with a picture; Open asks first), starts another house, sets units, and turns builder view on or off. Escape closes a menu, then the drawing tool, then the selection.

New placement uses grid/alignment/module snapping. Moving or stretching existing
objects uses magnetic guides; exact fields preserve precise off-grid geometry.

The retained panel workbench is at /visualizer/legacy.html. Import its v1/v2 JSON
to retain the shell, recesses, roof, support layouts and metadata. Builder v3
exports include interior architecture and reopen in the builder. Source support
assemblies retain their exact IDs and editable beam/post geometry.

This product is desktop only. See [the live interaction intent](../LIVE-DESKTOP-INTENT.md)
and [desktop verification](../LIVE-DESKTOP-VERIFICATION.md). The older
[audit resolution](../AUDIT-RESOLUTION.md) is historical evidence. The engine
details below describe the retained v2.7 workbench.

## Retained v2.7 workbench

A local conceptual CLT geometry and cutting study, backed by the separate Sterling
V3+ Southern Pine catalog. It supports preliminary selection and takeoff. Qualified
engineering and supplier review are required for the actual structure. No capacity
calculation, site/code approval, supplier quote or fabrication approval is produced.
Every model and material result retains `structuralApproval: false`.

## Run

From this directory, run `node server.mjs` and open http://127.0.0.1:4173.
Node 20+ is recommended. Runtime browser dependencies are vendored locally, including
Three.js 0.186.1 and its MIT license; using the app needs no npm install or CDN access.
WebGL is required. The server binds to loopback only. No deployment was performed.

## Implemented behavior

- Building length/width, one through four stories with independent clear heights,
  and inset slabs between stories. The lower exterior wall continues through the
  slab edge. Ground floor and foundation are excluded.
- Actual gable, shed, flat and hip roof panelization. Eave and rake overhangs are
  independent and accept zero, on both reference axes. Hip planes use equal pitch;
  the physical ridge follows the longer footprint. The reference-axis setting
  orients its overhang directions rather than promising a hip ridge direction.
- Closed, consistently oriented physical CLT solids; complementary half-lap cuts,
  recessed spline cuts and separate plywood solids when thickness is explicitly
  supplied. Unknown thickness produces a selectable outline and null volume.
- Depth-tested Three.js rendering and nearest-face picking, Fit and camera presets,
  orbit/pan/zoom, touch navigation, world-axis length/width/top-story-height handles,
  section caps and exploded views. Display transforms do not alter takeoff quantities.
- Stable-world 2D drawing/resizing, snap and keyboard editing; inline numeric errors,
  last-valid preview, cancel, undo/redo; exact canonical-inch save/import and migration
  of v1 `height`/`overhang` saves. Building dimensions default to feet and inches, with fraction/decimal input. Panel thickness, joint groove depths and saw-cut width stay in inches. Facade setback and segment dimensions use the building display units. Canonical calculations stay exact; metric is also available.
- Model-first desktop and mobile layouts, mobile controls dock, contextual piece
  provenance, stock assignments/cut maps, JSON and CSV downloads, and explicit
  unassigned pieces when catalog blanks are insufficient.

- A five-step guide: House brief, Shape, Layout, Supports, Review and
  reuse. The brief records desired and minimum footprint area, fixed dimensions,
  allowed dimension changes and an interior-space preference. Advanced controls
  retain the detailed geometry, joint, support and source tools.
- Automatic complete-house comparisons evaluate dimensions and interior supports
  together. Each proposal uses its final panelization, stock packing and physical
  material quantities. Plans and temporary 3D previews show support locations,
  room impact and separate timber quantities. Applying a proposal changes dimensions
  and support assemblies in one action; one Undo restores the preceding house.
- Last-valid local draft recovery, named house recipes and variants. Downloads
  remain available when browser storage is unavailable. A variant retains the
  original named recipe. Physical design exports keep the existing v2 format with
  optional strict intent/name metadata; older designs remain importable.

## Direct wall layout

Layout exposes overall length and width and each actual exterior wall's length
and position. Rectangle, L-shaped and stepped starting shapes are editable;
Add a step creates more individual wall segments. Select a wall in the list,
Plan or 3D and push or pull its handle, use the numeric fields or move it with
arrow keys. Drag previews commit as one Undo; Escape restores the previous layout.
Moving a left/bottom edge rebases the canonical origin. Display compensation keeps
the wall under the pointer; Undo/Redo reverses that coordinate shift without
resetting the user's camera or adding view fields to the physical recipe.
Overall dimensions scale the existing outline along each axis while preserving
its wall IDs. A wall-length edit keeps its starting corner and moves the following
perpendicular wall. Coordinates are inches internally and use the selected display
units in the controls. The smallest x/y corner is the current outline origin.

The actual orthogonal outline drives exterior walls, occupied slabs, roof panels,
support placement, stock packing and quantities. Custom footprint area is the
actual enclosure after inset-wall cuts, before wall thickness; missing wings do
not count as floor area. Roof overhangs remain explicit. Existing inset walls,
balconies, reserved areas and loads compose with the outline. New concave corners,
partition boundaries and roof connections remain conceptual and require engineering.

An incompatible support or reserved area leaves the last valid house available.
For a support conflict, an explicit action removes interior support assemblies
and applies the proposed outline in one undoable change. It preserves loads,
reserved areas, inset walls and balconies; remaining invalid placements still
block the change. Comparisons preserve the custom shape and evaluate their final
physical quantities. They remain separate from direct editing.

Portable v2 designs include an optional strict `footprint` object with stable wall
IDs. Old designs without it retain the original rectangular/setback path through
`footprint: null`. Original recipes and variants remain available. The earlier
verified v2.6 guided release is preserved separately as a checkpoint.

## Geometry and material policy

Wall/roof contact is an ideal conceptual bevel/seat. Roof thickness is normal to
slope, represented by vertical shear extrusion and ideal ridge/hip miters. These
provide geometric contact without an engineered bearing, roof connection or
manufacturing tolerance. Floor supports, horizontal story joints, ridge/eave,
corner connections, hardware, drainage and clearances remain unresolved.

Strong directions are vertical for walls, down-slope for roofs, and the selected
axis for intermediate slabs. Each panel blank keeps its strong direction; no
unsupported cross-span splice is added to make stock fit. Shaped parts receive conservative blanks; triangle nesting is
excluded. Best-found guillotine packing compares two seam distributions, three
piece orders and three stock-length preferences. It is deterministic but does not
claim a global optimum. Only assigned reuse reduces purchases. Remaining rectangles
at least 12 by 12 inches are potential, uncredited inventory.

Actual manual pp30/32 drawing dimensions are transcribed into `joints.json`. Half-lap profiles are four inches wide with two horizontal quarter-inch shoulder clearances, giving 3.75-inch assembled overlap. Each spline recess is four inches wide (the source HOLD dimension), with 0.75-inch preferred depth and a centered 7.75-inch strip. A configurable panel gap defaults to 0.125 inch as a chosen assumption within the source maximum; the default side clearance is 0.1875 inch. Plywood defaults to nominal 0.75 inch as an explicit assumption, producing zero nominal depth clearance; actual product thickness, grade and fit require confirmation. Explicit null still produces an unknown-thickness outline. Front-flush placement and mirrored assembly are geometric interpretations. Depth does not establish actual plywood thickness. Sheet packing, spline splices and
fastener quantities are unknown. The manual p33 `x inches` placeholder is retained
and excluded from numeric rules. WoodWorks generic floor comparisons are separate
from Sterling product facts and do not become prices or wall-installation rankings.

`materials.mjs` accounts from the same closed solids used by the viewer, in cubic
inches: physical demand/assignment, stock, profile chips, shape trim, potential
offcuts and residual scrap. Unknown plywood volume is null. Incomplete stock fit
withholds complete purchase/waste/utilization fields and labels assigned-only partial
amounts. Prices and hardware counts are null. Catalog fit alone is not span approval.

The nine original `data/*.json` files, including every core span cell and the separate
opening modifier dataset, are unchanged from the pre-rebuild audit. The workbench
does not calculate structural capacity or cut openings. `lookup.py` remains the
separate exact-key, fail-closed source lookup; no interpolation, extrapolation,
capacity reductions or structural equations were added.

## Verify

```sh
npm test
../.venv/bin/python audit_joints.py
```

The first command needs only Node and runs the model, solids, material
accounting, integrated support and independent assembly tests. For the original foundation, run
`python -m unittest discover -s . -v` from the project root in an environment with
`requirements.txt` installed. The producing Mac's `.venv` is excluded from the ZIP.

Browser QA needs the development dependencies (`npm ci`) and a running server. Open
the local URL with `node_modules/.bin/agent-browser`, obtain its CDP URL with
`get cdp-url`, then run `node browser-v2-check.mjs '<CDP URL>'`. `browser-check.mjs`
forwards to this v2 suite. Run `browser-extension-check.mjs`, `browser-recess-check.mjs`, `browser-visibility-check.mjs`, `browser-support-check.mjs` and `browser-support-view-check.mjs` against the same CDP URL sequentially for units, efficiency, floor, inset, display and support controls. Run `node support-view-check.mjs` and `node support-integrated-view-check.mjs` for independent support mesh/contact, section and visibility checks. Run `browser-integrated-support-check.mjs` and `browser-integrated-support-view-check.mjs` for the combined recessed-floor/roof browser flows. From the project root, `python validate_workbench.py` validates the captured exports and rejecting schema boundaries. `design.schema.json` validates v2 exports; model validation
also enforces cross-field constraints. `qa/rebuild` contains the actual exported
design, CSV, logs, screenshots and machine-readable verification records.

For the custom outline, run `node browser-footprint-edit-check.mjs '<CDP URL>'`
and `node custom-footprint-view-check.mjs`. The first uses actual desktop/mobile
controls and touch, original/variant recovery and portable downloads. The second
independently checks 16 outline/roof/axis viewer cases and origin-rebase gestures.
`node --test footprint.test.mjs` also runs 24 final-mesh intersection cases with
volume-reconciled concave-part partitions and zero skipped pairs. Its finite proof
scope is described in `qa/rebuild/footprint-geometry-validation.md`.
`node run-browser-regressions.mjs` runs all eight legacy browser harnesses using
fresh isolated local Chrome profiles. Set `STERLING_QA_CHROME` for another local
Chrome executable. These commands never attach to the user's saved browser tab.

Verification results and exact counts are recorded in `qa/rebuild/release-verification.json`.
The combined tests cover all four roof types, both reference/grain axes, whole and
partial insets, retained balconies, one through several occupied stories, roof/floor
support chains, missing contacts and source-reference boundaries. Independent
physical tests inspect raw closed meshes, full-contact patches, roof transition
roots, occupied-footprint unions, positive solid intersections, volumes, section
caps, visibility and nearest-face picking. Browser tests use actual controls,
Compare/Apply, repeated edits, invalid-placement recovery, save/import/history,
units, mobile layouts, section/explosion and picking. Source hashes, schema exports,
foundation tests and source-joint checks are verified separately. Finite probes are
not an exhaustive structural or collision proof. No licensed structural or
manufacturing review occurred.

Unresolved engineering, stock availability, unsupported
span conditions, opening effects, supplier tolerances and pricing remain explicit.

## Efficiency proposals and floor views

Layout offers a secondary material comparison of up to six dimension states, including the
exact current house, crossed once with existing supports and three support families.
The entire study uses at most 24 physical model evaluations, including the baseline;
it does not run a separate 80-model dimension search first. A proposal is the best
found among those finite concepts within the accepted brief. It is not a global
cost, structural or layout optimum. The existing-support alternative is evaluated
separately and can change dimensions without adding supports; keeping the exact
house is also explicit.

The hard minimum area, locked dimensions and zero flexibility are enforced exactly.
Selected panel types, roof/floor settings, heights, recesses, balconies, joints,
loads, manual target and keep-open conditions remain fixed. Support proposals
replace the whole roof-to-foundation concept chain with an explicit replacement
scope. Actual post-support CLT purchases include bearing walls. Added glulam,
other timber, wall/post footprints and material changes are displayed separately;
prices and adequate member sizes are unknown. The room preference participates
in comparison ranking and does not promise an open floor plan.

When an inherited support pattern prevents a manual resize, Shape provides an
explicit Remove interior supports to resize action. It removes the floor and roof
walls, beams and posts and accepts valid typed dimensions in one undoable change,
while retaining room reservations and loads. The original named house remains
available. The next complete-house comparison builds new support patterns for the
new dimensions. A changed pattern is never treated as preserving span approval.

Previewing changes the display only. Return, Escape, navigation, edits, import and
history restore the current house. A changed physical design or brief invalidates
prior proposals. Comparisons yield between evaluations and can be paused. Supports
reviews the applied house and allows room reservations or detailed edits; the same
complete-house study updates afterward. The Advanced dimension-only and support-only
comparisons remain available with their narrower, explicit scopes.

Building controls expose occupied-floor count, each clear height, intermediate panel type and direction. A floor-view selector isolates actual slab panels/splines in 3D and 2D while whole-building quantities stay unchanged. The ground-level occupied floor is included in the count; its slab and foundations are excluded.

See `SOURCE-VALIDATION.md` for manufacturer facts, geometric assumptions and unsupported engineering conditions. Optional exact span/load cells are source references only; the workbench does not check structural capacity or approve modeled supports.

## Inset end walls and balconies

Gable, shed, flat and hip roofs support whole or partial front/back facade setbacks, on either reference axis and one through four occupied floors. Setbacks apply to every story; the roof and outer sidewalls retain their envelope. Partial setbacks add short return walls, and interstory slabs follow the revised enclosure. An optional balcony deck belongs to a selected existing upper floor, uses the selected floor panel/grain setting, appears in that floor’s 3D/2D view and contributes separately to balcony surface and complete stock/material totals.

Partial-segment dimensions include any return-wall thickness; the interface reports the remaining clear recess width. Guard outlines mark an exposed edge at slab level with unknown height, material volume and hardware. Access remains an explicit requirement flag; no door/window opening is generated. Roof/support geometry follows actual recessed domains; return/facade and floor/roof partition boundary connections, balcony exposure/supports/fasteners, guards, waterproofing, drainage and access require engineering. Floor partition boundaries carry an unmodeled-connection status. Active setbacks reject intersecting or out-of-footprint dimensions; all four roof types are allowed. Earlier v2 imports missing the recess field migrate to disabled recesses. Exact canonical-inch saves include the new field.

## Visibility preferences

Show roof and Show splines default on. Hiding splines removes physical plywood strips and unknown-thickness outlines while keeping CLT recess geometry. Guards remain separately visible requirements. Whole building uses the chosen roof preference; Only selected slab isolates its slab/deck; Through selected occupied floor shows walls and slabs at that floor and below, with roof supports included at the top story and roof panels hidden. The roof checkbox is disabled in slab/through views while its whole-building preference is retained. Only selected slab excludes roof supports. Hidden panels and dependent seams, splines, outlines and section caps leave picking and Fit bounds. Explosion offsets stay tied to the original physical model. The view clamps when the occupied-floor count changes.

These are session view preferences, retained while importing a design but excluded from canonical physical-design JSON. Material quantities, optimization, core datasets, profile cuts and structural status remain unchanged. The plan displays the highest relevant slab where floors overlap, or wall outlines when there is no modeled slab; its note explains this choice. Ground-floor slab/foundations remain excluded. Run `browser-visibility-check.mjs` against the dedicated CDP browser after the prior browser suites for the combined visibility regression.

## Interior support layouts

Editable CLT bearing walls, generic glulam/timber beams and posts, keep-open rectangles and optional headroom constraints are available per interstory floor or roof, including actual recessed occupied plans and single-story roofs. The comparison preserves the envelope and evaluates actual panel bays, stock fit, concept quantities and geometric support chains. Apply is explicit. The manual target bay and rectangular member sections are chosen assumptions, never engineered sizes. Every structural result remains NOT_EVALUATED. See `SUPPORTS.md` for exact units, source boundaries, visibility, unsupported geometry and save semantics. The support browser suites exercise actual editing, comparison, Apply, import/history, plan and 3D picking, while `support-view-check.mjs` independently checks support solids and viewer geometry.

## Local recovery and reusable designs

The browser stores valid committed designs under `sterling-shell-project-v1`, with
a last-valid backup and up to twelve named designs. Invalid edits never replace the
last valid draft. A corrupted or denied store is disclosed. Clearing browser data
removes local recipes, so download the design for a portable copy. Portable JSON
contains exact canonical inches and stable metadata, without autosave timestamps.
Review and reuse downloads both the design and its material-review JSON. These are
preliminary study artifacts, not purchasing or construction approvals.

Run `browser-guided-workflow-check.mjs` against the same CDP endpoint for the guide,
combined proposals, atomic history, spatial previews, stale studies, old-file imports,
desktop/mobile flow, storage failures, refresh recovery and named variants. Browser
suites use independent contexts so test designs do not replace the user's local draft.

## Independent guided-workflow acceptance

The original first-time audit and screenshots are in
`qa/ux-audit-2026-10-02/guided-workflow-review.md`. Its 27-page PDF with nineteen
screenshots was delivered separately to Library. It covers the captured v2.4
baseline. This release implements the five-step route, combined recommendations,
spatial previews, draft recovery and reuse. Fresh goal-based UX and separate copy
walkthroughs check the implemented desktop/mobile experience; acceptance evidence
is retained with the release checks. Material findings are fixed before packaging.
