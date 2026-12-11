// Move Face and Offset Face in the browser build for the faces a ball or a round hole leaves on a
// body: a dimple a sphere cut into a block, a ball joined onto one, a hole bored right through. The
// desktop moves any face with OCCT's BRepTools_Modification (w3d_move_faces), which opencascade.js
// lacks; here the faces are taken off (removeFace.js closes the gap) and the body is cut, or joined,
// again by the whole sphere or cylinder they lie on, moved or resized. As in Plasticity, the faces
// round them follow: the block's top re-trims round the moved dimple.

import { boolean, bounds, numbered, numberedEdges, oc, planeSheet, unifyWithHistory, volume } from './Kernel.js';
import { behind, removeFaces, sideOfFace } from './removeFace.js';

const v = p => [p.X(), p.Y(), p.Z()];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((x, k) => x - b[k]);
const add = (a, b) => a.map((x, k) => x + b[k]);
const mul = (a, s) => a.map(x => x * s);
const unit = a => { const l = Math.hypot(...a) || 1; return mul(a, 1 / l); };

/** Points on the face itself: a grid over its parameters, kept where it lies on the trimmed face. */
function samples(face) {
    const o = oc();
    const { UMin, UMax, VMin, VMax } = o.BRepTools.UVBounds(face, 0, 0, 0, 0);
    const s = new o.BRepAdaptor_Surface(face, true), out = [];
    for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) {
        const p = s.Value(UMin + (UMax - UMin) * i / 6, VMin + (VMax - VMin) * j / 6);
        const d = new o.BRepExtrema_DistShapeShape(new o.BRepBuilderAPI_MakeVertex(p).Shape(), face);
        if (d.IsDone() && d.Value() < 1e-6) out.push(v(p));
    }
    return out.length ? out : [v(s.Value((UMin + UMax) / 2, (VMin + VMax) / 2))];
}

/** Whether the body's material lies on the side `away(p)` points to from the face, by most samples. */
function materialBeyond(shape, faces, away, eps) {
    let yes = 0, no = 0;
    for (const f of faces) for (const p of samples(f)) (where(shape, add(p, mul(away(p), eps))) === 'in' ? yes++ : no++);
    return yes > no;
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
    let picked = [...new Set(faceNos)];
    if (!picked.length || picked.some(n => !all[n])) return null;
    const surfaces = picked.map(n => new o.BRepAdaptor_Surface(all[n], true));
    const type = surfaces[0].GetType();
    const box = bounds(shape), size = box.getSize(new (box.min.constructor)()).length() || 1;
    if (type === T.GeomAbs_Sphere) {
        const s = surfaces[0].Sphere(), centre = v(s.Location()), radius = s.Radius();
        const same = x => x.GetType() === type && Math.abs(x.Sphere().Radius() - radius) <= 1e-6 && x.Sphere().Location().Distance(s.Location()) <= 1e-6;
        if (!surfaces.every(same)) return null;
        // The whole ball: a cut running into another leaves its face in pieces, all moved as one.
        picked = siblings(all, picked, same);
        const eps = Math.min(radius, size) * 1e-3;
        // Material just outside the ball: it was cut out (a dimple); inside it: joined on (a dome).
        const dent = materialBeyond(shape, picked.map(n => all[n]), p => unit(sub(p, centre)), eps);
        return { kind: 'sphere', centre, radius, dent, faces: picked, size };
    }
    if (type === T.GeomAbs_Cylinder) {
        const c = surfaces[0].Cylinder(), ax = c.Axis(), at = v(ax.Location()), dir = v(ax.Direction()), radius = c.Radius();
        const same = x => x.GetType() === type && Math.abs(x.Cylinder().Radius() - radius) <= 1e-6 && (x.Cylinder().Axis().IsCoaxial(ax, 1e-6, 1e-6) || x.Cylinder().Axis().IsCoaxial(ax.Reversed(), 1e-6, 1e-6));
        if (!surfaces.every(same)) return null;
        picked = siblings(all, picked, same);
        const along = q => dot(sub(q, at), dir);
        const eps = Math.min(radius, size) * 1e-3;
        const dent = materialBeyond(shape, picked.map(n => all[n]), p => unit(sub(sub(p, at), mul(dir, along(p)))), eps);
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

/** The picked faces with every other face lying on the same sphere or cylinder. */
function siblings(all, picked, same) {
    const o = oc(), out = new Set(picked);
    all.forEach((f, n) => { if (!out.has(n) && same(new o.BRepAdaptor_Surface(f, true))) out.add(n); });
    return [...out].sort((a, b) => a - b);
}

/** The whole sphere or cylinder the feature lies on, at `radius`, where it is now. */
function tool(f, radius) {
    const o = oc();
    if (radius <= f.size * 1e-6) throw new Error('that would shrink the face to nothing');
    // Poles and seam on a slant: balls cut side by side on one plane then never meet on a seam,
    // which the boolean gets wrong (a whole ball taken out).
    if (f.kind === 'sphere') return new o.BRepPrimAPI_MakeSphere(new o.gp_Ax2(new o.gp_Pnt(...f.centre), new o.gp_Dir(0.31, 0.83, 0.46)), radius).Shape();
    // A through hole's cylinder reaches well past the body each way; a rod keeps its own length.
    const reach = f.dent ? 4 * f.size : 0;
    const from = add(f.at, mul(f.dir, f.lo - reach));
    return new o.BRepPrimAPI_MakeCylinder(new o.gp_Ax2(new o.gp_Pnt(...from), new o.gp_Dir(...f.dir)), radius, f.hi - f.lo + 2 * reach).Shape();
}

/** Turned by `angle` about `axis` through `pivot`, then moved by `offset` (Rotate, then Move). */
function placement({ offset = [0, 0, 0], pivot = [0, 0, 0], axis = [0, 0, 1], angle = 0 }) {
    const o = oc(), t = new o.gp_Trsf();
    if (Math.abs(angle) > 1e-12) t.SetRotation(new o.gp_Ax1(new o.gp_Pnt(...pivot), new o.gp_Dir(...axis)), angle);
    const m = new o.gp_Trsf();
    m.SetTranslation(new o.gp_Vec(...offset));
    return m.Multiplied(t);
}

/**
 * The body with the feature's faces taken off. Remove Face closes the gap by the neighbours'
 * surfaces; where they do not close round a dimple (several cuts overlapping, say), the dimple is
 * filled from the ball itself, kept to the body's bounding box.
 */
/** The body's bounding box, exact (a loose box's top would stand a hair off a flat top face). */
function tightBounds(shape) {
    const o = oc(), b = new o.Bnd_Box();
    o.BRepBndLib.AddOptimal(shape, b, false, false);
    const lo = b.CornerMin(), hi = b.CornerMax();
    return { min: { toArray: () => [lo.X(), lo.Y(), lo.Z()] }, max: { toArray: () => [hi.X(), hi.Y(), hi.Z()] } };
}

function filledBack(shape, f) {
    const o = oc();
    const b = tightBounds(shape);
    const boxOf = s => boolean(s, new o.BRepPrimAPI_MakeBox(new o.gp_Pnt(...b.min.toArray()), new o.gp_Pnt(...b.max.toArray())).Shape(), 'intersection');
    const ballIn = () => boxOf(tool(f, f.radius));
    let failed;
    try {
        const r = removeFaces(shape, f.faces);
        // Closed by the neighbours, a dimple can't take back more than its ball held: more means
        // another cut beside it was filled too.
        if (!f.dent || volume(r) - volume(shape) <= volume(ballIn()) * (1 + 1e-6) + 1e-9) return r;
        failed = new Error('the neighbours of those faces close round more than the cut');
    } catch (e) { failed = e }
    if (!f.dent) throw failed;
    // Filled from the ball, kept to the body's bounding box; then the other cuts running into this
    // one (each other ball or bored hole of the body, one per surface) cut again, keeping their share.
    const others = [], all = numbered(shape, 'TopAbs_FACE'), mine = new Set(f.faces);
    for (let n = 0; n < all.length; n++) {
        if (mine.has(n)) continue;
        const other = featureOf(shape, [n]);
        if (!other) continue;
        other.faces.forEach(k => mine.add(k));
        if (other.dent) others.push(other);
    }
    let filled = boolean(shape, ballIn(), 'union');
    for (const other of others) filled = boolean(filled, tool(other, other.radius), 'difference');
    return filled;
}

function rebuild(shape, f, move, radius) {
    const o = oc();
    const filled = filledBack(shape, f);
    const placed = new o.BRepBuilderAPI_Transform(tool(f, radius), placement(move), true, false).Shape();
    const made = boolean(filled, placed, f.dent ? 'difference' : 'union');
    // Carried clear of the body the faces would be gone: refused rather than lost.
    if (Math.abs(volume(made) - volume(filled)) < 1e-9 * Math.max(1, volume(filled))) throw new Error('moved that far it no longer meets the body; move it less');
    if (numbered(made, 'TopAbs_SOLID').length !== 1 || !(volume(made) > 0)) throw new Error(f.dent ? 'moved that far the cut would split the body or leave it; move it less' : 'moved that far it would come off the body; move it less');
    return { shape: made };
}

/**
 * Move Face (G) and Rotate (R) on such faces: the sphere or cylinder carried by `offset` and turned
 * by `angle` about `axis` through `pivot` (a hole moved along its own axis changes nothing, so that
 * part of a move is left out); null when the faces are not one.
 */
export function moveFeatureFaces(shape, faceNos, offset, turn = {}) {
    const f = featureOf(shape, faceNos);
    if (!f) return null;
    const angle = turn.angle ?? 0;
    let by = offset;
    if (f.kind === 'cylinder' && Math.abs(angle) < 1e-12) by = sub(offset, mul(f.dir, dot(offset, f.dir)));
    if (Math.hypot(...by) < 1e-9 && Math.abs(angle) < 1e-12) return { shape };
    return rebuild(shape, f, { offset: by, pivot: turn.pivot, axis: turn.axis, angle }, f.radius);
}

/**
 * Offset Face on such faces: `distance` out of the body (positive) or into it, so a dimple or a
 * hole gets smaller and a dome or rod larger going out; null when the faces are not one.
 */
export function offsetFeatureFaces(shape, faceNos, distance) {
    const f = featureOf(shape, faceNos);
    if (!f) return null;
    return rebuild(shape, f, {}, f.radius + (f.dent ? -distance : distance));
}

/**
 * A flat face with balls or bored holes cut into it (dimples, holes in its inner loops) turned or
 * moved: the cuts filled, `edit(body, face)` run on the face whole, then the same cuts made again
 * where they were, as Plasticity keeps the faces round a moved face on their own surfaces
 * (inferred: the manual does not show this case). Null when the face has no such cuts, or a face
 * in its holes is not one; the caller then edits it as it is.
 */
export function withCutsFilled(shape, faceNo, edit) {
    const o = oc(), all = numbered(shape, 'TopAbs_FACE').map(f => o.TopoDS.Face(f)), face = all[faceNo];
    if (!face) return null;
    const s = new o.BRepAdaptor_Surface(face, true);
    if (s.GetType() !== o.GeomAbs_SurfaceType.GeomAbs_Plane) return null;
    const outer = numbered(o.BRepTools.OuterWire(face), 'TopAbs_EDGE');
    const inner = numbered(face, 'TopAbs_EDGE').filter(e => !outer.some(x => x.IsSame(e)));
    if (!inner.length) return null;
    const features = [], taken = new Set([faceNo]);
    for (let n = 0; n < all.length; n++) {
        if (taken.has(n) || !numbered(all[n], 'TopAbs_EDGE').some(e => inner.some(x => x.IsSame(e)))) continue;
        const f = featureOf(shape, [n]);
        if (!f?.dent) return null;
        f.faces.forEach(k => taken.add(k));
        features.push(f);
    }
    // Filled up to the face's plane, on the body's side of it.
    const pln = s.Plane(), flip = face.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1;
    const nrm = v(pln.Axis().Direction()).map(x => x * flip), p0 = v(pln.Location());
    const b = tightBounds(shape), lo = b.min.toArray(), hi = b.max.toArray(), size = Math.hypot(...sub(hi, lo)) || 1;
    const sheet = new o.BRepBuilderAPI_MakeFace(new o.gp_Pln(new o.gp_Pnt(...p0), new o.gp_Dir(...nrm)), -4 * size, 4 * size, -4 * size, 4 * size).Face();
    const below = new o.BRepPrimAPI_MakePrism(sheet, new o.gp_Vec(...mul(nrm, -8 * size)), false, true).Shape();
    const boxed = boolean(new o.BRepPrimAPI_MakeBox(new o.gp_Pnt(...lo), new o.gp_Pnt(...hi)).Shape(), below, 'intersection');
    let filled = shape;
    for (const f of features) filled = boolean(filled, boolean(tool(f, f.radius), boxed, 'intersection'), 'union');
    // The face whole again: the one on the same plane, facing the same way, through its middle.
    const faces = numbered(filled, 'TopAbs_FACE').map(f => o.TopoDS.Face(f));
    const whole = faces.findIndex(g => {
        const gs = new o.BRepAdaptor_Surface(g, true);
        if (gs.GetType() !== o.GeomAbs_SurfaceType.GeomAbs_Plane) return false;
        const gn = v(gs.Plane().Axis().Direction()).map(x => x * (g.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1));
        return dot(gn, nrm) > 1 - 1e-9 && Math.abs(dot(sub(v(gs.Plane().Location()), p0), nrm)) < 1e-7 * size;
    });
    if (whole < 0) return null;
    let made = edit(filled, whole);
    if (!made) return made;
    for (const f of features) made = boolean(made, tool(f, f.radius), 'difference');
    if (numbered(made, 'TopAbs_SOLID').length !== 1) throw new Error('that move splits the body');
    return made;
}

/**
 * A whole round wall (every face of one cylinder, right round it: a rod's or boss's side, a hole's
 * wall, blind holes too) moved by `offset` and turned by `turn` ({ pivot, axis, angle }), the flat
 * faces at its ends keeping their planes, as Plasticity keeps the faces round a moved face on their
 * own surfaces. The ends' planes bound a cell; in it the cylinder where it now stands replaces the
 * cylinder where it stood (added and taken away for a wall bulging out of the body, the other way
 * round for a hole's). Null when the faces are not such a wall or a face at its end is not flat;
 * the caller then says what the browser build can't do.
 */
export function turnRoundWall(shape, faceNos, offset = [0, 0, 0], turn = {}) {
    const o = oc(), T = o.GeomAbs_SurfaceType;
    const all = numbered(shape, 'TopAbs_FACE').map(f => o.TopoDS.Face(f));
    let picked = [...new Set(faceNos)];
    if (!picked.length || picked.some(n => !all[n])) return null;
    const first = new o.BRepAdaptor_Surface(all[picked[0]], true);
    if (first.GetType() !== T.GeomAbs_Cylinder) return null;
    const c = first.Cylinder(), ax = c.Axis(), on = v(ax.Location()), dir = v(ax.Direction()), radius = c.Radius();
    const same = x => x.GetType() === T.GeomAbs_Cylinder && Math.abs(x.Cylinder().Radius() - radius) <= 1e-6 && (x.Cylinder().Axis().IsCoaxial(ax, 1e-6, 1e-6) || x.Cylinder().Axis().IsCoaxial(ax.Reversed(), 1e-6, 1e-6));
    if (!picked.every(n => same(new o.BRepAdaptor_Surface(all[n], true)))) return null;
    picked = siblings(all, picked, same);
    // Right round: the faces' turns add up to a whole one.
    let round = 0;
    for (const n of picked) { const b = o.BRepTools.UVBounds(all[n], 0, 0, 0, 0); round += b.UMax - b.UMin; }
    const whole = round >= 2 * Math.PI - 1e-6;
    // Out of the body or into it: the wall's own normal against the way out from the axis.
    const wall = all[picked[0]], uv = o.BRepTools.UVBounds(wall, 0, 0, 0, 0), pm = new o.gp_Pnt(), du = new o.gp_Vec(), dv = new o.gp_Vec();
    first.D1((uv.UMin + uv.UMax) / 2, (uv.VMin + uv.VMax) / 2, pm, du, dv);
    const p0 = v(pm), nn = du.Crossed(dv), out = sub(p0, on), across = sub(out, mul(dir, dot(out, dir)));
    const convex = dot([nn.X(), nn.Y(), nn.Z()], across) * (wall.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1) > 0;
    const box = bounds(shape), size = box.getSize(new (box.min.constructor)()).length() || 1;
    const centre = box.getCenter(new (box.min.constructor)()).toArray(), reach = 4 * size, tol = 1e-6 * size;
    const lo = box.min.toArray().map(x => x - size), hi = box.max.toArray().map(x => x + size);
    const run = algo => { if (!algo.IsDone() || algo.HasErrors()) throw new Error('the kernel could not move that wall'); return algo.Shape(); };
    const cut = (a, b) => run(new o.BRepAlgoAPI_Cut(a, b, new o.Message_ProgressRange()));
    const both = (a, b) => run(new o.BRepAlgoAPI_Common(a, b, new o.Message_ProgressRange()));
    const join = (a, b) => run(new o.BRepAlgoAPI_Fuse(a, b, new o.Message_ProgressRange()));
    const rims = picked.flatMap(n => numberedEdges(all[n]));
    let cell = new o.BRepPrimAPI_MakeBox(new o.gp_Pnt(...lo), new o.gp_Pnt(...hi)).Shape(), ends = 0;
    for (let n = 0; n < all.length; n++) {
        if (picked.includes(n) || !numberedEdges(all[n]).some(e => rims.some(x => x.IsSame(e)))) continue;
        const gs = new o.BRepAdaptor_Surface(all[n], true);
        if (gs.GetType() !== T.GeomAbs_Plane) return null;
        // A flat face along the axis beside a whole round wall: not a wall between flat ends.
        if (whole && Math.abs(dot(v(gs.Plane().Axis().Direction()), dir)) < 1e-3) return null;
        const side = sideOfFace(all[n], gs, p0);
        if (Math.abs(side) <= tol) return null;
        const back = behind(gs, all[n], centre, reach);
        cell = side > 0 ? cut(cell, back) : both(cell, back);
        ends++;
    }
    if (!ends) return null;
    const base = new o.gp_Ax2(new o.gp_Pnt(...sub(on, mul(dir, reach))), ax.Direction());
    let was = new o.BRepPrimAPI_MakeCylinder(base, radius, 2 * reach).Shape();
    if (!whole) {
        // A part of a round (a half-round end): the wall stops at two straight edges along its axis.
        // What lies behind the flat through them goes with the wall, so only the round itself changes the body.
        const seams = [];
        for (const e of rims) {
            if (seams.some(x => x.e.IsSame(e))) continue;
            const c = new o.BRepAdaptor_Curve(o.TopoDS.Edge(e));
            if (c.GetType() !== o.GeomAbs_CurveType.GeomAbs_Line || Math.abs(Math.abs(dot(unit(sub(v(c.Value(c.LastParameter())), v(c.Value(c.FirstParameter())))), dir)) - 1) > 1e-6) continue;
            let shared = 0;
            all.forEach((f, n) => { if (numberedEdges(f).some(x => x.IsSame(e))) shared += picked.includes(n) ? 1 : 10; });
            if (shared >= 10) seams.push({ e, at: v(c.Value((c.FirstParameter() + c.LastParameter()) / 2)) });
        }
        if (seams.length !== 2) return null;
        const flat = p => sub(p, mul(dir, dot(sub(p, on), dir)));
        const a = flat(seams[0].at), b = flat(seams[1].at), chord = sub(b, a);
        if (Math.hypot(...chord) <= tol) return null;
        let front = unit([dir[1] * chord[2] - dir[2] * chord[1], dir[2] * chord[0] - dir[0] * chord[2], dir[0] * chord[1] - dir[1] * chord[0]]);
        if (dot(sub(p0, a), front) < 0) front = mul(front, -1);
        if (dot(sub(p0, a), front) <= tol) return null;
        const back = new o.BRepPrimAPI_MakePrism(planeSheet(a, front, reach), new o.gp_Vec(...mul(front, -reach)), false, true).Shape();
        was = join(was, back);
    }
    const move = new o.gp_Trsf();
    const angle = turn.angle ?? 0;
    if (Math.abs(angle) > 1e-12) move.SetRotation(new o.gp_Ax1(new o.gp_Pnt(...(turn.pivot ?? [0, 0, 0])), new o.gp_Dir(...unit(turn.axis ?? [0, 0, 1]))), angle);
    if (Math.hypot(...offset) > 1e-12) { const slide = new o.gp_Trsf(); slide.SetTranslation(new o.gp_Vec(...offset)); move.PreMultiply(slide); }
    const now = new o.BRepBuilderAPI_Transform(was, move, true, false).Shape();
    const gained = both(cell, cut(now, was)), lost = both(cell, cut(was, now));
    // A piece reaching the cell's outer box is not closed by the faces at the wall's ends.
    const inner = [lo.map(x => x + 1e-3 * size), hi.map(x => x - 1e-3 * size)];
    for (const piece of [gained, lost]) {
        if (!numbered(piece, 'TopAbs_SOLID').length) continue;
        const b = bounds(piece);
        if ([0, 1, 2].some(k => b.min.getComponent(k) < inner[0][k] || b.max.getComponent(k) > inner[1][k])) throw new Error('the faces at that wall\'s ends do not close round it there; turn it less, or use the desktop app');
    }
    const [more, less] = convex ? [gained, lost] : [lost, gained];
    let result = shape;
    if (numbered(more, 'TopAbs_SOLID').length) result = join(result, more);
    if (numbered(less, 'TopAbs_SOLID').length) result = cut(result, less);
    if (result === shape) return { shape };
    const { shape: merged } = unifyWithHistory(result);
    if (numbered(merged, 'TopAbs_SOLID').length !== numbered(shape, 'TopAbs_SOLID').length) throw new Error('that move splits the body');
    // A part wall that leaves a face beside it makes a step there: a face no face of the body gave.
    if (!whole && numbered(merged, 'TopAbs_FACE').length > all.length) throw new Error('the faces beside that wall do not meet it there; move it along them, or use the desktop app');
    return { shape: merged };
}
