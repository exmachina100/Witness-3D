// LABS part features (AI roadmap stage G, the B-side): a rib and a screw boss grown from a point
// above the inside of a part down to its wall, sized by the wall rules and drafted to the pull, so
// the part still passes the Quality Gate.
//
// Both are built the same way: a drafted blank from the top toward the part, long enough to pass
// through it; the part cut out of the blank; the piece that holds the top kept and joined on.
// So the feature follows a curved wall and never shows on the other side.

import * as THREE from 'three';
import { boolean, bounds, numbered, oc, volume } from './Kernel.js';

/** The rules, as fractions of the nominal wall, unless told otherwise. */
export const PART_RULES = {
    rib_ratio: 0.6,          // rib thickness at its root ÷ wall (sink marks start above this)
    rib_height_ratio: 3,     // tallest rib ÷ wall
    draft_deg: 1,
    boss_wall_ratio: 0.6,    // boss wall ÷ wall
    min_tip_mm: 0.4,         // thinnest a drafted rib or boss wall may get at its top
};

/** A rib for a wall: { thickness, max_height } (mm). */
export function ribSize(wall, rules = {}) {
    const r = { ...PART_RULES, ...rules };
    if (!(wall > 0)) throw new Error('the wall thickness must be above 0');
    return { thickness: wall * r.rib_ratio, max_height: wall * r.rib_height_ratio };
}

/** A screw boss for a hole and a wall: { hole, outer, wall } diameters and wall at the root (mm). */
export function bossSize(hole, wall, rules = {}) {
    const r = { ...PART_RULES, ...rules };
    if (!(hole > 0) || !(wall > 0)) throw new Error('the hole and the wall must be above 0');
    const w = wall * r.boss_wall_ratio;
    return { hole, outer: hole + 2 * w, wall: w };
}

/** The width at the top of a drafted feature `height` tall that is `root` wide at its root. */
export function tipWidth(root, height, draftDeg) { return root - 2 * height * Math.tan(draftDeg * Math.PI / 180); }

const V = a => new THREE.Vector3(a[0], a[1], a[2]);
const pnt = v => new (oc().gp_Pnt)(v.x, v.y, v.z);

function polygonFace(points) {
    const o = oc(), wire = new o.BRepBuilderAPI_MakeWire();
    points.forEach((q, i) => wire.Add(new o.BRepBuilderAPI_MakeEdge(pnt(q), pnt(points[(i + 1) % points.length])).Edge()));
    return new o.BRepBuilderAPI_MakeFace(wire.Wire(), true).Face();
}

/** How far `shape` reaches along unit `d`: [least, most]. */
function span(shape, d) {
    const b = bounds(shape);
    let lo = Infinity, hi = -Infinity;
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) { const s = x * d.x + y * d.y + z * d.z; lo = Math.min(lo, s); hi = Math.max(hi, s); }
    return [lo, hi];
}

/** How far the corners of `shape` reach along unit `d`: [least, most]. Tight where bounds() is loose (lofted faces). */
function cornerSpan(shape, d) {
    const o = oc();
    let lo = Infinity, hi = -Infinity;
    for (const v of numbered(shape, 'TopAbs_VERTEX')) { const p = o.BRep_Tool.Pnt(o.TopoDS.Vertex(v)), s = p.X() * d.x + p.Y() * d.y + p.Z() * d.z; lo = Math.min(lo, s); hi = Math.max(hi, s); }
    return [lo, hi];
}

/** The piece of blank − part that holds the blank's top (at `top` along `d`), and how tall it is. */
function rooted(blank, part, d, top, reach) {
    const o = oc(), cut = boolean(blank, part, 'difference');
    const pieces = numbered(cut, 'TopAbs_SOLID').map(s => o.TopoDS.Solid(s));
    const piece = pieces.find(s => Math.abs(cornerSpan(s, d)[0] - top) < 1e-6);
    if (!piece) throw new Error('the top is inside the part; start above its wall');
    const height = cornerSpan(piece, d)[1] - top;
    if (height > reach - 1e-6) throw new Error('that does not reach the part; aim it at the wall');
    return { piece, height };
}

/**
 * A rib on `part` under the line a→b (model points above the wall), grown along `toward` (the unit
 * direction from the top into the wall, the opposite of the pull), `thickness` wide at its root,
 * drafted `draft` degrees. Returns { shape (part with the rib), piece, height, tip }.
 */
export function ribShape(part, { a, b, toward, thickness, draft = PART_RULES.draft_deg, min_tip = PART_RULES.min_tip_mm }) {
    if (!(thickness > 0)) throw new Error('the rib thickness must be above 0');
    if (!(draft >= 0 && draft < 45)) throw new Error('the draft runs from 0 to 45 degrees');
    const d = V(toward).normalize(), A = V(a), B = V(b);
    const top = Math.min(A.dot(d), B.dot(d));
    // The line flat at the top, square to the growing direction.
    const flat = p => p.clone().addScaledVector(d, top - p.dot(d));
    const A0 = flat(A), B0 = flat(B), along = B0.clone().sub(A0), length = along.length();
    if (!(length > 1e-6)) throw new Error('the rib needs two different points');
    along.normalize();
    const side = new THREE.Vector3().crossVectors(d, along).normalize();
    const [lo, hi] = span(part, d), reach = Math.max(hi - top, 0) + (hi - lo) * 0.01 + 1;
    const tan = Math.tan(draft * Math.PI / 180);
    // A four-sided frustum: `tipW` × the line at the top, every side leaning out by the draft.
    const blank = tipW => {
        const o = oc(), grow = reach * tan;
        const ring = (h, w, e) => {
            const at = (l, s) => A0.clone().addScaledVector(along, l).addScaledVector(side, s).addScaledVector(d, h);
            const pts = [at(-e, -w / 2), at(length + e, -w / 2), at(length + e, w / 2), at(-e, w / 2)], wire = new o.BRepBuilderAPI_MakeWire();
            pts.forEach((q, i) => wire.Add(new o.BRepBuilderAPI_MakeEdge(pnt(q), pnt(pts[(i + 1) % 4])).Edge()));
            return wire.Wire();
        };
        const mk = new o.BRepOffsetAPI_ThruSections(true, true, 1e-6);
        mk.AddWire(ring(0, tipW, 0));
        mk.AddWire(ring(reach, tipW + 2 * grow, grow));
        mk.Build(new o.Message_ProgressRange());
        // Whichever way the rings ran, the blank must be a solid with its material inside.
        const made = mk.Shape();
        return volume(made) < 0 ? made.Reversed() : made;
    };
    // The height first, from a blank as wide as the root; then the blank drafted to be that wide at the root.
    const { height } = rooted(blank(thickness), part, d, top, reach);
    const tip = tipWidth(thickness, height, draft);
    if (tip < min_tip - 1e-9) throw new Error(`a rib ${height.toFixed(1)} mm tall with ${draft}° draft is ${Math.max(tip, 0).toFixed(2)} mm at its top; make it shorter or thicker`);
    const made = rooted(blank(tip), part, d, top, reach);
    return { shape: boolean(part, made.piece, 'union'), piece: made.piece, height: made.height, tip };
}

/**
 * A screw boss on `part` under point `at`, grown along `toward`: `outer` diameter at its root with
 * a `hole` that stops at the wall, both drafted. Returns { shape, height, tip (outer diameter at
 * the top) }.
 */
export function bossShape(part, { at, toward, hole, outer, draft = PART_RULES.draft_deg, min_tip = PART_RULES.min_tip_mm }) {
    if (!(hole > 0) || !(outer > hole)) throw new Error('the boss must be wider than its hole');
    if (!(draft >= 0 && draft < 45)) throw new Error('the draft runs from 0 to 45 degrees');
    const o = oc(), d = V(toward).normalize(), P = V(at), top = P.dot(d);
    const side = new THREE.Vector3().crossVectors(d, Math.abs(d.x) > 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const [lo, hi] = span(part, d), reach = Math.max(hi - top, 0) + (hi - lo) * 0.01 + 1;
    const tan = Math.tan(draft * Math.PI / 180);
    const axis = new o.gp_Ax1(pnt(P), new o.gp_Dir(d.x, d.y, d.z));
    // A cone frustum about the axis: radius r0 at the top, growing (or for a hole, shrinking) with depth.
    const turned = (r0, slope, depth) => {
        const p = (r, h) => P.clone().addScaledVector(side, r).addScaledVector(d, h);
        return new o.BRepPrimAPI_MakeRevol(polygonFace([p(0, 0), p(r0, 0), p(Math.max(r0 + slope * depth, 1e-3), depth), p(0, depth)]), axis, Math.PI * 2, true).Shape();
    };
    const { height } = rooted(turned(outer / 2, 0, reach), part, d, top, reach);
    const tip = tipWidth(outer, height, draft);
    if ((tip - hole) / 2 < min_tip - 1e-9) throw new Error(`a boss ${height.toFixed(1)} mm tall with ${draft}° draft leaves a ${Math.max((tip - hole) / 2, 0).toFixed(2)} mm wall at its top; make it shorter or wider`);
    const made = rooted(turned(tip / 2, tan, reach), part, d, top, reach);
    // The hole is widest at the top and stops where the boss meets the wall.
    const joined = boolean(part, made.piece, 'union');
    const depth = rootDepth(made.piece, d, top);
    const shape = boolean(joined, turned(hole / 2, -tan, depth), 'difference');
    return { shape, piece: made.piece, height: made.height, tip, depth };
}

/**
 * How deep a hole down the middle of `piece` may go before it meets the wall: the depth of the
 * middle of the piece's root face (the deepest face, where it joins the part).
 */
function rootDepth(piece, d, top) {
    const o = oc();
    let deepest = 0;
    for (const f of numbered(piece, 'TopAbs_FACE')) {
        const g = new o.GProp_GProps();
        o.BRepGProp.SurfaceProperties(f, g, false, false);
        const c = g.CentreOfMass();
        deepest = Math.max(deepest, c.X() * d.x + c.Y() * d.y + c.Z() * d.z - top);
        g.delete();
    }
    return Math.max(deepest, 1e-3);
}
