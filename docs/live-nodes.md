# Live editing: nodes and extras

Additions to `live-editing.md` from the Skeema promo round (2026-12-11). All beyond Plasticity parity unless a section says otherwise; they only show with live links in use.

## Node list (beyond parity)

- With one body picked (or faces/edges of one body), SELECTION shows **NODES**: the live links that make or hold the body, oldest first, then **FEEDS**, the links that read it. Each row has a dot in its kind's colour (blue seams, green made results, red cuts), its name, continuity and inputs. Hovering a row lights the edges it reads; a click opens its options (continuity, Update now, Unlink); the tick **applies** it (the shape stays, the link goes); the bin **deletes** it, with the body it made (a seam reshapes its own sheet, so there the sheet stays and Undo takes the seam back). **Apply all** and **Delete all** act on the body's own nodes. Plasticity has no history; this follows Skeema's Nodes panel.
- One sheet can now hold several seams: a seam link on another edge of the same sheet is kept beside the first (`LinkGraph.add`'s `beside`); the same edge again replaces its link. A seam that already holds is left alone when its sheet is edited (no undo step), where it used to be unlinked with "select the face's control points to move".
- Classic: in the right panel's SELECTION section. Focus: the same list in the drawer, opened by the dock's **NODES n** chip beside the selection.
- Code: `links.js` `nodesOf`, App.js `renderNodes`/`applyNodes`/`deleteNodes`; icons `apply`, `nodes`. Test API `__w3d.links`.

## Degree and spans on the picked sheet (beyond parity)

- With one plain B-spline sheet face picked (a one-face sheet, or one face of a sheet), SELECTION shows **SURFACE**: degree and spans along U and V with steppers. A step rebuilds the face in place (Rebuild Face, explicit, tolerance 0.01 mm) as one undo step, and the body's live links meet again. When a seam the sheet holds falls short (the seam bar is red), a line says to add a span or raise the degree across it. Plasticity does this through Rebuild Face only; the inline steppers follow Skeema.
- Both layouts (the list sits above NODES; Focus opens it from the NODES chip or the right drawer). Code: App.js `renderGeo`/`stepGeo`.
- E2E: a 3×3, 1×1-span sheet aligned G1 to its neighbour; +1 span U then +1 degree V gave 3×4, 2×1 with the link kept and the seam at G1 (0.000 mm, 0.03°).

## Rows on a seam node (beyond parity)

- A seam link's menu (its badge, or its row in NODES) has **ROWS AUTO / +1 / +2 / +3**: how many rows of control points past the ones its continuity needs the seam may move when it follows, less and less (the link's `blend`, the same number as Align Surface's Blend extra rows, which the dialog already had). It takes effect the next time the seam is met again; a seam that already holds is not moved. Skeema's align node calls this Rows.

## Display-mode radial menu (ours; Plasticity loads radial menus from files)

- A third shipped radial menu, **Display mode** (`radial:display-mode`, in the F palette; right-click it there to set a key): shader slices shown as their swatches (Ceramic dark, Metal carpaint, Dark shiny, Zebra, Reflection zebra, Isophote, Gaussian curvature), Render, X-ray, Edges and **Shader options** (Classic opens the SHADER MODE section, Focus its shading popover). The slice of what is on now carries a green ring, in every radial menu (selection modes and view toggles too).
- New actions `shader:<id>` for every shader mode and `shader:options`, usable in radial menu files and as keys.
- Parity: Plasticity ships Selection mode and Viewport settings and loads others from JSON; this menu's contents and the on-mark are ours (after Skeema's display ring). No default key, so nothing of Plasticity's is displaced.

## Linked tint (beyond parity)

- While a body that is part of a live link is picked (the linked result, or one of its inputs), the link's result carries a light teal tint, so it shows which sheet follows. Off while a command runs and once the link is applied or unlinked. Both layouts (drawn in the viewport). App.js `drawOverlays`, `overlayMat.linked`; test API `__w3d.tinted`.

## Live Trim and Intersect (beyond parity; both builds)

- **Cut › LIVE (L)**: one-face sheets cut by faces of other bodies or by curves stay linked to their cutters (`trim` links, one per piece). When a cutter changes, each piece is taken back to its whole surface (Untrim) and cut again where the cutters are now, keeping the piece that was kept (nearest by centre of area), in place, one undo step "(LIVE)". Backend `commitRetrim` (LocalBackend in the browser; `Document::commit_retrim` on the desktop, 2026-12-11). A flat (plane) sheet is untrimmed only to its piece's extent, so use a spline sheet when the cutter moves away from the piece. Plane cutters are not linked (a plane does not change).
- **Cut trims sheets** (Plasticity's Cut does): the pieces are the faces the sheet is split into, the largest keeping the id. Browser: sheets of several faces too (2026-12-11), the faces that still share one of the sheet's own edges kept together as one piece. Desktop: the same, sheets of several faces included (2026-12-12, `w3d_cut`). A live trim link is made for one-face sheets only.
- **Project › LIVE (L)** with two bodies (WHERE BODIES MEET): each curve made is an `intersect` link reading both bodies; when either changes the curve is drawn again where they meet now (one undo step). If they then meet in a different number of curves, the link lets go with a message. Both builds (previewProject + replaceCurves).
- In NODES these show as TRIM (red dot) on the piece and under FEEDS on the cutter, and INTERSECT under FEEDS on both bodies.
- E2E: a sheet cut by a wall at x = 8 gave pieces 0–8.2 and 8.1–20; moving the wall 4 mm gave 0–12.2 and 12.1–20 with both links kept; the meet curve followed the same move.

## Live crossing-sheet bridge (beyond parity; both builds)

- Bridge Surface between two crossing sheets with **LIVE** on and **Trim walls: NONE**: the bridge is a `sheet-bridge` link reading both walls and is made again in place (same id) where they cross now, with its width, shape and sense (`replace` on `commitSheetBridge`, which now also returns the bridge's id). With walls trimmed (Both, Short, Long) the sheets become part of the bridge's body, so the walls as they were are kept as disabled copies and the link reads those (a wall that stays whole, with Short or Long, is read as it is): when one changes, copies are bridged and trimmed again and the result takes the linked body's place, as one undo step (2026-12-12). L and the LIVE chip now switch the link for crossing sheets too. The desktop has the same (`Document::commit_sheet_bridge_replacing`, 2026-12-11).
- Known: which side of the crossing the bridge takes follows the tool's own default for the walls' new places, so a wall moved past the other sheet's middle can put the bridge on the other side (Sense sets it).
- E2E: a wall moved 1 mm took its bridge from x 8–10 to 9–11 with the link kept.

## Fillet seam readout (beyond parity; both builds)

- With Preferences › Commands › LIVE LINKS on, once a round's preview rests (350 ms) the seam readout chip sits on its worst rail (where the round meets the face beside it): level, gap, angle and curvature difference against Analysis's tolerances, e.g. "FILLET · G1 · 0.000 mm · 0.00° · 100 %" for a plain round and "FILLET · G2 · … · 0.0 %" for the G2 shape. Measured by the kernel on the previewed shape (`body: 'preview:<body>'` in `edgeFaces`/`edgeCurvature`, kept by `previewBlend`; `backend.previewSeams`), with `seamCheck.js`. Rails are the preview's edges about the setback from a picked edge (the radius; a chamfer's two distances; each variable point's size) and about as long. Chamfers show "CHAMFER · G0 · …" (a chamfer meets its faces at an angle). Fillets on several bodies are measured on each body's own preview (`'preview:<body>'`; Document::ghosts on the desktop, `preview: true` in the edge requests), and the worst rail of all is shown. The desktop app itself was not run for these; the kernel tests are `crates/w3d-kernel/tests/live_remake.rs`.
- Both layouts (a viewport chip).

## Sweep and Revolve joined into a body (beyond parity; both builds)

- With **LIVE** on and the result joined into a body (Union, Difference or Intersect, not Keep tools), the body as it was before is kept as a copy, disabled in the outliner (it stays out of the view and out of every command). The commit and the copy are one history step.
- When a curve, path, guide or profile face changes, the `form` link copies that kept body, makes the Sweep or Revolve into the copy again and puts the result in the body's place (`options.base`, `options.op`; `duplicateBodies` + `commitForm` + `adoptBody`, one "(LIVE)" history step of three backend steps).
- NODES: **Apply** keeps the shape and deletes the kept copy. **Delete** puts the body back as it was before the Sweep or Revolve. An edit of the body by hand lets the link go (the edit would be lost at the next remake); the kept copy then stays disabled in the outliner.
- Loft has no join option in this build, so it is not covered.
