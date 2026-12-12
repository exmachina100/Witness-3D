// Witness 3D's own tool icons, shared by the browser and desktop builds. Each is a 24 × 24 line
// drawing in the current text colour, thin square-ended strokes as in the mockups, with the orange
// accent marking what the tool acts on or makes. They show the same idea Plasticity's toolbar
// shows for each tool (a face pushed up for Extrude, a rounded corner for Fillet), drawn fresh.

const A = 'class="ac"'; // the accent stroke

const ICONS = {
    // LABS Seam Check: two surfaces meeting along a seam, the seam's samples marked.
    'seam-check': `<path d="M3 15c3-5 6-6 9-6"/><path d="M12 9c3 0 6 1 9 6"/><path ${A} d="M12 4v16" stroke-dasharray="2 2"/><path ${A} d="M12 9h0"/>`,
    // LABS Seam Solver: a sheet's edge pulled onto the curved face it meets, the rows that move marked.
    'seam-solver': `<path d="M3 17c4-1 6-4 9-8"/><path d="M12 9c3-3 6-4 9-4"/><path ${A} d="M9 13l-2-2M7 15l-2-2"/><path ${A} d="M12 9h0"/>`,
    // LABS G3 Blend: two separate surfaces, an S-shaped blend sheet flowing from one into the other.
    'g3-blend': `<path d="M2 18h5"/><path d="M17 6h5"/><path ${A} d="M7 18c4 0 6-12 10-12"/><path d="M7 15v6M17 3v6" stroke-dasharray="1.5 1.5"/>`,
    // LABS Class-A Fit: a rippled patch outline and the one smooth patch fitted over it, its corner points marked.
    // Surface Check: a patch with a highlight band across it and a tick.
    'surface-check': `<path d="M4 8c4-3 12-3 16 0v9c-4-3-12-3-16 0z"/><path ${A} d="M7 14c3-4 7-4 10-2"/><path ${A} d="M14.5 18.5l1.5 1.5 3-3.5"/>`,
    // Heal Slivers: two faces with a thin strip between them closing up.
    'heal-slivers': `<path d="M4 6h6v12H4z"/><path d="M14 6h6v12h-6z"/><path ${A} d="M12 4v16"/><path ${A} d="M10.5 10l1.5 2-1.5 2M13.5 10l-1.5 2 1.5 2"/>`,
    // LABS Quality Gate: a part outline passing a gate with a tick.
    'quality-gate': `<path d="M4 20V8l8-4 8 4v12"/><path d="M4 20h16"/><path ${A} d="M8 13l3 3 5-6"/>`,
    // LABS Rib: a thin wall standing on a plate. LABS Boss: a tube with its hole standing on a plate.
    rib: `<path d="M3 18h18v3H3z"/><path ${A} d="M11 18l.5-12h1l.5 12"/>`,
    boss: `<path d="M3 18h18v3H3z"/><path ${A} d="M8 18l1-11h6l1 11"/><path ${A} d="M11 18V9h2v9" stroke-dasharray="2 1.5"/>`,
    'class-a-fit': `<path d="M4 16c2-1 3 1 5 0s3-2 5-1 3 1 6 0" stroke-dasharray="2 1.5"/><path ${A} d="M4 13c5-6 11-6 16 0"/><path ${A} d="M4 13h0M20 13h0M9 9h0M15 9h0" stroke-width="3"/>`,
    // LABS Patch Layout: a panel split into four-sided patches along a curved feature line.
    'patch-layout': `<path d="M4 5h16v14H4z"/><path ${A} d="M11 5c2 4 2 10 0 14"/><path d="M4 12h16" stroke-dasharray="2 1.5"/>`,
    // LABS Surfacing Agent: a speech bubble with a surface curve inside it, the measured point marked.
    'labs-agent': `<path d="M4 5h16v11H10l-4 3v-3H4z"/><path ${A} d="M7 13c3-5 7-5 10 0"/><path ${A} d="M12 9.3h0" stroke-width="3"/>`,
    // Apply a node (bake): a tick landing on a settled surface line.
    apply: `<path d="M4 19h16"/><path ${A} d="M6 11l4 4 8-9"/>`,
    // Nodes: a body's stack of live operations, the newest marked.
    nodes: `<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h0M4.5 12h0" stroke-width="3"/><path ${A} d="M4.5 18h0" stroke-width="3"/>`,
    close: `<path d="M6 6l12 12M18 6L6 18"/>`,
    // Copy text to the clipboard: a sheet behind, the copy in front.
    copy: `<rect x="8" y="8" width="12" height="13"/><path d="M5 16V4h11"/><path ${A} d="M11 12h6M11 16h4"/>`,
    // Check again: a turning arrow.
    refresh: `<path d="M19 12a7 7 0 1 1-2-5"/><path ${A} d="M19 4v4h-4"/>`,
    // The MCP link to AI clients: a plug's prongs reaching a socket.
    plug: `<path d="M8 3v5M14 3v5"/><path d="M5 8h12v3a6 6 0 0 1-12 0z"/><path ${A} d="M11 17v4"/>`,
    fold: `<path d="M6 14l6-6 6 6"/>`,
    // Two values locked together (Plasticity's link button beside a pair of fields).
    link: `<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path ${A} d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>`,
    // The command dialog's help: a circled i (Plasticity's header shows one).
    info: `<circle cx="12" cy="12" r="8"/><path d="M12 11v5"/><path ${A} d="M12 8v.5"/>`,
    unfold: `<path d="M6 10l6 6 6-6"/>`,
    'tangent-ratio': `<path d="M5 4v16"/><path ${A} d="M5 7h8M5 12h13M5 17h6"/><path d="M11 5l2 2-2 2M16 10l2 2-2 2M9 15l2 2-2 2"/>`,
    search: `<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/>`,
    rect: `<rect x="4" y="6" width="16" height="12"/><path ${A} d="M4 6h0M20 18h0"/>`,
    'center-rect': `<rect x="4" y="6" width="16" height="12"/><path ${A} d="M12 12h0M12 12l8 6"/>`,
    rect3: `<path d="M4 15l10-9 6 7-10 9z"/><path ${A} d="M4 15l10-9"/>`,
    circle: `<circle cx="12" cy="12" r="8"/><path ${A} d="M12 12h0M12 12h8"/>`,
    circle2: `<circle cx="12" cy="12" r="8"/><path ${A} d="M4 12h16"/>`,
    'tangent-circle': `<path d="M2 20h20M4 4l16 0"/><circle ${A} cx="12" cy="12" r="8"/>`,
    circle3: `<circle cx="12" cy="12" r="8"/><path ${A} d="M4.5 9h0M15 4.6h0M17 18.2h0"/>`,
    line: `<path d="M4 18L20 6"/><path ${A} d="M4 18h0M20 6h0"/>`,
    arc3: `<path d="M4 17a9 9 0 0 1 16 0"/><path ${A} d="M4 17h0M12 9h0M20 17h0"/>`,
    arc: `<path d="M20 12a8 8 0 0 1-8 8"/><path ${A} d="M12 12h0M12 12h8M12 12v8"/>`,
    'tangent-arc': `<path d="M3 16h8"/><path ${A} d="M11 16a5 5 0 0 0 5-5V6"/>`,
    polygon: `<path d="M12 4l7 4v8l-7 4-7-4V8z"/><path ${A} d="M12 12h0M12 12V4"/>`,
    cv: `<path d="M3 18L8 5l8 14 5-12" stroke-dasharray="2 2"/><path ${A} d="M3 18c3-8 6-9 9-6s6 3 9-5"/>`,
    spline: `<path d="M3 16c3-9 6-9 9-4s6 5 9-4"/><path ${A} d="M3 16h0M12 12h0M21 8h0"/>`,
    ellipse: `<ellipse cx="12" cy="12" rx="9" ry="5"/><path ${A} d="M12 12h0M12 12h9"/>`,
    ellipse3: `<ellipse cx="12" cy="12" rx="9" ry="5"/><path ${A} d="M3 12h18"/>`,
    spiral: `<path d="M6 19c0 1.5 12 1.5 12 0s-12-2-12-4 12-2.5 12-4-12-2-12-4 12-2.5 12-4"/><path ${A} d="M12 21V3"/>`,
    join: `<path d="M3 16l7-7"/><path d="M10 9c4-3 8-1 10 4"/><path ${A} d="M10 9h0"/>`,
    extrude: `<path d="M4 17l6 3 10-4-6-3z"/><path ${A} d="M12 15V4M8.5 7.5L12 4l3.5 3.5"/>`,
    boolean: `<rect x="3" y="3" width="11" height="11"/><rect ${A} x="10" y="10" width="11" height="11"/>`,
    fillet: `<path d="M4 20V10a6 6 0 0 1 6-6h10"/><path ${A} d="M4 10a6 6 0 0 1 6-6"/>`,
    move: `<path d="M12 3v18M3 12h18"/><path ${A} d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>`,
    rotate: `<path d="M19 12a7 7 0 1 1-2.1-5"/><path ${A} d="M17 2.5V7h-4.5"/>`,
    scale: `<rect x="3" y="11" width="10" height="10"/><path d="M3 3h18v18" stroke-dasharray="2 2"/><path ${A} d="M10 14l9-9M14 5h5v5"/>`,
    duplicate: `<rect x="3" y="8" width="13" height="13"/><rect ${A} x="8" y="3" width="13" height="13"/>`,
    delete: `<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/><path ${A} d="M10 11v6M14 11v6"/>`,
    offset: `<path d="M3 15l7-3 11 3-7 4z"/><path d="M3 15v4l11 4 7-4v-4" stroke-dasharray="2 2"/><path ${A} d="M12 13V3M9 6l3-3 3 3"/>`,
    revolve: `<path d="M12 2v20" stroke-dasharray="2 2"/><path d="M12 6h5v8h-5"/><path ${A} d="M7 9a6 3 0 1 0 2-1.5M9 5v2.5H6.5"/>`,
    // Loft's Trim overlap: the sheet cut where curves run past the guides (Guides), or past the end curves (Profiles).
    'trim-guides': `<path d="M5 4v16M19 4v16"/><path ${A} d="M5 8h14M5 16h14"/><path d="M1 8h2M21 8h2M1 16h2M21 16h2" stroke-dasharray="1 1"/>`,
    'trim-profiles': `<path d="M4 5h16M4 19h16"/><path ${A} d="M8 5v14M16 5v14"/><path d="M8 1v2M16 1v2M8 21v2M16 21v2" stroke-dasharray="1 1"/>`,
    'loft-loop': `<path d="M5 6h14M5 12h14M5 18h14"/><path ${A} d="M19 6c3 0 3 12 0 12M5 6c-3 0-3 12 0 12"/>`,
    loft: `<ellipse cx="12" cy="5" rx="5" ry="2"/><rect x="4" y="16" width="16" height="5"/><path ${A} d="M7 5l-3 11M17 5l3 11"/>`,
    sweep: `<circle cx="5" cy="17" r="3"/><path ${A} d="M5 14c3-9 9-11 15-8"/>`,
    // Round 6 solids and patterns: the accent is the base point, the opening, or the copies made.
    box: `<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9"/><path ${A} d="M4 17h0"/>`,
    'center-box': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9"/><path ${A} d="M12 8h0M10 7l4 2"/>`,
    box3: `<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9"/><path ${A} d="M4 17h0M12 21h0M20 17h0"/>`,
    cylinder: `<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6"/><path ${A} d="M12 18h0M12 18h7"/>`,
    sphere: `<circle cx="12" cy="12" r="8"/><ellipse cx="12" cy="12" rx="8" ry="3"/><path ${A} d="M12 12h0"/>`,
    shell: `<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M7 9.5v6l5 2.5 5-2.5v-6"/><path ${A} d="M4 8l8 4 8-4-8-4z"/>`,
    symmetric: `<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M3 18c2-6 4-9 6-10"/><path d="M21 18c-2-6-4-9-6-10"/><path ${A} d="M7 5l3 3-3 1M17 5l-3 3 3 1"/>`,
    mirror: `<path d="M12 2v20" stroke-dasharray="2 2"/><path d="M9 6L3 9v8l6 2z"/><path ${A} d="M15 6l6 3v8l-6 2z"/>`,
    'rect-array': `<rect x="3" y="3" width="7" height="7"/><rect ${A} x="14" y="3" width="7" height="7"/><rect ${A} x="3" y="14" width="7" height="7"/><rect ${A} x="14" y="14" width="7" height="7"/>`,
    // Curve Array: copies strung along a curve.
    'curve-array': `<path d="M3 18c4-10 14-10 18 0"/><rect ${A} x="2" y="15" width="4" height="4"/><rect ${A} x="10" y="7" width="4" height="4"/><rect ${A} x="18" y="15" width="4" height="4"/>`,
    'radial-array': `<circle cx="12" cy="12" r="1" /><rect x="10" y="2" width="4" height="5"/><path ${A} d="M17 10h5v4h-5zM10 17h4v5h-4zM2 10h5v4H2z"/>`,
    // Navigation (the viewport's top-right column).
    'nav-zoom': `<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5L20 20"/><path ${A} d="M10 7v6M7 10h6"/>`,
    'nav-pan': `<path d="M12 3v18M3 12h18"/><path ${A} d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>`,
    'nav-persp': `<path d="M8 6h8l4 12H4z"/><path ${A} d="M12 6v12"/>`,
    // The side panels' show/hide switches in the top bar (Plasticity's sidebar buttons).
    'panel-left': `<path d="M4 5h16v14H4z"/><path ${A} d="M9 5v14"/><path d="M6 9h1M6 12h1"/>`,
    'panel-right': `<path d="M4 5h16v14H4z"/><path ${A} d="M15 5v14"/><path d="M17 9h1M17 12h1"/>`,
    // The Focus layout: a full-bleed view with one floating bar on top and one dock below.
    'layout-focus': `<path d="M3 4h18v16H3z"/><path ${A} d="M8 7h8"/><path d="M6 17h12"/><path d="M10 12.5h4" stroke-dasharray="1 1.5"/>`,
    'nav-ortho': `<path d="M5 6h14v12H5z"/><path ${A} d="M12 6v12"/>`,
    'nav-focus': `<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><path ${A} d="M9 9h6v6H9z"/>`,
    // The view cube's right-click pad (Plasticity 2026.2): a cube outline and the turn in accent.
    'nav-turn-up': `<path d="M7 11h10v9H7z"/><path ${A} d="M12 9V3M9 6l3-3 3 3"/>`,
    'nav-turn-down': `<path d="M7 4h10v9H7z"/><path ${A} d="M12 15v6M9 18l3 3 3-3"/>`,
    'nav-turn-left': `<path d="M11 7h9v10h-9z"/><path ${A} d="M9 12H3M6 9l-3 3 3 3"/>`,
    'nav-turn-right': `<path d="M4 7h9v10H4z"/><path ${A} d="M15 12h6M18 9l3 3-3 3"/>`,
    'nav-roll-cw': `<path d="M9 9h6v6H9z"/><path ${A} d="M5 9a8 8 0 0 1 14 0M19 4v5h-5"/>`,
    'nav-roll-ccw': `<path d="M9 9h6v6H9z"/><path ${A} d="M19 9A8 8 0 0 0 5 9M5 4v5h5"/>`,
    'nav-flip': `<path d="M9 9h6v6H9z"/><path ${A} d="M4 12a8 8 0 0 0 16 0M20 17v-5h-5"/>`,
    // Failure banner: a no-entry sign.
    alert: `<path d="M12 4.5l8.5 14.5h-17z"/><path ${A} d="M12 10v4.5M12 16.6v.4"/>`,
    fail: `<circle cx="12" cy="12" r="8"/><path ${A} d="M6.5 17.5l11-11"/>`,
    // The Focus nav bar: previous view (a frame with a back arrow), its "more" dropdown, turntable
    // (a plinth with a ring round it) and squish (a box pressed between two arrows).
    'nav-prev': `<path d="M18 8.5A7 7 0 1 0 19 12"/><path ${A} d="M19 4v4.5h-4.5"/>`,
    'nav-more': `<path ${A} d="M7 14.5l5-5 5 5"/>`,
    'nav-turntable': `<path d="M9 9h6v7H9z"/><path d="M4 18h16"/><path ${A} d="M3.5 13a8.5 3 0 0 0 17 0M18 10.5l2.5 2.5-3 1"/>`,
    'nav-squish': `<path d="M7 10h10v4H7z"/><path ${A} d="M12 2v5M9.5 4.5L12 7l2.5-2.5M12 22v-5M9.5 19.5L12 17l2.5 2.5"/>`,
    // Non-proportional view: a gentle curve (ink) and the same curve stretched up (accent).
    'nav-np': `<path d="M3 18c4 0 6-2 9-2s5 2 9 2"/><path ${A} d="M3 18c4 0 6-9 9-9s5 9 9 9"/><path d="M12 2v4M10.5 3.5L12 2l1.5 1.5"/>`,
    'nav-home': `<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path ${A} d="M10 20v-6h4v6"/>`,
    // Round 7 curve editing: the accent is the curve made, or the piece cut away.
    'offset-curve': `<path d="M4 18V9a5 5 0 0 1 5-5h11"/><path ${A} d="M8 20v-9a3 3 0 0 1 3-3h9"/>`,
    'fillet-curve': `<path d="M4 20V4h16" stroke-dasharray="2 2"/><path ${A} d="M4 20v-9a7 7 0 0 1 7-7h9"/>`,
    'cut-curve': `<path d="M3 15c4-6 8-6 12 0s4 3 6 1"/><path ${A} d="M12 3v18"/><path ${A} d="M12 10.5h0" stroke-width="3.5" stroke-linecap="round"/>`,
    'view-screen': `<rect x="3" y="5" width="18" height="12"/><path d="M9 21h6"/><path ${A} d="M12 8v6M9.5 11.5L12 14l2.5-2.5"/>`,
    trim: `<path d="M3 12h7M16 12h5M12 3v18"/><path ${A} d="M10 12h6" stroke-dasharray="2 2"/><path ${A} d="M8 8l8 8M16 8l-8 8"/>`,
    explode: `<path d="M5 5h5M14 5h5M19 10v4M5 10v4M5 19h5M14 19h5"/><path ${A} d="M12 12h0M10 10L8 8M14 10l2-2M10 14l-2 2M14 14l2 2"/>`,
    reverse: `<path d="M4 9h14"/><path ${A} d="M15 6l3 3-3 3"/><path d="M20 15H6"/><path ${A} d="M9 12l-3 3 3 3"/>`,
    split: `<path d="M3 17L10 10"/><path d="M14 7l7-4"/><path ${A} d="M12 8.5h0M10 6l4 5"/>`,
    measure: `<path d="M3 17L17 3l4 4L7 21z"/><path ${A} d="M7 13l2 2M10 10l2 2M13 7l2 2"/>`,
    extend: `<path d="M3 17L12 8"/><path ${A} d="M12 8l6-6" stroke-dasharray="2 2"/><path ${A} d="M15 2h3v3"/>`,
    bridge: `<path d="M2 18h6M16 6h6"/><path ${A} d="M8 18c5 0 3-12 8-12"/>`,
    // Two body corners with the curve between points on their edges.
    'align-curve': `<path d="M2 18c4 0 7-2 9-6"/><path ${A} d="M13 9c2-3 5-4 9-4"/><path d="M11 12h0" stroke-width="3.5" stroke-linecap="round"/><path ${A} d="M18 13l-4-2 1 4"/>`,
    // Project Align: a sheet's edge dropped onto the surface below.
    'project-align': `<path d="M2 21l4-6h16l-4 6z"/><path d="M5 4h12l-3 5H2z"/><path ${A} d="M8 9v6M14 9v6M6 13l2 2 2-2M12 13l2 2 2-2"/>`,
    'align-surface': `<path d="M2 20l4-8h7l-4 8z"/><path d="M15 6c2 0 3 3 7 3"/><path d="M13 12c1-3 1-6 2-6"/><path ${A} d="M18 15l-3-3m0 0v3m0-3h3"/>`,
    // A sheet bellied through three clicked points.
    polysplines: `<path d="M3 18l4-11 7 2 7-4"/><path d="M3 18l8 2 10-5V5"/><path ${A} d="M7 7l4 13M14 9l7 6" stroke-dasharray="2 2"/>`,
    // Edit Cage: a smooth surface under its square control cage, one corner picked.
    'edit-cage': `<path d="M4 17c3-6 13-6 16 0"/><path d="M3 9l6-3 6 3 6-3M3 9v8M9 6v8M15 9v8M21 6v8" stroke-dasharray="2 2"/><path ${A} d="M15 9h0" stroke-width="4" stroke-linecap="round"/>`,
    // Pick all: a dashed box round three dots.
    'pick-all': `<path d="M3 3h18v18H3z" stroke-dasharray="3 2"/><path ${A} d="M8 12h0M12 12h0M16 12h0" stroke-width="3.5" stroke-linecap="round"/>`,
    'merge-patches': `<path d="M3 4h18v16H3z"/><path ${A} d="M9 4v16M15 4v16M3 12h18" stroke-dasharray="2 2"/>`,
    'boundary-exact': `<path d="M3 17c4-8 14-8 18 0"/><path ${A} d="M3 17h0M12 11h0M21 17h0" stroke-width="3.5" stroke-linecap="round"/>`,
    'constrained-surface': `<path d="M2 17c3-5 6-7 10-7s7 2 10 7"/><path d="M2 17l3 4h14l3-4"/><path ${A} d="M6 13h0M12 10h0M18 13h0" stroke-width="3.5" stroke-linecap="round"/>`,
    // Four sides with the sheet's isoparms across them.
    square: `<path d="M3 6c6-3 12-3 18 0M3 6c-1 5 0 9 1 13M21 6c1 5 0 9-1 13M4 19c5 2 11 2 16 0"/><path ${A} d="M9 5v15M15 5v15M3.5 11h17" stroke-dasharray="2 2"/>`,
    'bridge-edge': `<path d="M2 21v-6l4-3h4v6l-4 3z"/><path d="M14 3h4l4 3v6h-4l-4-3z"/><path ${A} d="M10 15c3 0 1-9 4-9"/><path ${A} d="M10 15h0M14 6h0" stroke-width="3.5" stroke-linecap="round"/>`,
    hole: `<path d="M3 9l9-4 9 4-9 4z"/><path d="M3 9v8l9 4 9-4V9"/><ellipse ${A} cx="12" cy="9" rx="3" ry="1.4"/><path ${A} d="M9 9v6M15 9v6" stroke-dasharray="2 2"/>`,
    through: `<path d="M12 2v20" stroke-dasharray="2 2"/><path ${A} d="M8 8h8v8H8z"/>`,
    cut: `<path d="M3 9l6-3 6 3v9l-6 3-6-3z"/><path d="M3 9l6 3 6-3M9 12v9"/><path ${A} d="M17 10l4 2v8l-4 2"/><path ${A} d="M16 2v20" stroke-dasharray="2 2"/>`,
    project: `<path d="M3 15l9 4 9-4-9-4z"/><path d="M6 3c2 2 4 2 6 0s4-2 6 0"/><path d="M9 5v6M15 5v6" stroke-dasharray="2 2"/><path ${A} d="M6 14.4c2 1.6 4 1.6 6 0s4-1.6 6 0"/>`,
    // Two sheets with the bridge between them in the accent.
    'bridge-surface': `<path d="M2 16l6-3M16 13l6 3"/><path d="M2 12l6-3M16 9l6 3"/><path ${A} d="M8 13c3-2 5-2 8 0M8 9c3-2 5-2 8 0"/>`,
    // A sheet with its edge carried on past it in the accent, dashed where it is new.
    'extend-sheet': `<path d="M3 17l4-10h8l-4 10z"/><path ${A} d="M15 7h5l-4 10h-5" stroke-dasharray="2 2"/><path ${A} d="M17 12h4M19.5 10.5L21 12l-1.5 1.5"/>`,
    // A curved path, and the tube that runs along it in the accent.
    pipe: `<path d="M4 18c3 0 4-12 9-12s5 6 7 6" stroke-dasharray="1.5 1.5"/><path ${A} d="M3 15.5c3 0 4-12 9-12s6 6 9 6M5 20.5c3 0 4-12 9-12s4 6 6 6"/><ellipse ${A} cx="4" cy="18" rx="1" ry="2.5"/>`,
    // A curved sheet, and below it the slab it thickens into in the accent.
    thicken: `<path d="M3 8c4-3 14-3 18 0"/><path ${A} d="M3 13c4-3 14-3 18 0v4c-4-3-14-3-18 0z"/><path d="M12 6.5v4" stroke-dasharray="1.5 1.5"/>`,
    // A loop of curves with the sheet filling it, the sheet in the accent.
    patch: `<path d="M4 16c2-6 5-10 9-10s7 3 7 6-4 7-9 7-7-1-7-3z"/><path ${A} d="M7 15c2-4 4-6 6.5-6s4 2 4 3.5-2.5 4-5.5 4-5-.5-5-1.5z" style="fill: var(--accent); fill-opacity: .35"/>`,
    imprint: `<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9"/><path ${A} d="M8 6l8 4"/>`,
    draft: `<path d="M3 21h18"/><path d="M6 21V7h12v14" stroke-dasharray="2 2"/><path ${A} d="M6 21l2-14h8l2 14"/><path d="M12 3v3"/>`,
    'remove-face': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9"/><path ${A} d="M14 14l4 4M18 14l-4 4"/>`,
    suggest: `<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle ${A} cx="19" cy="12" r="1.5"/>`,
    // Selection modes (1–5): a cube with what each mode picks in the accent.
    'mode-point': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z M4 8l8 4 8-4M12 12v9"/><circle ${A} cx="12" cy="12" r="2.6" style="fill: var(--accent)"/>`,
    'mode-edge': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z M4 8l8 4 8-4M12 12v9"/><path ${A} d="M12 12v9"/>`,
    'mode-face': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z M4 8l8 4 8-4M12 12v9"/><path ${A} d="M4 8l8-4 8 4-8 4z"/>`,
    'mode-solid': `<path ${A} d="M4 8l8-4 8 4v9l-8 4-8-4z M4 8l8 4 8-4M12 12v9"/>`,
    'mode-all': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z M4 8l8 4 8-4M12 12v9"/><path ${A} d="M4 8l8-4 8 4-8 4zM12 12v9"/><circle ${A} cx="12" cy="21" r="1.4"/>`,
    undo: `<path d="M9 5L4 10l5 5"/><path ${A} d="M4 10h10a6 6 0 0 1 0 12h-3"/>`,
    redo: `<path d="M15 5l5 5-5 5"/><path ${A} d="M20 10H10a6 6 0 0 0 0 12h3"/>`,
    // The Technical theme's light/dark flip: a disc half lit, half in shade (hatched).
    'theme-tone': `<circle cx="12" cy="12" r="7.5"/><path ${A} d="M12 4.5v15M12 8h5.5M12 12h7.5M12 16h5.5"/>`,
    ask: `<path ${A} d="M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/>`,
    import: `<path d="M4 15v5h16v-5"/><path ${A} d="M12 3v12M8 11l4 4 4-4"/>`,
    export: `<path d="M4 15v5h16v-5"/><path ${A} d="M12 15V3M8 7l4-4 4 4"/>`,
    // A solid's box with a curved face: a CAD file of solids and sheets.
    'export-cad': `<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path ${A} d="M4 8l8 4 8-4M12 12v8"/>`,
    // A square cut into triangles: a polygon mesh.
    'export-mesh': `<path d="M4 4h16v16H4z"/><path ${A} d="M4 20L20 4M4 12l8-8M12 20l8-8"/>`,
    // A page with a box drawn on it, its far edges dashed.
    'export-drawing': `<path d="M5 3h10l4 4v14H5z"/><path ${A} d="M8 11l3-2h5v6l-3 2H8zM8 11h5v6M13 11l3-2"/>`,
    'hidden-lines': `<path d="M5 9h9v10H5z"/><path ${A} stroke-dasharray="2 2" d="M10 5h9v10h-5"/>`,
    'drawing-curves': `<path d="M4 18h16"/><path ${A} d="M4 15c4-10 8 4 16-8"/>`,
    'file-new': `<path d="M5 3h9l5 5v13H5z"/><path ${A} d="M12 11v6M9 14h6"/>`,
    'file-open': `<path d="M3 6h6l2 2h10v12H3z"/><path ${A} d="M3 11h18"/>`,
    'file-save': `<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v5h7V4"/><path ${A} d="M8 20v-6h8v6"/>`,
    // Panel options.
    square: `<rect x="5" y="5" width="14" height="14"/><path ${A} d="M5 19L19 5"/>`,
    centre: `<rect x="4" y="6" width="16" height="12"/><path ${A} d="M12 9v6M9 12h6"/>`,
    knife: `<path d="M3 21L15 9l3 3L6 21z"/><path ${A} d="M15 9l4-4 2 2-3 5"/>`,
    // The VIEW chips: what each shows, with the accent on what the toggle adds.
    // Edges: a wire cube with its corner points, no faces. Faces: the same cube shaded, no lines inside.
    'view-edges': `<path ${A} d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9"/><circle cx="4" cy="8" r="1.3"/><circle cx="20" cy="8" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="21" r="1.3"/>`,
    'view-faces': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z" fill="currentColor" fill-opacity="0.25"/><path ${A} d="M12 12l8-4v9l-8 4z" fill="currentColor" fill-opacity="0.6"/>`,
    'view-xray': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path ${A} d="M4 17l8-4 8 4M12 4v9" stroke-dasharray="2 2"/>`,
    // 2D Snapping: a snapped point dropped onto the construction plane.
    'view-snap2d': `<path d="M2 17l10-4 10 4-10 4z"/><path ${A} d="M12 3v10" stroke-dasharray="2 2"/><circle ${A} cx="12" cy="3.5" r="1.5"/><circle cx="12" cy="17" r="1.2" fill="currentColor" stroke="none"/>`,
    'view-snap': `<path d="M6 4v8a6 6 0 0 0 12 0V4"/><path d="M6 4h4M14 4h4"/><path ${A} d="M6 8h4M14 8h4"/>`,
    'view-meshes': `<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path ${A} d="M4 7.5l8 4.5 8-4.5M12 12v9M4 16.5l16-9M12 3v9"/>`,
    'view-images': `<rect x="3" y="5" width="18" height="14" rx="1"/><path ${A} d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="9" r="1.5"/>`,
    'view-constraints': `<path d="M4 18c3-8 6-10 8-10"/><path d="M12 8c2 0 5 2 8 10"/><circle ${A} cx="12" cy="8" r="2.2"/><path ${A} d="M9 4l3 2 3-2"/>`,
    'view-curves': `<path d="M3 17C6 7 10 7 12 12s6 5 9-5"/><circle cx="3" cy="17" r="1.2"/><circle ${A} cx="21" cy="7" r="1.2"/>`,
    // Overlays: the grid and hints laid over the view, an eye on a grid.
    overlays: `<path d="M3 18h18M6 14l-3 4M18 14l3 4M9 14l-1 4M15 14l1 4"/><path ${A} d="M5 8c4-4.5 10-4.5 14 0-4 4.5-10 4.5-14 0z"/><circle ${A} cx="12" cy="8" r="1.6"/>`,
    // Shader: a ball half lit, half in shade.
    'view-shader': `<circle cx="12" cy="12" r="8"/><path ${A} d="M12 4a8 8 0 0 1 0 16"/><path d="M9 9.5a3.5 3.5 0 0 1 2.5-1.5"/>`,
    'view-render': `<circle cx="12" cy="13" r="7"/><path ${A} d="M8.5 10.5a4 4 0 0 1 3.5-2"/><path d="M12 3v1.5M5 6l1 1M19 6l-1 1"/>`,
    // Workspaces (top bar). Model: a solid with its edges and a picked corner, the CAD view.
    'ws-model': `<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/><path ${A} d="M12 12h0" stroke-width="3"/>`,
    // Studio: a softbox lighting a ball on a cyclorama.
    'ws-studio': `<path d="M3 20h18M3 20c0-6 2-9 5-9"/><circle cx="14" cy="15" r="4"/><path ${A} d="M15 3h6v4h-6zM18 7l-2 4"/>`,
    // Render: a frame with light gathering into an image, the progress bar beneath.
    'ws-render': `<rect x="3" y="4" width="18" height="13"/><path ${A} d="M3 20h11"/><path d="M7 13l3-3 3 3 2-2 3 3"/>`,
    // Viewport shading modes (top strip), each a ball drawn the way that mode draws it.
    // Wireframe: the ball's outline and meridians, no fill.
    'shade-wire': `<circle cx="12" cy="12" r="8"/><ellipse ${A} cx="12" cy="12" rx="3.5" ry="8"/><path ${A} d="M4 12h16"/>`,
    // Solid: a flat-shaded ball, one shade line across it.
    'shade-solid': `<circle cx="12" cy="12" r="8"/><path ${A} d="M12 4a8 8 0 0 1 0 16a5 8 0 0 0 0-16"/>`,
    // Material preview: a ball with a highlight and the environment's horizon reflected.
    'shade-material': `<circle cx="12" cy="12" r="8"/><path d="M4.5 14c4.5 1.6 10.5 1.6 15 0"/><circle ${A} cx="9" cy="9" r="1.6"/>`,
    // Rendered: a lit ball with its shadow on the ground.
    'shade-rendered': `<circle cx="12" cy="10" r="6.5"/><path ${A} d="M8.5 7.5a4 4 0 0 1 3.5-1.8"/><path ${A} d="M6 20.5c2-1.2 10-1.2 12 0"/><path d="M3 20.5h18"/>`,
    // Path traced: a ray from the eye bouncing off the ball to a light.
    'shade-traced': `<circle cx="14" cy="14" r="6"/><path ${A} d="M3 5l7.6 6.2L13 3"/><path d="M14 2v2M17.5 3.5l-1 1.5"/>`,
    // Ground shadow: a block standing on its soft shadow.
    'ground-shadow': `<path d="M8 6h8v9H8z"/><path ${A} d="M5 19c3-1.5 11-1.5 14 0" stroke-dasharray="2 1.5"/><path d="M3 15.5h18"/>`,
    // Save image: a camera.
    'save-image': `<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle ${A} cx="12" cy="13" r="3.5"/>`,
    // Studio snapshot: a solid going into a package (the GLB).
    'studio-snapshot': `<path d="M4 10l8-4 8 4v8l-8 4-8-4z"/><path d="M4 10l8 4 8-4M12 14v8"/><path ${A} d="M12 2v6M9.5 5.5L12 8l2.5-2.5"/>`,
    // Open Studio: a lamp lighting a ball on a turntable.
    'open-studio': `<path d="M3 20h18"/><circle cx="14" cy="15" r="4"/><path ${A} d="M4 4l4 3-2 2.5zM7 8l4 4"/>`,
    // Section Analysis: a block sliced, its cut face showing.
    'view-section': `<path d="M4 9l6-4 10 4v8l-6 4-10-4z"/><path ${A} d="M12 4v17M8 6.5l8 3.2v8"/>`,
    'section-selection': `<path d="M4 8h16v10H4z"/><path ${A} d="M4 8l4-4h16l-4 4" /><path ${A} d="M12 10v6"/>`,
    'section-previous': `<path d="M5 12a7 7 0 1 0 2-5"/><path ${A} d="M4 4v4h4"/>`,
    'section-cplane': `<path d="M3 15l6-6h12l-6 6z"/><path ${A} d="M12 4v16"/>`,
    flip: `<path d="M12 3v18" stroke-dasharray="2 2"/><path ${A} d="M9 8l-5 4 5 4zM15 8l5 4-5 4z"/>`,
    'view-curvature': `<path d="M3 18c4-10 10-12 18-10"/><path ${A} d="M6 13l-2-3M9 10l-1-4M13 8.5l0-4M17 8l1-4"/>`,
    'view-draft': `<path d="M3 21h18"/><path d="M7 21l3-14h4l3 14"/><path ${A} d="M12 3v6M9.5 5.5L12 3l2.5 2.5"/>`,
    'view-zebra': `<circle cx="12" cy="12" r="9"/><path ${A} d="M5 7.5c4 1.5 10 1.5 14 0M3.2 12c5 2 12.6 2 17.6 0M5 16.5c4 1.5 10 1.5 14 0"/>`,
    vertical: `<path d="M3 18l9-4 9 4"/><path ${A} d="M12 14V3M8 6h8"/>`,
    circumscribed: `<circle cx="12" cy="12" r="6.5"/><path ${A} d="M12 3.5l7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z"/>`,
    fewer: `<path ${A} d="M6 9l6 6 6-6"/>`,
    more: `<path ${A} d="M6 15l6-6 6 6"/>`,
    union: `<path ${A} d="M3 3h11v7h7v11H10v-7H3z"/>`,
    difference: `<path d="M10 10h11v11H10z" stroke-dasharray="2 2"/><path ${A} d="M3 3h11v7h-4v4H3z"/>`,
    intersect: `<path d="M3 3h11v11H3zM10 10h11v11H10z" stroke-dasharray="2 2"/><path ${A} d="M10 10h4v4h-4z"/>`,
    'orient-normal': `<path d="M3 17l9 4 9-4-9-4z"/><path ${A} d="M12 17V4M9 7l3-3 3 3"/>`,
    'orient-pivot': `<path d="M3 17l9 4 9-4-9-4z"/><circle ${A} cx="12" cy="17" r="1.6"/><path ${A} d="M12 15V5M9.5 7.5L12 5l2.5 2.5"/>`,
    'orient-plane': `<path d="M2 15l10-5 10 5-10 5z"/><path ${A} d="M12 15V6M12 15l6-3"/>`,
    'orient-world': `<path ${A} d="M5 19V6M5 19h14M5 19l-3 3"/><path d="M3 8l2-2 2 2M17 17l2 2-2 2"/>`,
    'pivot-bbox': `<path d="M4 4h16v16H4z" stroke-dasharray="2 2"/><circle ${A} cx="12" cy="12" r="1.8"/>`,
    'pivot-median': `<circle cx="5" cy="7" r="1.5"/><circle cx="19" cy="9" r="1.5"/><circle cx="10" cy="19" r="1.5"/><circle ${A} cx="11.3" cy="11.7" r="1.8"/>`,
    'pivot-active': `<path d="M3 3h7v7H3z"/><path ${A} d="M13 13h8v8h-8z"/><circle ${A} cx="17" cy="17" r="1.4"/>`,
    'pivot-remove': `<circle cx="12" cy="12" r="2"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/><path ${A} d="M5 5l14 14"/>`,
    'mat-default': `<path d="M5 5h14v14H5z"/><path ${A} d="M8 8h8v8H8z"/>`,
    'mat-empty': `<path d="M5 5h14v14H5z" stroke-dasharray="2 2"/>`,
    'mat-inside': `<path d="M3 12h18"/><path ${A} d="M12 12v6M9 15l3 3 3-3"/><path d="M5 16l3 4M9 16l3 4M15 16l3 4" stroke-width="0.8"/>`,
    'mat-outside': `<path d="M3 12h18"/><path ${A} d="M12 12V6M9 9l3-3 3 3"/><path d="M5 4l3 4M15 4l3 4" stroke-width="0.8"/>`,
    region: `<path d="M3 3h11v11H3zM10 10h11v11H10z"/><path ${A} d="M5 5h3M16 16h3M11 11h2v2h-2z"/>`,
    slice: `<path d="M3 3h11v11H3z"/><path ${A} d="M10 10h11v11H10z"/><path d="M10 14h4v-4"/>`,
    new: `<rect x="5" y="5" width="14" height="14"/><path ${A} d="M12 9v6M9 12h6"/>`,
    keep: `<rect x="3" y="3" width="11" height="11"/><rect x="10" y="10" width="11" height="11" stroke-dasharray="2 2"/><path ${A} d="M13 17l2 2 4-4"/>`,
    lock: `<path d="M12 3v18"/><path ${A} d="M8 7l4-4 4 4M8 17l4 4 4-4"/>`,
    // A slab leaning off its base along a dashed free direction, ending in a picked point.
    freestyle: `<path d="M2 20h10"/><path ${A} d="M2 20l7-11h10l-7 11"/><circle ${A} cx="19" cy="9" r="1.5"/>`,
    // A crosshair where the handle goes, and the handle's stem.
    pivot: `<circle cx="12" cy="12" r="6"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle ${A} cx="12" cy="12" r="2"/>`,
    // Two faces at an angle, each pushed along its own normal.
    individual: `<path d="M3 20l8-4V6L3 10z"/><path d="M11 6l10 4v10l-10-4"/><path ${A} d="M7 13l-4-2M16 13l4-6"/>`,
    // Sweep guide methods: the section touching the guide (point), a chord to it, a curve along it.
    'guide-point': `<path d="M4 20C8 12 14 8 20 4" stroke-dasharray="1.5 1.5"/><rect x="5" y="9" width="8" height="8"/><circle ${A} cx="13" cy="9" r="2"/>`,
    'guide-chord': `<path d="M4 20C8 12 14 8 20 4" stroke-dasharray="1.5 1.5"/><rect x="5" y="9" width="8" height="8"/><path ${A} d="M9 13l7-7"/>`,
    'guide-curve': `<path d="M4 20C8 12 14 8 20 4"/><path ${A} d="M4 16C7 10 12 6 17 3"/>`,
    // Alignment: the section turning with the path, or keeping its angle.
    'align-normal': `<path d="M4 20C4 10 10 4 20 4" stroke-dasharray="1.5 1.5"/><path ${A} d="M1 14h6M10 5l4 4"/>`,
    'align-transport': `<path d="M4 20C4 10 10 4 20 4" stroke-dasharray="1.5 1.5"/><path ${A} d="M4 15l3-3M11 6l3 3M17 3l3 3"/>`,
    'array-ratio': `<path d="M3 18h18"/><path ${A} d="M3 18v-4M10 18v-4M17 18v-4"/><path d="M15 6l-6 6"/><circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="12" r="1.2"/>`,
    'array-distance': `<path d="M3 12h18M3 8v8M21 8v8"/><path ${A} d="M7 10l-2 2 2 2M17 10l2 2-2 2"/>`,
    'align-parallel': `<path d="M4 20C4 10 10 4 20 4" stroke-dasharray="1.5 1.5"/><path ${A} d="M1 14h6M9 7h6"/>`,
    left: `<path d="M6 19c0 1.5 12 1.5 12 0s-12-2-12-4 12-2.5 12-4"/><path ${A} d="M10 6l-4 3 4 3"/>`,
    // Organising: a folder for groups, a padlock for locked bodies (shut and open), isolation as one
    // body lit inside a dashed frame of the others.
    folder: `<path d="M3 6h7l2 2h9v11H3z"/><path ${A} d="M3 11h18"/>`,
    group: `<rect x="3" y="3" width="18" height="18" stroke-dasharray="2 2"/><rect x="6" y="6" width="5" height="5"/><rect ${A} x="13" y="13" width="5" height="5"/>`,
    ungroup: `<rect x="3" y="3" width="8" height="8"/><rect ${A} x="13" y="13" width="8" height="8"/><path d="M14 4l6 6M20 4l-6 6"/>`,
    // Offset Face grow modes: a step side on, the block's wall pushed out past the ledge's end.
    // Align Vertex: scattered points brought onto one accent line.
    'insert-knot': `<path d="M3 17C7 5 11 5 13 11s6 7 8-2"/><path ${A} d="M12 4v4M10 6h4"/><path ${A} d="M12.4 10h0" stroke-width="3" stroke-linecap="round"/>`,
    instance: `<path d="M3 9l6-3 6 3v7l-6 3-6-3z" stroke-dasharray="2 2"/><path ${A} d="M9 7l6-3 6 3v7l-6 3-6-3zM9 7l6 3 6-3M15 10v7"/>`,
    // Align and Distribute (ours): bodies as bars against the orange line they move to; X bars lie
    // left to right, Z bars stand up, Y plates lie in depth. Distribute: equal orange gaps.
    align: `<path d="M8 6h8v4H8z"/><path d="M8 14h13v4H8z"/><path ${A} d="M8 3v18"/>`,
    'align-x-min': `<path d="M4 6h10v4H4z"/><path d="M4 14h15v4H4z"/><path ${A} d="M4 3v18"/>`,
    'align-x-center': `<path d="M7 6h10v4H7z"/><path d="M4.5 14h15v4h-15z"/><path ${A} d="M12 3v18"/>`,
    'align-x-max': `<path d="M10 6h10v4H10z"/><path d="M5 14h15v4H5z"/><path ${A} d="M20 3v18"/>`,
    'distribute-x': `<path d="M3 7h4v10H3z"/><path d="M10 7h4v10h-4z"/><path d="M17 7h4v10h-4z"/><path ${A} d="M7 12h3M14 12h3"/>`,
    'align-z-min': `<path d="M6 10h4v10H6z"/><path d="M14 5h4v15h-4z"/><path ${A} d="M3 20h18"/>`,
    'align-z-center': `<path d="M6 7h4v10H6z"/><path d="M14 4.5h4v15h-4z"/><path ${A} d="M3 12h18"/>`,
    'align-z-max': `<path d="M6 4h4v10H6z"/><path d="M14 4h4v15h-4z"/><path ${A} d="M3 4h18"/>`,
    'distribute-z': `<path d="M7 3h10v4H7z"/><path d="M7 10h10v4H7z"/><path d="M7 17h10v4H7z"/><path ${A} d="M12 7v3M12 14v3"/>`,
    'align-y-min': `<path d="M4 18l4-5h6l-4 5z"/><path d="M12 18l6-8h4l-6 8z"/><path ${A} d="M2 18h20"/>`,
    'align-y-center': `<path d="M6 15.5l4-5h6l-4 5z"/><path d="M12 17l6-8h4l-6 8z"/><path ${A} d="M2 13h20"/>`,
    'align-y-max': `<path d="M4 13l4-5h6l-4 5z"/><path d="M10 16l6-8h4l-6 8z"/><path ${A} d="M4 8h18"/>`,
    'distribute-y': `<path d="M3 20l3-3h8l-3 3z"/><path d="M7.5 14l3-3h8l-3 3z"/><path d="M12 8l3-3h7l-3 3z"/><path ${A} d="M8 17l1-1.5M12.5 11l1-1.5"/>`,
    'create-instance': `<path d="M3 9l6-3 6 3v7l-6 3-6-3z"/><path ${A} d="M11 7l5-2.5 5 2.5v6l-5 2.5-5-2.5z" stroke-dasharray="2 2"/>`,
    'realize-instance': `<path d="M3 9l6-3 6 3v7l-6 3-6-3z" stroke-dasharray="2 2"/><path ${A} d="M11 8l5-2.5 5 2.5v6l-5 2.5-5-2.5zM11 8l5 2.5 5-2.5M16 10.5v6"/>`,
    // Blueprint: a sheet with two views and a dimension line. Its panel: load a sheet, find the views,
    // show the sheet, place the views on their planes, remove; the four views as faces of a box; the
    // known size as a dimension on the object, or two points.
    blueprint: `<rect x="3" y="4" width="18" height="16"/><path ${A} d="M6 8h8v4H6zM16.5 8h2v4h-2z"/><path d="M6 16h8M6 14.5v3M14 14.5v3"/>`,
    'bp-load': `<path d="M5 3h10l4 4v14H5z"/><path ${A} d="M12 9v7M9 13l3 3 3-3"/>`,
    'bp-find': `<path d="M4 5h10v6H4zM4 14h6v5H4z" stroke-dasharray="2 1.5"/><circle ${A} cx="16.5" cy="15.5" r="3"/><path ${A} d="M18.7 17.7L21 20"/>`,
    'bp-sheet': `<path d="M5 3h10l4 4v14H5z"/><path d="M15 3v4h4"/><path ${A} d="M8 12h8M8 16h5"/>`,
    'bp-place': `<path d="M4 7l8-4 8 4M4 7v10l8 4 8-4V7"/><path ${A} d="M12 3v10M12 13l-8 4M12 13l8 4"/>`,
    'bp-job': `<path d="M4 6h8M4 12h6M4 18h8"/><path ${A} d="M15 8l6 4-6 4z"/>`,
    'bp-remove': `<path d="M5 3h10l4 4v14H5z"/><path ${A} d="M9 10l6 6M15 10l-6 6"/>`,
    'bp-top': `<path d="M4 7v10l8 4 8-4V7M12 11v10"/><path ${A} d="M12 3l8 4-8 4-8-4z"/>`,
    'bp-side': `<path d="M4 7l8-4 8 4v10l-8 4M12 11l8-4"/><path ${A} d="M4 7l8 4v10l-8-4z"/>`,
    'bp-front': `<path d="M12 11L4 7l8-4 8 4M4 7v10l8 4"/><path ${A} d="M12 11l8-4v10l-8 4z"/>`,
    'bp-rear': `<path d="M4 7l8 4 8-4v10l-8 4-8-4zM12 11v10"/><path ${A} d="M4 7l8-4v10l-8 4" stroke-dasharray="2 1.5"/>`,
    'bp-length': `<path d="M3 13c2-5 5-6 9-6s7 1 9 6z"/><path ${A} d="M3 18h18M3 16.5v3M21 16.5v3"/>`,
    'bp-width': `<rect x="7" y="3" width="10" height="13" rx="3"/><path ${A} d="M7 20h10M7 18.5v3M17 18.5v3"/>`,
    'bp-height': `<path d="M9 17c1-7 3-10 5-10s4 3 5 10z"/><path d="M7 19h14"/><path ${A} d="M4 7v10M2.5 7h3M2.5 17h3"/>`,
    'bp-points': `<path d="M6 17L18 7" stroke-dasharray="2 1.5"/><circle ${A} cx="6" cy="17" r="2"/><circle ${A} cx="18" cy="7" r="2"/>`,
    image: `<rect x="3" y="5" width="18" height="14"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle ${A} cx="16" cy="9" r="1.6"/>`,
    'depth-normal': `<rect x="4" y="8" width="10" height="10"/><path ${A} d="M10 4h10v10h-6"/>`,
    'depth-front': `<rect x="4" y="8" width="10" height="10"/><path ${A} d="M10 4h10v10H10z"/>`,
    'depth-behind': `<path ${A} d="M10 4h10v10h-6M10 4v4"/><rect x="4" y="8" width="10" height="10"/><path d="M5 9l8 8M9 9l4 4"/>`,
    'cull-front': `<path d="M4 6l10-2v16L4 18z"/><path ${A} d="M20 12h-4M18 10l-2 2 2 2"/>`,
    'cull-double': `<path d="M9 6l6-2v16l-6-2z"/><path ${A} d="M3 12h4M5 10l2 2-2 2M21 12h-4M19 10l-2 2 2 2"/>`,
    'deform-curve': `<path d="M3 20h8M3 20l8-6"/><path d="M13 15c3-6 5-8 8-9"/><path ${A} d="M4 18c2-1 4-1 6-2M14 12c2-2 4-3 6-4" stroke-dasharray="2 2"/>`,
    'swap-uv': `<path d="M6 4v12h12"/><path ${A} d="M15 4l3 3-3 3M18 7H11M9 20l-3-3 3-3M6 17h7"/>`,
    'complete-edge': `<path d="M3 4v16M21 4v16"/><path ${A} d="M8 12h8"/><path d="M4 12h4M16 12h4" stroke-dasharray="2 2"/>`,
    subdivide: `<path d="M3 18C7 6 17 6 21 18"/><path d="M3 18L7 8h10l4 10" stroke-dasharray="2 2"/><path ${A} d="M5 13h0M12 8h0M19 13h0" stroke-width="3" stroke-linecap="round"/>`,
    'remove-nominal': `<path d="M4 17L20 17" stroke-dasharray="2 2"/><path ${A} d="M4 13C9 9 15 9 20 13"/><circle ${A} cx="4" cy="13" r="1.4"/><circle ${A} cx="12" cy="10" r="1.4"/><circle ${A} cx="20" cy="13" r="1.4"/>`,
    'raise-degree': `<path d="M3 18C8 6 14 6 21 18"/><path ${A} d="M3 14C8 2 14 2 21 14" stroke-dasharray="2 2"/><path ${A} d="M12 9V5M10 7l2-2 2 2"/>`,
    // Reverse Sheet: a sheet with its normal flipped over.
    'reverse-sheet': `<path d="M4 14l8-4 8 4"/><path ${A} d="M12 10V3M9.5 5.5L12 3l2.5 2.5M12 12v8M9.5 17.5L12 20l2.5-2.5"/>`,
    // Find Boundary Edges: a sheet with its open sides lit.
    isoparam: `<path d="M4 18c3-8 13-12 16-12M4 18h16M20 6v12"/><path ${A} d="M4 12c5-4 11-6 16-6M10 18c1-6 4-10 10-12" stroke-dasharray="2 2"/>`,
    'iso-u': `<path d="M4 6h16v12H4z"/><path ${A} d="M4 12h16M16 9l4 3-4 3"/>`,
    'iso-v': `<path d="M4 6h16v12H4z"/><path ${A} d="M12 6v12M9 14l3 4 3-4"/>`,
    'both-sides': `<path d="M12 4v16"/><path ${A} d="M8 8v8M16 8v8"/><path d="M4 12h4M16 12h4"/>`,
    // Ambient occlusion: a corner darkened where its faces meet.
    'view-ao': `<path d="M4 20V8l8-4 8 4v12"/><path ${A} d="M12 12v8M4 8l8 4 8-4"/><path ${A} d="M9 18l3-3 3 3" stroke-dasharray="1.5 1.5"/>`,
    // A matcap: a lit sphere; loading one adds an arrow in.
    matcap: `<circle cx="12" cy="12" r="8"/><path ${A} d="M8.5 9.5a4 4 0 0 1 3-2.5"/>`,
    'matcap-load': `<circle cx="10" cy="13" r="7"/><path ${A} d="M7 11a3 3 0 0 1 2.5-2M19 3v7M16 7l3 3 3-3"/>`,
    // An HDR environment: a horizon with the sun over it; loading one adds an arrow in.
    // Environments for render mode: what lights the model in each.
    'env-studio': `<path d="M3 20h18"/><path d="M5 20c0-6 3-10 7-10s7 4 7 10"/><path ${A} d="M8 4h8M12 4v3"/>`,
    // Even room: a plain box room, light from every side.
    'env-room': `<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/><path ${A} d="M7 9.5v4M17 9.5v4"/>`,
    'env-three-point': `<circle cx="12" cy="15" r="3"/><path ${A} d="M4 5l3 3M20 5l-3 3M12 3v4"/><circle ${A} cx="4" cy="5" r="1.2"/><circle ${A} cx="20" cy="5" r="1.2"/><circle ${A} cx="12" cy="3" r="1.2"/>`,
    'env-stripes': `<rect x="3" y="4" width="18" height="16" rx="1"/><path ${A} d="M8 4v16M13 4v16M18 4v16"/>`,
    'env-softbox': `<rect ${A} x="3" y="4" width="7" height="7" rx="1"/><rect ${A} x="14" y="5" width="7" height="6" rx="1"/><circle cx="12" cy="17" r="3"/><path d="M3 21h18"/>`,
    'env-strip': `<path ${A} d="M5 3v12M19 3v12"/><circle cx="12" cy="16" r="3.5"/><path d="M3 21h18"/>`,
    'env-rim': `<path ${A} d="M4 3v9M20 3v9"/><circle cx="12" cy="15" r="5"/><path ${A} d="M7.5 12.5a5 5 0 0 1 9 0"/>`,
    'env-overcast': `<path d="M6.5 16h10a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.4-1A4 4 0 0 0 6.5 16z"/><path ${A} d="M3 20h18"/>`,
    'env-sunset': `<path d="M3 17h18M7 21h10"/><path ${A} d="M7 17a5 5 0 0 1 10 0"/><path ${A} d="M12 6v3M5 9.5l2 2M19 9.5l-2 2"/>`,
    // Decal: a label laid on a surface, one corner peeling up, an image mark on it.
    decal: `<path d="M3 17l4-12h14l-4 12z"/><path ${A} d="M8 13l2-3 2 2 2-3 2 4"/><path d="M17 17l1.5 3.5L21 17"/>`,
    // Instruments (viewport, Rendered and Path traced). Lens: the dial's rings round the glass, a tick at the set focal length.
    'inst-lens': `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path ${A} d="M12 3.5a8.5 8.5 0 0 1 7.4 4.3M18 6l1.6 1.9"/>`,
    // Light: the ball with the sun dragged over it.
    'inst-light': `<circle cx="12" cy="13" r="7"/><path d="M7.5 16.5a6 6 0 0 0 9 0"/><circle ${A} cx="15.5" cy="8.5" r="2.2"/><path ${A} d="M15.5 3.5v1.2M20 8.5h-1.2M18.7 5.3l-.9.9"/>`,
    // Material: the swatch with its value arcs.
    'inst-material': `<circle cx="12" cy="14" r="4.5"/><path ${A} d="M4.5 12a7.5 7.5 0 0 1 15 0"/><path d="M7.5 11a4.5 4.5 0 0 1 9-1"/>`,
    // Reset: an arrow turning back to the start.
    'reset': `<path d="M5 12a7 7 0 1 0 2.2-5.1"/><path class="ac" d="M4 4v4.5h4.5"/>`,
    'cam-save': `<path d="M3 8h4l2-3h5l2 3h1v11H3z"/><circle cx="10" cy="13" r="3"/><path ${A} d="M17 2v6l2-1.5L21 8V2z"/>`,
    'cam-delete': `<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><path ${A} d="M4 20L20 4"/>`,
    'dof': `<circle cx="12" cy="12" r="3"/><circle ${A} cx="5" cy="12" r="2.5" stroke-dasharray="1.5 1.5"/><circle ${A} cx="19" cy="12" r="2.5" stroke-dasharray="1.5 1.5"/>`,
    'focus-pick': `<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle ${A} cx="12" cy="12" r="1.5"/>`,
    'denoise': `<path d="M3 6h.01M6 9h.01M3 12h.01M6 15h.01M3 18h.01M8 5h.01M9 12h.01M8 19h.01"/><path ${A} d="M12 12h9M12 7c4 0 6 2 9 5M12 17c4 0 6-2 9-5"/>`,
    'env-sky': `<path d="M3 18h18"/><circle ${A} cx="12" cy="18" r="4"/><path d="M4 10c3-2 13-2 16 0M6 6c3-1.5 9-1.5 12 0"/>`,
    // Autosize the curvature combs: a target.
    'comb-auto': `<circle cx="12" cy="12" r="7"/><circle ${A} cx="12" cy="12" r="2.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>`,
    hdr: `<path d="M3 15h18M3 19h18"/><circle cx="12" cy="10" r="3"/><path ${A} d="M12 3v2M6 6l1.5 1.5M18 6l-1.5 1.5"/>`,
    'hdr-load': `<path d="M3 17h13M3 21h13"/><circle cx="9" cy="12" r="3"/><path ${A} d="M19 3v7M16 7l3 3 3-3"/>`,
    // Project and Imprint methods: along each curve's own normal, or one direction for all.
    'proj-normal': `<path d="M4 16c4-6 12-6 16 0"/><path ${A} d="M8 12V5M6 7l2-2 2 2M16 12V5M14 7l2-2 2 2"/>`,
    'proj-vector': `<path d="M4 20h16"/><path ${A} d="M7 4v12M5 14l2 2 2-2M12 4v12M10 14l2 2 2-2M17 4v12M15 14l2 2 2-2"/>`,
    'proj-both': `<path d="M4 12h16" stroke-dasharray="2 2"/><path ${A} d="M12 3v18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5"/>`,
    'proj-tool': `<rect x="3" y="8" width="10" height="10"/><circle cx="15" cy="10" r="6" stroke-dasharray="2 2"/><path ${A} d="M10 11.5a6 6 0 0 0 3 6.4"/>`,
    'proj-hide': `<path d="M4 9h16"/><path d="M4 17h16" stroke-dasharray="2 2"/><path ${A} d="M12 2v7M10 7l2 2 2-2"/>`,
    // Completion: the imprinted edge left where it ends, or carried on to the face's edges.
    'completion-none': `<path d="M4 5h16v14H4z"/><path ${A} d="M9 12h6"/>`,
    'completion-edge': `<path d="M4 5h16v14H4z"/><path ${A} d="M4 12h16"/><path d="M9 12h6" stroke-width="3"/>`,
    'proj-ctarget': `<path d="M3 8h13v11H3z"/><path ${A} d="M12 3v18"/><path d="M12 3v5" stroke-width="3"/>`,
    'proj-ctool': `<path d="M3 8h13v11H3z"/><path ${A} d="M12 3v18"/><path ${A} d="M3 8l9 0"/><path d="M16 13h5" stroke-width="3"/>`,
    'completion-boundary': `<path d="M4 5h16v14H4z"/><path ${A} d="M4 12h11V5"/><path d="M8 12h4M15 9v-2" stroke-width="3"/>`,
    'remove-fillets': `<path d="M4 20V10a6 6 0 0 1 6-6h10" stroke-dasharray="2 2"/><path d="M4 20V4h16"/><path ${A} d="M14 14l5 5M19 14l-5 5"/>`,
    'boundary-edges': `<path d="M4 8l8-4 8 4-8 4z" stroke-dasharray="2 2"/><path ${A} d="M4 8v8l8 4 8-4V8"/>`,
    unify: `<path d="M4 6h16v12H4z"/><path ${A} d="M12 6v12" stroke-dasharray="2 2"/><path ${A} d="M9 10l-2 2 2 2M15 10l2 2-2 2"/>`,
    'convert-vertex': `<path d="M3 18L12 5l9 13" stroke-dasharray="2 2"/><path ${A} d="M3 18C8 9 16 9 21 18"/><path ${A} d="M12 5h0" stroke-width="3" stroke-linecap="round"/>`,
    rebuild: `<path d="M3 17L7 6l6 9 4-8 4 2" stroke-dasharray="2 2"/><path ${A} d="M3 17C7 5 11 5 13 11s6 7 8-2"/>`,
    // Match Face: a block's top face taking the curve of a surface above it.
    // Deform's Reblend: a stretched round (dashed) made round again.
    reblend: `<path d="M4 20V12a10 7 0 0 1 10-7h6" stroke-dasharray="2 2"/><path ${A} d="M8 20v-5a6 6 0 0 1 6-6h6"/><path d="M4 20h4"/>`,
    'fillet-round': `<path d="M5 3v8M13 19h8"/><path ${A} d="M5 11a8 8 0 0 0 8 8"/>`,
    'fillet-chordal': `<path d="M5 3v8M13 19h8"/><path ${A} d="M5 11a8 8 0 0 0 8 8"/><path d="M5 11l8 8" stroke-dasharray="2 2"/>`,
    // Chamfer shapes: Offset sets back along each face (ticks on the faces), Apex measures from the corner (dashed throat).
    'chamfer-offset': `<path d="M5 3v8M13 19h8"/><path ${A} d="M5 11l8 8"/><path d="M3 11h4M13 21v-4"/>`,
    'chamfer-apex': `<path d="M5 3v8M13 19h8"/><path ${A} d="M5 11l8 8"/><path d="M5 19l4-4" stroke-dasharray="2 2"/><circle cx="5" cy="19" r="1.2"/>`,
    'fillet-conic': `<path d="M5 3v8M13 19h8"/><path ${A} d="M5 11Q5 19 13 19"/><circle cx="5" cy="19" r="1.2"/>`,
    'fillet-g2': `<path d="M5 3v6M15 19h6"/><path ${A} d="M5 9C5 16 8 19 15 19"/>`,
    'y-blend': `<path d="M12 13v8M12 13L4 5M12 13l8-8"/><path ${A} d="M8 9c2 1 6 1 8 0M12 17c-1-2-1-3 0-4"/>`,
    'tangent-chain': `<path d="M3 17h7"/><path ${A} d="M10 17a6 6 0 0 0 6-6V4"/><path d="M16 4v-1M3 17H2" stroke-dasharray="1 2"/><circle cx="10" cy="17" r="1.2"/>`,
    'fillet-full': `<path d="M5 21V12M19 21V12"/><path ${A} d="M5 12a7 7 0 0 1 14 0"/><path d="M5 5h14" stroke-dasharray="2 2"/>`,
    // Offset Edge gap fill: an L corner and its offset, joined straight on, round or smoothly.
    'corner-linear': `<path d="M4 20V8h12"/><path ${A} d="M8 20V12h8"/>`,
    'corner-round': `<path d="M4 20V8h12"/><path ${A} d="M8 20v-4a4 4 0 0 1 4-4h4"/><circle cx="4" cy="8" r="1.2"/>`,
    'corner-natural': `<path d="M4 20V8h12"/><path ${A} d="M8 20C8 15 9 12 16 12"/>`,
    simplify: `<path d="M3 18c3-8 6-8 9-4s6 4 9-4" stroke-dasharray="2 2"/><path ${A} d="M3 20h18"/>`,
    'limit-point': `<path d="M3 17c4-8 10-12 18-12"/><circle ${A} cx="9" cy="10" r="2.2"/><path ${A} d="M9 14v6"/>`,
    'limit-minimal': `<path d="M15 3v18"/><path ${A} d="M3 12h12"/><path ${A} d="M11 8l4 4-4 4"/>`,
    'limit-outside': `<path d="M9 3v18M15 3v18"/><path ${A} d="M3 12h18"/><path ${A} d="M17 8l4 4-4 4"/>`,
    'limit-inside': `<path d="M3 3v18M9 3v18M18 3v18"/><path ${A} d="M5 12h13"/><path ${A} d="M14 8l4 4-4 4"/>`,
    untrim: `<path d="M3 5h18v14H3z" stroke-dasharray="2 2"/><path ${A} d="M7 9c3-2 7-2 10 0v6c-3 2-7 2-10 0z"/><path ${A} d="M14 12l5-5M19 7h-3M19 7v3"/>`,
    // Unwrap Face: a curved strip and the flat piece it lays out as.
    unwrap: `<path d="M4 9c4-5 12-5 16 0" /><path d="M4 9v3M20 9v3"/><path ${A} d="M3 17h18v4H3z"/><path ${A} d="M12 13v2M10.5 13.5L12 15l1.5-1.5"/>`,
    'keep-edges': `<path d="M3 5h18v14H3z"/><path ${A} d="M8 9h8v6H8z" stroke-dasharray="2 2"/><circle cx="8" cy="9" r="1.2"/><circle cx="16" cy="15" r="1.2"/>`,
    'match-face': `<path d="M4 20V12h16v8z"/><path d="M4 12l16 0" stroke-dasharray="2 2"/><path ${A} d="M3 9c5-5 13 2 18-3"/><path ${A} d="M12 11V8"/>`,
    // Rebuild Face: a curved patch with its new control net over it.
    'rebuild-face': `<path d="M3 17c4-6 14-6 18 0M3 9c4-6 14-6 18 0M3 9v8M21 9v8"/><path ${A} d="M3 13h18M12 5v12M7.5 6.5v10M16.5 6.5v10" stroke-dasharray="2 2"/>`,
    // Tolerance: the fitted curve held inside a band; Explicit: a set count of spans marked off.
    'rebuild-tolerance': `<path d="M3 9c5-5 13-5 18 0M3 17c5-5 13-5 18 0" stroke-dasharray="2 2"/><path ${A} d="M3 13c5-5 13-5 18 0"/>`,
    'rebuild-points': `<path d="M3 16c5-7 13-7 18 0"/><path ${A} d="M3 16h0M7 11.5h0M12 9.6h0M17 11.5h0M21 16h0" stroke-width="3" stroke-linecap="round"/>`,
    'rebuild-explicit': `<path d="M3 16c5-7 13-7 18 0"/><path ${A} d="M3 16h0M9 11h0M15 11h0M21 16h0" stroke-width="3" stroke-linecap="round"/>`,
    // Shrink: the outer net pulled in to the face's own edges.
    shrink: `<path d="M3 3h18v18H3z" stroke-dasharray="2 2"/><path ${A} d="M8 8h8v8H8z"/><path d="M4 4l3 3M20 4l-3 3M4 20l3-3M20 20l-3-3"/>`,
    'align-vertex': `<path d="M6 5h0M17 8h0M8 19h0" stroke-width="3" stroke-linecap="round"/><path ${A} d="M12 3v18"/><path ${A} d="M12 12h0" stroke-width="3" stroke-linecap="round"/>`,
    // Dimension: a size line with its ends over a block's side.
    dimension: `<rect x="4" y="11" width="16" height="9"/><path ${A} d="M4 4v5M20 4v5M4 6.5h16M7 4.5l-3 2 3 2M17 4.5l3 2-3 2"/>`,
    // Alternative Duplicate: a curve above copied straight down onto the plane.
    'alt-duplicate': `<path d="M3 20l4-4h14l-4 4z"/><path d="M8 6c2-3 6-3 8 0"/><path ${A} d="M9 17c2-2 4-2 6 0M12 8v6M10 12l2 2 2-2"/>`,
    // Create Outline: a block with its outline drawn round it.
    'create-outline': `<path d="M5 9l7-4 7 4v7l-7 4-7-4z" stroke-dasharray="2 2"/><path ${A} d="M5 9l7-4 7 4M5 9v7l7 4 7-4V9"/>`,
    // Toggle Points: a curve with its control net and points.
    'toggle-points': `<path d="M4 18C7 6 17 6 20 18"/><path ${A} d="M4 18L8 7l8 0 4 11" stroke-dasharray="2 2"/><path ${A} d="M4 18h0M8 7h0M16 7h0M20 18h0" stroke-width="3.5" stroke-linecap="round"/>`,
    // Place: a copy set down on a surface from a reference point.
    place: `<path d="M2 20h20"/><rect x="3" y="4" width="6" height="6"/><rect ${A} x="13" y="12" width="8" height="8"/><path ${A} d="M9 7c4 0 7 1 8 5"/>`,
    // Copy with Placement: a solid with the reference point on it, and its copy behind.
    'copy-place': `<rect x="8" y="3" width="12" height="12" stroke-dasharray="2 2"/><rect x="4" y="8" width="12" height="12"/><path ${A} d="M10 14h0" stroke-width="3.5" stroke-linecap="round"/>`,
    // Paste with Placement: the copy set down on a surface at a point.
    'paste-place': `<path d="M2 20h20"/><rect x="7" y="6" width="10" height="10"/><path ${A} d="M12 16v4M12 20h0" stroke-width="2"/><path ${A} d="M9 3h6"/>`,
    'place-normal': `<path d="M3 19h18"/><path ${A} d="M12 19V5M9 8l3-3 3 3"/>`,
    'axis-x': `<path d="M4 20h16"/><path ${A} d="M8 6l8 8M16 6l-8 8"/>`,
    'axis-y': `<path d="M4 20h16"/><path ${A} d="M8 5l4 5 4-5M12 10v7"/>`,
    'axis-z': `<path d="M4 20h16"/><path ${A} d="M8 6h8l-8 10h8"/>`,
    'extend-natural': `<path d="M3 19a10 10 0 0 1 8-9"/><path ${A} d="M11 10a10 10 0 0 1 9 2" stroke-dasharray="2 2"/>`,
    'extend-linear': `<path d="M3 19a10 10 0 0 1 8-9"/><path ${A} d="M11 10l9-4" stroke-dasharray="2 2"/>`,
    // Limit cleared: a sheet running up to a wall, the wall struck out.
    unlimit: `<path d="M3 16l10-4"/><path ${A} d="M17 5v14" stroke-dasharray="2 2"/><path ${A} d="M14 9l6 6M20 9l-6 6"/>`,
    // Soft: the bend eases out flat; Reflective: the bend turned through the edge into an S.
    'extend-soft': `<path d="M3 19a10 10 0 0 1 8-9"/><path ${A} d="M11 10c4-2 6-2.6 9-2.8" stroke-dasharray="2 2"/>`,
    'extend-reflective': `<path d="M3 19a10 10 0 0 1 8-9"/><path ${A} d="M11 10a10 10 0 0 0 8-9" stroke-dasharray="2 2"/><path d="M11 10h0" stroke-width="3" stroke-linecap="round"/>`,
    // Offset Region combined: two overlapping outlines merged into one.
    combine: `<path d="M9 15a6 6 0 1 1 6-6" stroke-dasharray="2 2"/><path ${A} d="M9 15a6 6 0 0 1 6-6a6 6 0 1 1-6 6z"/><path ${A} d="M15 9a6 6 0 1 0-6 6"/>`,
    // Offset Region slot: a stadium round a line.
    slot: `<path d="M8 12h8"/><path ${A} d="M8 7h8a5 5 0 0 1 0 10H8a5 5 0 0 1 0-10z"/>`,
    'taper-offset': `<path d="M3 20h18"/><path d="M3 14h18" stroke-dasharray="2 2"/><path ${A} d="M7 20l2-14M17 20l-2-14"/><path d="M20 14v-4M19 11l1-1 1 1"/>`,
    // Taper Method Surface: the drafted walls tilt about a second, slanted reference plane.
    'taper-surface': `<path d="M3 20h18"/><path ${A} d="M7 20l2-14M17 20l-2-14"/><path d="M2 15l20-5" stroke-dasharray="2 2"/><path d="M15 4l5 2-2 3-5-2z"/>`,
    'taper-isocline': `<path d="M3 20h18"/><path ${A} d="M7 20l2-14M17 20l-2-14"/><path d="M4 13h4M16 13h4" stroke-dasharray="2 2"/><path d="M12 3v6M10 5l2-2 2 2"/>`,
    'taper-normal': `<path d="M3 20h18"/><path d="M7 20l1-14" stroke-dasharray="2 2"/><path ${A} d="M7 20l4-14"/><path d="M17 20l-1-14"/><path d="M8 10a4 4 0 0 1 2 0"/>`,
    'taper-curve': `<path d="M3 20h18"/><path ${A} d="M7 20l3-14h4l3 14"/><path d="M4 13h16" stroke-width="2"/><circle cx="12" cy="13" r="1.5"/>`,
    'grow-moving': `<path d="M3 20V5h6v10h9v5z"/><path ${A} d="M9 5h12v15h-3M14 9l2 1.5-2 1.5"/>`,
    // Move on faces, Step: the side wall grows up to the raised top, or stays and a new wall steps up.
    'step-grow': `<path d="M3 20V12h18v8z"/><path ${A} d="M3 12V5h18v7M12 3v3"/>`,
    'step-step': `<path d="M3 20V12h18v8z"/><path ${A} d="M7 12V6h14v6M12 3v2"/>`,
    'grow-fixed': `<path d="M3 20V5h6v10h9v5z"/><path ${A} d="M9 5h9v10M20 4v16"/>`,
    'grow-none': `<path d="M3 20V5h6v10h9v5z"/><path ${A} d="M9 5h12v10h-3M14 9l2 1.5-2 1.5"/>`,
    // Disable: a power symbol, the body switched off.
    // Show or hide: an open eye; a hidden item's eye is struck through by its row's style.
    eye: `<path d="M2 12c3-5 6.5-7 10-7s7 2 10 7c-3 5-6.5 7-10 7s-7-2-10-7z"/><circle class="ac" cx="12" cy="12" r="3"/>`,
    disable: `<path d="M8 6.5a7 7 0 1 0 8 0"/><path ${A} d="M12 3v8"/>`,
    padlock: `<rect x="5" y="11" width="14" height="10"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><path ${A} d="M12 15v2"/>`,
    unlock: `<rect x="5" y="11" width="14" height="10"/><path d="M8 11V7a4 4 0 0 1 8 0"/><path ${A} d="M12 15v2"/>`,
    // Materials: a shaded ball, split in two for Fork, struck through for Remove.
    material: `<circle cx="12" cy="12" r="8"/><path ${A} d="M8 9a5 5 0 0 1 4-2"/>`,
    // Left sidebar tabs, as Plasticity's icon tabs: a folder (Outliner), a clock (History), a pie (Materials).
    'tab-outliner': `<path d="M3 6h7l2 2h9v11H3z"/><path ${A} d="M7 12h10M7 15h6"/>`,
    'tab-history': `<circle cx="12" cy="12" r="8"/><path ${A} d="M12 7v5l3 3"/>`,
    // Assets tab: a box on a shelf; packs: a box with an arrow in or out.
    'tab-assets': `<path d="M5 8l7-4 7 4v8l-7 4-7-4z"/><path ${A} d="M5 8l7 4 7-4M12 12v8"/>`,
    // Import texture set: three stacked map sheets with an arrow coming in.
    'texset-load': `<path d="M4 14l8 4 8-4"/><path d="M4 17.5l8 4 8-4"/><path d="M4 10.5l8-4 8 4-8 4z"/><path ${A} d="M12 2v6M9.5 5.5L12 8l2.5-2.5"/>`,
    // Flip normal green: a surface arrow pointing up and its mirror pointing down.
    'normal-flip': `<path d="M4 12h16"/><path ${A} d="M8 9V4M6 6l2-2 2 2"/><path d="M16 15v5M14 18l2 2 2-2"/>`,
    // Online library: a globe with a material sheet coming down from it; more: a chevron down under a row of dots.
    'online-library': `<circle cx="12" cy="10" r="7"/><path d="M5 10h14M12 3c-3 2-3 12 0 14M12 3c3 2 3 12 0 14"/><path ${A} d="M12 15v6M9.5 18.5L12 21l2.5-2.5"/>`,
    'online-more': `<path d="M6 7h.01M12 7h.01M18 7h.01"/><path ${A} d="M7 13l5 5 5-5"/>`,
    'pack-load': `<path d="M4 9l8-4 8 4v7l-8 4-8-4z"/><path ${A} d="M12 3v8M9 8l3 3 3-3"/>`,
    'pack-export': `<path d="M4 9l8-4 8 4v7l-8 4-8-4z"/><path ${A} d="M12 12V3M9 6l3-3 3 3"/>`,
    // Favourites: a star.
    star: `<path ${A} d="M12 4l2.4 5 5.4.7-4 3.7 1 5.4L12 16.2 7.2 18.8l1-5.4-4-3.7 5.4-.7z"/>`,
    'tab-materials': `<circle cx="12" cy="12" r="8"/><path ${A} d="M12 4v8h8"/>`,
    'fork-material': `<circle cx="8" cy="12" r="5"/><circle ${A} cx="16" cy="12" r="5"/>`,
    'remove-material': `<circle cx="12" cy="12" r="8"/><path ${A} d="M5 19L19 5"/>`,
    // Text: a letter T standing on its baseline; the fonts as an A drawn plain, with serifs, and monospaced.
    text: `<path d="M3 21h18"/><path ${A} d="M6 4h12M12 4v14"/>`,
    'font-0': `<path d="M5 20l7-16 7 16M8 14h8"/>`,
    'font-1': `<path d="M6 20l6-15 6 15M8.5 14h7"/><path ${A} d="M3.5 20h5M15.5 20h5M10 5h4"/>`,
    // Your own font: a letter with a little arrow coming in (LOAD FONT), and the letter on a page (MY FONT).
    'font-load': `<path d="M4 20l6-14 6 14M6.5 15h7"/><path ${A} d="M19 3v7M16 7l3 3 3-3"/>`,
    // An installed font: the letter beside a list of others (SYSTEM FONT).
    'font-system': `<path d="M3 20l5-13 5 13M5 15.5h6"/><path ${A} d="M15 7h6M15 11h6M15 15h6M15 19h4"/>`,
    'font-3': `<path d="M4 3h12l4 4v14H4z"/><path ${A} d="M8 18l4-9 4 9M9.5 15h5"/>`,
    'font-2': `<path d="M6 20l6-15 6 15M8.5 14h7"/><path ${A} d="M4 20h4M16 20h4"/><path d="M4 3v2M20 3v2" stroke-dasharray="1 1"/>`,
    // Text alignment: lines lined up on the left, the middle or the right.
    'txalign-left': `<path d="M4 6h16M4 10h10M4 14h16M4 18h8"/><path ${A} d="M3 3v18"/>`,
    'txalign-center': `<path d="M4 6h16M7 10h10M4 14h16M8 18h8"/><path ${A} d="M12 3v18" stroke-dasharray="2 2"/>`,
    'txalign-right': `<path d="M4 6h16M10 10h10M4 14h16M12 18h8"/><path ${A} d="M21 3v18"/>`,
    // Slide Curve CV: a control point moved along its cage (U), back along it, or across it (N).
    slide: `<path d="M3 18L9 8l6 4 6-8" stroke-dasharray="2 2"/><path ${A} d="M9 8h0M5 10.5l8-5M11 4.5l2 1-1 2" stroke-width="2" stroke-linecap="round"/>`,
    'falloff-none': `<path d="M3 19h18"/><path ${A} d="M12 19V7M12 7h0"/>`,
    'falloff-all': `<path d="M3 19h18"/><path ${A} d="M3 18c4 0 5-11 9-11s5 11 9 11"/>`,
    'falloff-selected': `<path d="M3 19h18M7 19v-6M17 19v-6" stroke-dasharray="2 2"/><path ${A} d="M7 13c2 0 3-6 5-6s3 6 5 6"/>`,
    'array-spacing': `<rect x="3" y="9" width="4" height="6"/><rect x="10" y="9" width="4" height="6"/><rect x="17" y="9" width="4" height="6"/><path ${A} d="M5 19h7M5 18v2M12 18v2"/>`,
    'array-extent': `<rect x="3" y="9" width="4" height="6"/><rect x="10" y="9" width="4" height="6"/><rect x="17" y="9" width="4" height="6"/><path ${A} d="M5 19h14M5 18v2M19 18v2"/>`,
    'array-total': `<path d="M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0" stroke-dasharray="2 2"/><path ${A} d="M12 4h0M19 16h0M5 16h0"/><circle ${A} cx="12" cy="4" r="1.5"/><circle ${A} cx="19" cy="16" r="1.5"/><circle ${A} cx="5" cy="16" r="1.5"/>`,
    'array-angle-step': `<path d="M12 12L20 12M12 12l5.7-5.7"/><path ${A} d="M17 12a5 5 0 0 0-1.5-3.5"/><circle cx="20" cy="12" r="1.5"/><circle cx="17.7" cy="6.3" r="1.5"/>`,
    constrain: `<path d="M3 17c3 0 4-10 9-10s6 10 9 10"/><path ${A} d="M9 14l-3 3M15 14l3 3"/><circle ${A} cx="12" cy="7" r="2"/>`,
    // Plasticity's Object snaps: what a snap may lie on.
    'snapon-point': `<path d="M5 18c4-10 10-10 14 0" stroke-dasharray="2 2"/><rect ${A} x="9.5" y="7.5" width="5" height="5"/>`,
    'snapon-edge': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path ${A} d="M4 8l8 4 8-4"/>`,
    'snapon-curve': `<path ${A} d="M3 16c3-9 6-9 9-4s6 5 9-4"/>`,
    'snapon-face': `<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path ${A} d="M4 8l8 4v9l-8-4z"/>`,
    'snapon-axis': `<path d="M12 13V3M12 13l-8 6"/><path ${A} d="M12 13l9 5"/><path d="M10 5l2-2 2 2"/>`,
    'snap-object': `<path d="M4 20L20 4" stroke-dasharray="2 2"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle ${A} cx="12" cy="12" r="3"/>`,
    'snap-end': `<path d="M4 18L16 6"/><rect ${A} x="14" y="4" width="4" height="4"/>`,
    'snap-middle': `<path d="M3 18L21 6"/><path ${A} d="M12 9l2.5 3.5L9.5 15z"/>`,
    'snap-quarter': `<path d="M3 18L21 6"/><path ${A} d="M7.5 15v0M16.5 9v0" stroke-width="3" stroke-linecap="round"/>`,
    'snap-center': `<circle cx="12" cy="12" r="8"/><path ${A} d="M10 12h4M12 10v4"/>`,
    'snap-intersection': `<path d="M4 20L20 4M4 4l16 16"/><path ${A} d="M12 8l4 4-4 4-4-4z"/>`,
    'snap-closest': `<path d="M3 16c4-8 14-8 18 0"/><path ${A} d="M12 10v8M9 21h6"/>`,
    'snap-perpendicular': `<path d="M3 18h18M12 18V5"/><path ${A} d="M12 14h4v4"/>`,
    'snap-tangent': `<circle cx="10" cy="13" r="6"/><path d="M3 7h18"/><circle ${A} cx="10" cy="7" r="1.5"/>`,
    'snap-tantan': `<circle cx="7" cy="14" r="4"/><circle cx="18" cy="15" r="3"/><path d="M3 10l18 2"/><circle ${A} cx="6.5" cy="10" r="1.5"/><circle ${A} cx="18" cy="12" r="1.5"/>`,
    'snap-planes': `<path d="M4 8l8-4 8 4-8 4z" stroke-dasharray="2 2"/><path d="M4 8v8l8 4 8-4V8"/><circle ${A} cx="12" cy="12" r="1.5"/>`,
    'snap-section': `<path d="M3 12h18" stroke-dasharray="2 2"/><rect x="6" y="5" width="12" height="14"/><circle ${A} cx="6" cy="12" r="1.5"/><circle ${A} cx="18" cy="12" r="1.5"/>`,
    'mirror-cut': `<path d="M12 2v20" stroke-dasharray="2 2"/><path d="M4 7h8v10H4z"/><path ${A} d="M12 7h6l2 2v6l-2 2h-6"/>`,
    'mirror-neg': `<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M15 8h5v8h-5z"/><path ${A} d="M9 12H3M3 12l3-3M3 12l3 3"/>`,
    'mirror-none': `<path d="M12 3v18" stroke-dasharray="2 2"/><path ${A} d="M6 15V8M6 8h0"/>`,
    'mirror-u': `<path d="M3 12h18" stroke-dasharray="2 2"/><path ${A} d="M8 9V4M8 4h0M8 15v5M8 20h0"/>`,
    'mirror-v': `<path d="M12 3v18" stroke-dasharray="2 2"/><path ${A} d="M9 16H4M4 16h0M15 16h5M20 16h0"/>`,
    analysis: `<path d="M3 17c4 0 5-8 9-8"/><path d="M12 9c4 0 5 4 9 4" stroke-dasharray="2 2"/><path ${A} d="M12 4v16"/>`,
    'bridge-g2': `<path d="M5 3v8M13 19h8"/><path ${A} d="M5 11c0 5 3 8 8 8"/>`,
    'bridge-chamfer': `<path d="M5 3v8M13 19h8"/><path ${A} d="M5 11l8 8"/>`,
    'wall-pair': `<path d="M4 4v9M10 4v9M14 11v9M20 11v9"/><path ${A} d="M17 3v6M14 6h6"/>`,
    'topo-tris': `<path d="M4 19L12 5l8 14z"/><path ${A} d="M12 5v14M8 12l8 7"/>`,
    'topo-quads': `<path d="M4 5h16v14H4z"/><path ${A} d="M12 5v14M4 12h16"/>`,
    'topo-ngons': `<path ${A} d="M12 3l8 6-3 10H7L4 9z"/>`,
    convex: `<path d="M5 18l3-11 8-2 3 9-6 6z"/><path ${A} d="M8 7l8-2"/>`,
    'patch-fill': `<path d="M4 6l7-3 9 4-2 11-12 2z"/><path ${A} d="M8 9l3-1 4 2-1 5-5 1z"/>`,
    'trim-hole': `<path d="M3 5h18v14H3z" stroke-dasharray="2 2"/><path d="M7 8h10v8H7z"/><path ${A} d="M9 10h6v4H9z"/>`,
    'trim-sheet': `<path d="M3 6h9v12H3z"/><path d="M12 6h9v12h-9" stroke-dasharray="2 2"/><path ${A} d="M12 4v16"/>`,
    'trimwall-both': `<path d="M5 3v8M13 19h8"/><path ${A} d="M5 11c0 5 3 8 8 8"/>`,
    'trimwall-short': `<path d="M5 3v8M5 19h16"/><path ${A} d="M5 11c0 5 3 8 8 8"/>`,
    'trimwall-long': `<path d="M5 3v16M13 19h8"/><path ${A} d="M5 11c0 5 3 8 8 8"/>`,
    'trimwall-none': `<path d="M5 3v16h16"/><path ${A} d="M5 11c0 5 3 8 8 8"/>`,
    'bound-natural': `<path d="M3 20h18"/><path ${A} d="M6 20c1-6 4-10 9-14M12 20c1-5 3-9 7-12"/>`,
    'bound-normal': `<path d="M3 20h18"/><path ${A} d="M7 20V5M15 20V5"/>`,
    'bound-next': `<path d="M3 20h18"/><path ${A} d="M7 20V5"/><path d="M15 20c0-6 2-10 5-14" stroke-dasharray="2 2"/>`,
    'bound-adjacent': `<path d="M3 20h18M3 20l4-15M21 20l-3-15"/><path ${A} d="M10 20l1-15M14 20l1-15"/>`,
    'solver-constrained': `<path d="M3 18c4 0 6-10 10-10"/><path ${A} d="M13 8h8"/><circle cx="13" cy="8" r="1.5"/>`,
    'solver-collinear': `<path d="M3 12h18" stroke-dasharray="2 2"/><circle ${A} cx="5" cy="12" r="1.5"/><circle ${A} cx="12" cy="12" r="1.5"/><circle ${A} cx="19" cy="12" r="1.5"/><path d="M5 5v14M19 5v14"/>`,
    'bound-skew': `<path d="M3 20h18"/><path d="M6 20V6" stroke-dasharray="2 2"/><path ${A} d="M6 20l-3-13M18 20l3-13"/><path d="M6 11a6 6 0 0 0-2-1"/>`,
    'slide-u': `<path d="M4 16L20 8" stroke-dasharray="2 2"/><path ${A} d="M8 14l8-4M13 9l3 1-1 3"/>`,
    'slide-back': `<path d="M4 16L20 8" stroke-dasharray="2 2"/><path ${A} d="M16 10l-8 4M11 15l-3-1 1-3"/>`,
    'slide-v': `<path d="M8 4L16 20" stroke-dasharray="2 2"/><path ${A} d="M10 8l4 8M11 14l3 2 1-3"/>`,
    'slide-vback': `<path d="M8 4L16 20" stroke-dasharray="2 2"/><path ${A} d="M14 16l-4-8M13 10l-3-2-1 3"/>`,
    'slide-n': `<path d="M4 16L20 8" stroke-dasharray="2 2"/><path ${A} d="M12 12l-3-6M7 8l2-2 2 1"/>`,
    // UI consistency pass (2026-12-11): options that were still text-only chips.
    live: `<path d="M9 15l6-6"/><path d="M11 6l1-1a4.2 4.2 0 0 1 6 6l-1 1M13 18l-1 1a4.2 4.2 0 0 1-6-6l1-1"/><circle ${A} cx="19.5" cy="19.5" r="1.8"/>`,
    concave: `<path d="M4 6v12h16V6"/><path ${A} d="M4 6c4 6 12 6 16 0"/>`,
    'conv-any': `<path d="M3 15c3-8 6-8 9 0s6 8 9 0"/><path ${A} d="M3 20h18"/>`,
    planar: `<path d="M3 16l7-4 11 4-7 4z"/><path ${A} d="M6 8h12"/>`,
    'through-all': `<path d="M5 5h14v14H5z"/><path ${A} d="M12 1v22M9.5 20.5L12 23l2.5-2.5"/>`,
    'extend-arc': `<path d="M4 18h8"/><path ${A} d="M12 18a8 8 0 0 0 8-8" stroke-dasharray="2 2"/>`,
    asymmetric: `<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M10 7H5v10h5"/><path ${A} d="M14 9h6v6h-6"/>`,
    perp: `<path d="M3 19h18"/><path ${A} d="M12 19V5M12 15h4v4"/>`,
    'solver-xnurbs': `<path d="M4 4h16v16H4z"/><path ${A} d="M4 12c4-5 12 5 16 0M12 4c-5 4 5 12 0 16"/>`,
    'new-body': `<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path ${A} d="M12 9v6M9 12h6"/>`,
    repeat: `<path d="M5 12a7 7 0 0 1 12-5l2 2M19 12a7 7 0 0 1-12 5"/><path ${A} d="M19 4v5h-5"/>`,
    key: `<circle cx="8" cy="12" r="4"/><path ${A} d="M12 12h9M18 12v3M21 12v2"/>`,
    play: `<path ${A} d="M8 5l11 7-11 7z"/>`,
    stop: `<rect ${A} x="6" y="6" width="12" height="12"/>`,
    reset: `<path d="M5 12a7 7 0 1 0 2-5"/><path ${A} d="M4 4v4h4"/>`,
    cancel: `<path ${A} d="M6 6l12 12M18 6L6 18"/>`,
    check: `<path ${A} d="M5 12l5 5 9-10"/>`,
    // A caution mark: a triangle with a stroke and a dot (Measure Continuity, a level that nearly holds).
    warning: `<path ${A} d="M12 4l9 16H3z"/><path ${A} d="M12 10v5"/><circle cx="12" cy="17.6" r="0.6" fill="currentColor" stroke="none"/>`,
    preferences: `<circle cx="12" cy="12" r="3"/><path ${A} d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>`,
    'guide-pick': `<path d="M4 20c2-8 6-12 16-14"/><path ${A} d="M13 13l7 2.5-3 1.2-1.2 3z"/>`,
    clear: `<path d="M4 20c2-8 6-12 16-14" stroke-dasharray="2 2"/><path ${A} d="M14 14l5 5M19 14l-5 5"/>`,
    fair: `<path d="M3 15c3-9 6 6 9-2s6 5 9-3" stroke-dasharray="2 2"/><path ${A} d="M3 16c6-6 12-6 18-4"/>`,
    closest: `<path d="M3 16c6-6 12-6 18-4"/><circle ${A} cx="7" cy="9" r="1.2"/><circle ${A} cx="13" cy="15" r="1.2"/><circle ${A} cx="18" cy="8" r="1.2"/>`,
    'faces-single': `<path ${A} d="M4 6h16v12H4z"/>`,
    'faces-minimal': `<path d="M4 6h16v12H4z"/><path ${A} d="M12 6v12"/>`,
    'faces-quality': `<path d="M4 6h16v12H4z"/><path ${A} d="M9.3 6v12M14.7 6v12M4 12h16"/>`,
    'end-start': `<path d="M5 18c4-10 10-12 14-12"/><circle ${A} cx="5" cy="18" r="2"/>`,
    'end-end': `<path d="M5 18c4-10 10-12 14-12"/><circle ${A} cx="19" cy="6" r="2"/>`,
    'opt-centre': `<rect x="4" y="6" width="16" height="12"/><path ${A} d="M12 9v6M9 12h6"/>`,
    'opt-square': `<rect x="5" y="5" width="14" height="14"/><path ${A} d="M5 19L19 5"/>`,
    'opt-vertical': `<path d="M4 20h16"/><path ${A} d="M12 20V4M9.5 6.5L12 4l2.5 2.5"/>`,
    swap: `<path d="M8 4v16M16 20V4"/><path ${A} d="M5 7l3-3 3 3M13 17l3 3 3-3"/>`,
    'quality-auto': `<path d="M4 18h16"/><path ${A} d="M6 18l6-12 6 12M8.5 13h7"/>`,
    'quality-high': `<path d="M4 20h16"/><path ${A} d="M7 20v-6M12 20V9M17 20v-4" /><path d="M17 16v-9" stroke-dasharray="2 2"/>`,
    'quality-max': `<path d="M4 20h16"/><path ${A} d="M7 20v-8M12 20V8M17 20V4"/>`,
    'face-top': `<path d="M4 8l8 4 8-4M12 12v8M4 8v8l8 4 8-4V8"/><path ${A} d="M4 8l8-4 8 4-8 4z"/>`,
    'face-front': `<path d="M4 8l8-4 8 4-8 4M20 8v8l-8 4"/><path ${A} d="M4 8l8 4v8l-8-4z"/>`,
    'face-right': `<path d="M12 12L4 8l8-4 8 4M4 8v8l8 4"/><path ${A} d="M12 12l8-4v8l-8 4z"/>`,
    'face-bottom': `<path d="M4 8l8-4 8 4v8M4 8v8M4 8l8 4 8-4M12 12v8"/><path ${A} d="M4 16l8 4 8-4" /><path ${A} d="M4 16l8-4 8 4" stroke-dasharray="2 2"/>`,
    'face-back': `<path d="M4 8l8 4 8-4M12 12v8M4 8v8l8 4 8-4"/><path ${A} d="M12 4l8 4v8" /><path ${A} d="M12 4v8l8 4" stroke-dasharray="2 2"/>`,
    'face-left': `<path d="M4 8l8 4 8-4M12 12v8M20 8v8l-8 4-8-4"/><path ${A} d="M12 4L4 8v8"/><path ${A} d="M12 4v8l-8 4" stroke-dasharray="2 2"/>`,
    // Studio instruments: the lens dial and the key light's ball.
    lens: `<circle cx="12" cy="12" r="8.5"/><circle ${A} cx="12" cy="12" r="3.5"/><path d="M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5"/>`,
    'key-light': `<circle cx="11" cy="14" r="6.5"/><circle ${A} cx="17.5" cy="6.5" r="2"/><path ${A} d="M17.5 1.8v1.4M22.2 6.5h-1.4M20.8 3.2l-1 1"/>`,
    isolate: `<rect x="3" y="5" width="18" height="14" stroke-dasharray="2 2"/><rect ${A} x="8" y="8" width="8" height="8"/>`,
    'plane-face': `<path d="M3 15l7-4 11 4-7 4z"/><path ${A} d="M6 11l6-3 8 3-6 3z"/>`,
    'plane-view': `<path d="M4 6h16v12H4z" stroke-dasharray="2 2"/><path ${A} d="M7 9h10v6H7z"/>`,
    'plane-point': `<path d="M3 8h14l4 8H7z"/><path ${A} d="M12 12h0M12 12V3"/>`,
    'plane-world': `<path d="M2 16l10-5 10 5-10 5z"/><path ${A} d="M12 16V4M12 16l8-4"/>`,
    'plane-save': `<path d="M2 15l8-4 12 4-8 4z"/><path ${A} d="M16 3v7l2-1.5 2 1.5V3z"/>`,
};

/** The icon for `name` as an inline SVG, or '' when there is none. */
export function icon(name) {
    const body = ICONS[name];
    return body ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>` : '';
}

export const iconNames = () => Object.keys(ICONS);
