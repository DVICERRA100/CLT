# Sterling House Builder: interface and controls rethink (2026-10-04)

A design proposal. It builds on `UX-AUDIT-2026-10-03.md` (r4) and is bound by `AGENTS.md`.

> **Status (2026-10-04): implemented, phases 0–3.** Source checkpoint before the change: `checkpoints/2026-10-04-before-redesign.tar.gz`. Verified with 413 unit tests (`npm test`) and 15 desktop journeys at 1440×900 (`npm run test:browser`), including screenshots of the six states in §3 (`qa/live-desktop-regressions/journeys/state-*.png`). The v3.1 runner `browser-regressions.mjs` was already obsolete before this change and was not updated.
>
> **Implemented differently from the text below:**
> - The pre-flight is the top section of the package page ("Before you send"), with the export tiles in the package bar, rather than a separate sheet.
> - Builder view has no mode bar. The header badge reads "Builder view ×" and leaves it.
> - The hold strip stays visible in the card instead of collapsing to a 🔒N chip.
> - The issue rule is "no way in", meaning a room unreachable from the front door or the stairs, not "has no door". Starters now open with a door into every room.
> - The summary card shrinks to one line in the plan instead of while the camera moves.
>
> **Not done:**
> - Dimension arrows on the model while a slider moves.
> - The reset ↺ on each slider.
> - The ✦ badge for supports the app just added. It is covered by the existing look-inside and the receipt.

**The core complaint.** You could not delete a wall and could not find a way to unlock it. You called the UI terrible and said contextual UI matters beyond lock and unlock. That is the yardstick for this document. The state of an object, why an action won't work, and the way out must all be visible **where the person is working**: on the object, in its card, or on the canvas. They must never be hidden in a side panel, a File menu or a report.

**How this was done**
- **The app.** I used the running app (port 4173) in the built-in browser at 1440×900 on a separate origin (`app.localhost`), so your own saved draft was not touched. Journey: Two-storey starter → 3D wall click → More… → Rooms → select/delete wall → Undo → room "Keep this size" → blocked delete → hold card → draw a bedroom → place a door → Roof (Flat) → Porch → Floors → L-shape → Length slider → File → Builder view → Get my design.
- **The code.** I read `builder-app.mjs`, `builder-canvas.mjs`, `builder-holds.mjs`, `builder.css` and `index.html`. References use `file:line` from the current working tree.
- **Mobbin.** I ran 15 searches (web, output destination `code`) and looked at the returned images. Every reference is linked. **None of the results carried an `ai_usage_notice`**, so there is none to reproduce.
- **Tags:** **[seen]** observed in the app · **[measured]** read from the page by script · **[code]** from source.

---

## 1. Top problems, ranked

| # | Problem | Evidence |
|---|---|---|
| **1** | **State is invisible until you collide with it.** A lock appears in two ways only: a 🔒 emoji inside an 11 px room label (`builder-canvas.mjs:386`), and a small padlock dot on locked walls (`:431`). The Rooms list, the 3D view and the wall that is actually being blocked show nothing. The "Can't delete this yet" card appears only *after* Delete is pressed, and only on the object you are deleting. The object holding it back (the Kitchen) is not highlighted, and the **Delete button stays live under the card**. | [seen] Kitchen set to "Keep this size", then the Kitchen/Bath wall → Delete. The hold card works, but the Kitchen's lock label sat under the menu and was unreadable. [code] `pinsHTML` `builder-app.mjs:184-194`, `offerRelease` `:166-175` |
| **2** | **Consequences happen silently or vanish.** Deleting the Kitchen/Bath wall merged the Bath into the Kitchen: **a bathroom disappeared with no message**, and only the summary count changed (2 → 1). Toasts auto-dismiss after 4.5 s, or 7 s with an action (`builder-app.mjs:61`). A new toast **replaces** the previous one: after the L-shape, "Bedroom 4, Bedroom 2 got smaller to fit · Undo" was replaced about 3 s later by "Added 2 beams… · Show", which has no Undo. **"Show" did nothing visible in two attempts** (the toast closed, the step stayed on Shape). `handleAction('show-support:…')` returns silently when `locateObject` finds no match (`:1090`). | [seen] ×3, [code] |
| **3** | **"More…" is a dead end, and the menu covers its own work.** On an outside wall, More… opens a 340 px right panel containing only "Living 15′ 8″" and a collapsed "Exact position, length & split". The floating menu closes and the model shrinks. The object menus are 290 px wide and up to about 300 px tall. The door menu covered half the plan, the new-room menu covered the stair and the room next to it, and the wall menu covered the Bath label. `positionObjectMenu` falls back to overlapping when no side fits (`:354-363`). | [seen] ×4; [code] `renderInspector` `:364-418` |
| **4** | **Tools are hard to find and don't stay picked.** The tool palette exists only in the Rooms step (`builder.css:132-133`). You can't place a window from Shape, Roof or Porch except through a wall's menu. Door and Window drop back to Select after each placement (`addAndSelect` `:196-203`), so nine windows take eighteen clicks. The only guidance is a small hint line at the bottom left. | [seen], [code] |
| **5** | **Views and floors are scattered and unlabeled.** The right edge has 11 icon buttons (orbit, pan, zoom ±, fit, 3D, Top, Front, Side; `index.html:34-43`). The floor stack exists only in plan view. With a side panel open, the plan renders **about 140 px wide** inside a 724 px canvas, and F does not enlarge it. The Porch step leaves the camera on the back corner, so the porch is barely visible. | [seen], [measured] canvas 724/1440 px in builder view |
| **6** | **It doesn't feel like a customizer.** Porch, balcony and ridge choices are text buttons (`categoryHTML` `:476-517`). Room type is a block of 10 equal chips inside the room menu (`:310`). No tile previews its result. No sweet-spot ticks appeared on Length, Width or Steepness in any observed session. The Length slider moves in 1″ steps, which produced 49′ 10″. Posts disappear while you drag and pop back 2–3 s after release. | [seen], [code] `sweetSpots` `:460` needs ≥ 3 buildable sweep points |
| **7** | **Homeowner issues are never surfaced.** `refreshSpatial` passes `[]` findings unless builder view is on (`:635-644`). A bedroom drawn with **no door** got no notice. The only homeowner feedback is the summary-card question for an unbuildable house (`questionHTML` `:720-736`). AGENTS.md says issues must surface without opening a report. | [seen], [code] |
| **8** | **Builder view is a report, not a view.** The right column holds 1,131 words in a 4,090 px scroll with 10 sections, and the canvas drops to 50% of the width. The wall-type legend draws under the floor stack. A raw ID label, `Support · auto-line-f2-96`, is drawn for any selected support **in the homeowner view too** (`builder-canvas.mjs:447`). The File drawer mixes Download/Open with "Redo the construction" (`filesHTML` `:844-853`). | [measured], [seen], [code] |
| **9** | **Chrome hierarchy.** Five floating clusters sit on four edges: palette (top left), view chip, summary card (top right, over the model), camera bar (right), floor stack (bottom left) and snap controls (bottom right). The step rail and panel take a permanent 376 px, and the Shape panel is about 70% empty. Canvas labels use 11 px (`builder-canvas.mjs:378`), below the audit's 12 px floor. | [seen], [measured] |
| **10** | **The ending is weak.** "Get my design" renders the house at about 15% of each image frame. The capture fits to the shrunken viewport (`captureImage` `builder-canvas.mjs:726`). The package does not say up front what is still open. Undo history is lost on reload (Undo was disabled after the page reloaded). | [seen], [code] |

---

## 2. Principles for the redesign

1. **Show state on the object.** If an object is locked, auto-added, changed by the app or needs attention, it carries a badge on the canvas in both plan and 3D.
2. **One card per selection, with three layers:** header (what it is · size · state chips), controls (house terms), and actions (verbs). Exact numbers expand **inside the card**. Nothing opens a separate panel for homeowners.
3. **Every blocked action names its blocker and offers the way through**, before the click where possible and in place after it. No dead-end messages.
4. **Every change the app makes to the design is announced once, with Undo, and stays until handled.** Receipts queue; they don't replace each other.
5. **Tools are always reachable; tool chrome appears only while a tool is in use.**
6. **Picture tiles over words. The camera shows what the current step changes.**
7. **Builder view is a mode that adds a layer to the same screen.** It is not a second app squeezed into a column.

---

## 3. Proposed layout and interaction model

### 3.1 Main screen, nothing selected (homeowner, 1440×900)

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ [S] Two-storey family home ▾   ✓ Saved · History ▾                   ↶  ↷    File   [Get my design] │
├────┬────────────────────────┬────────────────────────────────────────────────────────────────┤
│ ▭  │ SHAPE                  │            ┌──────────────┐  Floor  [2] [1] [All]   ┌─────────┐ │
│Shape│ 1,428 ft²  on 2 floors│            │ 3D  │  Plan  │                         │ 1,428ft²│ │
│ ☰  │                        │            └──────────────┘                         │ 4 bd 2 ba│ │
│Floors│ Length          36′ 0″│                                                     │10 rooms │ │
│ ⌂  │ ├────●──▲───▲────┤     │                                                     └─────────┘ │
│Roof │   12′  fewer parts  60′│                       THE HOUSE                                 │
│ ⌂  │ Width           24′ 0″ │                  (≥ 74% of the width)                            │
│Porch│ ├──●───▲─────────┤     │                     ✦ (new post)    🔒 (kept-size room)          │
│ ▦  │                        │                                                                 │
│Rooms│ Outline               │                                                                 │
│    │ ┌────┐┌────┐┌────┐     │                                                                 │
│    │ │ ▭  ││ ⌐  ││ ⊓  │     │                                                                 │
│    │ │Box ││ L  ││Step│     │      ⚑ 1 thing to look at ›          ← status pill (only if any)  │
│    │ └────┘└────┘└────┘     │   ┌───────────────────────────────────────────────────────┐     │
│    │                        │   │ ➤ Select │ ▭ Room  ╱ Wall │ ▯ Door  ⊞ Window │ − + ⤢ │     │
│    │                        │   └───────────────────────────────────────────────────────┘     │
└────┴────────────────────────┴────────────────────────────────────────────────────────────────┘
```
- **Top centre of the canvas:** a 3D | Plan segmented switch, then floor chips, as on [Zillow's listing viewer](https://mobbin.com/screens/228f0979-374e-43b2-b76d-16fb579e6c6a) (Photos | Floor Plan | 3D Home, plus a card for each floor). Floor chips are always visible. In 3D they cut the house at that floor, reusing the existing `peek`/`planCut` path.
- **Bottom centre:** **one tool dock** with undo-style compactness, as in the floating bottom bars of [Framer](https://mobbin.com/screens/858d3450-8982-4162-b6b9-2e1bbf010142), [Weavy](https://mobbin.com/screens/bdd66957-9ddb-4992-83c0-46c76aec00d4) and [Craft](https://mobbin.com/screens/b6b2d7a0-9f24-4062-a616-400261c568ba), which also show the shortcut number on each tool. It is visible in every step. Picking Room, Wall, Door or Window switches to Plan, as `setTool` already does (`:211`).
- **Status pill** above the dock, shown only when something needs attention. Pattern: Framer's status pill above its toolbar ([Framer](https://mobbin.com/screens/1e4d55e7-1e8f-4e8f-9a75-ab1d44cf9051)) and Copy.ai's "some steps need your attention" bar ([Copy.ai](https://mobbin.com/screens/6074b8e9-f289-468e-8e17-74cd825e224f)).
- **Summary card** moves out of the model's way. It stays top right, but the viewport rect already excludes it (`updateViewport` `:113`), and it collapses to one line ("1,428 ft² · 4 bd · 2 ba ▾") while the camera is dragged.
- **"✓ Saved · History ▾"** opens a list of recent changes in the session (§3.8).

### 3.2 Wall selected

```
                 Kitchen / Bath wall                     
   ═══════════════●━━━━━━━━━━━━━━━━━■━━━━━━━━━━━━━━━━●═══════  ← handles; dimension chip below
                            6′ 8″
                              │ 14 px gap, never over the wall or its rooms
          ┌───────────────────▼──────────────────────────────┐
          │ Wall · Kitchen ↔ Bath             6′ 8″   🔒1  ✕ │  ← state chip: 1 thing holds it
          │ ┌──────────┐┌───────────────┐                    │
          │ │ ▮ Wall   ││ ┆ Open, no wall│                    │  ← picture segmented control
          │ └──────────┘└───────────────┘                    │
          │ [▯ Door] [⊞ Window] [⫶ Split] [⋯]   [🗑 Delete…] │
          │ ▸ Exact length & position                        │  ← expands in place (no side panel)
          └──────────────────────────────────────────────────┘
```
- This is a compact **selection card**, not a menu plus a side panel. The model follows the selection toolbars of [Squarespace](https://mobbin.com/screens/3c221b29-9f94-4d51-84a5-04788fcdd715) and [Canva](https://mobbin.com/screens/160d4007-2358-47e0-acf9-3a7bcca331aa) (verbs as icons next to the selection) and the anchored, sectioned editor of [Manus](https://mobbin.com/screens/2047908b-d839-4ef6-999a-d22ad95eeb8d) (Style/Layout sections that expand in place).
- The **dimension chip** sits under the selection, as on [MagicPath](https://mobbin.com/screens/5485ae30-ed88-48a5-be51-718ae263fb0a). Today the length appears both in the menu header and in a label on the wall. Keep only the chip on the wall.
- **🔒1 in the header** means "something holds this wall", shown before any click. Clicking it opens the hold strip (§3.4). Delete shows "Delete…" with a padlock, so the person knows in advance that it will ask.

### 3.3 Room selected

```
        ┌───────────────────────── Kitchen ──────────────────────────┐
        │                                                            │
        │              🔒 Kitchen · 203 ft²                          │  ← lock badge on the room itself
        │                                                            │
        ●───────────────────────────●───────────────────────────────●  ← edge handles to drag
                          14′ 4″ × 14′ 2″                              ← dimension chip
     ┌────────────────────────────────────────────────────────────┐
     │ [🍳] Kitchen ▾        203 ft²                   🔒 Keeps size ✕ │ ← type opens a tile picker
     │ Name  [ Kitchen                              ]             │
     │ ☑ Keep this size when the house changes                    │
     │ [🗑 Delete…]                         ▸ Exact size           │
     └────────────────────────────────────────────────────────────┘
               ┌───────────── Room type ─────────────┐
               │ [🛋][🍳][🍽][🛏][🛁][💼][🚗][🚪][🧺][□] │  ← picture tiles, current one ringed
               └─────────────────────────────────────┘
```
- Room type moves from 10 chips into a **tile popover** opened from the header. Pattern: [Duolingo's avatar builder](https://mobbin.com/screens/7fbe25ad-e88d-47f6-b1b3-32bc3d07e8e6) and [Reddit's avatar builder](https://mobbin.com/screens/88a70466-64be-4c7b-8da1-3183989f80ec) (each tile shows the result, and the current one is ringed). The card shrinks from about 300 px to about 170 px tall.
- **A lock is a chip with its own ✕**, as in Adobe Express, which pins a lock badge to the corner of the locked object ([Adobe Express](https://mobbin.com/screens/afe97676-f21f-4b7b-bd69-f64d7b4eae13)). The same lock shows on the room label in plan and as a badge over the room in 3D.

### 3.4 Blocked action (generalised hold)

```
   ┌───────────────────────────────────────────────────────────┐
   │ Wall · Kitchen ↔ Bath                       6′ 8″      ✕  │
   │ ┌───────────────────────────────────────────────────────┐ │
   │ │ 🔒 Can't delete yet                                    │ │
   │ │ ┌──┐ Kitchen keeps its size          [Show] (pulses ↗) │ │  ← the blocker as a row
   │ │ └──┘                                                   │ │
   │ │ [ Let Kitchen resize and delete ]   [ Keep the wall ]  │ │  ← one Undo step
   │ └───────────────────────────────────────────────────────┘ │
   │ (Delete and other verbs dimmed while this is open)        │
   └───────────────────────────────────────────────────────────┘
        ...and on the canvas the Kitchen outline pulses amber.
```
- The blocker is shown as **a row with its own state and a link to it**, as in Zapier's "This field is being used by a Zap" ([Zapier](https://mobbin.com/screens/64dd8f1b-0c90-414b-a2b5-7a8d4ecf7cc9)). Avoid the dead end of Binance's "Deletion not allowed" list with only OK ([Binance](https://mobbin.com/screens/bce993e5-b012-4447-a09b-e197d070f823)). That is close to what we had before the hold card.
- The blocked object explains itself and offers the reset, as in Lovable's "can't be edited directly… [Reset styling]" ([Lovable](https://mobbin.com/screens/b50bcd4e-3d47-4b30-9615-2935e759872b)).

### 3.5 Drawing mode

```
┌ canvas (Plan, Floor 1) ─────────────────────────────────────────────────────────────┐
│  Drawing a Bedroom · drag corner to corner · Esc to stop      [Type exact…]  ← mode bar │
│                                                                                       │
│              ┌ ─ ─ ─ ─ ─ ─ ┐                                                         │
│              │  Bedroom    │  9′ 4″ × 8′ 8″ · 81 ft²   ← live chip at the cursor      │
│              └ ─ ─ ─ ─ ─ ─ ┘                                                         │
│                                                                                       │
│        Snap ☑  1 ft ▾    (snap chrome only while drawing)                               │
│   ┌──────────────────────────────────────────────────────────────┐                    │
│   │ ➤ │ ▭ Room● │ ╱ Wall │ ▯ Door │ ⊞ Window ●(stays on: 3 placed) │                    │
│   └──────────────────────────────────────────────────────────────┘                    │
└───────────────────────────────────────────────────────────────────────────────────────┘
```
- **A mode bar at the top of the canvas** says what is happening and how to leave. Pattern: MagicPath's "Visual edit mode [Done]" pill ([MagicPath](https://mobbin.com/screens/5485ae30-ed88-48a5-be51-718ae263fb0a)).
- **Door and Window stay armed** until Esc or another tool, and the dock shows a count. Room and Wall return to Select with the new object selected, as today, because the next thing you do is name or type the room.

### 3.6 Builder view

```
┌ [S] Two-storey family home   ✓ Saved   ↶ ↷   File   [Get my design] ─────────────────────────┐
├────┬───────────────────────────┬──────────────────────────────────────────────────────────────┤
│ ▭  │ CONSTRUCTION  ▾ tabs      │  ┌ Builder view · how the app is building it ·  [Done] ┐       │
│Shape│ Decisions│Overrides 2│Parts│Loads│  └───────────────────────────────────────────────────┘    │
│ ☰  │ ─────────────────────────│        plan with wall-type colours + legend (bottom right,  │
│Floors│ ● Fits Sterling panels   │        clear of the floor chips)                            │
│ ⌂  │ Walls  3-ply      Auto ›  │                                                             │
│Roof │ Floor 2 5-ply      Auto › │   ┌ selection card (builder) ───────────────────────────┐   │
│ ⌂  │ Roof   3-ply → 🔒5 [Auto] │   │ Wall · Living ↔ Bedroom 4     9′ 4″      🔒      ✕ │   │
│Porch│ Ridge beam  2 posts   ›  │   │ Built as  [Auto] Stud  CLT  Beam+posts  Beam+CLT    │   │
│ ▦  │ …                         │   │ (homeowner controls as in §3.2 below)              │   │
│Rooms│ [Reset all to Auto]       │   └─────────────────────────────────────────────────────┘   │
│ 🔧 │                           │                                                             │
│Build│                           │                  (canvas ≥ 70% of the width)                 │
└────┴───────────────────────────┴──────────────────────────────────────────────────────────────┘
```
- Builder view becomes **a sixth rail step ("Build", visible only in builder view)** whose panel has tabs: Decisions | Overrides | Parts | Loads & limits | Notes. It **replaces the right column**, so the canvas keeps its width (today it drops from 1064 px to 724 px). A dismissable mode bar marks the mode, as on [MagicPath](https://mobbin.com/screens/5485ae30-ed88-48a5-be51-718ae263fb0a). The header badge stays.
- Per-object construction lives in a **"Built as" section of the same selection card**, shown only in builder view (`objectMenuHTML` already gates it with `builderView` at `:296-300`). Every row in the Decisions and Overrides tabs selects its object on the canvas.

### 3.7 Steps, tiles and camera framing (customizer feel)

| Step | Panel | Camera on entering | Reference |
|---|---|---|---|
| Shape | Area hero, Length/Width sliders with sweet-spot ticks in **3″ steps** (typed values stay exact), picture tiles for outline. **Dimension arrows drawn on the model while a slider moves.** | 3D, fit | [Etsy photo editor](https://mobbin.com/screens/6c27b4a8-dd31-4e91-aa93-8ddf0e5dfc3e) (one live slider over a big preview) |
| Floors | Floor-count tiles, ceiling sliders, stairs list | 3D, cut-away of the stair | — |
| Roof | Picture tiles: style, ridge direction (a small house with the ridge drawn), overhang sliders | 3D from a corner showing eaves and a gable end | [Zillow "Stage this space"](https://mobbin.com/screens/00a62e2c-8bfc-4699-8e54-22c1039dabeb) (picture choices next to the live result) |
| Porch | **Picture tiles** (None / Full / Part, each a mini elevation with the porch drawn) and Balcony tiles | **Front view**, with the Front marker in frame | [Duolingo avatar](https://mobbin.com/screens/7fbe25ad-e88d-47f6-b1b3-32bc3d07e8e6) |
| Rooms | Room-type tiles (drag a tile onto the plan, or click then drag out), list of rooms with state badges | Plan, current floor | [Krea AI](https://mobbin.com/screens/1afb1366-7b6c-4538-8d3e-ced25ade4b66) (asset tray beside the scene) |

The step rail and panel stay as they are (AGENTS: "live sliders and visual tiles"). The [ClassDojo customizer](https://mobbin.com/screens/5efacbad-0608-4731-8dba-8087c5560d18) shows the reward loop: big character, tiles flanking it and a reset button. Our equivalent is that **every tile shows its result before you pick it**: hovering a tile previews it on the model, using the existing `previewDesign` path (`:609`).

### 3.8 Feedback and history in the top bar
- **"✓ Saved · History ▾"** opens a list of the last 20 changes ("Deleted Kitchen/Bath wall · Bath joined Kitchen", "Roof → Flat · app added 2 beams"). Clicking a row moves Undo back to that point. Patterns: [Magnific version history](https://mobbin.com/screens/024ff432-2193-48c4-a3f2-e01416d484bb) and [GitBook](https://mobbin.com/screens/3ca28996-7b99-4add-af2f-c3ee8a8ceac4) (rows describing what changed, with "Revert to this revision"). Named versions stay in File.
- **Receipts** (toasts) queue, pause on hover and show a draining timer bar, as in [Asana](https://mobbin.com/screens/36cb9092-004d-4cfa-abc7-930e4a7ff931). A receipt that carries Undo is never replaced by one without it. The latest five are also in History, so nothing is lost when a receipt expires.

---

## 4. Control-by-control spec

| Control (today) | Change | Why | Reference |
|---|---|---|---|
| Object menu `objectMenuHTML` (`:291`) + side inspector `renderInspector` (`:364`) | **Merge into one selection card.** "More…" becomes an in-card expander for exact fields; the homeowner side panel is removed. | Problem 3: More… dead-ends and moves the model. | [Manus](https://mobbin.com/screens/2047908b-d839-4ef6-999a-d22ad95eeb8d), [Gamma](https://mobbin.com/screens/6d93816a-5195-4e18-8136-5cbcf57bd460) |
| Card placement `positionObjectMenu` (`:354`) | Never overlap: try right, left, below, above; if none fits, **dock the card to the canvas's top-left under the mode bar** and draw a leader line. Pan the camera if the object is under the card. | Problem 3 | [Squarespace](https://mobbin.com/screens/3c221b29-9f94-4d51-84a5-04788fcdd715) |
| Wall/room length in the card header and on the canvas label | Keep the **dimension chip on the object**; the header shows only the name and state. | One place for each fact (audit R5). | [MagicPath](https://mobbin.com/screens/5485ae30-ed88-48a5-be51-718ae263fb0a) |
| 10 room-type chips (`:310`) | **Type ▾ in the header opens a tile popover.** | Customizer feel; card height | [Reddit avatar](https://mobbin.com/screens/88a70466-64be-4c7b-8da1-3183989f80ec) |
| "Keep this size" checkbox | Stays, **plus a 🔒 chip in the card header and a badge on the room** (plan and 3D) and in the Rooms list. | Problem 1 | [Adobe Express](https://mobbin.com/screens/afe97676-f21f-4b7b-bd69-f64d7b4eae13) |
| Pin strip (`pinsHTML` `:184`) | Becomes the header chip "🔒1". Clicking it expands the strip. The strip lists blockers as rows with **Show** (pulses the blocker). | Problem 1 | [Zapier](https://mobbin.com/screens/64dd8f1b-0c90-414b-a2b5-7a8d4ecf7cc9) |
| Hold card (`:186-189`) | Keep the copy and the one-Undo release. **Dim the card's other verbs while it is open**, and pulse the blocker on the canvas. | Problem 1: the live Delete under the card | [Lovable](https://mobbin.com/screens/b50bcd4e-3d47-4b30-9615-2935e759872b) |
| Delete | Reads **"Delete…"** with a padlock when a hold exists. Plain **"Delete"** otherwise. A merge consequence gets a receipt: "Bath joined Kitchen · Undo". | Problems 1–2 | [Asana](https://mobbin.com/screens/36cb9092-004d-4cfa-abc7-930e4a7ff931) |
| Tool palette (rooms-mode only, `builder.css:132`) | **Bottom dock in every step**: Select · Room · Wall · Door · Window · zoom/fit. Snap controls and "Type exact…" only while a drawing tool is active. "Double" door becomes a width tile inside the door card (today it is a separate tool). | Problem 4 | [Framer](https://mobbin.com/screens/858d3450-8982-4162-b6b9-2e1bbf010142), [Craft](https://mobbin.com/screens/b6b2d7a0-9f24-4062-a616-400261c568ba) |
| Door/Window tool | Stays armed after a placement; shows a count in the dock. | Problem 4 | — |
| Camera bar (11 buttons, `index.html:34-43`) | **3D \| Plan** segmented control at top centre. Bottom dock keeps zoom −/+ and Fit. Front/Side/Top go into a "Views ▾" menu on the 3D button. The Orbit and Pan modes are removed from the bar but kept on O/H. | Problem 5 | [Zillow](https://mobbin.com/screens/228f0979-374e-43b2-b76d-16fb579e6c6a), [Copilot 3D](https://mobbin.com/screens/81380eb5-13d0-48dc-8726-fc49e62d638f) |
| Floor stack (plan only, `renderFloorStack` `:88`) | **Floor chips next to 3D \| Plan, always visible.** In 3D, a floor chip cuts the house at that floor; "All" shows the whole house. | Problem 5 | [Zillow 3D Home](https://mobbin.com/screens/05ab9dcf-2c72-45fb-952a-363c71f85d4a) |
| View chip "Whole house / Floor 1 plan" | Removed; the segmented control and floor chips carry this. | One place for each fact | — |
| Fit on panel open/close | `updateViewport` refits the **plan** too, and F fits to the usable rect. | Problem 5: 140 px plan | — |
| Camera help (bottom hint line) | First-run **mouse-gesture cards** (pan, orbit, zoom) shown once, then reachable from "?" in the dock. | Problem 5 | [FLORA](https://mobbin.com/screens/74c49ba5-be5f-4fc4-9dd1-363c9dd50ac5), [Weavy](https://mobbin.com/screens/bdd66957-9ddb-4992-83c0-46c76aec00d4) |
| Porch / balcony / ridge text tiles | Picture tiles; hovering previews the result on the model. | Problem 6 | [Zillow staging](https://mobbin.com/screens/00a62e2c-8bfc-4699-8e54-22c1039dabeb) |
| Sliders | 3″ steps on Length and Width, with **dimension arrows on the model while dragging**. Sweet-spot ticks render from the first sweep result (or are hidden quietly, never half-drawn). The value box is click-to-type (exists). Each slider gets a reset ↺ to the starter value. | Problem 6 | [Canva Adjust](https://mobbin.com/screens/49e77586-4ecb-4b2e-9496-7ae7ddcfab72), [Squarespace](https://mobbin.com/screens/bfb0f1b2-c1e3-4398-bbb0-b2701772d1fe) |
| Posts disappearing mid-drag | Keep the last solved supports drawn, ghosted, during the preview. Fade in the new ones when the solve lands. | Audit §4.9 silent-solving contract | — |
| Toast (`toast` `:61`) | Queue; hover-pause; timer bar; never drop a pending Undo; an action button that cannot find its target is hidden, not silently dead. | Problem 2 | [Asana](https://mobbin.com/screens/36cb9092-004d-4cfa-abc7-930e4a7ff931) |
| Summary card | Stays, homeowner numbers only. Collapses to one line while the camera moves. The unbuildable question stays here (audit §5.4). | Unchanged contract | — |
| Status pill (new) | "⚑ N things to look at". Opens a popover of notices, each with Show and its one-click action. | Problem 7 | [Copy.ai](https://mobbin.com/screens/6074b8e9-f289-468e-8e17-74cd825e224f), [Descript](https://mobbin.com/screens/2b3c08f5-223b-4296-b17b-50a945120b33) (inline "Conflicts detected · Fix") |
| File drawer (`filesHTML` `:844`) | Keep: house file, versions, starter, units, Builder view. **Move "Redo the construction" into builder view → Overrides.** | Construction vocabulary out of the main flow | — |
| Builder right column (`renderBuilderPanel` `:739`) | Becomes the **Build** rail step with tabs. The right column is removed. | Problem 8 | [Krea](https://mobbin.com/screens/e4065c44-d3dd-40f8-97db-7087db9dfce6) (Object / Camera / World tabs in one card) |
| Support label `Support · ${id}` (`builder-canvas.mjs:447`) | Homeowners see "Post · holds up floor 2". Builders see the ID only in the card's Notes. | AGENTS: source IDs behind detail | — |
| Canvas labels 11 px (`builder-canvas.mjs:378`) | 12 px minimum; the lock badge is an icon chip, not an emoji in text. | Audit type floor | — |
| Get my design (`openPackage` `:900`) | A **pre-flight sheet** first: picture tiles (Print/PDF · Panel order CSV · House file), plus "Before you send": open notices with Show/Fix. Renders captured on a full-size offscreen viewport. | Problem 10 | [Pitch export](https://mobbin.com/screens/fe97c269-f702-4dfe-8185-55a1f6cbbf6c), [Magnific download](https://mobbin.com/screens/4f1857ae-772b-460d-8a56-ab40899c0e0a) |
| Saved versions | Thumbnails of the house in the list; Open shows a preview before replacing. | Problem 10 | [Magnific version history](https://mobbin.com/screens/024ff432-2193-48c4-a3f2-e01416d484bb) |
| Right-click on the canvas (none today) | A context menu with the same verbs as the card, plus shortcuts (Delete ⌫, Split, Add door D, Add window N, Lock size). | Discoverability for desktop users | [Slite](https://mobbin.com/screens/fa6af8a3-302b-4153-a31c-4f7c9e8abd27), [Framer](https://mobbin.com/screens/80ba48e4-86c2-42f2-bbad-190d3c3441d0) |

---

## 5. One contextual-feedback system

The new lock/unlock pattern (`builder-holds.mjs`) becomes one case of a general **notice** model. Each notice has a kind, the objects it concerns, a house-terms title, and zero or more one-click actions. Each action is a command that `command()` applies as one Undo step, like `releaseAndRun`.

### 5.1 Kinds

| Kind | Meaning | Example (homeowner words) | Audience |
|---|---|---|---|
| **hold** | Something the person (or a file) pinned stops an edit | "Kitchen keeps its size" → [Let Kitchen resize and delete] | everyone; a wall's construction lock is described as "set by a builder", never by its type |
| **limit** | A design range or rule the edit hits | "Rooms can't be narrower than 2′" · "Eaves go up to 5′" | everyone |
| **auto** | The app changed the design or added structure | "Bath joined Kitchen" · "Steepness lowered to 6/12 so the roof can be built" · "Posts added under floor 2" | everyone (structure as objects, no sizes); builders also see sizes |
| **issue** | A plain design fact worth a look; it never blocks | "Bedroom 4 has no door" · "Stairs land in Bath 2" | everyone; facts from the model's geometry only |
| **question** | Nothing the app can do makes the request buildable | the existing summary-card question | everyone |
| **construction** | Stock fit, flags, ideas to save panels | today's findings | **builder view only** |

### 5.2 Where each appears (tiers)

| Tier | Place | Shows | Lifetime |
|---|---|---|---|
| T1 | **Badge on the object** (plan and 3D): 🔒 hold, ✦ auto (for one minute, or until selected), ⚠ issue | every hold, issue and recent auto | while true |
| T2 | **Card header chips** when selected (🔒1, ✦, ⚠); clicking one expands its strip with the actions | the notices for this object | while selected |
| T3 | **In-place card** after a blocked action (today's hold card, generalised to limit) | blocker rows + the way through + Cancel | until acted on or deselected |
| T4 | **Status pill** above the dock → notices popover | count of open issues, holds and recent autos, each with Show | while any are open |
| T5 | **Receipt** (toast, queued) | auto changes caused by *this* edit, with Undo | until it times out; also kept in History |
| T6 | **Summary-card question** | question kind only | until answered or undone |
| T7 | **Get my design pre-flight** | every open issue, hold and question | at hand-off |

### 5.3 Rules
1. **Pre-flight, not post-mortem.** When an object is selected, compute what holds it (`pinsOn` does this already, cached per revision) and show the T1/T2 chips before the person tries anything.
2. **Name the blocker and make it clickable.** Every hold or limit row has Show, which selects or pulses the blocker, plus a one-click way through. "OK" alone is not allowed.
3. **One edit, one receipt.** Merge the consequences of an edit (rooms trimmed, rooms merged, supports added, pitch adjusted) into a single receipt, with Undo and Show. This replaces the separate `reshapeNote` toast and `revealNewSupports` toast.
4. **No timers for things that need action.** T3, T4 and T6 never auto-dismiss. T5 receipts pause on hover and are copied to History.
5. **House words, no IDs, no construction types for homeowners.** The existing `plainFailure`/`engineWords` filter (`builder-app.mjs:57-58`) applies to every notice title.
6. **Issues never block and never invent engineering.** They come only from geometry the model already has: rooms without a door, rooms with no opening to any other room, stairs whose top lands in a bath or closet, a door that swings into a stair. They do not cover egress, fire or code compliance (§7).

### 5.4 Data shape (new `builder-notices.mjs`)
```js
// One source for every contextual message. builder-holds.mjs stays as the hold provider.
noticesFor(project, built, {solve, lastEdit, selection}) → [{
  id, kind: 'hold'|'limit'|'auto'|'issue'|'question'|'construction',
  objectIds: [...], level, title, detail?,            // house words
  actions: [{label, command, primary?}],             // each runs as one Undo step via command()
  since: revision                                    // drives T1 ✦ fade and T5 receipts
}]
```
Providers: `holdsFor` (holds), the slider and model ranges (limits), a diff of `before`/`after` in `edited()` plus `solve.adjustments` and the `revealNewSupports` diff (autos), a new `designIssues(project)` (issues), `currentSolve()` (question), and `findings()` (construction, builder only).

---

## 6. Phased implementation

### Phase 0: quick wins (each about ½–1 day, no layout change)
| # | Change | Where |
|---|---|---|
| 0.1 | Toast queue; hover-pause; timer bar; keep Undo when a second toast arrives; hide an action whose target is gone; fix "Show" by falling back from the stale assembly ID to `supportKey` or the nearest auto assembly. | `toast`/`hideToast` `builder-app.mjs:61-62`, `revealNewSupports` `:782`, `handleAction('show-support:')` `:1090`, `.toast` `builder.css:184` |
| 0.2 | **Merge receipt.** In `edited()` compare rooms before and after. A room that vanished gets "Bath joined Kitchen · Undo". | `edited` `:138` (rooms by id/use from `houseFacts` `:703`) |
| 0.3 | Hold card: dim other verbs while it is open; pulse the blocker on the canvas; show the lock in the Rooms list (`item-list`). | `pinsHTML` `:184`, `objectMenuHTML` `:291`, `categoryHTML` rooms list `:513`, `canvas.setFindings` (or a small `canvas.setEmphasis(ids)` in `builder-canvas.mjs`) |
| 0.4 | Homeowner support label: "Post · holds up floor N", no ID. | `builder-canvas.mjs:447` |
| 0.5 | Canvas labels at 12 px; the lock as an icon chip drawn with `svg()`, not an emoji. | `label` `builder-canvas.mjs:375-379`, room label `:386` |
| 0.6 | Refit the plan when a panel opens or closes; F always fits the usable rect. | `updateViewport` `:113`, `canvas.setUsableViewport` |
| 0.7 | Package renders: capture on a full-size viewport whatever the panel state. | `captureImage` `builder-canvas.mjs:726` |
| 0.8 | Door/Window stay armed after a placement; count in the hint. | `addAndSelect` `:196-203`, `toolHelp` `:25` |
| 0.9 | Porch step frames the front; Roof step frames a gable end. | `setCategory` `:539` (call `canvas.setPreset`) |
| 0.10 | Length/Width slider step 3″ (typed values stay exact). | `slider` calls in `categoryHTML` `:476-480` |

### Phase 1: the notice system and the selection card (about 1–1½ weeks)
1. Add **`builder-notices.mjs`** (§5.4) with unit tests next to `builder-holds.test.mjs`. Start with the providers hold, auto (rooms merged/trimmed, supports added, solver adjustments) and issue (no-door room, no access, stair landing).
2. **Selection card.** Refactor `objectMenuHTML` into `cardHeader(kind,o,notices)` + `cardControls` + `cardActions` + `cardExact`. Move the homeowner forms out of `renderInspector` (wall exact fields `:384-392`, room `:399`, opening `:403`) into `cardExact` as an in-card `<details>`. `renderInspector` remains only for builder detail. Update `positionObjectMenu` to the dock-with-leader fallback.
3. **T1 badges** in `drawOverlay` (`builder-canvas.mjs:368`) from a new `canvas.setNotices(list)`, for plan and 3D (project the object centre as `builderSpatialTargets` does). The existing finding-marker code (`:451-470`) is the template.
4. **Status pill + popover** in `index.html` (new `#noticePill`, `#noticeList`), rendered from `sync()`.
5. Replace the `reshapeNote` toast (`:581`, `commitDesign` `:602`, `applyShape` `:582`) and the support toasts with one receipt per edit, built from the notices that have `since === revision`.
6. Tests: extend `qa/live-desktop-regressions/homeowner-journeys.mjs` with a "blocked delete is discoverable" journey (lock chip visible before Delete, blocker pulses, one Undo restores both) and a "merge receipt" journey.

### Phase 2: structure (about 2 weeks)
1. **Tool dock.** Replace `.tool-palette` (`index.html:23-32`, `builder.css:132-137`) with a bottom-centre `.tool-dock` shown in every step. Remove `rooms-mode` gating for tools. Keep snap controls on `body.drawing`.
2. **View switch + floor chips** at top centre. Fold `.camera-bar` (`index.html:34-43`) into the dock (zoom/fit) and a Views menu. Make `renderFloorStack` (`:88`) always render and drive `canvas.peek`-style floor cuts in 3D. Remove `.view-chip`.
3. **Picture tiles** for porch, balcony, ridge and room types (new SVGs next to `roofTileIcons` `:436`) and **hover preview** through `previewDesign` (`:609`).
4. **Builder view as a rail step.** Move `renderBuilderPanel` (`:739`) and `expertHTML` (`:519`) into a "Build" category in `categoryHTML`, with tabs. Delete the right `#inspector` column for builder use. Add a "Built as" section in the card (from `objectMenuHTML` `:296-300`). Add the mode bar. Move the wall-type legend clear of the floor chips (`builder-canvas.mjs:439-442`). Move "Redo the construction" from `filesHTML` to the Overrides tab.
5. **History list** from the Saved chip. This needs labels on history entries in `builder-session.mjs` (`past`/`future` are bare projects today, `:30-57`). Add `{label}` alongside each push and have `edited()` pass the label.

### Phase 3: ending and onboarding (about 1 week)
1. **Get my design pre-flight sheet** (tiles + "Before you send" from notices), then the existing package. `openPackage` `:900`.
2. Version thumbnails (`store.listVariants` + `captureImage`).
3. First-run mouse-gesture cards; a right-click context menu that mirrors the card's verbs.
4. Journey QA at 1440×900 for each wireframe state in §3. Screenshots go in `qa/live-desktop-regressions/`.

---

## 7. AGENTS.md conflicts and how they are avoided

| Proposal | Possible conflict | Resolution |
|---|---|---|
| Homeowner **issue** notices (no-door room etc.) | "Solving is silent" (audit R2); "do not invent engineering" | Issues are **design facts from geometry the model already has**, never code, egress, fire or structural claims. Construction findings stay builder-only (`refreshSpatial` keeps `[]` for homeowners). AGENTS.md *requires* issues to surface automatically, and this does it without a report. |
| **✦ badges and receipts for added posts/beams** | No construction choices in the main flow | They name objects and their purpose ("Post · holds up floor 2") with **no sizes, materials or wall types**. This is already allowed: the README says new posts and beams get "a brief look inside and a one-line note". Sizes stay in builder view and the package. |
| **🔒 chip on a wall locked by a builder**, with "Unlock" from the homeowner card | "Construction choices are visible and overridable only in the hidden Construction details section" | The homeowner sees **that** the wall is held ("set by a builder"), never **what** it is built as. Releasing it returns the wall to **Auto**, so the app decides again; no construction is chosen. This matches the hold card that has already shipped (`describeHold`, `builder-holds.mjs:36`). Choosing a type stays in builder view only. |
| **Tool dock in every step** | Audit r4: "snap and drawing tools only in Rooms" (a prior decision, not AGENTS.md) | AGENTS.md does not forbid it, and it serves "direct manipulation" and the discoverability complaint. Drawing *chrome* (snap, exact entry, hint) still appears only while a tool is active. |
| **Builder view as a rail step** | Construction must be **hidden** | The step and its tabs exist only when builder view is on (File → Builder view, persisted per browser as today). Homeowners never see the rail item. |
| **Sweet-spot ticks, "fewer parts"** | "Size sliders show where the panel count changes, but the person picks the exact size" | Ticks are markers only. Snapping to them stays an explicit click on the tick (as today, `data-commit`). Panel counts appear only in builder view. |
| **Get my design pre-flight** | No invented engineering, hardware or pricing | It lists only existing notices and existing package content. No prices, and no "approved" or "passes" language. |
| **Desktop only** | — | Every wireframe targets 1440×900. No phone or tablet layouts are proposed. |
| **Undo and stable identities** | — | Every one-click action is a command batch applied through `command()`, one Undo step (`releaseAndRun` pattern). No change to the model, IDs or takeoff. |

---

## 8. Reference index (Mobbin)

**Customizer and option tiles:** [Duolingo avatar](https://mobbin.com/screens/7fbe25ad-e88d-47f6-b1b3-32bc3d07e8e6) · [Reddit avatar](https://mobbin.com/screens/88a70466-64be-4c7b-8da1-3183989f80ec) · [ClassDojo](https://mobbin.com/screens/5efacbad-0608-4731-8dba-8087c5560d18) · [Zillow "Stage this space"](https://mobbin.com/screens/00a62e2c-8bfc-4699-8e54-22c1039dabeb) · [Artlist character studio](https://mobbin.com/screens/f126ed39-578c-4f1e-a283-0f435c356144) · [Adobe Express characters](https://mobbin.com/screens/5d029bce-3edc-4303-92eb-631a50941475)

**3D/plan canvases and view switching:** [Zillow floor plan](https://mobbin.com/screens/228f0979-374e-43b2-b76d-16fb579e6c6a) · [Zillow 3D Home](https://mobbin.com/screens/05ab9dcf-2c72-45fb-952a-363c71f85d4a) · [Krea AI object/camera/world](https://mobbin.com/screens/e4065c44-d3dd-40f8-97db-7087db9dfce6) · [Krea AI move/rotate/resize + asset tray](https://mobbin.com/screens/1afb1366-7b6c-4538-8d3e-ced25ade4b66) · [Magnific scene list](https://mobbin.com/screens/17c2c906-9a08-489c-9d35-6a994121b136) · [Copilot 3D view toggle](https://mobbin.com/screens/81380eb5-13d0-48dc-8726-fc49e62d638f) · [Felt map editor](https://mobbin.com/screens/ff0629ba-ea4d-439b-8202-32cd810247dc)

**Selection toolbars, cards and context menus:** [Squarespace](https://mobbin.com/screens/3c221b29-9f94-4d51-84a5-04788fcdd715) · [Canva toolbar](https://mobbin.com/screens/160d4007-2358-47e0-acf9-3a7bcca331aa) · [Canva Adjust](https://mobbin.com/screens/49e77586-4ecb-4b2e-9496-7ae7ddcfab72) · [Gamma](https://mobbin.com/screens/6d93816a-5195-4e18-8136-5cbcf57bd460) · [Manus inline editor](https://mobbin.com/screens/2047908b-d839-4ef6-999a-d22ad95eeb8d) · [MagicPath mode bar + dimension chip](https://mobbin.com/screens/5485ae30-ed88-48a5-be51-718ae263fb0a) · [Rive properties](https://mobbin.com/screens/908d76dc-d166-4e07-b043-b643af159e70) · [Slite context menu](https://mobbin.com/screens/fa6af8a3-302b-4153-a31c-4f7c9e8abd27) · [Framer context menu](https://mobbin.com/screens/80ba48e4-86c2-42f2-bbad-190d3c3441d0)

**Tool docks:** [Framer](https://mobbin.com/screens/858d3450-8982-4162-b6b9-2e1bbf010142) · [Craft](https://mobbin.com/screens/b6b2d7a0-9f24-4062-a616-400261c568ba) · [Weavy](https://mobbin.com/screens/f685ee5f-5f39-473a-9326-620002624fef)

**Locks, blocked actions, constraints:** [Adobe Express locked image](https://mobbin.com/screens/afe97676-f21f-4b7b-bd69-f64d7b4eae13) · [Lovable blocked element + reset](https://mobbin.com/screens/b50bcd4e-3d47-4b30-9615-2935e759872b) · [Zapier "in use" dependency](https://mobbin.com/screens/64dd8f1b-0c90-414b-a2b5-7a8d4ecf7cc9) · [Binance dead-end (anti-pattern)](https://mobbin.com/screens/bce993e5-b012-4447-a09b-e197d070f823)

**Issues on the canvas:** [Copy.ai attention bar + node badge](https://mobbin.com/screens/6074b8e9-f289-468e-8e17-74cd825e224f) · [n8n node error](https://mobbin.com/screens/f70fc619-d6bf-4dff-958d-ef47afc0342e) · [Zapier step error + fix](https://mobbin.com/screens/3b094611-95a8-4d5a-a6c4-9833bd11f363) · [Framer status pill](https://mobbin.com/screens/1e4d55e7-1e8f-4e8f-9a75-ab1d44cf9051) · [Descript inline Fix](https://mobbin.com/screens/2b3c08f5-223b-4296-b17b-50a945120b33)

**Undo, receipts, history:** [Asana undo toast with timer](https://mobbin.com/screens/36cb9092-004d-4cfa-abc7-930e4a7ff931) · [Magnific version history](https://mobbin.com/screens/024ff432-2193-48c4-a3f2-e01416d484bb) · [GitBook change history](https://mobbin.com/screens/3ca28996-7b99-4add-af2f-c3ee8a8ceac4) · [Fibery restore](https://mobbin.com/screens/eb05e8be-4a16-47f0-94fe-08ad3da74171)

**Sliders with live preview:** [Etsy photo adjust](https://mobbin.com/screens/6c27b4a8-dd31-4e91-aa93-8ddf0e5dfc3e) · [Squarespace adjust](https://mobbin.com/screens/bfb0f1b2-c1e3-4398-bbb0-b2701772d1fe)

**Onboarding:** [FLORA mouse-gesture cards](https://mobbin.com/screens/74c49ba5-be5f-4fc4-9dd1-363c9dd50ac5) · [Weavy guided pan](https://mobbin.com/screens/bdd66957-9ddb-4992-83c0-46c76aec00d4) · [Gamma coach mark](https://mobbin.com/screens/da9f6fb8-9285-4791-9519-1c55fd2d0ea5)

**Export and hand-off:** [Pitch export tiles](https://mobbin.com/screens/fe97c269-f702-4dfe-8185-55a1f6cbbf6c) · [Magnific download menu](https://mobbin.com/screens/4f1857ae-772b-460d-8a56-ab40899c0e0a)

*None of the Mobbin results returned an `ai_usage_notice`.*
