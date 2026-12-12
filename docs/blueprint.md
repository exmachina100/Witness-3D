# Blueprint: views of a sheet, to scale

Ours, beyond Plasticity (which has reference images only). It changes no Plasticity behaviour:
reference images work as before, and the Blueprint command is a separate panel.

A blueprint is one picture (PNG or JPEG) of a sheet with the views of an object: top, side, front,
rear. The app finds the views, takes one real size for the scale, says how well the views agree,
and stands each view on its plane as a locked reference image. A person can do this by hand. An AI
model can do it through the MCP server or the Ask box. The app measures; the model never has to
read a size from the picture.

These are stages 1 and 2 of the plan "Blueprint to 3D modelling by AI". The next stages add checks
(`overlay_shot`, `outline_deviation`) and surfaces (`sections`, `network_surface`, `job_state`).

## In the app

Command palette (F) › **Blueprint**. Both layouts.

1. **Load** a picture of the sheet. The app finds the separate drawings and names them. A view with
   an orange line under its name is a guess (front and rear look the same to the app).
2. **Check the rectangles.** Select a view in the panel and drag a new rectangle on the sheet. The
   dashed box is the drawing that the app measured inside the rectangle.
3. **Type one real size**: the length, width or height of the object, or the distance between two
   points that you click on the sheet (for example the wheelbase).
4. Read **Views agree**. This is the largest difference between two views for the same size. More
   than 1 % shows as a warning: the sheet is not accurate, and you decide which view to trust.
5. **Place** (or Enter). Each view becomes a reference image, to scale. It is one step in History
   (Undo takes the views away). The sheet, the views and the scale are saved with the file.

Where the views stand (z up, as the app shows coordinates):

| View | Plane | Position |
| --- | --- | --- |
| Top | ground, z = 0 | middle of the object at x = 0, y = 0 |
| Side | centre plane, y = 0 | middle at x = 0, lowest line at z = 0 |
| Front | across, x = 0 | seen from the low x end, lowest line at z = 0 |
| Rear | across, x = 0 | seen from the high x end, lowest line at z = 0 |

The length of the object is along x. The placed views are ordinary reference images: unlock one in
the Outliner to change its opacity, depth or position.

## MCP tools (group `blueprint`, Preferences › MCP)

| Tool | Does |
| --- | --- |
| `blueprint_load { path }` | The server reads the picture; the app keeps it, finds the views and returns the sheet size, each rectangle, the box round each drawing, and a small picture with the rectangles |
| `blueprint_views { views?, find? }` | Reads the blueprint, sets rectangles in sheet pixels (`null` removes a view) or finds the views again |
| `blueprint_scale { length, extent? \| from, to }` | Sets mm for each pixel from one real size; returns the object's size in each view and the agreement |
| `blueprint_place { opacity?, locked? }` | Stands the views on their planes; one `MCP · Place blueprint` step |

Sheet coordinates are pixels, x to the right and y down. `inferred` in an answer names the views
that the sizes did not decide. `describe_model` has a `blueprint` entry when a sheet is loaded.

The Ask box offers `blueprint_views`, `blueprint_scale` and `blueprint_place` to the model the user
chose (the user loads the sheet in the panel). "The car is 4500 mm long" sets the scale.

## Tracing (stage 2)

| Tool | Does |
| --- | --- |
| `blueprint_views { view }` | Returns one view alone as a larger picture; `picture` says how its pixels map to sheet pixels |
| `trace_assist { view, points }` | Takes rough sheet pixels along one line of the drawing and returns clean points on the middle of that line, the part of the path that met the drawing (`found`) and a picture with the points |
| `trace_curve { view, points, kind?, closed? }` | Draws a spline, line or control-point curve through sheet pixels, flat on that view's plane; one `Trace` step |
| `curve_from_views { curves: [a, b], points?, keep? }` | Makes one 3D curve from the same line drawn in two views (two flat curves on planes that cross) |

The usual order for an AI model: look at one view, give `trace_assist` a rough path, give its points
to `trace_curve`, do the same line in a second view, then `curve_from_views`. The model does not
have to hit the line: the app finds it inside a radius (default 1.2 % of the view) and returns how
far each point moved.

`curve_from_views` works on any two flat curves, also ones that a person drew over the placed
views. The two planes share one direction (for side and top: x). Each point takes its place along
that direction and its height from the one curve, and its width from the other curve at the same
place. Where one curve doubles back (a wheel arch in the side view), the other curve is read as the
table. Where both double back, the curves are matched by length.

In the Ask box, `trace_assist` answers the model (as `measure` does) and the model then calls
`trace_curve`; both draw one `AI ·` step.

Accuracy: on the test sheet (4 mm for each pixel, lines 2 pixels thick) the assisted points are
within 1.1 pixels of the true line. The limit is the picture: a sharper sheet gives a closer trace.

## How the views are found

`web/src/app/blueprint.js` (no drawing code, tested in `web/test/blueprint.test.js`):

- The paper is the median brightness of the sheet's border. A pixel that differs from it is drawing.
- The sheet is cut along empty bands until none is left. Small blocks (labels) are dropped.
- The two longest blocks are the top and the side view. The side view is the one whose height
  agrees with the end views. With no end view, the lower block is taken as the side view (a guess).
- Of two end views, the left one is taken as the front (a guess).

## Limits

- PNG and JPEG only. A PDF page is not read yet.
- One scale for the whole sheet. A sheet whose views have different scales shows as a large
  "Views agree" value; set each rectangle and decide which view to trust.
- Dimension lines and notes that touch a view are measured as part of its drawing. Drag the
  rectangle inside them.
- Not tested with a live model (no API key in the build environment) or in the desktop app.
