// MCP draw_curve: a drawn curve from coordinates, the same records the drawing tools commit.
// Points come in the user's axes (mm, x right, y back, z up); the model is y-up, so user
// [x, y, z] is model [x, z, -y]. Curves at one height become flat curves on a plane at that
// height (a closed one is a region, ready for Extrude); others go as 3D NURBS curves.
import { drawnCurve3d } from '../draw3d.js';

const num3 = (p, what) => {
    if (!Array.isArray(p) || p.length < 2 || p.length > 3 || p.some(v => typeof v !== 'number' || !Number.isFinite(v))) throw new Error(`${what} must be [x, y, z] in mm`);
    return [p[0], p[1], p[2] ?? 0];
};
const toModel = ([x, y, z]) => [x, z, -y];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const l = Math.hypot(...v); if (!(l > 1e-12)) throw new Error('the normal has no length'); return v.map(c => c / l); };

export const DRAW_CURVE_SCHEMA = {
    type: 'object',
    properties: {
        kind: { type: 'string', enum: ['line', 'spline', 'cv', 'circle'], description: 'line: straight segments through the points; spline: a smooth curve through them; cv: a control-point curve; circle: center, radius and normal' },
        points: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: 'points [x, y, z] in mm, in order (line, spline, cv)' },
        closed: { type: 'boolean', description: 'join the last point back to the first; a closed flat curve is a region Extrude takes' },
        center: { type: 'array', items: { type: 'number' }, description: 'circle: its centre [x, y, z]' },
        radius: { type: 'number', description: 'circle: its radius in mm' },
        normal: { type: 'array', items: { type: 'number' }, description: 'circle: the direction its plane faces, default [0, 0, 1] (lying flat)' },
    },
    required: ['kind'],
};

/**
 * The curve record for a draw_curve call and the history label it goes under.
 * Throws with a reason the client can read when the arguments do not make a curve.
 */
export function mcpCurve(args = {}) {
    const kind = args.kind;
    if (kind === 'circle') {
        const c = num3(args.center ?? [0, 0, 0], 'center'), r = args.radius;
        if (!(typeof r === 'number' && r > 1e-6)) throw new Error('the circle needs a radius above 0');
        const n = unit(toModel(num3(args.normal ?? [0, 0, 1], 'normal')));
        const x = unit(cross(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n));
        return { curve: { origin: toModel(c), x, normal: n, kind: 'circle', center: [0, 0], radius: r }, label: `CIRCLE ⌀ ${(2 * r).toFixed(2)}` };
    }
    if (kind !== 'line' && kind !== 'spline' && kind !== 'cv') throw new Error('kind must be line, spline, cv or circle');
    const pts = (Array.isArray(args.points) ? args.points : []).map((p, i) => num3(p, `point ${i + 1}`));
    const closed = !!args.closed, least = closed ? 3 : 2;
    if (pts.length < least) throw new Error(`a ${closed ? 'closed ' : ''}${kind} needs ${least} points or more`);
    // One height: a flat curve on the plane at that height. Plane axes u = x, v = y, up = z.
    const z0 = pts[0][2], level = pts.every(p => Math.abs(p[2] - z0) < 1e-9);
    const shape = drawnCurve3d(kind, pts.map(p => [p[0], p[1], level ? 0 : p[2]]), closed);
    const what = kind === 'spline' ? 'SPLINE' : kind === 'cv' ? 'CV CURVE' : closed ? 'POLYGON' : 'LINE';
    return {
        curve: { origin: toModel([0, 0, level ? z0 : 0]), x: [1, 0, 0], normal: [0, 1, 0], ...shape },
        label: `${what} ×${pts.length}${closed ? ' CLOSED' : ''}${level ? '' : ' 3D'}`,
    };
}
