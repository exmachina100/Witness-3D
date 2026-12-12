// Keys, following Plasticity's defaults: its manual for v26.1 (doc.plasticity.xyz) and, where the
// manual is silent, the default keymap of the open-source 0.6.30 (nkallen/plasticity,
// src/startup/default-keymap.ts). Only the bindings are taken, as data. See
// /mnt/project-files/witness3d/plasticity-parity.md for what is and isn't matched yet.
//
// A key string is the modifiers in the order ctrl, alt, shift, then the key, joined by '-':
// 'shift-x', 'ctrl-numpad1', 'alt-z', 'space'. Digits and the numpad are read from the physical
// key, so Shift+1 is 'shift-1' on any layout. Cmd counts as Ctrl.

const CODES = {
    Space: 'space', Slash: '/', Escape: 'escape', Enter: 'enter', NumpadEnter: 'enter', Tab: 'tab',
    Delete: 'delete', Backspace: 'backspace', Minus: '-', Equal: '=', NumpadSubtract: '-', Period: '.', NumpadDecimal: '.',
};

export function keyOf(e) {
    let key;
    if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
    else if (/^Numpad\d$/.test(e.code)) key = 'numpad' + e.code.slice(6);
    else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3).toLowerCase();
    else key = CODES[e.code] ?? e.key?.toLowerCase();
    if (['control', 'alt', 'shift', 'meta'].includes(key)) return key === 'meta' ? 'ctrl' : key;
    return [(e.ctrlKey || e.metaKey) && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', key].filter(Boolean).join('-');
}

/** Bindings that work whenever no handle is taking keys. Values are action names (see ACTIONS). */
export const VIEWPORT = {
    // Viewport (manual: Operating the 3D Viewport; 0.6.30 for focus and x-ray)
    numpad1: 'view:front', numpad3: 'view:right', numpad7: 'view:top',
    'ctrl-numpad1': 'view:back', 'ctrl-numpad3': 'view:left', 'ctrl-numpad7': 'view:bottom',
    numpad5: 'view:ortho', '/': 'view:focus', 'alt-z': 'view:xray', 'alt-shift-z': 'overlays:toggle',
    // Selection (manual: Selection Mode, Selecting Objects; 5 is "all" since 26.1)
    1: 'mode:point', 2: 'mode:edge', 3: 'mode:face', 4: 'mode:solid', 5: 'mode:all',
    'shift-1': 'mode-toggle:point', 'shift-2': 'mode-toggle:edge', 'shift-3': 'mode-toggle:face', 'shift-4': 'mode-toggle:solid',
    'ctrl-1': 'convert:point', 'ctrl-2': 'convert:edge', 'ctrl-3': 'convert:face', 'ctrl-4': 'convert:solid', 'ctrl-5': 'convert:group',
    a: 'select:all', escape: 'select:none', 'alt-a': 'select:invert', 'ctrl-shift-=': 'select:adjacent',
    // Commands (manual: Command Bar, General Functions)
    f: 'palette', 'shift-f': 'suggest', 'shift-r': 'repeat',
    // B fillets edges, or curves when only curves are selected (manual: Fillet, Fillet Curve)
    b: 'tool:fillet', g: 'tool:move', r: 'tool:rotate', s: 'tool:scale',
    // Pipe (manual: P), Cut (C), Trim (T), Imprint (Shift+I)
    p: 'tool:pipe', c: 'tool:cut', t: 'trim', 'shift-i': 'tool:imprint',
    e: 'tool:extrude', q: 'tool:boolean', l: 'tool:loft', 'shift-p': 'tool:sweep',
    // Project (manual: I; Curve Body, Body Body or Curve Curve by what is selected)
    i: 'tool:project',
    // Offset Curve, Offset Vertex, Offset Edge and Offset Face Loop by what is selected (manual: O)
    o: 'tool:offset-curve',
    // Sketching (manual: Line is Shift+A; 0.6.30 for the rectangle and circle, which 26.1 leaves unbound)
    'shift-q': 'draw:rect', 'shift-w': 'draw:circle', 'shift-a': 'draw:line',
    // Delete and Dissolve (manual: X, Backspace, Shift+Backspace)
    x: 'dissolve', 'shift-x': 'delete', 'shift-delete': 'delete', 'shift-backspace': 'delete', delete: 'delete', backspace: 'dissolve',
    'shift-d': 'duplicate', 'alt-d': 'alt-duplicate', 'shift-g': 'slide',
    // Place (manual: Ctrl+D)
    'ctrl-d': 'place',
    // Copy / Paste with Placement (manual: Ctrl+Shift+C, Ctrl+Shift+V)
    'ctrl-shift-c': 'copy-place', 'ctrl-shift-v': 'paste-place',
    // Copy and Paste in place (manual: General Functions, Ctrl+C / Ctrl+V)
    'ctrl-c': 'copy', 'ctrl-v': 'paste',
    // Dimension (manual: =)
    '=': 'dimension',
    // Measure Distance (manual: Measure, Ctrl+=)
    'ctrl-=': 'measure:distance',
    // Curves (0.6.30's default keymap: J joins curves; 26.1 keeps it)
    j: 'join',
    // Raise Degree (manual: Raise Surface Degree is Shift+S; curves by what is selected)
    'shift-s': 'raise-degree',
    // Untrim (manual: Alt+T)
    'alt-t': 'untrim',
    // Mirror (manual: Alt+X)
    'alt-x': 'tool:mirror',
    // Unjoin Curve with curves selected, Unjoin Faces with faces (manual: Alt+J)
    'alt-j': 'unjoin:key',
    // Witness 3D's own: a command asked for in words (ai.js); Plasticity has no equivalent
    'ctrl-k': 'ask',
    h: 'hide', 'shift-h': 'hide-others', 'alt-h': 'unhide-all', 'ctrl-h': 'invert-hidden',
    // Organising (manual: Outliner; Focus and Isolate). Lock Selected and Unlock All have no key there either.
    '.': 'isolate', 'alt-.': 'unisolate', 'ctrl-g': 'group', 'ctrl-r': 'isoparam', 'alt-g': 'ungroup', f2: 'rename',
    // Materials (manual: Set Material is M)
    m: 'material:set', 'shift-m': 'material:fork', 'alt-m': 'material:remove',
    // Construction planes (manual: Construction Plane)
    space: 'plane:selection', 'shift-space': 'plane:selection-keep-view', 'ctrl-space': 'plane:view', 'ctrl-shift-space': 'plane:view-at',
    // Files and history
    // P-Menu (manual: Plasticity Interface › P-Menu)
    'ctrl-z': 'undo', 'ctrl-shift-z': 'redo', 'ctrl-t': 'sources:back', 'ctrl-b': 'sidebar:left', 'ctrl-shift-b': 'sidebar:right', 'ctrl-shift-t': 'sources:forward', 'ctrl-n': 'file:new', 'ctrl-o': 'file:open', 'ctrl-s': 'file:save',
    'ctrl-shift-o': 'import:step', 'ctrl-shift-s': 'file:save-as', 'ctrl-shift-e': 'file:export', 'ctrl-q': 'app:quit', 'ctrl-,': 'app:preferences',
    // Shader modes (Witness 3D additions)
    'shift-z': 'view:zebra',
};

/** Keys inside a running command, by tool. Each names the value the cursor then sets (see App.js). */
export const COMMAND = {
    // Fillet (manual: V adds a variable point)
    fillet: { d: 'distance', c: 'chamfer', a: 'angle', v: 'variable', l: 'limit', t: 'tangent' },
    move: { x: 'x', y: 'y', z: 'z', 'shift-x': 'yz', 'shift-y': 'xz', 'shift-z': 'xy', g: 'screen', w: 'orient', v: 'pivot', 'alt-v': 'unpivot', f: 'freestyle' },
    rotate: { x: 'x', y: 'y', z: 'z', g: 'screen', r: 'screen', w: 'orient', v: 'pivot', 'alt-v': 'unpivot', f: 'freestyle' },
    scale: { s: 'uniform', x: 'x', y: 'y', z: 'z', 'shift-x': 'yz', 'shift-y': 'xz', 'shift-z': 'xy', w: 'orient', v: 'pivot', 'alt-v': 'unpivot', f: 'freestyle' },
    pushpull: { d: 'distance', q: 'join', w: 'cut', b: 'new', r: 'rect', c: 'circle' },
    // Extrude and Boolean (manual: Q union, W difference, Shift+E intersect, B new body, T keep tools)
    // (manual: A angle, Shift+T thickness, S lock both sides, Shift+Q slice)
    extrude: { l: 'live', f: 'freestyle', v: 'pivot', i: 'individual', d: 'distance', a: 'angle', 'shift-t': 'thickness', s: 'lock', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', b: 'new', t: 'keep' },
    boolean: { q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', t: 'keep', g: 'move', r: 'rotate', s: 'scale' },
    // Offset Face (manual: D distance, A angle adjacent, Tab grow mode)
    offset: { d: 'distance', a: 'angle', tab: 'grow' },
    // Revolve and Sweep (manual: A angle, Shift+T thickness, D twist, Q W Shift+E B as in Extrude)
    revolve: { 'shift-l': 'live', a: 'angle', 'shift-t': 'thickness', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', b: 'new', t: 'keep' },
    loft: { o: 'loop', l: 'limit', tab: 'continuity', d: 'tension', 'shift-l': 'live' },
    sweep: { 'shift-l': 'live', m: 'method', n: 'align', d: 'twist', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', b: 'new', t: 'keep' },
    // Drawing (manual: Tab types dimensions, S square and C centre for rectangles, Ctrl+Z drops a line's last point)
    rect: { tab: 'typed', s: 'square', c: 'centre', d: 'size-d', f: 'size-f', r: 'size-r' },
    circle: { tab: 'typed', v: 'vertical', x: 'axis-x', y: 'axis-y', d: 'size-d' },
    line: { tab: 'typed', 'ctrl-z': 'back', x: 'axis-x', y: 'axis-y', z: 'axis-z' },
    // The other curve tools (manual: Tab types dimensions; Regular Polygon's arrows and C; Spline
    // Curve's Ctrl+Z). They have no default keys in Plasticity either; F finds them.
    // C on Center Rectangle switches to Corner Rectangle (manual: Center Rectangle).
    'center-rect': { tab: 'typed', s: 'square', c: 'centre', d: 'size-d', f: 'size-f', r: 'size-r' },
    rect3: { tab: 'typed', x: 'axis-x', y: 'axis-y', z: 'axis-z', d: 'size-d', f: 'size-f', r: 'size-r' },
    // X/Y/Z hold the next point on that axis (manual: Two/Three Point Circle, Arcs, Polygon, Ellipse, Tangent Arc).
    circle2: { tab: 'typed', v: 'vertical', x: 'axis-x', y: 'axis-y', z: 'axis-z', d: 'size-d' },
    circle3: { tab: 'typed', x: 'axis-x', y: 'axis-y', z: 'axis-z', d: 'size-d' },
    arc3: { tab: 'typed', x: 'axis-x', y: 'axis-y', z: 'axis-z' },
    arc: { tab: 'typed', x: 'axis-x', y: 'axis-y', z: 'axis-z' },
    // V stands a circle or polygon up (0.6.30's gizmo:circle:mode and gizmo:polygon:mode).
    polygon: { tab: 'typed', arrowup: 'more', arrowdown: 'fewer', c: 'circumscribed', v: 'vertical', x: 'axis-x', y: 'axis-y', d: 'size-d' },
    // Tab swaps Spline Curve and Control Point Curve, keeping the points (manual: Control / Through-point).
    spline: { 'ctrl-z': 'back', tab: 'switch', x: 'axis-x', y: 'axis-y', z: 'axis-z' },
    cv: { 'ctrl-z': 'back', tab: 'switch', x: 'axis-x', y: 'axis-y', z: 'axis-z' },
    // Tangent Arc's D flips it; Spiral's A, D and R (manual), X/Y/Z while placing the axis end.
    'tangent-arc': { d: 'flip', n: 'normal', b: 'binormal', x: 'axis-x', y: 'axis-y', z: 'axis-z' },
    // Primitives (manual: Corner / Center / Three Point Box, Cylinder, Sphere). Tab types sizes; C and S
    // shape a box's base; H, F and D hand the cursor to the height, radius or diameter; V stands a
    // cylinder up; X, Y and Z hold the base to an axis; Q W Shift+E Shift+Q B pick the boolean.
    box: { tab: 'typed', c: 'centre', s: 'square', h: 'height', d: 'width', f: 'length', x: 'axis-x', y: 'axis-y', z: 'axis-z', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', b: 'new', t: 'keep' },
    'center-box': { tab: 'typed', c: 'centre', s: 'square', h: 'height', d: 'width', f: 'length', x: 'axis-x', y: 'axis-y', z: 'axis-z', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', b: 'new', t: 'keep' },
    box3: { tab: 'typed', h: 'height', d: 'width', f: 'length', x: 'axis-x', y: 'axis-y', z: 'axis-z', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', b: 'new', t: 'keep' },
    cylinder: { tab: 'typed', v: 'vertical', f: 'radius', d: 'height', x: 'axis-x', y: 'axis-y', z: 'axis-z', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', b: 'new', t: 'keep' },
    sphere: { tab: 'typed', d: 'radius', x: 'axis-x', y: 'axis-y', z: 'axis-z', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', b: 'new', t: 'keep' },
    // Round 7: D types the distance or radius.
    // Offset Curve (manual: D distance, V gap fill, S lock distances, F freestyle; C kept for the gap fill)
    'offset-curve': { d: 'distance', c: 'corner', v: 'corner', s: 'lock', f: 'freestyle', o: 'slot', i: 'combine' },
    'offset-vertex': { d: 'distance' },
    // Slide Curve CV (manual: U positive U, Shift+U negative U, N normal)
    slide: { d: 'distance', u: 'u', 'shift-u': '-u', v: 'v', 'shift-v': '-v', n: 'n' },
    // Offset Edge / Offset Face Loop (manual: D distance, V gap fill)
    'offset-edge': { d: 'distance', v: 'corner', s: 'both', i: 'individual' },
    isoparam: { tab: 'direction', u: 'u', v: 'v', s: 'subdivide', arrowup: 'more', arrowdown: 'fewer' },
    'fillet-vertex': { d: 'distance', c: 'chamfer' },
    'align-vertex': { x: 'x', y: 'y', z: 'z', v: 'value' },
    // Vertex Align (manual): Tab continuity, D tension, C constraints, P partial alignment.
    'align-curve': { tab: 'continuity', d: 'tension', c: 'constrain', p: 'partial' },
    // Constrained Surface (manual: Ctrl+Z takes the last point off).
    'constrained-surface': { 'ctrl-z': 'back', tab: 'optimize' },
    // Edit Cage (a PolySplines body's SubD cage): G moves the picked points, A picks all, Ctrl+D a new surface.
    'edit-cage': { g: 'grab', a: 'all', 'ctrl-d': 'extract' },
    square: { d: 'degree', tab: 'continuity', t: 'tension', q: 'quad', c: 'constrain', l: 'live' },
    extend: { s: 'shape', d: 'length' },
    rebuild: { c: 'count', d: 'degree', m: 'method', k: 'corners', s: 'spans', w: 'weight', t: 'tolerance' },
    // Rebuild Face: M method, T tolerance, D degree, S spans, E extend, H shrink.
    untrim: { tab: 'keep-edges' },
    // Section Analysis (manual): D distance, F flip.
    section: { d: 'distance', f: 'flip' },
    'match-face': { tab: 'grow', l: 'live' },
    'deform-curve': { m: 'mirror', u: 'u', n: 'normal', k: 'keep', r: 'reblend' },
    // Reference image: moved, turned and scaled like an object (Plasticity selects images as objects).
    image: { g: 'move', r: 'rotate', s: 'scale', 'shift-d': 'duplicate', delete: 'delete', backspace: 'delete' },
    // Cut Curve (manual: Tab extends the cutters, S cuts along the view)
    'cut-curve': { tab: 'extend', s: 'screen' },
    // Bridge Edge (manual: Tab continuity, D tension)
    'bridge-edge': { d: 'tension', tab: 'continuity', x: 'axis-x', y: 'axis-y', z: 'axis-z', q: 'trim' },
    // Edge Align (2026.2): B toggles boundary alignment, P partial alignment
    'align-surface': { d: 'tension', tab: 'continuity', b: 'boundary', p: 'partial', c: 'constrain', l: 'live' },
    // Drag Edge (live edge blend, ours): Tab continuity at the seam, B blend, F falloff rows, L link.
    'edge-drag': { tab: 'continuity', b: 'blend', f: 'falloff', l: 'link' },
    // LABS Seam Solver (not Plasticity's): Tab cycles G0 to G3.
    'seam-solver': { tab: 'continuity' },
    'quality-gate': { x: 'x', y: 'y', z: 'z' },
    'g3-blend': { tab: 'continuity' },
    'project-align': { d: 'tension', tab: 'continuity', n: 'normal', x: 'axis-x', y: 'axis-y', z: 'axis-z', s: 'screen', c: 'constrain' },
    // Instance (manual: Create Solid and Sheet Instance; moved, turned and scaled like a body)
    instance: { g: 'move', r: 'rotate', s: 'scale', 'shift-d': 'duplicate', delete: 'delete', backspace: 'delete' },
    'rebuild-face': { m: 'method', t: 'tolerance', d: 'degree', s: 'spans', e: 'extend', h: 'shrink' },
    'fillet-curve': { d: 'radius', c: 'chamfer' },
    // Bridge Curve / Bridge Vertex (manual: Tab continuity, D tension)
    bridge: { t: 'tension', d: 'tension', tab: 'continuity', q: 'trim', x: 'axis-x', y: 'axis-y', z: 'axis-z', c: 'constrain' },
    hole: { t: 'through' },
    // Cut: P cuts with the construction plane as well; S sweeps the curves along the view, E extends them.
    cut: { p: 'plane', c: 'curve', s: 'screen', e: 'extend', l: 'live' },
    // Project (manual): S projects along the view (screen space); X, Y and Z pick a vector axis, again flips it.
    project: { s: 'screen', x: 'axis-x', y: 'axis-y', z: 'axis-z', l: 'live' },
    // Imprint Curve Body (manual): the same direction keys, and C cycles Completion.
    imprint: { s: 'screen', x: 'axis-x', y: 'axis-y', z: 'axis-z', c: 'complete', t: 'tool' },
    // Bridge Surface: T types the tension.
    'bridge-surface': { t: 'tension', a: 'add-pair', l: 'live' },
    // Patch: T leaves the edges tangent to their faces. A toggles quality analysis.
    patch: { t: 'tangent', i: 'individual', q: 'quad', a: 'analysis', l: 'live' },
    thicken: { d: 'front', b: 'back', s: 'lock', l: 'live' },
    'measure-continuity': { tab: 'continuity' },
    // Pipe: R radius, T wall thickness, V sides.
    pipe: { l: 'live', d: 'diameter', r: 'radius', 'shift-t': 'thickness', v: 'sides', a: 'angle', s: 'scale', 'shift-1': 'distance1', 'shift-2': 'distance2', c: 'profile', b: 'new', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', t: 'keep' },
    'extend-sheet': { d: 'distance', tab: 'shape', l: 'live' },
    // Export drawing: H leaves hidden lines out (or back in), C the curves.
    'export-drawing': { h: 'hidden', c: 'curves' },
    // Draft Face: A types the angle.
    draft: { a: 'angle', d: 'offset', tab: 'grow' },
    // Tangent Circle (manual): F freezes the circle, Tab types its radius.
    'tangent-circle': { f: 'freeze', tab: 'typed' },
    // Round 6: Shell's D types the thickness; Mirror and Radial Array take X/Y/Z for the axis and J to join.
    shell: { d: 'thickness' },
    mirror: { x: 'x', y: 'y', z: 'z', 'shift-x': '-x', 'shift-y': '-y', 'shift-z': '-z', q: 'join', j: 'join', i: 'instance', f: 'freestyle' },
    'rect-array': { x: 'x', y: 'y', z: 'z', tab: 'mode', j: 'join', i: 'instance', arrowup: 'more', arrowdown: 'fewer' },
    'radial-array': { x: 'x', y: 'y', z: 'z', tab: 'mode', j: 'join', i: 'instance', arrowup: 'more', arrowdown: 'fewer' },
    'curve-array': { a: 'align', m: 'method', j: 'join', i: 'instance' },
    // Place (manual: S scale, A angle, D offset, F flip, X/Y/Z axis, Q W Shift+E Shift+Q B boolean)
    // Dimension (manual: Tab types the next size)
    dimension: { tab: 'typed' },
    place: { s: 'scale', a: 'angle', d: 'offset', f: 'flip', i: 'instance', x: 'axis-x', y: 'axis-y', z: 'axis-z', q: 'union', w: 'difference', 'shift-e': 'intersect', 'shift-q': 'slice', b: 'new' },
    spiral: { x: 'axis-x', y: 'axis-y', z: 'axis-z', a: 'angle', d: 'length', r: 'radius' },
    ellipse: { tab: 'typed', x: 'axis-x', y: 'axis-y', d: 'size-d', f: 'size-f' },
    ellipse3: { tab: 'typed', d: 'size-d', f: 'size-f' },
};
// Knife (manual: K while drawing): the finished curve imprints the face it was drawn on and is used up.
for (const id of ['rect', 'circle', 'line', 'center-rect', 'rect3', 'circle2', 'circle3', 'arc3', 'arc', 'polygon', 'spline', 'cv', 'tangent-arc', 'ellipse', 'ellipse3']) COMMAND[id].k ??= 'knife';

/** Everything the palette (F) lists, with its key for display. Tools come from tools.js. */
import { SHADERS } from './shading.js';

export const ACTIONS = {
    'view:front': 'View front', 'view:right': 'View right', 'view:top': 'View top',
    'view:back': 'View back', 'view:left': 'View left', 'view:bottom': 'View bottom',
    'view:home': 'Viewport: Home view', 'view:ortho': 'Toggle orthographic', 'view:focus': 'Focus on selection', 'view:xray': 'Toggle x-ray',
    'mode:point': 'Selection mode: points', 'mode:edge': 'Selection mode: edges', 'mode:face': 'Selection mode: faces',
    'mode:solid': 'Selection mode: solids', 'mode:all': 'Selection mode: all',
    'convert:point': 'Convert selection to points', 'convert:group': 'Convert selection to groups', 'convert:edge': 'Convert selection to edges', 'convert:face': 'Convert selection to faces', 'convert:solid': 'Convert selection to solids',
    'select:all': 'Select all', 'select:none': 'Deselect all', 'select:invert': 'Invert selection', 'select:solids': 'Select all solids', 'select:sheets': 'Select all sheets', 'select:curves': 'Select all curves', 'select:open-curves': 'Select open curves', 'select:closed-curves': 'Select closed curves', 'select:measurements': 'Select all measurements', 'select:adjacent': 'Select adjacent', 'sources:back': 'Select sources of last operation', 'sidebar:left': 'Toggle left sidebar', 'grid:inc': 'Grid: increase grid size', 'grid:dec': 'Grid: decrease grid size', 'grid:snap': 'Grid: toggle grid snapping', 'snap:object': 'Toggle object snapping', 'constraints:clear': 'Remove constraints', 'overlays:toggle': 'Toggle overlays', 'sidebar:right': 'Toggle right sidebar', 'layout:toggle': 'Toggle Focus layout', 'sources:forward': 'Select sources of next operation',
    'repeat': 'Repeat last command', 'ask': 'Ask for a command in words', 'delete': 'Delete', 'dissolve': 'Dissolve (edges merge their faces; else Delete)', 'duplicate': 'Duplicate', 'alt-duplicate': 'Alternative duplicate (curves onto the plane, faces as a body)', 'create-outline': 'Create outline', 'toggle-points': 'Toggle points',
    'hide': 'Hide selected', 'hide-others': 'Hide unselected', 'unhide-all': 'Unhide all', 'invert-hidden': 'Invert hidden',
    'isolate': 'Isolate selected', 'unisolate': 'Unisolate', 'group': 'Group selected', 'group-root': 'Group selected at root', 'ungroup': 'Ungroup', 'rename': 'Rename selected',
    'lock': 'Lock selected', 'unlock-all': 'Unlock all', 'delete-empty-groups': 'Delete empty groups', 'asset:insert': 'Insert asset', 'asset:export-pack': 'Export asset pack', 'asset:load-pack': 'Load asset pack', 'spacemouse:connect': 'Connect SpaceMouse',
    'material:set': 'Set material', 'material:fork': 'Fork material', 'material:remove': 'Remove material', 'view:render': 'Toggle render mode',
    'view:edges': 'Viewport: toggle edges', 'view:faces': 'Viewport: toggle faces', 'view:curves': 'Viewport: toggle curves', 'view:images': 'Viewport: toggle images', 'view:meshes': 'Viewport: toggle meshes', 'view:constraints': 'Viewport: toggle constraints', 'select:constraints': 'Select all constraints',
    'view:zebra': 'Shader: vertical zebra', 'view:draft': 'Shader: draft angle',
    'view:reflection-zebra': 'Shader: reflection zebra', 'view:reflection-check': 'Shader: reflection check', 'view:reflection-isophote': 'Shader: reflection isophote',
    'plane:selection': 'Construction plane from selection', 'plane:selection-keep-view': 'Construction plane from selection, keep view',
    'plane:view': 'Construction plane from view', 'plane:view-at': 'Construction plane from view, at a point', 'plane:save': 'Save construction plane', 'plane:world': 'Construction plane: world XY',
    'draw:rect': 'Corner rectangle', 'draw:circle': 'Center circle', 'draw:line': 'Line',
    'draw:center-rect': 'Center rectangle', 'draw:rect3': 'Three point rectangle', 'draw:circle2': 'Two point circle',
    'draw:circle3': 'Three point circle', 'draw:arc3': 'Three point arc', 'draw:arc': 'Center point arc',
    'draw:polygon': 'Regular polygon', 'draw:spline': 'Spline curve', 'draw:ellipse': 'Center ellipse',
    'draw:ellipse3': 'Three point ellipse', 'draw:tangent-arc': 'Tangent arc', 'draw:spiral': 'Spiral', 'draw:cv': 'Control point curve', 'draw:tangent-circle': 'Tangent circle', 'split': 'Split segment (split curve at point)', 'cut-curve': 'Cut curve', 'bridge-edge': 'Bridge edge', 'align-surface': 'Edge align (align surface)', 'project-align': 'Project align', 'align-curve': 'Align curve', 'constrained-surface': 'Constrained surface', 'polysplines': 'PolySplines (mesh to spline surface)', 'edit-cage': 'Edit PolySplines cage', 'square': 'Square (four-sided surface)', 'xnurbs': 'xNURBS (fill a boundary, quad sided)', 'measure:distance': 'Measure distance', 'measure:radius': 'Measure radius', 'measure:continuity': 'Measure continuity', 'view:curvature': 'Toggle curvature', 'view:surface-curvature': 'Toggle surface curvature', 'view:zebra': 'Shader: vertical zebra', 'view:draft': 'Shader: draft angle', 'join': 'Join curves or sheets', 'unjoin:curves': 'Unjoin curves', 'unjoin:faces': 'Unjoin faces', 'unjoin:pieces': 'Unjoin shells', 'trim': 'Trim curves', 'explode': 'Explode curve', 'reverse': 'Reverse curve', 'rebuild': 'Rebuild curve or face', 'insert-knot': 'Insert knot', 'raise-degree': 'Raise curve or surface degree', 'remove-nominal': 'Remove nominal surface', 'subdivide': 'Subdivide curve or surface', 'complete-edge': 'Complete edge', 'deform-curve': 'Deform', 'create-instance': 'Create instance', 'align': 'Align and distribute bodies', 'align:x-min': 'Align left (X low side)', 'align:x-center': 'Align middle on X', 'align:x-max': 'Align right (X high side)', 'distribute:x': 'Distribute on X (equal gaps)', 'align:y-min': 'Align front (Y low side)', 'align:y-center': 'Align middle on Y', 'align:y-max': 'Align back (Y high side)', 'distribute:y': 'Distribute on Y (equal gaps)', 'align:z-min': 'Align bottom (Z low side)', 'align:z-center': 'Align middle on Z', 'align:z-max': 'Align top (Z high side)', 'distribute:z': 'Distribute on Z (equal gaps)', 'realize-instance': 'Realize instances', 'convert-vertex': 'Convert vertex', 'unify': 'Delete redundant topology', 'slot': 'Slot', 'boundary-edges': 'Find boundary edges', 'remove-fillets': 'Remove fillets from shell', 'isoparam': 'Isoparam', 'match-face': 'Match face', 'untrim': 'Untrim', 'unwrap': 'Unwrap face', 'section': 'Section analysis', 'place': 'Place', 'copy': 'Copy', 'paste': 'Paste in place', 'copy-place': 'Copy with placement', 'paste-place': 'Paste with placement', 'dimension': 'Dimension', 'text': 'Text', 'slide': 'Slide curve or surface CV', 'reverse-sheet': 'Reverse sheet', 'align-vertex': 'Vertex align', 'extend': 'Extend curve',
    'undo': 'Undo', 'redo': 'Redo', 'file:new': 'New', 'file:new-window': 'New window', 'file:open': 'Open…', 'file:save': 'Save',
    'file:save-as': 'Save as…', 'file:save-version': 'Quick save version', 'file:save-startup': 'Save as startup scene', 'file:reset-startup': 'Reset startup scene', 'file:export': 'Export…', 'file:recent': 'Recent files', 'app:quit': 'Quit', 'app:preferences': 'Preferences', 'app:menu': 'File menu (P-Menu)',
    'radial:selection-mode': 'Radial menu: selection mode', 'radial:viewport-settings': 'Radial menu: viewport settings', 'radial:display-mode': 'Radial menu: display mode', 'shader:options': 'Shader options',
    'export:step': 'Export STEP', 'export:iges': 'Export IGES', 'export:mesh': 'Export mesh (OBJ, STL)', 'export:drawing': 'Export drawing (SVG, DXF)', 'export:turntable': 'Export turntable video', 'blueprint': 'Blueprint (views of a sheet, to scale)', 'blueprint:job': 'Blueprint: build with AI (job in stages)', 'import:step': 'Import (STEP, IGES, DXF)',
};
// One action per shader mode (the display-mode radial menu, the palette, keys of your own).
for (const s of SHADERS) ACTIONS[`shader:${s.id}`] = `Shader: ${s.name}`;

// The keys in use: the defaults until the app hands over the user's own (useKeys).
let current = VIEWPORT;
/** The keymap tooltips and labels read from now on (defaults merged with the user's own keys). */
export function useKeys(map) { current = map; }

/** The key bound to an action, for display ('SHIFT X'), or ''. */
export function keyFor(action) {
    const k = Object.keys(current).find(k => current[k] === action);
    return k ? k.toUpperCase().replaceAll('-', ' ') : '';
}
