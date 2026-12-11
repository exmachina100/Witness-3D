# Live editing: nodes and extras

Additions to `live-editing.md` from the Skeema promo round (2026-12-11). All beyond Plasticity parity unless a section says otherwise; they only show with live links in use.

## Node list (beyond parity)

- With one body picked (or faces/edges of one body), SELECTION shows **NODES**: the live links that make or hold the body, oldest first, then **FEEDS**, the links that read it. Each row has a dot in its kind's colour (blue seams, green made results, red cuts), its name, continuity and inputs. Hovering a row lights the edges it reads; a click opens its options (continuity, Update now, Unlink); the tick **applies** it (the shape stays, the link goes); the bin **deletes** it, with the body it made (a seam reshapes its own sheet, so there the sheet stays and Undo takes the seam back). **Apply all** and **Delete all** act on the body's own nodes. Plasticity has no history; this follows Skeema's Nodes panel.
- One sheet can now hold several seams: a seam link on another edge of the same sheet is kept beside the first (`LinkGraph.add`'s `beside`); the same edge again replaces its link. A seam that already holds is left alone when its sheet is edited (no undo step), where it used to be unlinked with "select the face's control points to move".
- Classic: in the right panel's SELECTION section. Focus: the same list in the drawer, opened by the dock's **NODES n** chip beside the selection.
- Code: `links.js` `nodesOf`, App.js `renderNodes`/`applyNodes`/`deleteNodes`; icons `apply`, `nodes`. Test API `__w3d.links`.
