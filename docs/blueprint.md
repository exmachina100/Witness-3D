# Blueprint: views of a sheet, to scale

Ours, beyond Plasticity (which has reference images only). It changes no Plasticity behaviour:
reference images work as before, and the Blueprint command is a separate panel.

A blueprint is one picture (PNG or JPEG) of a sheet with the views of an object: top, side, front,
rear. The app finds the views, takes one real size for the scale, says how well the views agree,
and stands each view on its plane as a locked reference image. A person can do this by hand. An AI
model can do it through the MCP server or the Ask box. The app measures; the model never has to
read a size from the picture.

These are stages 1 to 3 of the plan "Blueprint to 3D modelling by AI". The next stage adds surfaces
(`sections`, `network_surface`, `job_state`).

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

## Checking (stage 3)

| Tool | Does |
| --- | --- |
| `overlay_shot { view, bodies?, curves? }` | A picture of one view with the model over the drawing, to the same scale: bodies orange and see-through, curves blue |
| `outline_deviation { view, bodies?, curves?, tolerance? }` | How far the model is from the drawing in that view, in mm |

`outline_deviation` measures on the sheet's pixels:

- **Bodies**: the outline of the bodies (all of them as one shape) against the outline of the
  drawing, both ways. Lines inside the drawing (windows, doors) are not part of its outline. The
  answer has the largest distance, the mean, the part within the tolerance, and where the largest
  is (a sheet pixel and a model point) with which side is off.
- **Curves**: each curve against the nearest drawn line (any line, also one inside the drawing).

`pixel_mm` is the size of one measured pixel. The numbers are correct to about one pixel, so a
value at or below `pixel_mm` is as good as the picture allows. Check on a sheet made from a known
box (400 × 200 × 100 mm, 0.5 mm for each pixel): the right box reads 0.5 mm in every view; a box
10 mm too high and 6 mm too long at each end reads 10.5 mm (front), 6.5 mm (top) and 12.1 mm at the
corner (side; by hand 11.7 mm).

In the Ask box, `outline_deviation` answers the model, which then says the numbers.

## Building (stage 4)

Three tools make sheets from the traced curves and keep the place in a long job. They are in the
same `blueprint` group; they need no blueprint, so they work on any curves.

| Tool | What it does |
| --- | --- |
| `sections` | Flat cuts through curves: where each curve crosses `x`, `y` or `z` = a value (mm). Give `at` (values) or `count` (equal steps in the part all the curves reach). `draw: true` draws one curve through the points of each cut, in the order of the curves given. One step in History. |
| `network_surface` | One sheet through curves that cross as a grid: `u` and `v`, 2 curve ids or more each. Each U curve must cross each V curve within `gap` mm (default 1). The answer has the body id and the largest gap found. One step in History. |
| `job_state` | A small record of the job, kept in the file: with no arguments it reads; `state` (an object, 16,000 characters at most) replaces it; `clear: true` removes it. `describe_model` shows it as `job`. |

The surface is `web/src/networkSurface.js` (tested in `web/test/networkSurface.test.js`): the
surface through the U curves, plus the surface through the V curves, less the surface through
their crossing points, each carried across by a natural cubic spline. A grid of its points becomes
one bicubic B-spline sheet. The sheet runs between the first and the last curve each way. Two sheets
that use the same curve as their outer curve meet on it. A curve cannot be on both lists. The order
and the direction of the curves do not matter.

Seams between sheets are checked and repaired with the LABS tools `seam_check` and `seam_solve`
(group `labs`).

Check through the MCP server on the test car (4500 mm long, 4 mm for each pixel): centre and edge
lines of the bonnet and the roof traced in the side and top views, six 3D curves, five section
curves, three sheets (bonnet, roof front, roof rear).

- The two roof sheets share the section at the top of the roof: gap 0 mm, angle 0.52° as built.
  After `seam_solve` G1: gap 0.0003 mm, angle 0.0019° (targets: 0.01 mm, 0.05°).
- The bonnet and the roof front share the section at the foot of the screen: gap 0 mm, angle 38°.
  That is the corner the drawing shows there, so it stays G0.
- The traced centre and edge curves read 0 to 0.06 mm from the drawing in the side view.
- A U curve that does not cross a V curve gives an error with the distance in mm.

In the Ask box, `network_surface` and `sections` (it draws the section curves) are steps the model
can call, alone or in a recipe.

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
