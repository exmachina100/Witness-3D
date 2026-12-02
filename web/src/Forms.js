// Revolve, Loft and Sweep of drawn regions, Offset Face, and Extrude's angle, thickness and second
// side, on OpenCascade WebAssembly. They mirror the desktop kernel
// (vendor/opencascade-sys/include/w3d.hxx); Offset Face here is limited to flat faces, since this
// OpenCascade build leaves out the per-face offset algorithm.

import * as THREE from 'three';
import { arcPoints, cvDegree, cvPoints, ellipsePoints, helixPoints, loops, nurbsLoop, nurbsPoints } from './curves.js';
import { boolean, bounds, count, extrudeFace, facePlane, oc, planeSheet } from './Kernel.js';

const pnt = v => new (oc().gp_Pnt)(v.x, v.y, v.z);
const dir = v => new (oc().gp_Dir)(v.x, v.y, v.z);

/** A drawn curve's plane: origin, x, y and normal as vectors. */
function plane(c) {
    const o = new THREE.Vector3(...c.origin), n = new THREE.Vector3(...c.normal).normalize();
    const x = new THREE.Vector3(...c.x).projectOnPlane(n).normalize();
    return { o, x, y: n.clone().cross(x), n, at: ([u, v]) => o.clone().addScaledVector(x, u).addScaledVector(new THREE.Vector3().crossVectors(n, x), v) };
}

/** The smooth curve through the points (a closed one is periodic), as on the desktop. */
function interpolate(points, closed) {
    const o = oc();
    const a = new o.NCollection_Array1_gp_Pnt(1, points.length);
    points.forEach((q, i) => a.SetValue(i + 1, pnt(q)));
    const fit = new o.GeomAPI_Interpolate(new o.NCollection_HArray1_gp_Pnt(a), closed, 1e-7);
    fit.Perform();
    if (!fit.IsDone()) throw new Error('no smooth curve passes through those points');
    return fit.Curve();
}

/**
 * The curve in space: an exact circle, a smooth spline, an arc through three points, or a polyline.
 * Splines and arcs also carry sample points, which a sweep follows to carry its profile.
 */
function geometry(c) {
    const p = plane(c);
    if (c.kind === 'circle') return { circle: { center: p.at(c.center), normal: p.n, radius: c.radius, x: p.x, y: p.y } };
    if (c.kind === 'spline') {
        const curve = interpolate(c.points.map(q => p.at(q)), !!c.closed);
        const t0 = curve.FirstParameter(), t1 = curve.LastParameter(), n = 64;
        const pts = Array.from({ length: c.closed ? n : n + 1 }, (_, i) => { const v = curve.Value(t0 + (t1 - t0) * i / n); return new THREE.Vector3(v.X(), v.Y(), v.Z()); });
        return { spline: curve, points: pts, closed: !!c.closed };
    }
    if (c.kind === 'cv') {
        // A uniform B-spline on its control points, as w3d_section's kind 8.
        const o = oc(), n = c.points.length, deg = cvDegree(n, !!c.closed);
        if (n < 2 || (c.closed && n < 3)) throw new Error('a curve needs more control points');
        const poles = new o.NCollection_Array1_gp_Pnt(1, n);
        c.points.forEach((q, i) => poles.SetValue(i + 1, pnt(p.at(q))));
        const k = c.closed ? n + 1 : n - deg + 1;
        const knots = new o.NCollection_Array1_double(1, k), mults = new o.NCollection_Array1_int(1, k);
        for (let i = 1; i <= k; i++) {
            knots.SetValue(i, c.closed ? i - 1 : (i - 1) / (k - 1));
            mults.SetValue(i, !c.closed && (i === 1 || i === k) ? deg + 1 : 1);
        }
        const curve = new o.Geom_BSplineCurve(poles, knots, mults, deg, !!c.closed);
        return { spline: curve, points: cvPoints(c.points, !!c.closed, 64).map(q => p.at(q)), closed: !!c.closed };
    }
    if (c.kind === 'arc') {
        const pts = arcPoints(c.start, c.mid, c.end, 48);
        if (!pts) throw new Error('the three points of an arc must not lie on a line');
        return { arc: [c.start, c.mid, c.end].map(q => p.at(q)), points: pts.map(q => p.at(q)), closed: false };
    }
    if (c.kind === 'ellipse') {
        const r = Math.hypot(...c.major);
        if (!(r > 1e-9) || !(c.minor > 1e-9)) throw new Error('an ellipse needs two radii greater than zero');
        // OpenCascade wants the longer radius first.
        const major = p.at(c.major).sub(p.o), across = p.n.clone().cross(major).normalize();
        const [axis, R, rr] = r >= c.minor ? [major.clone().normalize(), r, c.minor] : [across, c.minor, r];
        return { ellipse: { center: p.at(c.center), normal: p.n, axis, R, r: rr }, points: ellipsePoints(c.center, c.major, c.minor, 64).map(q => p.at(q)), closed: true };
    }
    if (c.kind === 'spiral') {
        if (![c.radius, c.length, c.turns].every(v => Number.isFinite(v) && v > 1e-9)) throw new Error('a spiral needs a radius, a length and turns greater than zero');
        return { spiral: { o: p.o, n: p.n, x: p.x, radius: c.radius, length: c.length, turns: c.turns, left: !!c.left }, points: helixPoints(c, 32).map(([u, v, h]) => p.at([u, v]).addScaledVector(p.n, h)), closed: false };
    }
    if (c.kind === 'nurbs') {
        // As w3d_section's kind 9: poles in the plane's coordinates, with their height up its normal.
        const o = oc(), n = c.poles.length, deg = c.degree;
        if (!(deg >= 1) || n < deg + 1 || c.weights.length !== n || c.knots.length !== n + deg + 1) throw new Error("a NURBS curve's knots and weights do not match its poles");
        const at = q => p.at(q).addScaledVector(p.n, q[2]);
        const poles = new o.NCollection_Array1_gp_Pnt(1, n), weights = new o.NCollection_Array1_double(1, n);
        c.poles.forEach((q, i) => { poles.SetValue(i + 1, pnt(at(q))); weights.SetValue(i + 1, c.weights[i]); });
        const distinct = [], mult = [];
        for (const k of c.knots) { if (distinct.length && k - distinct.at(-1) < 1e-12) mult[mult.length - 1]++; else { distinct.push(k); mult.push(1); } }
        const knots = new o.NCollection_Array1_double(1, distinct.length), mults = new o.NCollection_Array1_int(1, distinct.length);
        distinct.forEach((k, i) => { knots.SetValue(i + 1, k); mults.SetValue(i + 1, mult[i]); });
        const curve = new o.Geom_BSplineCurve(poles, weights, knots, mults, deg, false, true);
        const closed = nurbsLoop(c), pts = nurbsPoints(c).map(at);
        return { spline: curve, points: closed ? pts.slice(0, -1) : pts, closed };
    }
    if (c.kind === 'contour') {
        const parts = c.pieces.map(q => geometry({ ...q, origin: c.origin, x: c.x, normal: c.normal }));
        return { pieces: parts, points: parts.flatMap((g, i) => i ? g.points.slice(1) : g.points), closed: loops(c.pieces) };
    }
    return { points: c.points.map(q => p.at(q)), closed: !!c.closed };
}

function wireOf(g) {
    const o = oc();
    const mk = new o.BRepBuilderAPI_MakeWire();
    if (g.pieces) {
        for (const part of g.pieces) {
            for (const ex = new o.TopExp_Explorer(wireOf(part).Wire(), o.TopAbs_ShapeEnum.TopAbs_EDGE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) {
                mk.Add(o.TopoDS.Edge(ex.Current()));
                if (!mk.IsDone()) throw new Error('the curves do not meet end to end');
            }
        }
        return mk;
    }
    if (g.spiral) {
        // A straight line unrolled on the cylinder, as w3d_section's kind 7.
        const h = g.spiral, pitch = h.length / h.turns, u = (h.left ? -1 : 1) * 2 * Math.PI;
        const cyl = new o.Geom_CylindricalSurface(new o.gp_Ax3(pnt(h.o), dir(h.n), dir(h.x)), h.radius);
        const line = new o.Geom2d_Line(new o.gp_Pnt2d(0, 0), new o.gp_Dir2d(u, pitch));
        const e = new o.BRepBuilderAPI_MakeEdge(line, cyl, 0, h.turns * Math.hypot(u, pitch)).Edge();
        o.BRepLib.BuildCurves3d(e);
        mk.Add(e);
        return mk;
    }
    if (g.ellipse) {
        const e = g.ellipse;
        mk.Add(new o.BRepBuilderAPI_MakeEdge(new o.gp_Elips(new o.gp_Ax2(pnt(e.center), dir(e.normal), dir(e.axis)), e.R, e.r)).Edge());
        return mk;
    }
    if (g.circle) {
        mk.Add(new o.BRepBuilderAPI_MakeEdge(new o.gp_Circ(new o.gp_Ax2(pnt(g.circle.center), dir(g.circle.normal)), g.circle.radius)).Edge());
        return mk;
    }
    if (g.spline) { mk.Add(new o.BRepBuilderAPI_MakeEdge(g.spline).Edge()); return mk; }
    if (g.arc) {
        mk.Add(new o.BRepBuilderAPI_MakeEdge(new o.GC_MakeArcOfCircle(...g.arc.map(pnt)).Value()).Edge());
        return mk;
    }
    const pts = g.points, n = pts.length;
    for (let i = 0; i < (g.closed ? n : n - 1); i++) mk.Add(new o.BRepBuilderAPI_MakeEdge(pnt(pts[i]), pnt(pts[(i + 1) % n])).Edge());
    return mk;
}

/** A drawn curve as an OpenCascade wire in model space. */
export const curveWire = c => wireOf(geometry(c)).Wire();

/** Points along a drawn curve in model space, as the sheets of Cut and Project sweep it. */
export const curvePoints = c => geometry(c).points;

/** A closed curve's region as a wire, with its centre and normal. */
function section(c) {
    const g = geometry(c);
    if (!g.circle && (!g.closed || g.points.length < 3)) throw new Error('only a closed curve has a region');
    const centre = g.circle ? g.circle.center : g.ellipse ? g.ellipse.center : g.points.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(g.points.length);
    return { wire: wireOf(g).Wire(), centre, normal: plane(c).n };
}

/** A spline's or a contour's points in its own plane, for drawing it. */
export function splineSamples(c) {
    const p = plane(c);
    return geometry(c).points.map(q => { const d = q.clone().sub(p.o); return [d.dot(p.x), d.dot(p.y)]; });
}

/**
 * Plasticity's regions ("an area enclosed by curves is called a region") from coplanar curves
 * taken together, as w3d_curve_regions does on the desktop: a large face of the first curve's plane
 * split by every curve at once, keeping the pieces clear of its rim (a line across a rectangle
 * gives two, overlapping circles three, an inner loop makes the outer one a ring, lines meeting end
 * to end close one). Edges left dangling inside a region are dropped. Returns the region faces.
 */
export function curveRegions(cs) {
    const o = oc();
    if (!cs.length) throw new Error('there are no curves to make regions from');
    const p = plane(cs[0]), wires = cs.map(curveWire);
    const all = new THREE.Box3();
    for (const w of wires) all.union(bounds(w));
    const size = 10 * all.getSize(new THREE.Vector3()).length() + 10;
    const big = planeSheet(p.o.toArray(), p.n.toArray(), size);
    const args = new o.NCollection_List_TopoDS_Shape(), tools = new o.NCollection_List_TopoDS_Shape();
    args.Append(big);
    for (const w of wires) tools.Append(w);
    const sp = new o.BRepAlgoAPI_Splitter();
    sp.SetArguments(args);
    sp.SetTools(tools);
    sp.SetFuzzyValue(1e-6);
    sp.Build(new o.Message_ProgressRange());
    if (!sp.IsDone() || sp.HasErrors()) throw new Error('the curves could not be split into regions');
    const kept = (w) => {
        const mk = new o.BRepBuilderAPI_MakeWire();
        let n = 0;
        for (const ex = new o.TopExp_Explorer(w, o.TopAbs_ShapeEnum.TopAbs_EDGE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) {
            const or = ex.Current().Orientation();
            if (or === o.TopAbs_Orientation.TopAbs_INTERNAL || or === o.TopAbs_Orientation.TopAbs_EXTERNAL) continue;
            mk.Add(o.TopoDS.Edge(ex.Current()));
            n++;
        }
        return n && mk.IsDone() && o.BRep_Tool.IsClosed(mk.Wire()) ? mk.Wire() : null;
    };
    const out = [];
    for (const fx = new o.TopExp_Explorer(sp.Shape(), o.TopAbs_ShapeEnum.TopAbs_FACE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); fx.More(); fx.Next()) {
        const f = o.TopoDS.Face(fx.Current());
        if (bounds(f).getSize(new THREE.Vector3()).length() > size) continue; // reaches the rim
        const outer = o.BRepTools.OuterWire(f), w = kept(outer);
        if (!w) continue;
        const mk = new o.BRepBuilderAPI_MakeFace(w, true);
        if (!mk.IsDone()) continue;
        for (const wx = new o.TopExp_Explorer(f, o.TopAbs_ShapeEnum.TopAbs_WIRE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); wx.More(); wx.Next()) {
            if (wx.Current().IsSame(outer)) continue;
            const h = kept(o.TopoDS.Wire(wx.Current()));
            if (h) mk.Add(h);
        }
        let face = mk.Face();
        if (o.ShapeFix_Face) { const fix = new o.ShapeFix_Face(face); fix.Perform(); face = fix.Face(); }
        out.push(face);
    }
    return out;
}

/** A closed curve's region as an exact face, for Extrude. */
export function regionFace(c) { return face(section(c).wire) }

const face = wire => new (oc().BRepBuilderAPI_MakeFace)(wire, true).Face();

/** The region turned about the axis; with a `thickness`, only walls that thick inside its outline (Shift+T). */
export function revolve(c, axisPoint, axisDir, angle, thickness = 0) {
    const o = oc();
    if (!Number.isFinite(angle) || Math.abs(angle) < 1e-9) return null;
    if (!Number.isFinite(thickness) || thickness < 0) throw new Error("the thickness can't be negative");
    const d = new THREE.Vector3(...axisDir);
    if (d.length() < 1e-9) throw new Error('pick two different points for the axis');
    const a = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, angle));
    const ax = new o.gp_Ax1(pnt(new THREE.Vector3(...axisPoint)), dir(d.normalize()));
    const turned = w => {
        const mk = new o.BRepPrimAPI_MakeRevol(face(w), ax, a, true);
        if (!mk.IsDone()) throw new Error('the profile could not be revolved about that axis');
        return mk.Shape();
    };
    const w = section(c).wire, solid = turned(w);
    return thickness > 1e-12 ? boolean(solid, turned(grown(w, -thickness)), 'difference') : solid;
}

/** Whether a drawn curve is open (no region): Revolve and Sweep make sheets of those. */
export function curveIsOpen(c) { const g = geometry(c); return !g.circle && !(g.closed && g.points.length >= 3) }

/** Plasticity's Extrude of a curve: the curve moved by `shift`, then drawn out along `vector` into a sheet (as w3d_extrude_sheet). */
export function extrudeCurve(c, shift, vector) {
    const o = oc();
    const v = new THREE.Vector3(...vector);
    if (v.length() < 1e-9) throw new Error('the extrude distance must not be zero');
    const t = new o.gp_Trsf();
    t.SetTranslation(new o.gp_Vec(...shift));
    const moved = new o.BRepBuilderAPI_Transform(curveWire(c), t, true, false).Shape();
    const mk = new o.BRepPrimAPI_MakePrism(moved, new o.gp_Vec(v.x, v.y, v.z), true, true);
    if (!mk.IsDone()) throw new Error('the curve could not be extruded');
    return mk.Shape();
}

/** Plasticity's Revolve of a curve: the curve turned about the axis into a sheet (as w3d_revolve_sheet). */
export function revolveCurve(c, axisPoint, axisDir, angle) {
    const o = oc();
    if (!Number.isFinite(angle) || Math.abs(angle) < 1e-9) return null;
    const d = new THREE.Vector3(...axisDir);
    if (d.length() < 1e-9) throw new Error('pick two different points for the axis');
    const a = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, angle));
    const mk = new o.BRepPrimAPI_MakeRevol(curveWire(c), new o.gp_Ax1(pnt(new THREE.Vector3(...axisPoint)), dir(d.normalize())), a, true);
    if (!mk.IsDone()) throw new Error('the curve could not be revolved about that axis');
    return mk.Shape();
}

/** Plasticity's Sweep of a curve: the curve carried along the path into a sheet (as w3d_sweep_sheet). */
export function sweepCurve(c, path) {
    const o = oc();
    const mk = new o.BRepOffsetAPI_MakePipeShell(wireOf(geometry(path)).Wire());
    mk.SetMode(false);
    mk.SetTransitionMode(o.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RightCorner);
    mk.Add(curveWire(c), false, false);
    mk.Build(new o.Message_ProgressRange());
    if (!mk.IsDone()) throw new Error('the curve could not be swept along that path');
    return mk.Shape();
}

export function loft(cs) {
    const o = oc();
    if (cs.length < 2) throw new Error('select two regions or more to loft');
    const mk = new o.BRepOffsetAPI_ThruSections(true, false, 1e-6);
    for (const c of cs) mk.AddWire(section(c).wire);
    mk.Build(new o.Message_ProgressRange());
    if (!mk.IsDone()) throw new Error('no surface could be lofted through those profiles');
    return mk.Shape();
}

/**
 * Plasticity's Loft of curves: a sheet through the drawn curves (open or closed) in order; with
 * `loop` (three curves or more) it runs on from the last back to the first. As w3d_loft_sheet: the
 * first wire given again last is what closes the sheet.
 */
export function loftSheet(cs, loop = false, simplify = true) {
    const o = oc();
    if (cs.length < 2) throw new Error('select two curves or more, in order, to loft');
    if (loop && cs.length < 3) throw new Error('a loop needs three curves or more');
    const ws = cs.map(c => wireOf(geometry(c)).Wire());
    const mk = new o.BRepOffsetAPI_ThruSections(false, false, 1e-6);
    for (const w of ws) mk.AddWire(w);
    if (loop) mk.AddWire(ws[0]);
    mk.Build(new o.Message_ProgressRange());
    if (!mk.IsDone()) throw new Error('no surface could be lofted through those curves');
    return simplify ? flatFaces(mk.Shape()) : mk.Shape();
}

/**
 * Loft's Simplify (on to begin with): faces of the loft that lie flat become trimmed planes on the
 * same edges, rather than the loft's own B-spline surfaces; curved faces stay as they are. As
 * w3d_flat_faces on the desktop.
 */
export function flatFaces(shape) {
    const o = oc(), faces = [];
    let changed = false;
    for (const ex = new o.TopExp_Explorer(shape, o.TopAbs_ShapeEnum.TopAbs_FACE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) {
        const f = o.TopoDS.Face(ex.Current()), flat = flatFace(f);
        faces.push(flat ?? f);
        changed ||= !!flat;
    }
    if (!changed) return shape;
    if (faces.length === 1) return faces[0];
    const sew = new o.BRepBuilderAPI_Sewing(1e-6, true, true, true, false);
    for (const f of faces) sew.Add(f);
    sew.Perform(new o.Message_ProgressRange());
    return sew.SewedShape();
}

/**
 * Sweep's Simplify (inferred from Loft's; the manual does not say): flatFaces on a sweep, made a
 * solid again when it was one. The shape as it was when nothing lies flat or the planes don't
 * close up. As w3d_simplify_flat on the desktop.
 */
export function simplifyFlat(shape) {
    const o = oc(), out = flatFaces(shape);
    if (out === shape || count(shape, 'TopAbs_SOLID') === 0) return out;
    const ex = new o.TopExp_Explorer(out, o.TopAbs_ShapeEnum.TopAbs_SHELL, o.TopAbs_ShapeEnum.TopAbs_SHAPE);
    if (!ex.More()) return shape;
    const mk = new o.BRepBuilderAPI_MakeSolid(o.TopoDS.Shell(ex.Current()));
    if (!mk.IsDone()) return shape;
    const solid = mk.Solid();
    o.BRepLib.OrientClosedSolid(solid);
    return new o.BRepCheck_Analyzer(solid, true, false, false).IsValid() ? solid : shape;
}

/** A trimmed plane on the face's edges when the face lies flat (to 1e-7 of its size), else null. */
function flatFace(f) {
    const o = oc(), s = new o.BRepAdaptor_Surface(f, true);
    if (s.GetType() === o.GeomAbs_SurfaceType.GeomAbs_Plane) return null;
    const mk = new o.BRepBuilderAPI_MakeFace(o.BRepTools.OuterWire(f), true);
    if (!mk.IsDone()) return null;
    const plane = new o.BRepAdaptor_Surface(mk.Face(), true);
    if (plane.GetType() !== o.GeomAbs_SurfaceType.GeomAbs_Plane) return null;
    const pln = plane.Plane(), l = pln.Location(), d = pln.Axis().Direction();
    const [u0, u1, v0, v1] = [s.FirstUParameter(), s.LastUParameter(), s.FirstVParameter(), s.LastVParameter()];
    const pts = [];
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) pts.push(s.Value(u0 + (u1 - u0) * i / 8, v0 + (v1 - v0) * j / 8));
    const size = Math.max(1e-9, ...pts.map(p => Math.hypot(p.X() - pts[0].X(), p.Y() - pts[0].Y(), p.Z() - pts[0].Z())));
    if (pts.some(p => Math.abs((p.X() - l.X()) * d.X() + (p.Y() - l.Y()) * d.Y() + (p.Z() - l.Z()) * d.Z()) > 1e-7 * size)) return null;
    // A further hole in the face (none from a loft) would need adding; keep the loft's face then.
    if (count(f, 'TopAbs_WIRE') > 1) return null;
    const out = mk.Face();
    return f.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED ? o.TopoDS.Face(out.Reversed()) : out;
}

/** Point and tangent a fraction `f` along the path. */
function along(g, f) {
    if (g.circle) {
        const { center, radius, x, y } = g.circle, t = f * 2 * Math.PI;
        return { point: center.clone().addScaledVector(x, radius * Math.cos(t)).addScaledVector(y, radius * Math.sin(t)), tangent: x.clone().multiplyScalar(-Math.sin(t)).addScaledVector(y, Math.cos(t)) };
    }
    const pts = g.closed ? [...g.points, g.points[0]] : g.points;
    const lengths = pts.slice(1).map((p, i) => p.distanceTo(pts[i]));
    let s = f * lengths.reduce((a, b) => a + b, 0);
    for (let i = 0; i < lengths.length; i++) {
        if (s <= lengths[i] || i === lengths.length - 1) {
            const tangent = pts[i + 1].clone().sub(pts[i]).normalize();
            return { point: pts[i].clone().addScaledVector(tangent, Math.min(s, lengths[i])), tangent };
        }
        s -= lengths[i];
    }
}

/**
 * The profile a fraction `f` along path geometry `g`: turned (`twist` × f) and scaled about its
 * centre, then carried by the path's own turn (parallel transport) and position, as on the desktop.
 */
function carried(prof, g, f, steps, twist = 0, scale = 1) {
    const o = oc();
    const t = new o.gp_Trsf();
    t.SetRotation(new o.gp_Ax1(pnt(prof.centre), dir(prof.normal)), twist * f);
    const grow = new o.gp_Trsf();
    grow.SetScale(pnt(prof.centre), 1 + (scale - 1) * f);
    const carry = new THREE.Quaternion();
    const start = along(g, 0);
    let prev = start.tangent;
    for (let i = 1; i <= steps; i++) {
        const tan = along(g, f * i / steps).tangent;
        carry.premultiply(new THREE.Quaternion().setFromUnitVectors(prev.clone().normalize(), tan.clone().normalize()));
        prev = tan;
    }
    const r = new o.gp_Trsf();
    const ax = new THREE.Vector3(carry.x, carry.y, carry.z);
    if (ax.length() > 1e-12) r.SetRotation(new o.gp_Ax1(pnt(start.point), dir(ax.normalize())), 2 * Math.acos(Math.min(1, Math.max(-1, carry.w))));
    const end = along(g, f).point;
    const move = new o.gp_Trsf();
    move.SetTranslation(pnt(start.point), pnt(end));
    const all = move.Multiplied(r).Multiplied(grow).Multiplied(t);
    return o.TopoDS.Wire(new o.BRepBuilderAPI_Transform(prof.wire, all, true, false).Shape());
}

/**
 * The rigid motion carrying a profile a fraction `f` along path `a` (an adaptor of the path's wire):
 * the path's turn by parallel transport about its start, then its position, as the desktop's
 * w3d_path_motion; and the angle the tangent turned through.
 */
function pathMotion(a, f, steps) {
    const o = oc();
    const carry = new THREE.Quaternion();
    const t1 = a.t0 + (a.t1 - a.t0) * f, start = a.at(a.t0);
    let prev = a.tangent(a.t0), turned = 0;
    for (let i = 1; i <= steps; i++) {
        const tan = a.tangent(a.t0 + (t1 - a.t0) * i / steps);
        turned += prev.angleTo(tan);
        carry.premultiply(new THREE.Quaternion().setFromUnitVectors(prev, tan));
        prev = tan;
    }
    const r = new o.gp_Trsf();
    const ax = new THREE.Vector3(carry.x, carry.y, carry.z);
    if (ax.length() > 1e-12) r.SetRotation(new o.gp_Ax1(pnt(start), dir(ax.normalize())), 2 * Math.acos(Math.min(1, Math.max(-1, carry.w))));
    const move = new o.gp_Trsf();
    move.SetTranslation(pnt(start), pnt(a.at(t1)));
    return { trsf: move.Multiplied(r), turned };
}

/** Face `index` of `shape`, a copy of its own. */
function faceCopy(shape, index) {
    const o = oc();
    let i = 0;
    for (const ex = new o.TopExp_Explorer(shape, o.TopAbs_ShapeEnum.TopAbs_FACE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next(), i++) {
        if (i === index) return o.TopoDS.Face(new o.BRepBuilderAPI_Transform(ex.Current(), new o.gp_Trsf(), true, false).Shape());
    }
    throw new Error('that face no longer exists');
}

/**
 * Revolve or Sweep of a body's face as it is, curved or flat, its holes with it (Plasticity revolves
 * and sweeps faces), as the desktop's w3d_form_face: `how` is { kind: 'revolve', axisPoint, axisDir,
 * angle } or { kind: 'sweep', path } with `path` a drawn curve. OpenCascade's pipe of a face loses a
 * curved face's trim at the ends and bends a profile that is not flat, so a sweep lofts each of the
 * face's wires through copies of itself moved along the path and closes the ends with the face.
 */
export function formFace(shape, index, how) {
    const o = oc();
    const f = faceCopy(shape, index);
    if (how.kind === 'revolve') {
        const d = new THREE.Vector3(...how.axisDir);
        if (d.length() < 1e-9) throw new Error('pick two different points for the axis');
        if (!Number.isFinite(how.angle) || Math.abs(how.angle) < 1e-9) return null;
        const a = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, how.angle));
        const mk = new o.BRepPrimAPI_MakeRevol(f, new o.gp_Ax1(pnt(new THREE.Vector3(...how.axisPoint)), dir(d.normalize())), a, true);
        if (!mk.IsDone()) throw new Error('the face could not be revolved about that axis');
        return mk.Shape();
    }
    const g = geometry(how.path), a = adaptor(wireOf(g).Wire());
    const last = pathMotion(a, 1, 256);
    const straight = !g.circle && !g.spline && !g.arc && !g.ellipse && !g.spiral && !g.pieces && g.points.length === 2;
    const n = straight ? 1 : Math.max(8, Math.ceil(Math.max(last.turned, Math.PI / 8) / (Math.PI / 32)));
    const sew = new o.BRepBuilderAPI_Sewing(1e-4, true, true, true, false);
    for (const ex = new o.TopExp_Explorer(f, o.TopAbs_ShapeEnum.TopAbs_WIRE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) {
        const mk = new o.BRepOffsetAPI_ThruSections(false, straight, 1e-6);
        for (let i = 0; i <= n; i++) {
            const at = i === n ? last.trsf : pathMotion(a, i / n, 4 * n).trsf;
            mk.AddWire(o.TopoDS.Wire(i === 0 ? ex.Current() : new o.BRepBuilderAPI_Transform(ex.Current(), at, true, false).Shape()));
        }
        mk.CheckCompatibility(false);
        mk.Build(new o.Message_ProgressRange());
        if (!mk.IsDone()) throw new Error('the face could not be swept along that path');
        sew.Add(mk.Shape());
    }
    sew.Add(f);
    sew.Add(new o.BRepBuilderAPI_Transform(f, last.trsf, true, false).Shape());
    sew.Perform(new o.Message_ProgressRange());
    if (sew.NbFreeEdges() > 0) throw new Error('the swept face did not close into a solid');
    const solid = new o.BRepBuilderAPI_MakeSolid();
    let shells = 0;
    for (const ex = new o.TopExp_Explorer(sew.SewedShape(), o.TopAbs_ShapeEnum.TopAbs_SHELL, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next(), shells++) solid.Add(o.TopoDS.Shell(ex.Current()));
    if (shells !== 1) throw new Error('the swept face did not close into a solid');
    const out = solid.Solid();
    o.BRepLib.OrientClosedSolid(out);
    return out;
}

export function sweep(c, path, twist = 0, scale = 1) {
    const o = oc();
    if (!Number.isFinite(twist) || !(scale > 0)) throw new Error('the end scale must be greater than zero');
    const prof = section(c), g = geometry(path);
    const plain = Math.abs(twist) < 1e-12 && Math.abs(scale - 1) < 1e-12;
    if (!plain && (g.circle || g.closed)) throw new Error('twist and scale need a path with two ends');
    const sectionAt = (f, steps) => carried(prof, g, f, steps, twist, scale);
    if (Math.abs(twist) > 1e-12) {
        const n = Math.max(8, Math.ceil(Math.abs(twist) / (Math.PI / 12)));
        const mk = new o.BRepOffsetAPI_ThruSections(true, false, 1e-6);
        for (let i = 0; i <= n; i++) mk.AddWire(sectionAt(i / n, 4 * n));
        mk.CheckCompatibility(false);
        mk.Build(new o.Message_ProgressRange());
        if (!mk.IsDone()) throw new Error('the profile could not be twisted along that path');
        return mk.Shape();
    }
    const spine = wireOf(g);
    const mk = new o.BRepOffsetAPI_MakePipeShell(spine.Wire());
    // Along a spiral the profile follows the Frenet frame, so it stays upright to the axis.
    mk.SetMode(!!g.spiral);
    mk.SetTransitionMode(o.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RightCorner);
    mk.Add(prof.wire, false, false);
    if (!plain) mk.Add(sectionAt(1, 64), spine.Vertex(), false, false);
    mk.Build(new o.Message_ProgressRange());
    if (!mk.IsDone()) throw new Error('the profile could not be swept along that path');
    if (!mk.MakeSolid()) throw new Error('the sweep did not close into a solid');
    return mk.Shape();
}

const V3 = p => new THREE.Vector3(p.X(), p.Y(), p.Z());

/** A wire as a curve: its parameter range, points and tangents. */
function adaptor(wire) {
    const a = new (oc().BRepAdaptor_CompCurve)(wire, false), t0 = a.FirstParameter(), t1 = a.LastParameter();
    const at = t => V3(a.Value(Math.min(t1, Math.max(t0, t))));
    const h = (t1 - t0) * 1e-6;
    return { t0, t1, at, tangent: t => at(t + h).sub(at(t - h)).normalize() };
}

/** The nearest points of two shapes and the gap between them. */
function nearest(a, b) {
    const d = new (oc().BRepExtrema_DistShapeShape)(a, b);
    if (!d.IsDone()) throw new Error('the guide could not be measured against the profile');
    return { gap: d.Value(), on1: V3(d.PointOnShape1(1)), on2: V3(d.PointOnShape2(1)) };
}

/** A guide wire turned, if need be, to start nearer `from`; with its start point. */
function guideFrom(c, from) {
    const o = oc(), w = curveWire(c), g = adaptor(w);
    const vertex = p => new o.BRepBuilderAPI_MakeVertex(pnt(p)).Shape();
    const reversed = nearest(vertex(g.at(g.t1)), from).gap < nearest(vertex(g.at(g.t0)), from).gap - 1e-9;
    return reversed ? o.TopoDS.Wire(w.Reversed()) : w;
}

/** Where curve `g` crosses the plane through `p` square to `n`; the crossing nearest `near`. As w3d_crossing. */
function crossing(g, p, n, near) {
    const side = t => g.at(t).sub(p).dot(n), steps = 400;
    let best = null, prev = side(g.t0);
    for (let i = 1; i <= steps; i++) {
        let a = g.t0 + (g.t1 - g.t0) * (i - 1) / steps, b = g.t0 + (g.t1 - g.t0) * i / steps;
        const now = side(b);
        if (Math.abs(prev) < 1e-12 || prev * now <= 0) {
            let sa = prev;
            for (let k = 0; k < 80; k++) { const m = (a + b) / 2, sm = side(m); if (sa * sm <= 0) b = m; else { a = m; sa = sm; } }
            const q = g.at((a + b) / 2);
            if (!best || q.distanceTo(near) < best.distanceTo(near)) best = q;
        }
        prev = now;
    }
    if (!best) throw new Error('the guide does not run beside the path all the way; it must reach as far as the path does');
    return best;
}

/** Turn about `axis` through `pivot` taking `from` toward `to`, scaled to reach it when `grow`. As w3d_onto. */
function onto(pivot, axis, from, to, grow) {
    const o = oc(), n = axis.clone().normalize();
    const u = from.clone().sub(pivot), v = to.clone().sub(pivot);
    u.addScaledVector(n, -u.dot(n));
    v.addScaledVector(n, -v.dot(n));
    if (u.length() < 1e-7) throw new Error('the guide must touch the profile away from the path');
    if (v.length() < 1e-7) throw new Error('the guide crosses the path; keep it to one side');
    const angle = Math.atan2(u.clone().cross(v).dot(n), u.dot(v));
    const turn = new o.gp_Trsf(), scale = new o.gp_Trsf();
    turn.SetRotation(new o.gp_Ax1(pnt(pivot), dir(n)), angle);
    if (grow) scale.SetScale(pnt(pivot), v.length() / u.length());
    return scale.Multiplied(turn);
}

/**
 * Plasticity's Sweep with a guide (`method` 'point' scales the section to keep touching it,
 * 'chord' and 'curve' only turn it) or, without one, `align` 'parallel' to keep the section at its
 * drawn angle, and `corner` 'round' to round it about the path's corners rather than mitre them.
 * As w3d_sweep_guided.
 */
export function sweepGuided(c, path, guides, method = 'point', align = 'normal', corner = 'mitre') {
    const o = oc(), prof = section(c), g = geometry(path), spine = wireOf(g).Wire();
    guides = guides ? [guides].flat() : [];
    if (!guides.length) {
        const mk = new o.BRepOffsetAPI_MakePipeShell(spine);
        if (align === 'parallel') mk.SetMode(new o.gp_Ax2());
        else mk.SetMode(!!g.spiral);
        mk.SetTransitionMode(corner === 'round' ? o.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RoundCorner : o.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RightCorner);
        mk.Add(prof.wire, false, false);
        mk.Build(new o.Message_ProgressRange());
        if (!mk.IsDone()) throw new Error('the profile could not be swept along that path');
        if (!mk.MakeSolid()) throw new Error('the sweep did not close into a solid');
        return mk.Shape();
    }
    if (!['point', 'chord', 'curve'].includes(method)) throw new Error('the guide method is Point, Chord or Curve');
    if (g.circle || g.closed) throw new Error('a guide needs a path with two ends');
    const along = adaptor(spine);
    // Per guide: its curve, where it touches the profile, and its length to each of many samples (for Curve).
    const rails = guides.map(guide => {
        const rail = adaptor(guideFrom(guide, prof.wire));
        const touch = nearest(new o.BRepBuilderAPI_MakeVertex(pnt(rail.at(rail.t0))).Shape(), prof.wire);
        if (touch.gap > 0.01) throw new Error('a guide does not touch the profile; snap its end onto it');
        const samples = 2000, lengths = [0];
        for (let i = 1; i <= samples; i++) lengths.push(lengths[i - 1] + rail.at(rail.t0 + (rail.t1 - rail.t0) * i / samples).distanceTo(rail.at(rail.t0 + (rail.t1 - rail.t0) * (i - 1) / samples)));
        const byLength = f => {
            const want = f * lengths[samples];
            let i = lengths.findIndex(l => l >= want);
            if (i <= 0) return rail.at(i < 0 ? rail.t1 : rail.t0);
            const k = (want - lengths[i - 1]) / Math.max(1e-12, lengths[i] - lengths[i - 1]);
            return rail.at(rail.t0 + (rail.t1 - rail.t0) * (i - 1 + k) / samples);
        };
        return { rail, contact: touch.on2, last: touch.on2, byLength };
    });
    if (rails.length === 2 && rails[0].contact.distanceTo(rails[1].contact) < 1e-6) throw new Error('the two guides touch the profile at one point; start them apart');
    const stations = 32, sub = 8, start = along.at(along.t0);
    const mk = new o.BRepOffsetAPI_ThruSections(true, false, 1e-6);
    const carry = new THREE.Quaternion();
    let prev = along.tangent(along.t0);
    for (let i = 0; i <= stations; i++) {
        if (i > 0) for (let k = 1; k <= sub; k++) {
            const tan = along.tangent(along.t0 + (along.t1 - along.t0) * ((i - 1) * sub + k) / (stations * sub));
            carry.premultiply(new THREE.Quaternion().setFromUnitVectors(prev, tan));
            prev = tan;
        }
        const t = along.t0 + (along.t1 - along.t0) * i / stations, p = along.at(t), tan = along.tangent(t);
        const r = new o.gp_Trsf(), move = new o.gp_Trsf();
        const ax = new THREE.Vector3(carry.x, carry.y, carry.z);
        if (ax.length() > 1e-12) r.SetRotation(new o.gp_Ax1(pnt(start), dir(ax.clone().normalize())), 2 * Math.acos(Math.min(1, Math.max(-1, carry.w))));
        move.SetTranslation(pnt(start), pnt(p));
        const place = move.Multiplied(r);
        // Where each guide is at this station: by length along it (Curve), or where it crosses the
        // section's plane (Point, Chord).
        const target = rails.map(g => (g.last = method === 'curve' ? g.byLength(i / stations) : i === 0 ? g.contact : i === stations ? g.rail.at(g.rail.t1) : crossing(g.rail, p, tan, g.last)));
        const cNow = rails[0].contact.clone().sub(start).applyQuaternion(carry).add(p);
        let all;
        if (rails.length === 1) all = onto(p, tan, cNow, target[0], method === 'point').Multiplied(place);
        else {
            // Two guides: the section is moved onto the first guide's point, then turned and scaled
            // in its plane about it onto the second's, so it touches both whatever the method.
            const first = new o.gp_Trsf();
            first.SetTranslation(pnt(cNow), pnt(target[0]));
            all = first.Multiplied(place);
            all = onto(target[0], tan, V3(pnt(rails[1].contact).Transformed(all)), target[1], true).Multiplied(all);
        }
        let placed = o.TopoDS.Wire(new o.BRepBuilderAPI_Transform(prof.wire, all, true, false).Shape());
        // Past two guides the placed section is bent to meet the rest too, as Loft does; the first
        // two already touch theirs and stay pinned.
        if (rails.length > 2) placed = warpWire(placed, rails.map(g => V3(pnt(g.contact).Transformed(all))), target);
        mk.AddWire(placed);
    }
    mk.CheckCompatibility(false);
    mk.Build(new o.Message_ProgressRange());
    if (!mk.IsDone()) throw new Error('the profile could not follow that guide; check it runs beside the path all along');
    return mk.Shape();
}

/** A region's area centre and the normal of its plane. */
function planeOf(c) {
    const o = oc(), f = face(section(c).wire), g = new o.GProp_GProps();
    o.BRepGProp.SurfaceProperties(f, g, false, false);
    return { centre: V3(g.CentreOfMass()), normal: plane(c).n.clone().normalize() };
}

/** Section edges joined into wires. */
function wiresOf(edges) {
    const o = oc(), wires = [];
    let left = [...edges];
    while (left.length) {
        const mk = new o.BRepBuilderAPI_MakeWire();
        mk.Add(left.shift());
        for (let added = true; added && left.length;) {
            added = false;
            for (let i = 0; i < left.length; i++) {
                mk.Add(left[i]);
                if (mk.IsDone() && mk.Error() === o.BRepBuilderAPI_WireError.BRepBuilderAPI_WireDone) { left.splice(i, 1); added = true; break; }
            }
        }
        wires.push(mk.Wire());
    }
    return wires;
}

/**
 * The closed wire `w` bent so that its points `at` land on `to`: each point moves by the moves of the
 * guide points either side of it along the wire, eased between them (smoothstep in arc length), as
 * w3d_warp_wire. The wire is sampled, split at its corners, and each piece remade as a smooth curve.
 */
function warpWire(w, at, to) {
    const o = oc(), a = adaptor(w), n = 96;
    const pts = [];
    for (let i = 0; i < n; i++) pts.push(a.at(a.t0 + (a.t1 - a.t0) * i / n));
    // The guide points themselves are samples, so they land exactly.
    for (const p of at) {
        let best = 0, bestD = Infinity, foot = null;
        for (let i = 0; i < pts.length; i++) {
            const u = pts[i], v = pts[(i + 1) % pts.length], d = v.clone().sub(u);
            const t = Math.min(1, Math.max(0, p.clone().sub(u).dot(d) / Math.max(d.lengthSq(), 1e-30))), q = u.clone().addScaledVector(d, t);
            if (q.distanceTo(p) < bestD) { bestD = q.distanceTo(p); best = i; foot = t; }
        }
        if (foot < 1e-9) pts[best] = p.clone();
        else if (foot > 1 - 1e-9) pts[(best + 1) % pts.length] = p.clone();
        else pts.splice(best + 1, 0, p.clone());
    }
    const s = [0];
    for (let i = 1; i <= pts.length; i++) s.push(s[i - 1] + pts[i % pts.length].distanceTo(pts[i - 1]));
    const total = s[pts.length];
    if (total < 1e-9) throw new Error('a section of the loft has no length');
    const where = p => s[pts.findIndex(q => q.distanceTo(p) < 1e-9)];
    const pins = at.map((p, j) => ({ s: where(p), d: to[j].clone().sub(p) })).sort((x, y) => x.s - y.s);
    const shift = x => {
        let hi = pins.findIndex(q => q.s > x);
        if (hi < 0) hi = pins.length;
        const A = pins[(hi + pins.length - 1) % pins.length], B = pins[hi % pins.length];
        let gap = B.s - A.s, off = x - A.s;
        if (gap <= 0) gap += total;
        if (off < 0) off += total;
        let t = gap > 1e-12 ? Math.min(1, off / gap) : 0;
        t = t * t * (3 - 2 * t);
        return A.d.clone().multiplyScalar(1 - t).addScaledVector(B.d, t);
    };
    const moved = pts.map((p, i) => p.clone().add(shift(s[i])));
    // Corners: where the wire turns by more than 15° between samples.
    const turn = i => {
        const u = pts[i].clone().sub(pts[(i + pts.length - 1) % pts.length]).normalize(), v = pts[(i + 1) % pts.length].clone().sub(pts[i]).normalize();
        return u.dot(v) < Math.cos(15 * Math.PI / 180);
    };
    const corners = pts.map((_, i) => i).filter(turn);
    const mk = new o.BRepBuilderAPI_MakeWire();
    if (!corners.length) mk.Add(new o.BRepBuilderAPI_MakeEdge(interpolate(moved, true)).Edge());
    else corners.forEach((c, k) => {
        const end = corners[(k + 1) % corners.length], piece = [];
        for (let i = c; ; i = (i + 1) % pts.length) { piece.push(moved[i]); if (i === end && piece.length > 1) break; }
        mk.Add(new o.BRepBuilderAPI_MakeEdge(interpolate(piece, false)).Edge());
    });
    if (!mk.IsDone()) throw new Error('a section of the loft could not be bent onto the guides');
    return mk.Wire();
}

/**
 * Plasticity's Loft with guides: the plain loft cut at stations between each pair of regions, each
 * cut moved onto the one guide, or turned and scaled in its plane onto the two (and bent onto any
 * more), and the regions and cuts lofted. As w3d_loft_guided.
 */
export function loftGuided(cs, guides) {
    if (cs.length < 2) throw new Error('select two regions or more to loft');
    if (!guides.length) throw new Error('select the guide curves');
    const planes = cs.map(planeOf);
    return loftAlong(cs.map(c => section(c).wire), guides, true, loft(cs), i => planes[i]);
}

/** Plasticity's Loft of faces: a solid through the faces' outer boundaries, in order. As w3d_loft_faces. */
export function loftFaces(faces) {
    const o = oc();
    if (faces.length < 2) throw new Error('select two faces or more, in order, to loft');
    const mk = new o.BRepOffsetAPI_ThruSections(true, false, 1e-6);
    for (const f of faces) mk.AddWire(o.BRepTools.OuterWire(o.TopoDS.Face(f)));
    mk.Build(new o.Message_ProgressRange());
    if (!mk.IsDone()) throw new Error('no solid could be lofted between those faces');
    const s = mk.Shape();
    if (!new o.BRepCheck_Analyzer(s, true, false, false).IsValid() || count(s, 'TopAbs_SOLID') === 0) throw new Error('the loft between those faces crosses itself');
    return s;
}

/**
 * Plasticity's Loft of curves with guides (Shift+click): a sheet through the curves, in order, its
 * sides running along the guides, as loftGuided does for regions. As w3d_loft_sheet_guided.
 */
export function loftSheetGuided(cs, guides, simplify = true, trim = { guides: true, profiles: true }) {
    if (!guides.length) return loftSheet(cs, false, simplify);
    if (cs.length < 2) throw new Error('select two curves or more, in order, to loft');
    let ws = cs.map(c => wireOf(geometry(c)).Wire());
    // Trim overlap, Guides: the sheet stops at the guides, each open profile cut between the
    // outermost guides touching it (two guides or more).
    if (trim.guides !== false && guides.length >= 2) ws = ws.map(w => trimBetweenGuides(w, guides.map(g => curveWire(g))));
    const plain = plainLoft(ws);
    const sheet = loftAlong(ws, guides, false, plain, (i, j) => stationOf(ws[i], ws[j]), trim.profiles === false);
    return simplify ? flatFaces(sheet) : sheet;
}

/** The plain loft through wires, a sheet. */
function plainLoft(ws) {
    const o = oc(), mk = new o.BRepOffsetAPI_ThruSections(false, false, 1e-6);
    for (const w of ws) mk.AddWire(w);
    mk.Build(new o.Message_ProgressRange());
    if (!mk.IsDone()) throw new Error('no surface could be lofted through those curves');
    return mk.Shape();
}

/** The parameter of curve `at` (t0..t1) nearest point `p`: sampled, then narrowed. */
function nearestParam(at, t0, t1, p, samples = 64) {
    let best = t0, bestD = Infinity;
    for (let i = 0; i <= samples; i++) { const t = t0 + (t1 - t0) * i / samples, d = at(t).distanceTo(p); if (d < bestD) { bestD = d; best = t; } }
    let a = Math.max(t0, best - (t1 - t0) / samples), b = Math.min(t1, best + (t1 - t0) / samples);
    for (let k = 0; k < 60; k++) {
        const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3;
        if (at(m1).distanceTo(p) < at(m2).distanceTo(p)) b = m2; else a = m1;
    }
    const t = (a + b) / 2;
    return { t, gap: at(t).distanceTo(p) };
}

/**
 * The open wire `w` cut between the two outermost points where `rails` touch it; the wire as it was
 * when it is closed or fewer than two rails touch it inside. As w3d_trim_between_guides.
 */
function trimBetweenGuides(w, rails) {
    const o = oc();
    const edges = [];
    for (const ex = new o.TopExp_Explorer(w, o.TopAbs_ShapeEnum.TopAbs_EDGE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) {
        const e = o.TopoDS.Edge(ex.Current()), { returnValue: g, First, Last } = o.BRep_Tool.Curve(e, 0, 0);
        const rev = e.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED;
        // s runs 0..1 along the wire's own direction.
        const param = s => rev ? Last - s * (Last - First) : First + s * (Last - First);
        edges.push({ g, First, Last, rev, param, at: s => V3(g.Value(param(s))) });
    }
    const ends = [edges[0].at(0), edges[edges.length - 1].at(1)];
    if (ends[0].distanceTo(ends[1]) < 1e-6) return w;
    // Where along the wire (edge number + s) each rail touches it.
    const spots = [];
    for (const r of rails) {
        const d = nearest(r, w);
        if (d.gap > 0.01) continue;
        let best = null;
        edges.forEach((e, k) => { const n = nearestParam(e.at, 0, 1, d.on2); if (!best || n.gap < best.gap) best = { gap: n.gap, pos: k + n.t }; });
        spots.push(best.pos);
    }
    if (spots.length < 2) return w;
    const lo = Math.min(...spots), hi = Math.max(...spots), span = edges.length;
    if (hi - lo < 1e-9) throw new Error('two guides touch a profile at one point; start them apart');
    if (lo < 1e-7 && hi > span - 1e-7) return w;
    const mk = new o.BRepBuilderAPI_MakeWire();
    for (let k = Math.floor(lo); k < span && k < hi; k++) {
        const e = edges[k], sa = Math.max(0, lo - k), sb = Math.min(1, hi - k);
        if (sb - sa < 1e-9) continue;
        const pa = e.param(sa), pb = e.param(sb);
        let piece = new o.BRepBuilderAPI_MakeEdge(e.g, Math.min(pa, pb), Math.max(pa, pb)).Edge();
        if (e.rev) piece = o.TopoDS.Edge(piece.Reversed());
        mk.Add(piece);
    }
    if (!mk.IsDone()) throw new Error('a profile could not be cut at the guides');
    return mk.Wire();
}

/**
 * A curve's centre and the normal to cut the plain loft square to, beside it (as w3d_station_of): a
 * flat curve whose plane faces the next one gives that plane, a straight one, or one lying across
 * the loft, faces the next curve.
 */
function stationOf(w, next) {
    const o = oc(), centre = s => { const g = new o.GProp_GProps(); o.BRepGProp.LinearProperties(s, g, false, false); return V3(g.CentreOfMass()); };
    const here = centre(w), span = centre(next).sub(here);
    if (span.length() < 1e-9) throw new Error('two profiles lie on top of each other');
    span.normalize();
    // The curve's plane, when it has one: the normal of the best plane through points along it.
    const a = adaptor(w), pts = Array.from({ length: 33 }, (_, k) => a.at(a.t0 + (a.t1 - a.t0) * k / 32));
    let n = null;
    for (let i = 1; i < pts.length && !n; i++) for (let j = i + 1; j < pts.length && !n; j++) {
        const c = pts[i].clone().sub(pts[0]).cross(pts[j].clone().sub(pts[0]));
        if (c.length() > 1e-6 * Math.max(1, pts[i].distanceTo(pts[0]) * pts[j].distanceTo(pts[0]))) n = c.normalize();
    }
    if (n && pts.every(p => Math.abs(p.clone().sub(pts[0]).dot(n)) < 1e-6) && Math.abs(n.dot(span)) > 0.3) return { centre: here, normal: n };
    return { centre: here, normal: span };
}

/**
 * The loft through the wires `profiles` along `guides`: a solid, or a sheet when not `solid`. With
 * `extend` (Trim overlap's Profiles off) the sheet runs on past the first and last profiles to the
 * guides' ends, those profiles carried along the guides.
 */
function loftAlong(profiles, guides, solid, plain, planeAt, extend = false) {
    const o = oc();
    const rails = guides.map(g => guideFrom(g, profiles[0]));
    const curves = rails.map(adaptor);
    const touch = rails.map(r => profiles.map(w => {
        const d = nearest(r, w);
        if (d.gap > 0.01) throw new Error('a guide does not touch every profile; snap it onto each one');
        return d.on2;
    }));
    const stations = 16;
    const mk = new o.BRepOffsetAPI_ThruSections(solid, false, 1e-6);
    // The end profile `i` carried to where the guides are at fraction f of their run past it.
    const overhang = (i, past) => {
        const plane = planeAt(i, past ? i - 1 : i + 1), n = plane.normal.clone().normalize();
        const runs = curves.map((g, j) => {
            const at = nearestParam(g.at, g.t0, g.t1, touch[j][i], 400).t;
            return { g, from: at, to: past ? g.t1 : g.t0, touch: touch[j][i] };
        });
        if (runs.every(r => Math.abs(r.to - r.from) < 1e-6 * Math.max(1, Math.abs(r.g.t1 - r.g.t0)))) return [];
        const out = [];
        for (let k = 1; k <= 4; k++) {
            const gs = runs.map(r => r.g.at(r.from + (r.to - r.from) * k / 4)), r0 = runs.map(r => r.touch);
            let t = new o.gp_Trsf();
            if (curves.length === 1) t.SetTranslation(pnt(r0[0]), pnt(gs[0]));
            else {
                const move = new o.gp_Trsf();
                move.SetTranslation(pnt(r0[0]), pnt(gs[0]));
                t = move.Multiplied(onto(r0[0], n, r0[1], r0[0].clone().add(gs[1].clone().sub(gs[0])), true));
            }
            let placed = o.TopoDS.Wire(new o.BRepBuilderAPI_Transform(profiles[i], t, true, false).Shape());
            if (curves.length > 2) placed = warpWire(placed, r0.map(p => V3(pnt(p).Transformed(t))), gs);
            out.push(placed);
        }
        return out;
    };
    if (extend) for (const w of overhang(0, false).reverse()) mk.AddWire(w);
    mk.AddWire(profiles[0]);
    for (let i = 0; i + 1 < profiles.length; i++) {
        const pa = planeAt(i, i + 1), pb = planeAt(i + 1, i);
        const ca = pa.centre, cb = pb.centre;
        const span = cb.clone().sub(ca);
        const na = pa.normal.clone(), nb = pb.normal.clone();
        if (na.dot(span) < 0) na.negate();
        if (nb.dot(span) < 0) nb.negate();
        for (let k = 1; k < stations; k++) {
            const s = k / stations, at = ca.clone().lerp(cb, s), n = na.clone().multiplyScalar(1 - s).addScaledVector(nb, s);
            if (n.length() < 1e-9) throw new Error('the profiles face opposite ways');
            n.normalize();
            const cutter = new o.BRepBuilderAPI_MakeFace(new o.gp_Pln(pnt(at), dir(n)), -1e5, 1e5, -1e5, 1e5).Face();
            const cut = new o.BRepAlgoAPI_Section(plain, cutter, false);
            cut.Approximation(true);
            cut.Build(new o.Message_ProgressRange());
            if (!cut.IsDone()) throw new Error('the loft could not be cut between its profiles');
            const edges = [];
            for (const ex = new o.TopExp_Explorer(cut.Shape(), o.TopAbs_ShapeEnum.TopAbs_EDGE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) edges.push(o.TopoDS.Edge(ex.Current()));
            const ws = wiresOf(edges);
            if (ws.length !== 1) throw new Error('the loft between those profiles folds over; guides need a simple loft');
            const w = ws[0], r = [], gs = [];
            curves.forEach((g, j) => {
                const guess = touch[j][i].clone().lerp(touch[j][i + 1], s);
                gs.push(crossing(g, at, n, guess));
                r.push(nearest(new o.BRepBuilderAPI_MakeVertex(pnt(guess)).Shape(), w).on2);
            });
            let t = new o.gp_Trsf();
            if (curves.length === 1) t.SetTranslation(pnt(r[0]), pnt(gs[0]));
            else {
                const move = new o.gp_Trsf();
                move.SetTranslation(pnt(r[0]), pnt(gs[0]));
                t = move.Multiplied(onto(r[0], n, r[1], r[0].clone().add(gs[1].clone().sub(gs[0])), true));
            }
            let placed = o.TopoDS.Wire(new o.BRepBuilderAPI_Transform(w, t, true, false).Shape());
            // Past two guides the section is bent to meet the rest too (the first two already do).
            if (curves.length > 2) placed = warpWire(placed, r.map(p => V3(pnt(p).Transformed(t))), gs);
            mk.AddWire(placed);
        }
        mk.AddWire(profiles[i + 1]);
    }
    if (extend) for (const w of overhang(profiles.length - 1, true)) mk.AddWire(w);
    mk.Build(new o.Message_ProgressRange());
    if (!mk.IsDone()) throw new Error('no surface could be lofted along those guides; check they run from the first profile to the last');
    return mk.Shape();
}

/**
 * Plasticity's Pipe: a tube of `radius` along `path`, its section a circle (`sides` 0) or a regular
 * polygon with corners on the radius; with a `thickness` the middle is hollow. As form.rs's pipe.
 */
export function pipe(path, radius, thickness = 0, sides = 0, angle = 0, scale = 1, profile = null) {
    const o = oc();
    // Plasticity's custom profile (C): a closed curve as the section, carried to the start of the
    // path with its area centre on it and its plane square to it, turned by Angle; it keeps its size.
    if (profile && thickness > 1e-9) throw new Error('a pipe with a custom profile is solid; set the thickness to 0');
    if (profile) radius = Math.max(radius, 1), thickness = 0;
    if (!Number.isFinite(angle)) throw new Error('the angle must be a number');
    if (!(scale > 1e-6) || !Number.isFinite(scale)) throw new Error('the end scale must be greater than zero');
    if (!Number.isFinite(radius) || radius <= 1e-6) throw new Error('the radius must be greater than zero');
    if (!Number.isFinite(thickness) || thickness < 0) throw new Error("the thickness can't be negative");
    if (thickness >= radius - 1e-6) throw new Error('the wall is as thick as the pipe; use a thinner wall or leave it solid');
    if (!Number.isInteger(sides) || sides === 1 || sides === 2 || sides < 0 || sides > 256) throw new Error("a pipe's section is round (0 sides) or has 3 to 256 sides");
    const g = geometry(path), start = along(g, 0);
    const n = start.tangent.clone().normalize();
    if (!(n.length() > 0.5)) throw new Error('the path is too short');
    const x = (Math.abs(n.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).addScaledVector(n, -(Math.abs(n.x) < 0.9 ? n.x : n.y)).normalize();
    const y = n.clone().cross(x);
    const custom = profile && (() => {
        const prof = section(profile), pl = plane(profile), g = new o.GProp_GProps();
        o.BRepGProp.SurfaceProperties(face(prof.wire), g, false, false);
        const xr = x.clone().multiplyScalar(Math.cos(angle)).addScaledVector(y, Math.sin(angle));
        const t = new o.gp_Trsf();
        t.SetDisplacement(new o.gp_Ax3(g.CentreOfMass(), dir(pl.n), dir(pl.x)), new o.gp_Ax3(pnt(start.point), dir(n), dir(xr)));
        return o.TopoDS.Wire(new o.BRepBuilderAPI_Transform(prof.wire, t, true, false).Shape());
    })();
    const ring = r => {
        if (custom) return custom;
        const mk = new o.BRepBuilderAPI_MakeWire();
        if (sides === 0) mk.Add(new o.BRepBuilderAPI_MakeEdge(new o.gp_Circ(new o.gp_Ax2(pnt(start.point), dir(n), dir(x)), r)).Edge());
        else {
            const at = i => { const a = 2 * Math.PI * (i % sides) / sides + angle; return start.point.clone().addScaledVector(x, r * Math.cos(a)).addScaledVector(y, r * Math.sin(a)); };
            for (let i = 0; i < sides; i++) mk.Add(new o.BRepBuilderAPI_MakeEdge(pnt(at(i)), pnt(at(i + 1))).Edge());
        }
        return mk.Wire();
    };
    const tapered = Math.abs(scale - 1) > 1e-12;
    if (tapered && (g.circle || g.closed)) throw new Error('scale needs a path with two ends');
    const tube = r => {
        const spine = wireOf(g);
        const mk = new o.BRepOffsetAPI_MakePipeShell(spine.Wire());
        mk.SetMode(!!g.spiral);
        mk.SetTransitionMode(o.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RightCorner);
        const w = ring(r);
        mk.Add(w, false, false);
        // Scale: the section at the far end is `scale` times the size, carried along the path as Sweep's is.
        if (tapered) mk.Add(carried({ wire: w, centre: start.point, normal: n }, g, 1, 64, 0, scale), spine.Vertex(), false, false);
        mk.Build(new o.Message_ProgressRange());
        if (!mk.IsDone()) throw new Error('the pipe could not follow that curve; use a smaller radius');
        if (!mk.MakeSolid()) throw new Error('the pipe did not close into a solid');
        return mk.Shape();
    };
    const outer = tube(radius);
    return thickness > 1e-9 ? boolean(outer, tube(radius - thickness), 'difference') : outer;
}

/**
 * Flat faces pushed out (positive) or in; each face's slab is joined or cut. Pushed out past the
 * body's outer wall beyond it, `grow` (Offset Face's Tab, as document.rs) stops the slab at the wall
 * ('fixed'), lets it carry on ('none'), or pushes the wall's faces out with it ('moving').
 */
export function offsetFlatFaces(shape, faces, distance, booleanWithHistory, chain, grow = 'moving') {
    const o = oc();
    let s = shape, history = null;
    const points = [];
    for (const ex = new o.TopExp_Explorer(shape, o.TopAbs_ShapeEnum.TopAbs_VERTEX, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) {
        const p = o.BRep_Tool.Pnt(o.TopoDS.Vertex(ex.Current()));
        points.push(new THREE.Vector3(p.X(), p.Y(), p.Z()));
    }
    const planes = Array.from({ length: count(shape, 'TopAbs_FACE') }, (_, j) => facePlane(shape, j));
    // Later faces keep their numbers only until the first boolean, so take their slabs up front.
    const slabs = [];
    for (const f of faces) {
        const p = planes[f];
        const wall = distance > 0 ? Math.max(0, ...points.map(q => q.clone().sub(p.origin).dot(p.normal))) : 0;
        const past = wall > 1e-6 && distance >= wall - 1e-6;
        slabs.push(extrudeFace(shape, f, past && grow === 'fixed' ? wall : distance));
        if (past && grow === 'moving' && distance > wall + 1e-6) {
            planes.forEach((q, g) => {
                if (q && q.normal.dot(p.normal) > 1 - 1e-9 && Math.abs(q.origin.clone().sub(p.origin).dot(p.normal) - wall) < 1e-5) slabs.push(extrudeFace(shape, g, distance - wall));
            });
        }
    }
    for (const slab of slabs) {
        const r = booleanWithHistory(s, slab, distance > 0 ? 'union' : 'difference');
        history = history ? chain(history, r.history) : r.history;
        s = r.shape;
    }
    // A pushed face ends up as the slab's far face; it stays the face that was picked, as on the
    // desktop, so it keeps its ref.
    const moved = [];
    for (const f of faces) {
        const p = planes[f], at = p.origin.clone().addScaledVector(p.normal, distance);
        for (let j = 0; j < count(s, 'TopAbs_FACE'); j++) {
            const q = facePlane(s, j);
            if (q && q.normal.dot(p.normal) > 1 - 1e-9 && Math.abs(q.origin.clone().sub(at).dot(p.normal)) < 1e-6) moved.push([f, j]);
        }
    }
    history.faces[0] = [...moved, ...history.faces[0].filter(([, j]) => !moved.some(([, k]) => k === j))];
    return { shape: s, history };
}

// --- Extrude with an angle, a wall thickness and a second side ----------------------------------
// As on the desktop: A leans the sides in by `angle` radians going away from the profile, Shift+T
// leaves walls `thickness` thick inside the outline, and `back` extrudes the other way as well.

/** The planar wire grown outwards by `d` (shrunk when negative), with sharp corners. */
function offsetWire(w, d) {
    const o = oc();
    if (Math.abs(d) < 1e-12) return w;
    const mk = new o.BRepOffsetAPI_MakeOffset(face(w), o.GeomAbs_JoinType.GeomAbs_Intersection, false);
    mk.Perform(d, 0);
    if (!mk.IsDone()) throw new Error('the outline cannot be shrunk that far');
    const wires = [];
    for (const ex = new o.TopExp_Explorer(mk.Shape(), o.TopAbs_ShapeEnum.TopAbs_WIRE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) wires.push(o.TopoDS.Wire(ex.Current()));
    if (wires.length !== 1) throw new Error('the outline cannot be shrunk that far');
    return wires[0];
}

function moved(shape, v) {
    const o = oc(), t = new o.gp_Trsf();
    t.SetTranslation(new o.gp_Vec(v.x, v.y, v.z));
    return new o.BRepBuilderAPI_Transform(shape, t, true, false).Shape();
}

/** The area a closed planar wire encloses. */
function enclosed(w) {
    const o = oc(), g = new o.GProp_GProps();
    o.BRepGProp.SurfaceProperties(face(w), g, false, false);
    return Math.abs(g.Mass());
}

/** The wire grown by `d` (shrunk when negative) whichever way round it runs, as a hole's runs the other way. */
function grown(w, d) {
    if (Math.abs(d) < 1e-12) return w;
    const r = offsetWire(w, d);
    return (enclosed(r) > enclosed(w)) === (d > 0) ? r : offsetWire(w, -d);
}

/**
 * The outline swept along unit `n` from `back` behind to `d` ahead; at height h it is grown by
 * `grow + slope * |h|`, so a slope of -tan(angle) leans the sides in by `angle`.
 */
function stack(w, n, d, back, grow, slope) {
    const o = oc(), sign = d < 0 ? -1 : 1;
    if (Math.abs(slope) < 1e-12) {
        const base = o.TopoDS.Face(moved(face(grown(w, grow)), n.clone().multiplyScalar(-sign * back)));
        const v = n.clone().multiplyScalar(d + sign * back);
        return new o.BRepPrimAPI_MakePrism(base, new o.gp_Vec(v.x, v.y, v.z), false, true).Shape();
    }
    const mk = new o.BRepOffsetAPI_ThruSections(true, true, 1e-6);
    for (const h of [...(back > 1e-12 ? [-sign * back] : []), 0, d]) mk.AddWire(o.TopoDS.Wire(moved(grown(w, grow + Math.abs(h) * slope), n.clone().multiplyScalar(h))));
    mk.Build(new o.Message_ProgressRange());
    if (!mk.IsDone()) throw new Error('the sides cannot lean that far');
    return mk.Shape();
}

/** The face's region swept by `stack`, its outline grown by `grow` and its holes shrunk to match. */
function regionStack(base, n, d, back, angle, grow) {
    const o = oc(), k = Math.tan(angle), outer = o.BRepTools.OuterWire(base);
    let solid = stack(outer, n, d, back, grow, -k);
    for (const ex = new o.TopExp_Explorer(base, o.TopAbs_ShapeEnum.TopAbs_WIRE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) {
        const hole = o.TopoDS.Wire(ex.Current());
        if (hole.IsSame(outer)) continue;
        solid = boolean(solid, stack(hole, n, d, back, -grow, k), 'difference');
    }
    return solid;
}

/** `base` (a planar face, holes and all) extruded along unit `n`, with Plasticity's Extrude options. */
export function shapedExtrude(base, n, d, back = 0, angle = 0, thickness = 0, outer = 0) {
    const o = oc();
    if (![d, back, angle, thickness, outer].every(Number.isFinite)) throw new Error('a distance is not a number');
    if (back < 0 || thickness < 0 || outer < 0) throw new Error("the far side and the thickness can't be negative");
    if (Math.abs(angle) >= Math.PI / 2 - 1e-6) throw new Error('the angle must be less than 90 degrees');
    if (Math.abs(angle) < 1e-12 && thickness < 1e-12 && outer < 1e-12) {
        const sign = d < 0 ? -1 : 1, f = o.TopoDS.Face(moved(base, n.clone().multiplyScalar(-sign * back))), v = n.clone().multiplyScalar(d + sign * back);
        return new o.BRepPrimAPI_MakePrism(f, new o.gp_Vec(v.x, v.y, v.z), false, true).Shape();
    }
    // `outer`, Plasticity's second Thickness: the walls also reach that far outside the outline (inferred).
    const solid = regionStack(base, n, d, back, angle, outer);
    if (thickness < 1e-12 && outer < 1e-12) return solid;
    return boolean(solid, regionStack(base, n, d, back, angle, -thickness), 'difference');
}

/**
 * The numbered face of `shape` as a face to extrude, with its outward normal: a flat face's plane
 * normal, a curved face's normal at the middle of its parameters (as the desktop's normal_at_center).
 */
export function faceBase(shape, index) {
    const o = oc(), p = facePlane(shape, index);
    let i = 0;
    for (const ex = new o.TopExp_Explorer(shape, o.TopAbs_ShapeEnum.TopAbs_FACE, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next(), i++) {
        if (i !== index) continue;
        const f = o.TopoDS.Face(ex.Current());
        return { face: o.TopoDS.Face(f.Oriented(o.TopAbs_Orientation.TopAbs_FORWARD)), normal: p?.normal ?? curvedNormal(f) };
    }
    throw new Error('that face no longer exists');
}

/** A curved face's outward normal at the middle of its parameter range. */
function curvedNormal(f) {
    const o = oc(), s = new o.BRepAdaptor_Surface(f, true);
    const u = (s.FirstUParameter() + s.LastUParameter()) / 2, v = (s.FirstVParameter() + s.LastVParameter()) / 2;
    const pt = new o.gp_Pnt(), du = new o.gp_Vec(), dv = new o.gp_Vec();
    s.D1(u, v, pt, du, dv);
    const n = new THREE.Vector3(du.X(), du.Y(), du.Z()).cross(new THREE.Vector3(dv.X(), dv.Y(), dv.Z()));
    if (!(n.length() > 1e-12)) throw new Error('that face has no direction to extrude in');
    if (f.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED) n.negate();
    return n.normalize();
}

/**
 * Plasticity's Cut with curves: each curve as a cutting sheet, its wire extruded `length` mm both
 * ways along its plane's normal, so it passes right through whatever it is drawn over.
 */
export function cutSheets(curves, length, dir = null) {
    const o = oc();
    if (!(length > 0)) throw new Error('nothing to cut');
    return curves.map(c => {
        // Screen Space: swept along the view instead of the curve's normal.
        const n = dir ? new THREE.Vector3(...dir).normalize() : plane(c).n, wire = wireOf(geometry(c)).Wire();
        const back = new o.gp_Trsf();
        back.SetTranslation(new o.gp_Vec(-n.x * length, -n.y * length, -n.z * length));
        const start = new o.BRepBuilderAPI_Transform(wire, back, true, false).Shape();
        return new o.BRepPrimAPI_MakePrism(start, new o.gp_Vec(2 * n.x * length, 2 * n.y * length, 2 * n.z * length), false, true).Shape();
    });
}
