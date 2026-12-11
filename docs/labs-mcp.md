# LABS tools for AI agents

The LABS surfacing tools (Seam Check, Surface Check, Seam Solver, G3 Blend, Class-A Fit, Patch Layout) are one
registry, `web/src/labsTools.js`, used three ways:

1. **Surfacing Agent in the app** (LABS rail, last icon). Type a request; Claude works through it with
   the tools, measuring before and after. A status strip over the viewport shows the step it is on
   and the last seam's targets (green met, red missed); seams light up on the model as they are
   measured; a summary card shows each seam against every target at the end. Enter keeps every
   change, Escape (or DISCARD) undoes all of them. Each change is also a history step.
   The agent uses **your own Anthropic API key**, entered in the panel (or Ctrl+K Ask): the desktop
   app saves it for your user on this computer, the browser keeps it in the tab only. It is never
   written to a .w3d file or the repository.
2. **MCP server** for Claude Desktop, Claude Code or any MCP client. No API key: the client brings
   the model. It runs headless on the browser build's kernel over STEP files.
3. **Headless** from node: `labsSession(new LocalBackend(), ...)` and `runLabsTool`.

## MCP server

The LABS tools are now part of the Witness 3D MCP server, with the rest of the tool set; see
[mcp.md](mcp.md). What follows still holds for the LABS tools.

    node <repo>/web/mcp/server.mjs

Run `npm install` in `web/` once first. Claude Code:

    claude mcp add witness-labs -- node /path/to/Witness-3D/web/mcp/server.mjs

Claude Desktop (`claude_desktop_config.json`):

    { "mcpServers": { "witness-labs": { "command": "node", "args": ["/path/to/Witness-3D/web/mcp/server.mjs"] } } }

Tools: `open_step`, `describe_model`, `seam_check`, `seam_solve`, `g3_blend`, `class_a_fit`,
`patch_layout`, `undo_last`, `save_step`. Every tool returns measured numbers as JSON. Paths are
absolute. `undo_last` only undoes steps made since the file was opened.

## Surface Check (2026-12-11)

`surface_check { body, face, reference? }` (LABS rail and tray: Surface Check) measures one face on a
41 × 41 grid and changes nothing: curvature zones (% flat, convex, concave, saddle, single-curved),
the tightest radius, highlight smoothness (the biggest change in the normal's turn from one step to
the next, target 1° or less; a crease or flat spot shows here), ripples (how often the turn rate
swings), inflections, and with a reference body the furthest and mean distance to its facets.
Radii come from finite differences, so they read slightly small on tight bends (a r20 cylinder
sampled all the way round reads 19.88 mm). Distances are to the reference's display facets, so they
carry its facet tolerance.

## Heal Slivers (2026-12-11)

`heal_slivers { body, width?, heal? }` (LABS: Heal Slivers) finds the faces narrower than `width`
(0.1 mm unless given; a face's width is its area over half its outline's length, read from the
display facets) and removes them with Remove Face so the neighbours close over the gap, all together
when the kernel can and otherwise one at a time. It reports what was removed and what could not be,
with the kernel's reason. In the app the slivers found are selected so they show before Enter
removes them. Checked: a 0.05 mm step left on a block by a boolean is found (0.0499 mm wide) and
healed (8 faces back to 6).

## Quality Gate (2026-12-11)

`quality_gate { bodies?, checks?, shutlines?, keep_outs?, rules? }` (LABS: Quality Gate) runs the
release checks of AI roadmap stage F and reports each as passed or failed with the face and number
at fault (`web/src/qualityGate.js`). Not a Plasticity tool; it sits in the LABS family in both
layouts.

| Check | What is measured | Default rule |
|---|---|---|
| draft | every face's angle to the pull direction; faces under the minimum; undercuts (material stands in the way of the pull) | `min_draft_deg` 1, `pull` z up |
| wall | the thinnest way through a solid, by a ray through the material from each facet | `min_wall_mm` 1 |
| radius | the tightest radius of each curved face | `min_radius_mm` 0.5 |
| gap, flush | between two panels: the outlines of their outside faces where they run side by side; gap in the surface, flush across it | `gap_mm` 3.5 ± `gap_tolerance_mm` 0.5, `flush_tolerance_mm` 0.5 |
| clearance | the closest two bodies come | `min_clearance_mm` 5 |

In the app: LABS › Quality Gate checks the selected bodies, or every body when nothing is
selected. X, Y and Z set the pull direction. With two bodies selected the pair is measured as a
shutline when the panels run side by side, as a keep-out when they do not. The faces at fault are
selected so they show in the viewport, and the rules typed in the dialog are remembered.

Measured on the display facets, so curved faces read a little tight (a radius 8 cylinder reads
about 7.9) and the wall and clearance numbers are as fine as the facets. Clearance compares each
body's points with the other's facets, so two edges crossing in mid-air can read a little wide.

### From the command line and in GitHub Actions

```
node web/mcp/gate.mjs part.step [--rules rules.json] [--json]
```

opens the STEP file on the browser build's kernel, runs the gate and exits 1 when a check fails
(2 when it could not run). `rules.json` holds any of the rules above plus, optionally, `checks`,
`bodies`, `shutlines` and `keep_outs` (bodies are numbered 1, 2, … in the order the file's pieces
open; `pull` is in the user's axes, z up):

```json
{ "min_wall_mm": 1.5, "pull": [0, 0, 1], "shutlines": [[1, 2]], "keep_outs": [[1, 3]] }
```

```
FAIL wall body 1 face 4: 2 faces on walls under 1 mm; thinnest 0.6 mm at face 4
PASS clearance body 1 and 2: closest 32 mm (at least 5 wanted)
FAILED: 1 check
```

As a workflow step, after `npm ci` in `web/`:

```yaml
- run: node web/mcp/gate.mjs release/part.step --rules release/rules.json
```

Not built from stage F: STEP AP242 and USD release exports (the kernel writes AP214 STEP; glTF is
in Export Mesh).

## Rib and Boss (2026-12-11)

AI roadmap stage G (part engineering on the B-side), first part. Not Plasticity tools; LABS only,
in both layouts. Browser build and headless server; the desktop build says they are not in it yet.

- **Rib** (`rib { body, from, to, wall, pull?, thickness?, draft? }`): click two points on the
  inside wall. The rib stands HEIGHT above the first point, along the wall's normal there, and
  grows down to the wall, so it follows a curved wall and never shows on the other side. Root
  thickness 0.6 × WALL, all four sides drafted (default 1°).
- **Boss** (`boss { body, at, hole, wall, pull?, outer?, draft? }`): click one point. A drafted
  tube with wall 0.6 × WALL at the root and a drafted hole that stops at the part's wall.

Both refuse a feature that the draft makes thinner than 0.4 mm at its top. A rib and a boss made
with the defaults pass the Quality Gate's draft, wall and radius checks (`web/src/partFeatures.js`,
tests in `web/test/partFeatures.test.js`).

The Quality Gate now reads the draft of round faces from the surface itself when the facets read
low, and allows 0.02° (or 5% of the minimum) for facet precision.

Shell from an A-surface is Plasticity's Thicken, which is already in the app. Not built from
stage G: locator pins, snap fits, hems, and the root fillet on ribs.
