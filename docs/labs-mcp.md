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
