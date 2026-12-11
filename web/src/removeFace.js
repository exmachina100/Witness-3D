// Plasticity's Remove Face in the browser build, for faces whose neighbours are all flat (the
// desktop uses OCCT's defeaturing, which opencascade.js lacks). Each connected run of removed faces
// is closed by the planes of its neighbours, extended until they meet: the cell those planes bound
// on the run's side, kept to the piece that meets the run, is added to the body when the run lies
// inside every neighbour (a round on an outside corner, a hole) and taken away when it lies outside
// any (a round in an inside corner).

import { blendEdges, bounds, numbered, numberedEdges, oc, planeSheet, unifyWithHistory } from './Kernel.js';

const v = p => [p.X(), p.Y(), p.Z()];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((x, k) => x - b[k]);

/** The body with faces `faces` (numbers in TopExp order) removed and the gaps closed. */
export function removeFaces(shape, faces) {
    const o = oc();
    const all = numbered(shape, 'TopAbs_FACE').map(f => o.TopoDS.Face(f));
    if (!faces.length) throw new Error('select the faces to remove');
    if (faces.some(n => !all[n])) throw new Error('a face in the selection is not on this body; select the faces again');
    if (faces.length >= all.length) throw new Error('that would remove the whole body');
    const edgesOf = all.map(f => numberedEdges(f));
    const touch = (a, b) => edgesOf[a].some(e => edgesOf[b].some(g => g.IsSame(e)));
    // The removed faces in connected runs.
    const runs = [], left = new Set(faces);
    while (left.size) {
        const run = [left.values().next().value];
        left.delete(run[0]);
        for (let i = 0; i < run.length; i++) for (const n of [...left]) if (touch(run[i], n)) { run.push(n); left.delete(n); }
        runs.push(run);
    }
    const box = bounds(shape), size = box.getSize(new (box.min.constructor)()).length() || 1;
    const centre = box.getCenter(new (box.min.constructor)()).toArray();
    const reach = 4 * size, tol = 1e-6 * size;
    const fills = [], cuts = [];
    for (const run of runs) {
        const samples = run.map(n => mid(all[n]));
        const neighbours = all.map((_, n) => n).filter(n => !run.includes(n) && run.some(r => touch(r, n)));
        if (!neighbours.length) throw new Error('a removed face has no neighbours to close the gap');
        // Each neighbour's plane, outward normal and the side the run lies on.
        let inside = true;
        let cell = new o.BRepPrimAPI_MakeBox(new o.gp_Pnt(...box.min.toArray().map(x => x - size)), new o.gp_Pnt(...box.max.toArray().map(x => x + size))).Shape();
        for (const n of neighbours) {
            const face = all[n], s = new o.BRepAdaptor_Surface(face, true);
            // Which side of the neighbour's own surface the run lies on, read at the nearest point.
            const side = samples.map(p => sideOfFace(face, s, p));
            const out = side.filter(d => d > tol).length, inn = side.filter(d => d < -tol).length;
            if (out && inn) throw new Error('the removed faces lie on both sides of a neighbour; remove fewer at once');
            if (!out && !inn) continue;
            if (out) inside = false;
            // Away with the part of the cell the run is not in: the neighbour's surface carried on
            // past the body (a plane as a half space, a cylinder, cone or ball as its own solid).
            const solid = behind(s, face, centre, reach);
            cell = run_(out
                ? new o.BRepAlgoAPI_Cut(cell, solid, new o.Message_ProgressRange())
                : new o.BRepAlgoAPI_Common(cell, solid, new o.Message_ProgressRange()));
        }
        // The part of the cell beside the run: air to fill, or body to take away.
        const pieces = numbered(run_(inside ? new o.BRepAlgoAPI_Cut(cell, shape, new o.Message_ProgressRange()) : new o.BRepAlgoAPI_Common(cell, shape, new o.Message_ProgressRange())), 'TopAbs_SOLID');
        const marks = samples.map(p => new o.BRepBuilderAPI_MakeVertex(new o.gp_Pnt(...p)).Shape());
        const near = pieces.filter(p => marks.some(m => { const d = new o.BRepExtrema_DistShapeShape(m, p); return d.IsDone() && d.Value() < 1e-4 * size; }));
        // A piece running out to the cell's outer box is not closed by the neighbours (a box with its
        // top removed would grow up to it), so there is nothing sound to fill.
        const lo = box.min.toArray().map(x => x - size + 1e-3 * size), hi = box.max.toArray().map(x => x + size - 1e-3 * size);
        const open = near.some(p => { const b = bounds(p); return [0, 1, 2].some(k => b.min.getComponent(k) < lo[k] || b.max.getComponent(k) > hi[k]); });
        if (!near.length || open) throw new Error('the neighbours of those faces do not close round them');
        (inside ? fills : cuts).push(...near);
    }
    let result = shape;
    for (const p of fills) result = run_(new o.BRepAlgoAPI_Fuse(result, p, new o.Message_ProgressRange()));
    for (const p of cuts) result = run_(new o.BRepAlgoAPI_Cut(result, p, new o.Message_ProgressRange()));
    const { shape: merged } = unifyWithHistory(result);
    if (numbered(merged, 'TopAbs_SOLID').length !== numbered(shape, 'TopAbs_SOLID').length) throw new Error('removing those faces splits the body');
    return merged;
}

/**
 * How far point `p` lies on the outward side of `face`'s own surface: positive outside the body,
 * negative inside. Read from the surface itself rather than its parameters, which the browser
 * kernel will not hand back: the distance to a plane, or past the wall of a cylinder or a ball.
 */
export function sideOfFace(face, s, p) {
    const o = oc();
    const T = o.GeomAbs_SurfaceType, t = s.GetType();
    const flip = face.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1;
    if (t === T.GeomAbs_Plane) {
        const pln = s.Plane();
        return flip * dot(sub(p, v(pln.Location())), v(pln.Axis().Direction()));
    }
    if (t === T.GeomAbs_Cylinder) {
        const c = s.Cylinder(), ax = c.Position();
        const at = v(ax.Location()), dir = v(ax.Direction()), d = sub(p, at);
        const along = dot(d, dir);
        const across = sub(d, dir.map(x => x * along));
        return flip * (Math.sqrt(dot(across, across)) - c.Radius());
    }
    if (t === T.GeomAbs_Sphere) {
        const b = s.Sphere(), d = sub(p, v(b.Location()));
        return flip * (Math.sqrt(dot(d, d)) - b.Radius());
    }
    throw new Error('in the browser, Remove Face closes gaps between flat, round and ball faces; the desktop app does the rest');
}

/**
 * The solid the neighbour's surface bounds on its inward side, carried on past the body: a plane as
 * a half space `reach` deep, a cylinder, cone or ball as its own solid, big enough to hold `centre`.
 */
export function behind(s, face, centre, reach) {
    const o = oc();
    const T = o.GeomAbs_SurfaceType, t = s.GetType();
    if (t === T.GeomAbs_Plane) {
        const pln = s.Plane();
        let normal = v(pln.Axis().Direction());
        if (face.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED) normal = normal.map(x => -x);
        const at = v(pln.Location());
        const foot = sub(centre, normal.map(x => x * dot(sub(centre, at), normal)));
        return new o.BRepPrimAPI_MakePrism(planeSheet(foot, normal, reach), new o.gp_Vec(...normal.map(x => -x * reach)), false, true).Shape();
    }
    if (t === T.GeomAbs_Cylinder) {
        const c = s.Cylinder(), ax = c.Position();
        const base = new o.gp_Ax2(new o.gp_Pnt(ax.Location().X() - ax.Direction().X() * reach, ax.Location().Y() - ax.Direction().Y() * reach, ax.Location().Z() - ax.Direction().Z() * reach), ax.Direction(), ax.XDirection());
        return new o.BRepPrimAPI_MakeCylinder(base, c.Radius(), 2 * reach).Shape();
    }
    if (t === T.GeomAbs_Sphere) {
        const b = s.Sphere();
        return new o.BRepPrimAPI_MakeSphere(b.Location(), b.Radius()).Shape();
    }
    throw new Error('in the browser, Remove Face closes gaps between flat, round and ball faces; the desktop app does the rest');
}

function run_(algo) {
    if (!algo.IsDone() || algo.HasErrors()) throw new Error('the kernel could not close the gap');
    return algo.Shape();
}

/** A point on a face: its centre of area brought onto it, or the middle of its parameters. */
function mid(face) {
    const o = oc();
    const props = new o.GProp_GProps();
    o.BRepGProp.SurfaceProperties(face, props, false, false);
    const pr = new o.GeomAPI_ProjectPointOnSurf(props.CentreOfMass(), o.BRep_Tool.Surface(face), o.Extrema_ExtAlgo.Extrema_ExtAlgo_Grad);
    if (pr.NbPoints()) {
        const p = pr.NearestPoint();
        const d = new o.BRepExtrema_DistShapeShape(new o.BRepBuilderAPI_MakeVertex(p).Shape(), face);
        if (d.IsDone() && d.Value() < 1e-7) return v(p);
    }
    const { UMin, UMax, VMin, VMax } = o.BRepTools.UVBounds(face, 0, 0, 0, 0);
    return v(new o.BRepAdaptor_Surface(face, true).Value((UMin + UMax) / 2, (VMin + VMax) / 2));
}

/**
 * Numbers of the faces that look like fillets, as w3d_fillet_faces on the desktop: curved faces
 * running smoothly into at least two others. A curved face whose smooth neighbours are all curved
 * counts only when it is no wider than they are (a corner ball counts; a cylinder rounded at both
 * ends does not). With `seeds`, only the fillet chains (fillets meeting smoothly) holding them.
 */
export function filletFaces(shape, seeds = []) {
    const o = oc();
    const all = numbered(shape, 'TopAbs_FACE').map(f => o.TopoDS.Face(f));
    const n = all.length;
    const ads = all.map(f => new o.BRepAdaptor_Surface(f, true));
    const T = o.GeomAbs_SurfaceType;
    const curved = ads.map(s => s.GetType() !== T.GeomAbs_Plane);
    // Some opencascade.js builds leave gp_Torus unbound, so a torus face's radius may not be readable.
    const radius = i => {
        const s = ads[i], t = s.GetType();
        try {
            return t === T.GeomAbs_Cylinder ? s.Cylinder().Radius() : t === T.GeomAbs_Sphere ? s.Sphere().Radius() : t === T.GeomAbs_Torus ? s.Torus().MinorRadius() : -1;
        } catch { return -1 }
    };
    const smooth = all.map(() => new Set());
    const edges = all.map(f => numberedEdges(f));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        if (sameSurface(ads[a], ads[b])) continue;
        for (const e of edges[a]) {
            if (o.BRep_Tool.Degenerated(e) || !edges[b].some(g => g.IsSame(e))) continue;
            if (tangentAlong(e, all[a], all[b])) { smooth[a].add(b); smooth[b].add(a); break; }
        }
    }
    const fillet = all.map((_, i) => {
        if (!curved[i] || smooth[i].size < 2) return false;
        let flat = false, least = Infinity;
        for (const j of smooth[i]) { if (!curved[j]) flat = true; const r = radius(j); if (r > 0) least = Math.min(least, r); }
        const r = radius(i);
        return flat || (r > 0 && r <= least + 1e-6);
    });
    const keep = all.map(() => !seeds.length);
    const todo = seeds.filter(s => fillet[s] && !keep[s]);
    for (const s of todo) keep[s] = true;
    while (todo.length) for (const j of smooth[todo.pop()]) if (fillet[j] && !keep[j]) { keep[j] = true; todo.push(j); }
    return all.map((_, i) => i).filter(i => fillet[i] && keep[i]);
}

/** Whether two faces meet without a crease along an edge they share: their normals agree along it. */
function tangentAlong(edge, fa, fb) {
    const o = oc();
    const c = new o.BRepAdaptor_Curve(edge), t0 = c.FirstParameter(), t1 = c.LastParameter();
    const normal = (face, t) => {
        const uv = new o.BRepAdaptor_Curve2d(edge, face).Value(t);
        const p = new o.gp_Pnt(), du = new o.gp_Vec(), dv = new o.gp_Vec();
        new o.BRepAdaptor_Surface(face, true).D1(uv.X(), uv.Y(), p, du, dv);
        const nn = du.Crossed(dv);
        if (nn.Magnitude() < 1e-12) return null;
        if (face.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED) nn.Reverse();
        return nn.Normalized();
    };
    for (const s of [0.25, 0.5, 0.75]) {
        const t = t0 + (t1 - t0) * s, a = normal(fa, t), b = normal(fb, t);
        if (!a || !b || a.Dot(b) < Math.cos(Math.PI / 180)) return false;
    }
    return true;
}

/** Whether two faces lie on one surface (two halves of a cylinder, say), for the analytic kinds. */
function sameSurface(a, b) {
    const o = oc(), T = o.GeomAbs_SurfaceType;
    if (a.GetType() !== b.GetType()) return false;
    const coaxial = (x, y) => x.IsCoaxial(y, 1e-6, 1e-6) || x.IsCoaxial(y.Reversed(), 1e-6, 1e-6);
    switch (a.GetType()) {
        case T.GeomAbs_Cylinder: return Math.abs(a.Cylinder().Radius() - b.Cylinder().Radius()) < 1e-6 && coaxial(a.Cylinder().Axis(), b.Cylinder().Axis());
        case T.GeomAbs_Sphere: return Math.abs(a.Sphere().Radius() - b.Sphere().Radius()) < 1e-6 && a.Sphere().Location().Distance(b.Sphere().Location()) < 1e-6;
        case T.GeomAbs_Torus: return Math.abs(a.Torus().MinorRadius() - b.Torus().MinorRadius()) < 1e-6 && Math.abs(a.Torus().MajorRadius() - b.Torus().MajorRadius()) < 1e-6 && coaxial(a.Torus().Axis(), b.Torus().Axis());
        case T.GeomAbs_Plane: return a.Plane().Position().IsCoplanar(b.Plane().Position(), 1e-6, 1e-6);
        default: return false;
    }
}

/**
 * Dimension on a fillet, as w3d_refillet: the fillet faces `faces` taken off (see removeFaces) and
 * the sharp edges that leaves rounded again at `radius`.
 */
export function refilletFaces(shape, faces, radius) {
    const o = oc();
    if (!(radius > 0)) throw new Error('a fillet needs a radius above zero');
    const sharp = removeFaces(shape, faces);
    // The new edges: those not lying along an edge the body had.
    const kept = numberedEdges(shape);
    const fresh = numberedEdges(sharp).map((e, n) => [e, n]).filter(([e]) => {
        const c = new o.BRepAdaptor_Curve(e), p = c.Value((c.FirstParameter() + c.LastParameter()) / 2);
        const at = new o.BRepBuilderAPI_MakeVertex(p).Shape();
        return !kept.some(k => { const d = new o.BRepExtrema_DistShapeShape(at, k); return d.IsDone() && d.Value() < 1e-6; });
    }).map(([, n]) => n);
    if (!fresh.length) throw new Error('taking the fillet off left no edge to round again');
    return blendEdges(sharp, fresh, radius);
}

/**
 * Dimension on a chamfer in the browser build: the corner filled back in and cut again `to` from
 * it. `corner` is a point on the line where the two faces beside the chamfer meet, `axis` that
 * line's direction, `sides` the unit directions across each face from it, `span` the run along
 * `axis` the chamfer covers and `size` its distance now (one, or one per side; `to` likewise) (chamferDimensions in dimension.js).
 */
export function rechamfer(shape, { corner, axis, sides, span, size, to }) {
    const o = oc();
    const pair = d => [].concat(d, d).slice(0, 2);
    if (!pair(to).every(d => d > 0)) throw new Error('a chamfer needs a distance above zero');
    const prism = d => {
        const at = (s, t) => new o.gp_Pnt(...corner.map((c, k) => c + axis[k] * span[0] + (s ? sides[s - 1][k] * t : 0)));
        const [d1, d2] = pair(d), ps = [at(0, 0), at(1, d1), at(2, d2)], mk = new o.BRepBuilderAPI_MakeWire();
        for (let i = 0; i < 3; i++) mk.Add(new o.BRepBuilderAPI_MakeEdge(ps[i], ps[(i + 1) % 3]).Edge());
        const f = new o.BRepBuilderAPI_MakeFace(mk.Wire(), true).Face();
        return new o.BRepPrimAPI_MakePrism(f, new o.gp_Vec(...axis.map(x => x * (span[1] - span[0]))), false, true).Shape();
    };
    const filled = run_(new o.BRepAlgoAPI_Fuse(shape, prism(size), new o.Message_ProgressRange()));
    const cut = run_(new o.BRepAlgoAPI_Cut(filled, prism(to), new o.Message_ProgressRange()));
    const { shape: merged } = unifyWithHistory(cut);
    if (numbered(merged, 'TopAbs_SOLID').length !== numbered(shape, 'TopAbs_SOLID').length) throw new Error('a chamfer that size cuts the body apart');
    return merged;
}

/** Rodrigues: `p` turned by `angle` about the unit `axis` through the origin. */
function turned(p, axis, angle) {
    const c = Math.cos(angle), s = Math.sin(angle), d = dot(p, axis);
    const x = [axis[1] * p[2] - axis[2] * p[1], axis[2] * p[0] - axis[0] * p[2], axis[0] * p[1] - axis[1] * p[0]];
    return p.map((q, k) => q * c + x[k] * s + axis[k] * d * (1 - c));
}

/**
 * A flat face turned (see turnFlatFace) where fillets run smoothly into it: they can't follow a
 * turn as they stand, so their chains come off (the faces meeting at sharp edges again), the face
 * turns, and those edges are rounded again at the fillets' radius. Null when no fillet touches
 * the face. Fillets of more than one radius, or whose radius can't be read, are refused.
 * (What Plasticity does here is not documented; this is our reading, inferred.)
 */
export function turnFilletedFace(shape, faceNo, opts) {
    const o = oc(), T = o.GeomAbs_SurfaceType;
    const all = numbered(shape, 'TopAbs_FACE').map(f => o.TopoDS.Face(f));
    const face = all[faceNo];
    if (!face) return null;
    const s = new o.BRepAdaptor_Surface(face, true);
    if (s.GetType() !== T.GeomAbs_Plane) return null;
    const mine = numberedEdges(face);
    const touching = filletFaces(shape).filter(n => numberedEdges(all[n]).some(e => mine.some(x => x.IsSame(e)) && tangentAlong(e, face, all[n])));
    if (!touching.length) return null;
    const chain = filletFaces(shape, touching);
    const radii = chain.map(n => { const a = new o.BRepAdaptor_Surface(all[n], true), t = a.GetType(); try { return t === T.GeomAbs_Cylinder ? a.Cylinder().Radius() : t === T.GeomAbs_Sphere ? a.Sphere().Radius() : t === T.GeomAbs_Torus ? a.Torus().MinorRadius() : -1; } catch { return -1 } });
    const radius = radii[0];
    if (!(radius > 0) || radii.some(r => Math.abs(r - radius) > 1e-6)) throw new Error('the fillets running into that face have different radii; take them off first (Remove Fillets), turn the face, then fillet again');
    const flip = face.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1;
    const n0 = v(s.Plane().Axis().Direction()).map(x => x * flip), at0 = v(s.Plane().Location());
    const sharp = removeFaces(shape, chain);
    const facesOf = body => numbered(body, 'TopAbs_FACE').map(f => o.TopoDS.Face(f));
    const onPlane = (g, n, at) => {
        const gs = new o.BRepAdaptor_Surface(g, true);
        if (gs.GetType() !== T.GeomAbs_Plane) return false;
        const gn = v(gs.Plane().Axis().Direction()).map(x => x * (g.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1));
        return dot(gn, n) > 1 - 1e-9 && Math.abs(dot(sub(v(gs.Plane().Location()), at), n)) < 1e-6;
    };
    const sharpFaces = facesOf(sharp), whole = sharpFaces.findIndex(g => onPlane(g, n0, at0));
    if (whole < 0) throw new Error('with its fillets off, that face could not be found again');
    // The edges the fillets stood on: those not lying along an edge the body had, each known by
    // the two faces it runs between.
    const kept = numberedEdges(shape);
    const pairOf = (list, e) => list.map((g, n) => n).filter(n => numberedEdges(list[n]).some(x => x.IsSame(e)));
    const fresh = numberedEdges(sharp).filter(e => {
        const c = new o.BRepAdaptor_Curve(e), p = new o.BRepBuilderAPI_MakeVertex(c.Value((c.FirstParameter() + c.LastParameter()) / 2)).Shape();
        return !kept.some(k => { const d = new o.BRepExtrema_DistShapeShape(p, k); return d.IsDone() && d.Value() < 1e-6; });
    }).map(e => pairOf(sharpFaces, e)).filter(pr => pr.length === 2);
    if (!fresh.length) throw new Error('taking the fillets off left no edge to round again');
    const turnedBody = turnFlatFace(sharp, whole, opts);
    // The face where it now stands.
    const { pivot = [0, 0, 0], axis = [0, 0, 1], angle = 0, offset = [0, 0, 0] } = opts;
    const l = Math.hypot(...axis), u = axis.map(x => x / l);
    const n1 = turned(n0, u, angle), at1 = turned(sub(mid(sharpFaces[whole]), pivot), u, angle).map((x, k) => x + pivot[k] + offset[k]);
    const after = facesOf(turnedBody), ads = after.map(g => new o.BRepAdaptor_Surface(g, true)), was = sharpFaces.map(g => new o.BRepAdaptor_Surface(g, true));
    const same = (k, n) => (k === whole ? onPlane(after[n], n1, at1) : sameSurface(was[k], ads[n]) && after[n].Orientation() === sharpFaces[k].Orientation());
    const ids = numberedEdges(turnedBody).map((e, n) => [pairOf(after, e), n]).filter(([pr]) => pr.length === 2 && fresh.some(([a, b]) => (same(a, pr[0]) && same(b, pr[1])) || (same(a, pr[1]) && same(b, pr[0])))).map(([, n]) => n);
    if (!ids.length) throw new Error('the edges to round again could not be found after the turn');
    return blendEdges(turnedBody, ids, radius);
}

/**
 * Move Face in the browser build for one flat face: turned by `angle` about `axis` through
 * `pivot`, then moved by `offset`, its neighbours carried on to meet it. The neighbours' surfaces
 * bound a cell round the face (as Remove Face's do); the wedge of it between the face's old plane
 * and its new one is added where the face moved out and taken away where it moved in.
 */
export function turnFlatFace(shape, faceNo, { pivot = [0, 0, 0], axis = [0, 0, 1], angle = 0, offset = [0, 0, 0], sweep = 0 }) {
    const o = oc();
    const all = numbered(shape, 'TopAbs_FACE').map(f => o.TopoDS.Face(f));
    const face = all[faceNo];
    if (!face) throw new Error('that face is not on this body; select it again');
    const s = new o.BRepAdaptor_Surface(face, true);
    if (s.GetType() !== o.GeomAbs_SurfaceType.GeomAbs_Plane) throw new Error('the browser demo turns flat faces only; the desktop app turns any face');
    const pln = s.Plane(), flip = face.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1;
    const n0 = v(pln.Axis().Direction()).map(x => x * flip), p0 = mid(face);
    const l = Math.hypot(...axis), u = axis.map(x => x / l);
    const n1 = turned(n0, u, angle), p1 = turned(sub(p0, pivot), u, angle).map((x, k) => x + pivot[k] + offset[k]);
    const box = bounds(shape), size = box.getSize(new (box.min.constructor)()).length() || 1;
    const centre = box.getCenter(new (box.min.constructor)()).toArray(), reach = 4 * size, tol = 1e-6 * size;
    const lo = box.min.toArray().map(x => x - size), hi = box.max.toArray().map(x => x + size);
    const edges = numberedEdges(face);
    const touch = g => numberedEdges(g).some(e => edges.some(x => x.IsSame(e)));
    let cell = new o.BRepPrimAPI_MakeBox(new o.gp_Pnt(...lo), new o.gp_Pnt(...hi)).Shape();
    // Walls standing square to the face (flat ones, and round ones about an axis along its normal:
    // fillets between walls, bored holes) carry on as the face's own outline swept along its
    // normal, whatever that outline's shape: inside corners, rounds and holes included.
    const T = o.GeomAbs_SurfaceType;
    const square = g => {
        const gs = new o.BRepAdaptor_Surface(g, true), t = gs.GetType();
        if (t === T.GeomAbs_Plane) return Math.abs(dot(v(gs.Plane().Axis().Direction()), n0)) < 1e-9;
        if (t === T.GeomAbs_Cylinder) return Math.abs(Math.abs(dot(v(gs.Cylinder().Axis().Direction()), n0)) - 1) < 1e-9;
        return false;
    };
    const beside = all.filter(g => g !== face && touch(g));
    const swept = beside.length > 0 && beside.every(square);
    if (swept) {
        const way = sweep < 0 ? -1 : 1, back = new o.gp_Trsf();
        back.SetTranslation(new o.gp_Vec(...n0.map(x => -x * way * reach)));
        const low = new o.BRepBuilderAPI_Transform(face, back, true, false).Shape();
        cell = new o.BRepPrimAPI_MakePrism(low, new o.gp_Vec(...n0.map(x => 2 * x * way * reach)), false, true).Shape();
        // A hole bored right round and an inside round are cut by their own cylinders again, so
        // their walls stay one face each.
        const cut = (a, b) => run_(new o.BRepAlgoAPI_Cut(a, b, new o.Message_ProgressRange()));
        const join = (a, b) => run_(new o.BRepAlgoAPI_Fuse(a, b, new o.Message_ProgressRange()));
        for (const g of beside) {
            const gs = new o.BRepAdaptor_Surface(g, true);
            if (gs.GetType() !== T.GeomAbs_Cylinder) continue;
            const rim = numberedEdges(g).filter(e => edges.some(x => x.IsSame(e)));
            const round = behind(gs, g, centre, reach);
            const cyl = gs.Cylinder(), on = v(cyl.Location()), along = v(cyl.Axis().Direction());
            // Whether the wall bulges out of the body (a rounded corner) or into it (a hole, an inside
            // round): its own normal against the way out from the axis. (A fillet's cylinder may be
            // left-handed, so the surface's sense alone does not say.)
            const uv = o.BRepTools.UVBounds(g, 0, 0, 0, 0), pm = new o.gp_Pnt(), du = new o.gp_Vec(), dv = new o.gp_Vec();
            gs.D1((uv.UMin + uv.UMax) / 2, (uv.VMin + uv.VMax) / 2, pm, du, dv);
            const nn = du.Crossed(dv), out = sub(v(pm), on), outAcross = sub(out, along.map(x => x * dot(out, along)));
            const convex = dot([nn.X(), nn.Y(), nn.Z()], outAcross) * (g.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1) > 0;
            if (rim.length === 1 && o.BRep_Tool.IsClosed(rim[0])) { if (!convex) cell = cut(join(cell, round), round); continue; }
            if (!convex) cell = cut(cell, round);
        }
    }
    for (const g of all) {
        if (swept || g === face || !touch(g)) continue;
        const gs = new o.BRepAdaptor_Surface(g, true), side = sideOfFace(g, gs, p0);
        if (Math.abs(side) <= tol) continue;
        cell = run_(side > 0 ? new o.BRepAlgoAPI_Cut(cell, behind(gs, g, centre, reach), new o.Message_ProgressRange())
            : new o.BRepAlgoAPI_Common(cell, behind(gs, g, centre, reach), new o.Message_ProgressRange()));
    }
    // The half space behind a plane (against its normal), carried well past the body.
    const half = (p, n) => {
        const foot = sub(centre, n.map(x => x * dot(sub(centre, p), n)));
        return new o.BRepPrimAPI_MakePrism(planeSheet(foot, n, reach), new o.gp_Vec(...n.map(x => -x * reach)), false, true).Shape();
    };
    const common = (a, b) => run_(new o.BRepAlgoAPI_Common(a, b, new o.Message_ProgressRange()));
    const neg = n => n.map(x => -x);
    const grow = common(common(cell, half(p1, n1)), half(p0, neg(n0)));
    const shrink = common(common(cell, half(p1, neg(n1))), half(p0, n0));
    // A piece reaching the cell's outer box is not closed by the neighbours.
    const inner = [lo.map(x => x + 1e-3 * size), hi.map(x => x - 1e-3 * size)];
    for (const piece of [grow, shrink]) {
        if (!numbered(piece, 'TopAbs_SOLID').length) continue;
        const b = bounds(piece);
        if (!swept && [0, 1, 2].some(k => b.min.getComponent(k) < inner[0][k] || b.max.getComponent(k) > inner[1][k])) throw new Error('the faces beside it do not close round it there; turn it less, or use the desktop app');
    }
    let result = shape;
    if (numbered(grow, 'TopAbs_SOLID').length) result = run_(new o.BRepAlgoAPI_Fuse(result, grow, new o.Message_ProgressRange()));
    if (numbered(shrink, 'TopAbs_SOLID').length) result = run_(new o.BRepAlgoAPI_Cut(result, shrink, new o.Message_ProgressRange()));
    const { shape: merged } = unifyWithHistory(result);
    if (numbered(merged, 'TopAbs_SOLID').length !== numbered(shape, 'TopAbs_SOLID').length) throw new Error('that move splits the body');
    // A sweep's round walls are cylinders whose axes run with the sweep, and one running against a
    // wall's own axis never merges with it (the wall stays in two pieces). Swept the other way it does.
    if (swept && !sweep && all.length < numbered(merged, 'TopAbs_FACE').length) {
        try {
            const other = turnFlatFace(shape, faceNo, { pivot, axis, angle, offset, sweep: -1 });
            if (numbered(other, 'TopAbs_FACE').length < numbered(merged, 'TopAbs_FACE').length) return other;
        } catch { /* the first way stands */ }
    }
    return merged;
}
