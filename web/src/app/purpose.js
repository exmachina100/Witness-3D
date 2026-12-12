// Find a command by what it does, not by its name: "round corner" finds Fillet, "make hole" finds
// Hole and Boolean. Each command has a few plain words for its purpose; the palette matches them
// after the names, so a name always wins. Also the recent-command list the palette shows first.

/** Purpose words for each palette action (lower case). */
export const PURPOSE = {
    'tool:fillet': 'round corner edge soften blend radius chamfer bevel',
    'tool:fillet-curve': 'round corner curve radius chamfer',
    'tool:extrude': 'pull push raise height thicken profile pad boss',
    'tool:pushpull': 'pull push face raise lower',
    'tool:boolean': 'join add union subtract cut remove difference intersect combine merge hole',
    'tool:offset': 'move face push pull inset grow shrink',
    'tool:revolve': 'spin turn lathe around axis rotate profile',
    'tool:loft': 'blend between profiles skin sections connect',
    'tool:sweep': 'follow path rail profile along curve',
    'tool:box': 'cube block brick',
    'tool:center-box': 'cube block from center',
    'tool:box3': 'cube block three points',
    'tool:cylinder': 'tube rod round bar disc',
    'tool:sphere': 'ball round globe',
    'tool:shell': 'hollow wall thickness empty inside thin',
    'tool:mirror': 'reflect symmetry flip copy other side',
    'tool:rect-array': 'repeat copy grid pattern rows columns linear',
    'tool:radial-array': 'repeat copy circle pattern around polar',
    'tool:curve-array': 'repeat copy along curve path pattern',
    'tool:hole': 'drill bore screw mount counterbore',
    'tool:remove-face': 'delete face heal close defeature',
    'tool:cut': 'split slice divide separate knife',
    'tool:imprint': 'mark draw on face split face scribe',
    'tool:project': 'drop curve on surface shadow silhouette',
    'tool:bridge-surface': 'connect surfaces fill gap blend sheets',
    'tool:extend-sheet': 'make surface longer grow edge lengthen',
    'tool:thicken': 'give thickness sheet to solid wall',
    'tool:pipe': 'tube wire cable along curve handle rail',
    'tool:patch': 'fill hole close cap cover surface',
    'tool:draft': 'taper angle mould slope tilt face',
    'tool:offset-curve': 'parallel curve inset outline distance',
    'tool:bridge': 'connect curves blend join gap',
    'tool:move': 'translate shift position drag',
    'tool:rotate': 'turn spin angle tilt',
    'tool:scale': 'resize size bigger smaller stretch grow shrink',
    duplicate: 'copy clone again',
    delete: 'remove erase',
    hide: 'invisible conceal',
    isolate: 'show only alone solo',
    group: 'collect folder organise together',
    lock: 'protect freeze',
    join: 'connect merge curves sheets sew stitch',
    trim: 'cut curve remove part shorten',
    explode: 'break apart separate pieces',
    'unjoin:faces': 'separate split faces apart detach',
    rebuild: 'simplify refit clean curve points',
    'measure:distance': 'length how far size dimension ruler',
    'measure:radius': 'how round size of arc circle diameter',
    'measure:continuity': 'smooth check tangent seam quality',
    dimension: 'change size edit length driving',
    text: 'letters words write label engrave',
    section: 'cut view inside cross slice look',
    'export:step': 'save send cad file',
    'export:mesh': 'save stl obj print 3d printer glb',
    'export:drawing': 'save 2d views dxf svg sheet',
    'import:step': 'open load read file bring in',
    align: 'line up same level edge centre center middle',
    distribute: 'space evenly equal gaps spread',
    'draw:rect': 'rectangle square box outline rounded corner',
    'draw:circle': 'round ring disc',
    'draw:line': 'straight segment polyline',
    'draw:spline': 'free curve smooth through points',
    'draw:polygon': 'hexagon triangle sides regular',
    slot: 'long hole groove rounded ends',
    square: 'four sided surface fill between edges',
    'match-face': 'make surfaces meet smooth continuity',
    unwrap: 'flatten unfold surface',
    'remove-fillets': 'delete rounds sharp corners again defeature',
    'select:open-curves': 'find gaps not closed',
    'select:closed-curves': 'find loops profiles regions',
    'export:turntable': 'spin video rotate record animation movie',
    blueprint: 'drawing sheet views trace reference car plan scale orthographic three view',
    'blueprint:job': 'ai build car body from drawing stages job guided model surface',
};

const words = text => String(text).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1);

/**
 * How well `query` fits the purpose of `action`: the share of the query's words that start a
 * purpose word (0 to 1). 1 means every word fits.
 */
export function purposeFit(query, action) {
    const q = words(query), p = words(PURPOSE[action] ?? '');
    if (!q.length || !p.length) return 0;
    return q.filter(w => p.some(x => x.startsWith(w) || (w.length > 3 && w.startsWith(x)))).length / q.length;
}

/** The recent list with `action` put first, at most `max` long. */
export function withRecent(recent, action, max = 6) {
    return [action, ...recent.filter(a => a !== action)].slice(0, max);
}

/**
 * Fields start with the last value (Preferences › Commands): which of a tool's number fields to
 * keep after a command that was kept. `start` and `end` are { field id: value } when the command
 * started and ended; a field the user changed is kept. Returns the tool's new remembered values.
 */
export function keptValues(remembered = {}, start = {}, end = {}) {
    const out = { ...remembered };
    for (const [id, v] of Object.entries(end)) if (id in start && v !== start[id] && v !== '' && Number.isFinite(parseFloat(v))) out[id] = v;
    return out;
}
