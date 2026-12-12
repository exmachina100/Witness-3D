# Live editing

Plan: `/mnt/project-files/witness3d/live-edge-blend-strategy.md` and `live-editing-ideas.md` (user chose "foundation, then the top 4 ideas", 2026-12-08). Plasticity has no history; beyond its session-only bridge constraints, everything here goes past parity and is marked so.

## Foundation

### F1 Fast preview (both builds)
While face control points are moved (G, R, S on picked points), B-spline faces are drawn straight from their points in JS (`web/src/splineEval.js`, `web/src/fastSheets.js`): no kernel call per frame. The kernel's exact preview replaces it once the pointer rests 180 ms, and the commit is unchanged. A face is drawn this way only when it is non-rational and untrimmed (its spline's area matches its shown triangles within 1 %); other faces use the kernel as before. The face splines come from `edgeFaces`, which both builds answer, read once per shown body.

### F6 Live seam readout (both builds)
While a sheet's points move, a chip on the nearest seam to another sheet (within 5 % of the sheet's size) shows the level reached and the worst gap, angle and curvature difference across it (`web/src/seamReadout.js`), against Analysis's tolerances (G0 0.01 mm, G1 0.5°, G2 5 %): green G2, yellow G1, orange G0, red OPEN. Beyond parity (Plasticity shows Analysis only inside Edge Align).

### F2–F4 Live links (both builds)
`web/src/links.js`: a link remembers a result (`out`, a body or a curve chain) and its inputs (`ins`, bodies with an edge `mark`, or curve chains), and a recipe per kind makes it again. After any recorded edit of a body, or any replacement of curves, the links reading them are remade in dependency order (inputs first), each as its own undo step named "… (LIVE)"; a loop is refused when the link is made. Edges are found again after edits by their ends, middle and length (`edgeMark`/`findEdge`). Links are saved in the .w3d app state (`links`). A linked result shows an orange badge (Toggle Constraints); its menu changes the continuity, updates now, or unlinks. Preferences › Commands › LIVE LINKS (off by default, so commands behave as Plasticity's) sets whether commands with a LIVE chip start linked.

### F5 Edge magnet (both builds)
`web/src/edgeMagnet.js`: a dragged edge is caught by another sheet's open edge it looks within 14 px of on screen (ends within 30 % of length), and let go past 1.5 times that, so it holds like a magnet.

## Idea 1: live edge blend (both builds; beyond parity, inferred)
G with one open edge of a B-spline sheet picked starts **Drag Edge** (instead of Move or the auto Extend Sheet): the edge's row of control points follows the pointer in the view plane through the edge, the next rows less and less (F: 0–3 falloff rows), drawn from the points every frame. Near another sheet's open edge it is caught (the edge glows orange when near, green when caught), meets it with the Seam Solver at the continuity on the ring at the seam (Tab or a click: G0, G1, G2, G3) and the seam readout shows what it reaches; the seam line turns red when the continuity asked for is not reached. A click or Enter keeps it; a caught edge stays linked (L toggles): editing either sheet's points meets them again (the link holds its own edge rows too, so a hand edit elsewhere on the sheet keeps the seam). B fills the gap to the nearest edge with a G3 Blend sheet linked to both sheets instead. Skeema (UDIN alpha, 2026-12) works this way: Align by edge drag, a G0–G3 pill on the seam, linked surfaces that cascade.

## Edge Align / Align Surface adopts the shared system (S1-S5)

- **LIVE chip (L)** in the Align Surface panel, default from Preferences › Commands › Live links. With LIVE on (and Asymmetric), the result is an `edge-align` link in the shared link graph instead of the session-only Create Constraints entry: kept in the .w3d, followed when either sheet is edited (selfFollow), with the badge menu (continuity G0-G3, Update now, Unlink). LIVE off keeps Plasticity's Create Constraints as before.
- **G3** button (beyond Plasticity): goes through the Seam Solver (G2 then the third row). Symmetric and Collinear still drop G2/G3 to G1. Tab cycles G0-G2 as Plasticity does, and G0-G3 when LIVE is on.
- **Seam readout** while the dialog previews (fast spline preview of the moved sheet against the reference).
- **Seam bar**: picking a sheet held by a live seam link (Drag Edge or Edge Align) shows the chip on its seam, green with ✓ when it still reaches the link's level (G3 checked as G2), red with ✗ when not.
- The `edge-match` recipe now passes all kept options to the Seam Solver, so both kinds share one recipe.

## Bridge Surface adopts the live link

- **LIVE chip (L)** in the Bridge Surface panel when two edges are bridged (default from Preferences › Commands › Live links). The bridge is a `bridge-surface` link reading both edges (by edge mark); when either input body changes, the bridge is made again in place, keeping its body id (`replace` on commitBridgeSurface, `Document::commit_bridge_surface_replacing` on desktop), as its own undo step "(LIVE)". Badge menu: Update now, Unlink.
- Crossing-sheet bridges are linked when Trim walls is NONE (`sheet-bridge` link, see `live-nodes.md`). With Trim walls on (Both, Short, Long) they are linked too since 2026-12-12: the walls as they were before the trim are kept as disabled copies (a wall that stays whole is its own source), and the link bridges and trims copies of them again and puts the result in the linked body's place (`kept` option; `duplicateBodies`, `commitSheetBridge`, `adoptBody`, one undo step). Enable a kept wall in the outliner to edit it.

## Match Face adopts the live link

- **LIVE chip (L)** in the Match Face panel (default from Preferences › Commands › Live links). The matched faces are a `match-face` link reading the target body; when it changes, the faces are matched again with the same Grow/Solver/Skew, as one undo step "(LIVE)".
- Faces are found again by `faceMark`/`findFace` (links.js): area-weighted centre and area from the shown triangles, refreshed after each remake.
- Fixed: Match Face failed to start in both builds (its Skew field was looked up by the wrong id).

## Square adopts the live link

- **LIVE chip (L)** in the Square panel (not XNURBS; default from Preferences › Commands › Live links). The sheet is a `square` link reading every side: curves by chain (newest id), body edges by mark. When any side changes, the sides are read again, each with the continuity it was fitted with (the dialog's, or its per-side chip), and the sheet is fitted again in place (same id), one undo step "(LIVE)". With LIVE on, Create Constraints' session constraint is not added (the link replaces it and also follows edges).
- Not linked yet: Refit, Quad sided, XNURBS patches round a centre, and Patch (kernel fill, no in-place remake yet).

## Loft and Sweep adopt the live link

- **LIVE chip (Shift+L)** in the Loft and Sweep panel (default from Preferences › Commands › Live links). A new-body Loft or Sweep made from curves only (profiles, path, guide curves) is a `form` link over those curves; when any of them is edited, the shape is made again in place from their newest versions (same id), one undo step "(LIVE)". Backends: `replace` on commitForm (LocalBackend; desktop FormRequest.replace -> Document::commit_forms_replacing).
- Not linked: booleans into a target, faces as profiles, body edges as guides, partial path Distance.
- Test API: `__w3d.addCurves(list)` and `__w3d.replaceCurve(id, curve)`.

## Live cascade while dragging points (S6)

- Dragging control points of a sheet that a seam link reads (Drag Edge's Edge Match, Edge Align) now moves the linked sheets in the preview as you drag, not only after the drag is kept. web/src/liveCascade.js: `cascadeBackend` answers the solver's edgeCurvature/edgeFaces for the dragged sheet from its moved spline (same layout as the kernel's, `edgeSide` maps the edge to a spline side), so the Seam Solver runs unchanged; the follower is drawn from its points (fastSheets.js). One solve at a time, the newest drag state wins.
- The seam readout then measures the seam the followers keep (e.g. "G2 · 0.000 mm · 0.00° · 0.0 %" mid-drag), instead of the seam against the unmoved sheet.
- On release the links remake the followers exactly as before (kernel, one undo step each).

## Bridge Curve chains cascade

- Constraints.plan (web/src/app/constraints.js) now follows a chain: a constrained bridge (or aligned end) whose input is itself a constrained curve is remade after it, from the remade curve, in the same replacement (one undo step). The constrained curves an edit reaches are found first, then made in input order; a link that fails stops only its own branch. Input chains take the new ids of remade upstream curves.

## G1 detent while dragging control points

- With Preferences › Commands › Live links on (beyond Plasticity), dragging a sheet's control points so a side nearly meets a neighbour's side in G1 (angle ≤ 1.5°, gap ≤ 0.01 mm) holds it in G1: the next row of points is turned into the neighbour's tangent plane (web/src/poleDetent.js `g1Detent`), the readout shows "DETENT · G1 …" and a toast says to pull further; it lets go once the unheld angle passes 3°. What is kept on release is the held position. Sheets a seam link already holds (live cascade) skip the detent.
- E2E: lowering a row 0.5 → 1.9 mm read 3.43°, 2.29°, then "Detent · G1 · 0.000 mm · 0.00°".

## Extend Sheet gap readout

- While Extend Sheet previews, a chip at the nearest open edge of another shown sheet says how far the extended sheet's edges still are from it ("GAP 3.70 MM TO B-03"), green "MEETS B-03" within 0.01 mm. The other sheets' open edges are read once per command (backend.boundaryEdges). Beyond Plasticity.
- Fixed 2026-12-11: the browser's Natural extension solved its run from the side's speed only, so a sheet whose parameter speeds up toward the side overshot (20 mm asked, about 24 mm made); the run is now solved so the rows' mean arc length is the distance (ExtendSheet.js naturalLength).

## Revolve, Pipe, Patch and Extrude adopt the live link (2026-12-11)

The user asked for the live behaviour to be completed on the other tools. Revolve joins Loft and
Sweep's `form` link (Shift+L). Pipe, Patch and Extrude only ever make new bodies, so their links
(`pipe`, `patch`, `extrude`; L, a LIVE chip on each dialog) run the command's own commit again on the
newest inputs and then hand the new shape to the linked body: `adoptBody({ into, from })` in both
backends (`Document::adopt_body` on the desktop). The two kernel steps are one undo step (`steps: 2`
on the history entry). What links: a new pipe along one drawn curve (its drawn profile too), a filled
patch over one loop of drawn curves and edges without guides, a new body extruded from one drawn
region, a new revolve from curves. Anything else says so and stays as it is. Off by default, as the
other LIVE chips are (Preferences › Commands › Live links). Linked since then: xNURBS fills, Thicken Face,
crossing-sheet bridges (Trim walls on or off). Not linked yet: fillets.

## xNURBS adopts the live link (2026-12-11)

xNURBS fills link as Square does (L, the LIVE chip): the `square` link carries `xnurbs: { quad,
satisfy, sides }`, and its recipe runs the command's own steps again on the newest sides (a closed
curve cut at its corners, gaps bridged, five sides or more as patches round a centre, Quad sided,
profile guides, which are extra curve inputs after the sides), then replaces the sheet in place.

## Thicken Face adopts the live link (2026-12-11)

Thicken with faces picked (Thicken Face) makes a new solid and leaves the body the faces are on, so
it can follow that body. With LIVE on (L, the chip shows only while faces are picked) the solid is
linked to the body: any edit of the body finds the faces again by where they lie (`faceMark`) and
makes the solid again in place (`remakeInto`), one undo step. A whole sheet thickened becomes the
solid itself, so there is nothing left to follow and L says so. Beyond Plasticity; off by default.


## Extend Sheet up to a body adopts the live link (2026-12-11)

Extend Sheet with a body to reach (Ctrl+click) has a LIVE chip (L). With it on, and Modify on, the
finished extension is linked to that body (`extend-sheet`): whenever the body is edited, the sheet
as it was before the extension (kept in the link as spline data) is put back in place and carried on
up to the body again with the same shape and Minimal / Outside / Inside choice. Both kernel steps are
one undo step (`steps: 2`). The link starts from one untrimmed, non-rational spline sheet; any other
sheet is extended without the link and says so. Editing the extended sheet itself lets the link go
(its start sheet would be stale), with a message. Off by default, as the other LIVE chips are. Beyond
Plasticity, whose Extend Sheet Limit is applied once.

Fixed on the way: Ctrl+clicking a body to reach threw in the dot code before the preview was asked
for, so the preview up to a body never showed.

## G2 detent on control-point drags (2026-12-11)

One step on from the G1 detent, with Live links on. While control points are dragged and the seam
with the neighbour is in G1 (held by the G1 detent, or dragged there), a curvature difference across
the seam within 15 % catches: the third row of control points is moved along the sheet's normal so
the curvature across the seam is the neighbour's (`poleDetent.js` `g2Detent`: the curvature is linear
in those moves, one least-squares solve). It lets go past 30 %. The readout says `DETENT · G2`, with
the same catch and release pulse as G1. A sheet with fewer than three rows across (or degree 1
across) has no G2 detent. Beyond Plasticity; thresholds are ours (inferred feel).

## Square Refit and Quad sided links (2026-12-11)

Square Refit of a solid's face (one face picked, no curves or edges) now links like any Square on
edges when LIVE is on: the new sheet follows the face's edges, found again by their marks, when the
solid is edited. A sheet refitted in place has only itself to read, so it is not linked and says so.
Quad sided exists on xNURBS only and links through the `square` link's `xnurbs.quad` option.

## Loft, Sweep and Revolve: face profiles, edge guides, partial path (2026-12-11)

The `form` link now also holds, for a new body: a face as the profile (Sweep and Revolve; found
again by its face mark, a flat face giving its outline and holes again, a curved one formed whole),
body edges as guides (found again by their edge marks and read again as curves) and Sweep's Distance
(the same share of the path as it is now). A guide that no longer touches every profile fails as the
command itself would, and the link lets go with that message. Still not linked: a boolean into a
body (Q, W, Shift+E, Shift+Q), since the body as it was before the boolean is not kept.
