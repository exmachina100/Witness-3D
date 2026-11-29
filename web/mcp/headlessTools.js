// Modelling tools for the MCP server when no app is attached: the same tool names and arguments as
// the app's registry (web/src/app/tools.js) where they can run without a viewport, on a LocalBackend
// in node. Each finishes straight away as one undo step; there is no preview to adjust.
//
// Coordinates are the user's, as in the app: x right, y back, z up, millimetres. The kernel's model
// is y up, so points and directions are turned on the way in and out (App.js toUser/fromUser).

import { CLASS_A, HIGHLIGHT_KINK } from '../src/seamCheck.js';
import { FIT_TOLERANCE } from '../src/classAFit.js';
import { tool as registryTool } from '../src/app/tools.js';

export const toUser = ([x, y, z]) => [x, 0 - z, y];
export const fromUser = ([x, y, z]) => [x, z, 0 - y];
const DEG = Math.PI / 180;
const r2 = v => Math.round(v * 100) / 100;
const AXIS = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

const vec3 = describe => ({ type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: describe });
const int = describe => ({ type: 'integer', description: describe });
const summary = id => registryTool(id)?.summary ?? '';

/** Bodies as the AI sees them: faces and edges by number and ref, points in user coordinates. */
export function describeBodies(list) {
    const P = (a, i) => toUser([a[i], a[i + 1], a[i + 2]]).map(r2);
    return list.map(b => {
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < b.positions.length; i += 3) P(b.positions, i).forEach((c, k) => { lo[k] = Math.min(lo[k], c); hi[k] = Math.max(hi[k], c); });
        const out = { id: b.id, kind: b.sheet ? 'sheet' : 'solid', volume_mm3: r2(b.volume ?? 0), box: { min: lo, max: hi } };
        out.faces = (b.facePlanes ?? []).map((p, n) => p
            ? { face: n, ref: b.faceRefs?.[n], flat: true, normal: toUser(p.normal).map(r2), point: toUser(p.origin).map(r2) }
            : { face: n, ref: b.faceRefs?.[n], flat: false });
        if (b.edges.length <= 300) out.edges = b.edges.map((e, n) => {
            let length = 0;
            for (let i = 3; i < e.length; i += 3) length += Math.hypot(e[i] - e[i - 3], e[i + 1] - e[i - 2], e[i + 2] - e[i - 1]);
            const k = Math.floor(e.length / 6) * 3;
            return { edge: n, ref: b.edgeRefs?.[n], from: P(e, 0), to: P(e, e.length - 3), middle: P(e, k), length_mm: r2(length), ...(e.length > 6 && { curved: true }) };
        });
        else out.edges = `${b.edges.length} edges (too many to list)`;
        return out;
    });
}

/** Edge or face numbers from `numbers` or `refs` on one body. */
function pick(s, body, numbers, refs, what) {
    const b = s.scene.find(x => x.id === body);
    if (!b) throw new Error(`there is no body ${body}`);
    const all = what === 'edge' ? b.edgeRefs : b.faceRefs;
    const out = numbers ?? (refs ?? []).map(r => { const n = all?.indexOf(r) ?? -1; if (n < 0) throw new Error(`body ${body} has no ${what} ref ${r}`); return n; });
    const count = what === 'edge' ? b.edges.length : b.facePlanes.length;
    for (const n of out) if (!Number.isInteger(n) || n < 0 || n >= count) throw new Error(`body ${body} has no ${what} ${n}`);
    return out;
}

/** A frame for a primitive: at a user point on a plane square to `normal` (default the ground, z up). */
function frame(at = [0, 0, 0], normal = [0, 0, 1]) {
    const n = fromUser(normal), l = Math.hypot(...n);
    if (!(l > 1e-9)) throw new Error('the plane normal has no direction');
    const nn = n.map(v => v / l);
    // The plane's first direction: user x, unless the plane faces along x.
    const x = Math.abs(nn[0]) > 0.9 ? [0, 0, -1] : [1, 0, 0];
    return { origin: fromUser(at), x, normal: nn };
}

const made = (before, list) => list.filter(b => !before.has(b.id)).map(b => b.id);

/**
 * The tools. `run(s, args)` changes the model through `s.backend` and reports the new scene with
 * `s.committed`, as labsTools.js does.
 */
export const MODEL_TOOLS = [
    {
        name: 'describe_model',
        description: 'List the bodies in the model: id, solid or sheet, volume, bounding box, every face (number, ref, and for flat ones the normal and a point) and every edge (number, ref, ends, middle, length). Coordinates are millimetres, x right, y back, z up. Call this first to find body, face and edge numbers.',
        input_schema: { type: 'object', properties: {} },
        async run(s) {
            const list = s.scene.length ? s.scene : (await s.backend.bodies?.()) ?? [];
            return {
                bodies: describeBodies(list),
                targets: { gap_mm: CLASS_A.g0, angle_deg: CLASS_A.g1, g2_pct: CLASS_A.g2, g3_pct: CLASS_A.g3, highlight_deg: HIGHLIGHT_KINK, fit_mm: FIT_TOLERANCE },
            };
        },
    },
    {
        name: 'box',
        description: `${summary('box')} Here: a box with one corner at \`at\`, sized along x, y and the plane normal (default z up).`,
        input_schema: { type: 'object', properties: { at: vec3('the corner, default the origin'), normal: vec3('the plane the box stands on, by its normal; default [0,0,1]'), width: { type: 'number', description: 'size along x (mm); negative goes the other way' }, depth: { type: 'number', description: 'size along y (mm)' }, height: { type: 'number', description: 'height along the normal (mm)' } }, required: ['width', 'depth', 'height'] },
        async run(s, a) {
            const before = new Set(s.scene.map(b => b.id));
            const f = frame(a.at, a.normal);
            // A y-back user depth runs along the frame's second direction, which is n × x.
            const { id, scene } = await s.backend.commitPrimitive({ kind: 'box', frame: f, width: a.width, depth: a.depth, height: a.height, op: 'new' });
            await s.committed(scene, 'box', id);
            return { made: made(before, scene), body: id };
        },
    },
    {
        name: 'cylinder',
        description: summary('cylinder') + ' Here: standing on `at`, along the normal (default z up).',
        input_schema: { type: 'object', properties: { at: vec3('the centre of the base, default the origin'), normal: vec3('the axis direction, default [0,0,1]'), radius: { type: 'number' }, height: { type: 'number' } }, required: ['radius', 'height'] },
        async run(s, a) {
            const before = new Set(s.scene.map(b => b.id));
            const { id, scene } = await s.backend.commitPrimitive({ kind: 'cylinder', frame: frame(a.at, a.normal), radius: a.radius, height: a.height, op: 'new' });
            await s.committed(scene, 'cylinder', id);
            return { made: made(before, scene), body: id };
        },
    },
    {
        name: 'sphere',
        description: summary('sphere'),
        input_schema: { type: 'object', properties: { at: vec3('the centre, default the origin'), radius: { type: 'number' } }, required: ['radius'] },
        async run(s, a) {
            const before = new Set(s.scene.map(b => b.id));
            const { id, scene } = await s.backend.commitPrimitive({ kind: 'sphere', center: fromUser(a.at ?? [0, 0, 0]), radius: a.radius, op: 'new' });
            await s.committed(scene, 'sphere', id);
            return { made: made(before, scene), body: id };
        },
    },
    {
        name: 'boolean',
        description: summary('boolean'),
        input_schema: { type: 'object', properties: { target: int('the body to change'), tools: { type: 'array', items: { type: 'integer' }, description: 'the tool bodies' }, op: { type: 'string', enum: ['union', 'difference', 'intersect', 'slice'] }, keepTools: { type: 'boolean' } }, required: ['target', 'tools'] },
        async run(s, a) {
            const before = new Set(s.scene.map(b => b.id));
            const { scene } = await s.backend.commitBoolean({ target: a.target, tools: a.tools, op: a.op ?? 'union', keepTools: !!a.keepTools });
            await s.committed(scene, `boolean ${a.op ?? 'union'}`, a.target);
            return { body: a.target, made: made(before, scene), bodies: scene.map(b => b.id) };
        },
    },
    {
        name: 'fillet',
        description: summary('fillet') + ' Give the edges by number (edges) or ref (edge_refs).',
        input_schema: { type: 'object', properties: { body: int('the body'), edges: { type: 'array', items: { type: 'integer' } }, edge_refs: { type: 'array', items: { type: 'integer' } }, distance: { type: 'number', description: 'radius; negative makes a chamfer of that distance' }, angle: { type: 'number', description: 'chamfer angle in degrees, default 45' } }, required: ['body', 'distance'] },
        async run(s, a) {
            const edges = pick(s, a.body, a.edges, a.edge_refs, 'edge');
            if (!edges.length) throw new Error('give the edges to fillet');
            if (!a.distance) throw new Error('the distance must not be zero');
            const chamfer = a.distance < 0;
            const { scene } = await s.backend.commitBlend({ body: a.body, edges, size: Math.abs(a.distance), kind: chamfer ? 'chamfer' : 'round', angle: (a.angle ?? 45) * DEG });
            await s.committed(scene, chamfer ? 'chamfer' : 'fillet', a.body);
            return { body: a.body, edges: edges.length };
        },
    },
    {
        name: 'offset',
        description: summary('offset') + ' Give the faces by number (faces) or ref (face_refs).',
        input_schema: { type: 'object', properties: { body: int('the body'), faces: { type: 'array', items: { type: 'integer' } }, face_refs: { type: 'array', items: { type: 'integer' } }, distance: { type: 'number' }, angle: { type: 'number', description: 'degrees, default 0' } }, required: ['body', 'distance'] },
        async run(s, a) {
            const faces = pick(s, a.body, a.faces, a.face_refs, 'face');
            const { scene } = await s.backend.commitOffset({ body: a.body, faces, distance: a.distance, angle: (a.angle ?? 0) * DEG });
            await s.committed(scene, 'offset face', a.body);
            return { body: a.body, faces: faces.length };
        },
    },
    {
        name: 'shell',
        description: summary('shell') + ' Give the open faces by number (faces) or ref (face_refs).',
        input_schema: { type: 'object', properties: { body: int('the body'), faces: { type: 'array', items: { type: 'integer' } }, face_refs: { type: 'array', items: { type: 'integer' } }, thickness: { type: 'number' } }, required: ['body', 'thickness'] },
        async run(s, a) {
            const faces = pick(s, a.body, a.faces, a.face_refs, 'face');
            const { scene } = await s.backend.commitShell({ body: a.body, faces, thickness: a.thickness });
            await s.committed(scene, 'hollow', a.body);
            return { body: a.body };
        },
    },
    {
        name: 'move',
        description: 'Move bodies by an offset (mm, x right, y back, z up).',
        input_schema: { type: 'object', properties: { bodies: { type: 'array', items: { type: 'integer' } }, offset: vec3('how far') }, required: ['bodies', 'offset'] },
        async run(s, a) {
            const { scene } = await s.backend.commitMotion({ bodies: a.bodies, offset: fromUser(a.offset) });
            await s.committed(scene, 'move', a.bodies[0]);
            return { bodies: a.bodies };
        },
    },
    {
        name: 'rotate',
        description: 'Turn bodies about an axis through a pivot (degrees, right-handed).',
        input_schema: { type: 'object', properties: { bodies: { type: 'array', items: { type: 'integer' } }, angle: { type: 'number' }, axis: { type: 'string', enum: ['x', 'y', 'z'] }, pivot: vec3('a point on the axis, default the origin') }, required: ['bodies', 'angle'] },
        async run(s, a) {
            const { scene } = await s.backend.commitMotion({ bodies: a.bodies, angle: a.angle * DEG, axis: fromUser(AXIS[a.axis ?? 'z']), pivot: fromUser(a.pivot ?? [0, 0, 0]) });
            await s.committed(scene, 'rotate', a.bodies[0]);
            return { bodies: a.bodies };
        },
    },
    {
        name: 'scale',
        description: 'Scale bodies evenly about a pivot.',
        input_schema: { type: 'object', properties: { bodies: { type: 'array', items: { type: 'integer' } }, factor: { type: 'number' }, pivot: vec3('the fixed point, default the origin') }, required: ['bodies', 'factor'] },
        async run(s, a) {
            const { scene } = await s.backend.commitMotion({ bodies: a.bodies, scale: a.factor, pivot: fromUser(a.pivot ?? [0, 0, 0]) });
            await s.committed(scene, 'scale', a.bodies[0]);
            return { bodies: a.bodies };
        },
    },
    {
        name: 'mirror',
        description: summary('mirror'),
        input_schema: { type: 'object', properties: { bodies: { type: 'array', items: { type: 'integer' } }, axis: { type: 'string', enum: ['x', 'y', 'z'] }, position: { type: 'number' }, join: { type: 'boolean' } }, required: ['bodies'] },
        async run(s, a) {
            const before = new Set(s.scene.map(b => b.id));
            const n = AXIS[a.axis ?? 'x'], at = n.map(v => v * (a.position ?? 0));
            const { scene } = await s.backend.commitMirror({ bodies: a.bodies, origin: fromUser(at), normal: fromUser(n), join: !!a.join });
            await s.committed(scene, 'mirror', a.bodies[0]);
            return { made: made(before, scene) };
        },
    },
    {
        name: 'rect-array',
        description: summary('rect-array'),
        input_schema: { type: 'object', properties: { bodies: { type: 'array', items: { type: 'integer' } }, counts: vec3('how many along x, y, z'), spacing: vec3('distance between neighbours along x, y, z'), join: { type: 'boolean' } }, required: ['bodies', 'counts'] },
        async run(s, a) {
            const before = new Set(s.scene.map(b => b.id));
            const sp = a.spacing ?? [30, 30, 30];
            const steps = [0, 1, 2].map(i => fromUser(AXIS['xyz'[i]].map(v => v * sp[i])));
            const { scene } = await s.backend.commitArray({ bodies: a.bodies, spec: { kind: 'rectangular', counts: a.counts, steps }, join: !!a.join });
            await s.committed(scene, 'array', a.bodies[0]);
            return { made: made(before, scene) };
        },
    },
    {
        name: 'radial-array',
        description: summary('radial-array'),
        input_schema: { type: 'object', properties: { bodies: { type: 'array', items: { type: 'integer' } }, count: { type: 'integer' }, angle: { type: 'number', description: 'degrees, default 360' }, axis: { type: 'string', enum: ['x', 'y', 'z'] }, pivot: vec3('a point on the axis, default the origin'), join: { type: 'boolean' } }, required: ['bodies', 'count'] },
        async run(s, a) {
            const before = new Set(s.scene.map(b => b.id));
            const spec = { kind: 'radial', count: a.count, angle: (a.angle ?? 360) * DEG, axis: fromUser(AXIS[a.axis ?? 'z']), pivot: fromUser(a.pivot ?? [0, 0, 0]) };
            const { scene } = await s.backend.commitArray({ bodies: a.bodies, spec, join: !!a.join });
            await s.committed(scene, 'radial array', a.bodies[0]);
            return { made: made(before, scene) };
        },
    },
    {
        name: 'delete',
        description: 'Delete bodies by id.',
        input_schema: { type: 'object', properties: { bodies: { type: 'array', items: { type: 'integer' } } }, required: ['bodies'] },
        async run(s, a) {
            const scene = await s.backend.deleteBodies(a.bodies);
            await s.committed(scene, 'delete', null);
            return { bodies: scene.map(b => b.id) };
        },
    },
];

/** The tool names that need the app (its viewport, drawn curves or a live preview) and so are missing here. */
export const APP_ONLY = ['run_command', 'list_commands', 'select', 'keep', 'discard', 'screenshot', 'set_view'];
