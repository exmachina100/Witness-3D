# Proposals (not merged)

Kept on branch `claude/project-thread-3r99da` (never merged). The plan's build order is now built on the branch; see the parametric check below.

- **Rhino-class parametric and NURBS plan** (2026-12-09): feature list mapped to Witness 3D (21 have, 9 improve, 4 new, 2 skip), parametric layers (Variables, editable history, Recipe view), Rhino NURBS command comparison, Serpentine3D ideas, simplified workflows, xNURBS status and build order. The living doc: https://claude.ai/artifact/PF6grUbMj12k5cdhDFVFkU
- `dialog-mockups.html`: six proposed dialogs drawn as Focus command cards (Variables, history reopen, Patch Network, Array On Face + Attractor, PolySplines Remesh, Export Mesh Print Check). Open it from this folder; it loads the JetBrains Mono font from `web/src/app/fonts`.

Sources were public docs and the MIT-licensed Serpentine3D repo, read for ideas only. The repo `rhino-parametric-design-engine` was not used: it holds no code, only a Rhino marketing README with a suspicious download link.

## Parametric check (2026-12-11)

Compared with how parametric CAD works: Fusion's Parameters and timeline, Onshape's Variable feature,
configurations and rollback bar, Rhino's Record History and Grasshopper's number slider.

Built after the check:
- **The model follows its variables.** Changing a variable redoes the first step whose bound
  values changed and every step after it (AUTO, or UPDATE MODEL with AUTO off). Out-of-date steps
  get a dot in History. Steps that fail to redo stay listed in red and are tried again on the next
  change. Before this, a variable only moved the open command's fields.
- **Timeline controls in History.** Rollback marker: roll to a step, and a step made there is
  inserted, with the later steps redone after it. Suppress a step and bring it back.
- **Variables:** units in expressions (`25mm`, `2.5cm`, `1in`, `90deg`, `1rad`); a slider with
  MIN/MAX and a note per variable; named sets of values (configurations), saved in the file.

Still missing, in the order worth building:
1. History is not saved in the .w3d file. Reopening a file keeps the variables, but the recipes
   and the timeline are gone, so old steps no longer follow their variables.
2. Only 15 dialog commands keep a recipe that can be redone (fillet, extrude, offset, thicken,
   shell, boolean, move/rotate/scale, loft, sweep, revolve, pipe, arrays). Primitives and drawn
   curves are made by clicks, so a box's size or a sketch can't be bound to a variable yet.
3. Picks are kept as body id plus edge/face index. If an earlier step changes the topology, a later
   step can land on the wrong edges (the "topological naming" problem every parametric CAD has).
4. Some tools hold a value inside their limits without saying so (a fillet radius too large is cut
   to what fits), so the model can look updated when it used a smaller value.
5. No sketch constraints or driving dimensions (Fusion and Onshape have them; Plasticity and Rhino
   don't). The Recipe view is read-only: no Grasshopper-style editing in the graph.

## Pattern presets and the simpler panels (2026-12-11)

- **Pattern** (palette "Pattern", Focus dock Transform, suggested for a selected face; beyond Plasticity): 14 ready-made patterns on a flat face or inside a closed curve in four steps: where, pattern, adjust, make. Size, gap and edge margin up front; turn, cell shape, fade toward a point and the random arrangement under More. Makes outlines, cuts through, pockets or raised cells as one undo step, and the step can be edited from History. Code: `web/src/patterns.js`, `web/src/patternRegion.js`, `startPattern` in `App.js`.
- **Simpler panels**: Variables shows the list first (name, value, result, one button per row for slider range, note and delete); sets and "update the model as I type" sit under More; the status line only shows when a step is out of date. History rows show their name only; one button opens the step's recipe with Edit, Roll back here and Skip named in words.
- Also built since the check above: primitives follow variables, the timeline is saved in the file, picks survive a rebuild by their geometry, and a step says when a tool held a value at its limit.
- Still open: drawn curves following variables, sketch constraints with driving dimensions, patterns on curved faces and 3D lattices, E57, desktop Cage.
