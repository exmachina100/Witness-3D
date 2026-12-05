// Move Face and Offset Face in the browser build for the faces a ball or a round hole leaves on a
// body: a dimple a sphere cut into a block, a ball joined onto one, a hole bored right through. The
// desktop moves any face with OCCT's BRepTools_Modification (w3d_move_faces), which opencascade.js
// lacks; here the faces are taken off (removeFace.js closes the gap) and the body is cut, or joined,
// again by the whole sphere or cylinder they lie on, moved or resized. As in Plasticity, the faces
// round them follow: the block's top re-trims round the moved dimple.

import { boolean, bounds, numbered, oc, volume } from './Kernel.js';
import { removeFaces } from './removeFace.js';

const v = p => [p.X(), p.Y(), p.Z()];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((x, k) => x - b[k]);
const add = (a, b) => a.map((x, k) => x + b[k]);
const mul = (a, s) => a.map(x => x * s);
const unit = a => { const l = Math.hypot(...a) || 1; return mul(a, 1 / l); };

/** A point on a face: the middle of its parameters. */
function middle(face) {
    const o = oc();
    const { UMin, UMax, VMin, VMax } = o.BRepTools.UVBounds(face, 0, 0, 0, 0);
    return v(new o.BRepAdaptor_Surface(face, true).Value((UMin + UMax) / 2, (VMin + VMax) / 2));
}

/** Where `p` lies against the solid, 'in' or 'out' (this opencascade.js has no solid classifier; the
 *  distance query flags a point inside a solid as its inner solution). */
function where(shape, p) {
    const o = oc();
    const point = new o.BRepBuilderAPI_MakeVertex(new o.gp_Pnt(...p)).Shape();
    // Asked of each solid itself: a compound's distance has no inside.
    return numbered(shape, 'TopAbs_SOLID').some(solid => { const d = new o.BRepExtrema_DistShapeShape(point, o.TopoDS.Solid(solid)); return d.IsDone() && d.InnerSolution(); }) ? 'in' : 'out';
}

/**
 * The sphere or through-cylinder the faces `faceNos` lie on, and whether it was cut out of the body
 * (dent) or joined onto it; null when they are not all on one such surface (the caller says why).
 */
export function featureOf(shape, faceNos) {
    const o = oc(), T = o.GeomAbs_SurfaceType;
    const all = numbered(shape, 'TopAbs_FACE').map(f => o.TopoDS.Face(f));
    const picked = [...new Set(faceNos)];
    if (!picked.length || picked.some(n => !all[n])) return null;
    const surfaces = picked.map(n => new o.BRepAdaptor_Surface(all[n], true));
    const type = surfaces[0].GetType();
    const box = bounds(shape), size = box.getSize(new (box.min.constructor)()).length() || 1;
    const p = middle(all[picked[0]]);
    if (type === T.GeomAbs_Sphere) {
        const s = surfaces[0].Sphere(), centre = v(s.Location()), radius = s.Radius();
        if (surfaces.some(x => x.GetType() !== type || Math.abs(x.Sphere().Radius() - radius) > 1e-6 || x.Sphere().Location().Distance(s.Location()) > 1e-6)) return null;
        const eps = Math.min(radius, size) * 1e-3, out = unit(sub(p, centre));
        // Material just outside the ball: it was cut out (a dimple); inside it: joined on (a dome).
        const dent = where(shape, add(p, mul(out, eps))) === 'in';
        return { kind: 'sphere', centre, radius, dent, faces: picked, size };
    }
    if (type === T.GeomAbs_Cylinder) {
        const c = surfaces[0].Cylinder(), ax = c.Axis(), at = v(ax.Location()), dir = v(ax.Direction()), radius = c.Radius();
        if (surfaces.some(x => x.GetType() !== type || Math.abs(x.Cylinder().Radius() - radius) > 1e-6 || !(x.Cylinder().Axis().IsCoaxial(ax, 1e-6, 1e-6) || x.Cylinder().Axis().IsCoaxial(ax.Reversed(), 1e-6, 1e-6)))) return null;
        const along = q => dot(sub(q, at), dir);
        const eps = Math.min(radius, size) * 1e-3;
        const across = sub(sub(p, at), mul(dir, along(p)));
        const dent = where(shape, add(p, mul(unit(across), eps))) === 'in';
        // Only a hole bored right through (open past both ends) or a rod standing clear: a blind hole's
        // floor is a face of its own, which moving the wall alone would leave behind.
        let lo = Infinity, hi = -Infinity;
        for (const n of picked) for (const e of numbered(all[n], 'TopAbs_EDGE')) {
            const ce = new o.BRepAdaptor_Curve(o.TopoDS.Edge(e));
            for (let k = 0; k <= 8; k++) { const t = along(v(ce.Value(ce.FirstParameter() + (ce.LastParameter() - ce.FirstParameter()) * k / 8))); lo = Math.min(lo, t); hi = Math.max(hi, t); }
        }
        const onAxis = t => add(at, mul(dir, t));
        if (dent && (where(shape, onAxis(lo - eps)) === 'in' || where(shape, onAxis(hi + eps)) === 'in')) return null;
        return { kind: 'cylinder', at, dir, radius, lo, hi, dent, faces: picked, size };
    }
    return null;
}

/** The whole sphere or cylinder the feature lies on, moved by `offset` and at `radius`. */
function tool(f, offset, radius) {
    const o = oc();
    if (radius <= f.size * 1e-6) throw new Error('that would shrink the face to nothing');
    if (f.kind === 'sphere') return new o.BRepPrimAPI_MakeSphere(new o.gp_Pnt(...add(f.centre, offset)), radius).Shape();
    // A through hole's cylinder reaches well past the body each way; a rod keeps its own length.
    const reach = f.dent ? 4 * f.size : 0;
    const from = add(add(f.at, mul(f.dir, f.lo - reach)), offset);
    return new o.BRepPrimAPI_MakeCylinder(new o.gp_Ax2(new o.gp_Pnt(...from), new o.gp_Dir(...f.dir)), radius, f.hi - f.lo + 2 * reach).Shape();
}

function rebuild(shape, f, offset, radius) {
    const filled = removeFaces(shape, f.faces);
    const made = boolean(filled, tool(f, offset, radius), f.dent ? 'difference' : 'union');
    // Carried clear of the body the faces would be gone: refused rather than lost.
    if (Math.abs(volume(made) - volume(filled)) < 1e-9 * Math.max(1, volume(filled))) throw new Error('moved that far it no longer meets the body; move it less');
    if (numbered(made, 'TopAbs_SOLID').length !== 1 || !(volume(made) > 0)) throw new Error(f.dent ? 'moved that far the cut would split the body or leave it; move it less' : 'moved that far it would come off the body; move it less');
    return { shape: made };
}

/**
 * Move Face (G) on such faces: the sphere or cylinder carried by `offset` (a cylinder only across
 * its axis, as moving a through hole along itself changes nothing); null when the faces are not one.
 */
export function moveFeatureFaces(shape, faceNos, offset) {
    const f = featureOf(shape, faceNos);
    if (!f) return null;
    let by = offset;
    if (f.kind === 'cylinder') by = sub(offset, mul(f.dir, dot(offset, f.dir)));
    if (Math.hypot(...by) < 1e-9) return { shape };
    return rebuild(shape, f, by, f.radius);
}

/**
 * Offset Face on such faces: `distance` out of the body (positive) or into it, so a dimple or a
 * hole gets smaller and a dome or rod larger going out; null when the faces are not one.
 */
export function offsetFeatureFaces(shape, faceNos, distance) {
    const f = featureOf(shape, faceNos);
    if (!f) return null;
    return rebuild(shape, f, [0, 0, 0], f.radius + (f.dent ? -distance : distance));
}
