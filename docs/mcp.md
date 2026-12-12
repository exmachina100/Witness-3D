# Witness 3D MCP server

Any AI model that speaks the Model Context Protocol (Claude Desktop, Claude Code, Cursor, VS Code,
ChatGPT connectors, other agents) can build and edit models in Witness 3D. The client brings the
model, so Witness needs no API key for this; keys never go in the repository or a document.

    node <repo>/web/mcp/server.mjs              stdio (the usual way: the client starts it)
    node <repo>/web/mcp/server.mjs --http       a URL instead: http://127.0.0.1:8982/mcp

Run `npm install` in `web/` once first. Node 22 or later.

The desktop installer ships the server as one file, so an installed app needs no checkout and no
`npm install` (Node 22 or later is still needed to run it):

    node "<install folder>/resources/mcp/witness-mcp.mjs"

Preferences › MCP in the desktop app shows the config snippets with that path filled in.

## Attached or headless

The server listens on `127.0.0.1:8982` (`--port` to change) for the app. Turn on
**Preferences › MCP › Connect to the MCP server** in the browser build or the desktop app and the
app connects; from then on the tools act on the open document and every change is a step in its
history, named `MCP · …`. Close the app (or turn the switch off) and the server goes back to
headless, working on a model of its own that it opens from and saves to STEP files. The client is
told each time (`notifications/tools/list_changed`); `witness_status` says which it is.

| Group (`--tools`, Preferences) | Attached (the app) | Headless |
| --- | --- | --- |
| `model` | `describe_model`, every registry tool (Extrude, Fillet, Boolean, Offset Face, Revolve, Loft, Sweep, primitives, Hollow, Mirror, arrays, Hole, Cut, Imprint, Project, Bridge, Extend Sheet, Thicken, Pipe, Patch, Draft, curve tools, Move, Rotate, Scale…), `draw_curve` (a line, spline, control-point curve or circle from coordinates; a closed flat one is a region for Extrude), `set_material` (library material by name), `measure`, `organize`, `import`, `export`, `undo`, `redo` | `describe_model`, `measure`, `box`, `cylinder`, `sphere`, `boolean`, `fillet`, `offset`, `shell`, `move`, `rotate`, `scale`, `mirror`, `rect-array`, `radial-array`, `delete`, `undo_last`, `redo` |
| `labs` | Seam Check, Seam Solver, G3 Blend, Class-A Fit, Patch Layout | the same |
| `view` | `select`, `set_view`, `screenshot` (PNG), `render_shot` (Material preview, Rendered or Path traced PNG: view or saved camera, lighting preset, background, samples; the view goes back unless `keep`) | none |
| `commands` | `list_commands`, `run_command` (all ~200 palette commands), `keep`, `discard` | none |
| `files` | none (use `run_command file:save`; `import` and `export` are in `model`) | `open_step`, `save_step`, `new_model`, `import`, `export`, `save_recipe`, `run_recipe` |

Coordinates are millimetres with x right, y back and z up, as the app shows them. Attached, faces
and edges are named by ref (stable through edits) or number; headless tools take either.

**Changes from AI** (Preferences): *keep* finishes each registry tool straight away; *ask* leaves its
live preview in the app and the call waits until the user presses Enter (keep) or Escape (discard).

## Measure, organize, import, export (2026-12-11)

- `measure { what, items }`: `distance` (two items; two parallel flat faces give the wall
  thickness), `angle`, `area`, `volume`, `size`, `length`. Items are `{ body }`, `{ body, face }`,
  `{ body, edge }` (or `face_ref` / `edge_ref`) and `{ point: [x, y, z] }`. Flat faces and straight
  edges are exact; curved ones are measured on the display mesh and the answer says
  `"exact": false`. Attached, no items means the selection. The Ask box (Ctrl+K) uses the same
  tool to answer a question such as "How thick is this wall?".
- `organize { action, bodies, curves, group, name }` (attached): `group`, `ungroup`, `rename`,
  `hide`, `show`, `lock`, `unlock`. One undo step each. `describe_model` has an `outliner` part
  with the groups and each named, grouped, hidden or locked item.
- `import { path }`: by extension. Attached: STEP, IGES, DXF, SVG, STL, 3MF, FBX, OBJ, as
  File › Import. Headless: STEP and IGES, added to the model.
- `export { path, format, bodies }`: `step`, `iges`, `stl`, `obj`, `3mf`, `glb`, from `format` or
  the extension. The server reads and writes the files, because the browser build has no file
  system. On the desktop app, STEP and IGES take one body for each file.
- Errors say how each argument was read: `fillet: fillet has no setting called "radius".
  Arguments as read: edges = [3]: the edges to act on…; radius = 3: NOT USED…; fillet takes: edges,
  distance, angle`. A wrong `run_command` id gets the nearest command ids back.

## Blueprint (2026-12-12)

With the app attached, `blueprint_load`, `blueprint_views`, `blueprint_scale` and `blueprint_place`
set up a sheet of views (top, side, front, rear) to scale and stand the views on their planes as
reference images. The app finds the views and measures them. See [blueprint.md](blueprint.md).
Switch the group off with `--tools` (leave out `blueprint`) or in Preferences › MCP.

## Clients

Preferences › MCP shows these with your own path (Server script path), port and tool groups, each with
a copy button, plus whether the server is running (check button), the connection state and the tools
offered.

Claude Code:

    claude mcp add witness-3d -- node /path/to/Witness-3D/web/mcp/server.mjs

Claude Desktop (`claude_desktop_config.json`), Cursor (`.cursor/mcp.json`) and most others:

    { "mcpServers": { "witness-3d": { "command": "node", "args": ["/path/to/Witness-3D/web/mcp/server.mjs"] } } }

Codex CLI (`~/.codex/config.toml`):

    [mcp_servers.witness-3d]
    command = "node"
    args = ["/path/to/Witness-3D/web/mcp/server.mjs"]

Gemini CLI (`~/.gemini/settings.json`) and LM Studio (`mcp.json`) use the `mcpServers` shape above.
VS Code (`.vscode/mcp.json`):

    { "servers": { "witness-3d": { "type": "stdio", "command": "node", "args": ["/path/to/Witness-3D/web/mcp/server.mjs"] } } }

A local model reaches the tools through any of these clients (LM Studio, or a client set to an
Ollama model). The in-app Ask box can also use other models directly: see `docs/ai-models.md`.

Over HTTP (one long-running server several clients share):

    node web/mcp/server.mjs --http --token <secret>
    claude mcp add --transport http witness-3d http://127.0.0.1:8982/mcp --header "Authorization: Bearer <secret>"

Without `--token` the server makes one up and prints it.

## Safety

- Everything listens on 127.0.0.1 only and checks the Host header (no DNS rebinding).
- `/mcp` needs the bearer token and refuses any request with an `Origin` header, so a web page in
  a browser cannot drive the model or write files through it.
- `/status` says only whether an app is connected and the document's name; Preferences reads it.
- Only registered tools and palette commands run; arguments are checked as typed values are.
- If two clients each start the stdio server, the second finds the port taken and works headless.

## Files

`web/mcp/server.mjs` (entry), `witnessMcp.js` (JSON-RPC and routing), `appLink.js` (the app link and
HTTP), `ws.js` (WebSocket framing), `headlessTools.js` (headless modelling), `labsMcp.js` (the LABS
file tools). App side: `web/src/app/mcpLink.js` and the MCP block in `App.js`. Tests:
`web/test/witnessMcp.test.js`, `web/test/labsMcp.test.js`.

## Recipes and stable names (2026-12-11)

AI roadmap stage E, for the headless server.

**Recipes.** The server keeps every tool call that changed its model. `save_recipe { path }`
writes them as JSON; `run_recipe { path }` starts an empty model and runs them again, and stops at
the first step that fails with its number and the reason. Undo removes the last step from the
recipe and redo puts it back. Faces and edges that a call gave by number are written by ref, so a
recipe still finds them after you edit an earlier step (a wider box, then the same fillet).

```json
{ "witness_recipe": 1, "steps": [
  { "tool": "box", "args": { "width": 40, "depth": 30, "height": 20 } },
  { "tool": "fillet", "args": { "body": 1, "edge_refs": [7, 9, 11, 13], "distance": 3 } } ] }
```

From the command line: `node web/mcp/replay.mjs recipe.json [--out model.step] [--json]` (exit 1
when a step fails).

**Stable names.** A face or edge ref stays with its face or edge through a command. Where the
kernel gives the history of a command (booleans, fillets, extrudes, imprints) the refs follow it.
Where it gives none (Remove Face, Refillet, Deform, control-point moves and others),
`web/src/nameMatch.js` keeps the ref on geometry that is still the same: a face with the same area
and middle, a flat face in the same plane (trimmed or grown), a straight edge on the same line. A
curved face that changed shape gets a new ref.

Limits: recipes are recorded for headless sessions only (a session attached to the app uses the
app's own history). The name matching is in the browser build's kernel, which the headless server
uses; the desktop's Rust document follows kernel history only.
