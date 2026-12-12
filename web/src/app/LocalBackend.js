// The browser backend for App.js: OpenCascade compiled to WebAssembly, on the page's own thread.
// It speaks the same protocol as the desktop app's Rust engine, so one UI drives both.

import * as THREE from 'three';
import { ExtrudeFactory } from '../ExtrudeFactory.js';
import { NoOpError } from '../GeometryFactory.js';
import { facePlanes as planesOf, hasSurfaceInflection, THROAT, arrayMotions, importSTEP, importSTEPParts, import3DM, importIGES, blendEdges, blendEdgesWithYBlend, boolean, booleanWithHistory, extrudeFace, bounds, box, count, draftFaces, faceSheet, imprintEdgesWithHistory, imprintWithHistory, planeSheet, regions, unifyWithHistory, dissolveEdgesWithHistory, boundaryEdges, splitWithHistory, draftWithHistory, exportSTEP, export3DM, exportIGES, facePlane, fingerprints, mirror, mirror as mirrorShape, numbered, numberedEdges, oc, primitive, shellFaces, stepFaces, tessellate, transform, volume, filletShell } from '../Kernel.js';
import { curveIsOpen, curveRegions, cutSheets, extrudeCurve, loft, loftFaces, loftGuided, loftSheet, loftSheetGuided, formFace, offsetFlatFaces, pipe, regionFace, revolve, revolveCurve, simplifyFlat, splineSamples, sweep, sweepCurve, sweepGuided } from '../Forms.js';
import { curveFromNurbs, ends, join, loops, MEET, nurbsLoop } from '../curves.js';
import { isoparam, meetCurves, projectCurveCurve, projectCurves, projectedEdges, sectionCurves } from '../Project.js';
import { isSheet, patch, patchWithQuality } from '../Patch.js';
import { patchTrim } from '../patchTrim.js';
import { offsetEdges } from '../edgeTube.js';
import { faceSurfaces } from '../faceSurfaces.js';
import { matchEdges, matchFaces } from '../nameMatch.js';
import { bossShape, ribShape } from '../partFeatures.js';
import { facePoles } from '../facePoles.js';
import { faceUvn } from '../faceUvn.js';
import { deformBodies, deformReblend, warpBodies } from '../deformBody.js';
import { filletFaces, rechamfer, refilletFaces, removeFaces, turnFilletedFace, turnFlatFace } from '../removeFace.js';
import { featureOf, moveFeatureFaces, offsetFeatureFaces, turnRoundWall, withCutsFilled } from '../featureFaces.js';
import { circleEdgeCaps, moveEdges, moveFlatFaces } from '../moveEdges.js';
import { dropUnused } from '../radialMesh.js';
import { offsetCurvedFaces } from '../offsetCurved.js';
import { moveFacePoles, subdivideFaces } from '../movePoles.js';
import { isoparamSplit } from '../isoparamSplit.js';
import { endless, withMaterial } from '../material.js';
import { chordal, edgeTurn, fullRound, limitRound, reshapeRounds } from '../filletShape.js';
import { bridgeSurface } from '../BridgeSurface.js';
import { sheetFillet, trimWalls } from '../sheetFillet.js';
import { projectOutline } from '../Outline.js';
import { thicken, thickenFaces } from '../Thicken.js';
import { extendSheet, extendSheetTo, extensionOnly } from '../ExtendSheet.js';
import { raiseFaces, rebuildFaces } from '../rebuildFace.js';
import { matchFacesGrow, wideSurface } from '../matchFace.js';
import { compound, untrimFace } from '../untrim.js';
import { splineSheet } from '../splineSheet.js';
import { polyhedron } from '../polyhedron.js';
import { unwrapFace } from '../unwrap.js';
import { edgeCurvature } from '../edgeCurvature.js';

/** The point halfway along edge `e` of `shape`. */
function edgeMiddle(shape, e) { return edgeCurvature(shape, e, 2)[1].at; }

/** The edge of `shape` passing nearest `p` (sampled), for finding an edge again after a change. */
function edgeThrough(shape, p) {
    let best = Infinity, out = -1;
    const n = numberedEdges(shape).length;
    for (let e = 0; e < n; e++) {
        let t;
        try { t = edgeCurvature(shape, e, 64); } catch { continue; }
        for (let i = 1; i < t.length; i++) {
            const a = t[i - 1].at, b = t[i].at, ab = b.map((v, k) => v - a[k]), l2 = ab.reduce((x, v) => x + v * v, 0);
            const f = l2 > 0 ? Math.min(1, Math.max(0, ab.reduce((x, v, k) => x + v * (p[k] - a[k]), 0) / l2)) : 0;
            const d = Math.hypot(...a.map((v, k) => v + ab[k] * f - p[k]));
            if (d < best) { best = d; out = e; }
        }
    }
    if (out < 0) throw new Error('an edge to extend was lost on the way');
    return out;
}
import { edgeFaces } from '../edgeFaces.js';
import { hexOf, stepParts } from '../stepMeta.js';
import { copyFaces, dropFaces, joinSheets, unjoin, unjoinFaces } from '../Join.js';
import { hiddenLines } from '../Drawing.js';

const v3 = a => new THREE.Vector3(...a);

/** A ball's or a through hole's faces moved as the whole ball or cylinder; where that does not
 *  apply or cannot close, a whole round wall moved between the flat faces at its ends. */
function featureOrWall(shape, faces, offset, how) {
    let made = null, why = null;
    try { made = moveFeatureFaces(shape, faces, offset, how); } catch (e) { why = e; }
    if (made) return made;
    const wall = turnRoundWall(shape, faces, offset, how);
    if (!wall && why) throw why;
    return wall;
}

export class LocalBackend {
    info = { kernel: 'OPENCASCADE · WASM', units: 'mm' };

    /** `seed` 'cube' (new documents), 'enclosure' (the 80 × 30 × 50 blank the tests are written on) or 'empty' (the MCP server, before a file is opened). */
    constructor({ seed = 'cube' } = {}) {
        this.shapes = new Map();
        // Copy with Placement's bodies, outside the document and its undo steps.
        this.clipboard = [];
        // Per body, persistent face and edge ids by number, as in the Rust Document (document.rs).
        this.refs = new Map();
        this.nextId = 1;
        this.nextRef = 1;
        this.revision = 0;
        this.undoStack = [];
        this.redoStack = [];
        this.pending = null;
        this.running = false;
        // Drawn curves by id: { origin, x, normal, kind: 'polyline' | 'circle' | 'spline' | 'arc' | 'ellipse'
        // | 'contour', points, closed, center, radius, start, mid, end, major, minor, pieces }.
        this.curveMap = new Map();
        this.nextCurve = 1;
        // New documents start with a 50 mm cube on the ground, as on the desktop, one corner at the
        // world origin and the rest along +X, +Y and +Z (the viewport's y is up, the user's +Y is -z).
        if (seed === 'enclosure') this.put(this.nextId++, box(new THREE.Vector3(-40, 0, -25), new THREE.Vector3(40, 30, 25)));
        else if (seed !== 'empty') this.put(this.nextId++, box(new THREE.Vector3(-25, 0, -25), new THREE.Vector3(25, 50, 25)));
    }

    fresh(n) { const start = this.nextRef; this.nextRef += n; return Array.from({ length: n }, (_, i) => start + i) }

    /**
     * Store a body. With `history`, its faces and edges inherit the refs of what they came from.
     * Whatever the history leaves unnamed on a body that was already there keeps its ref when it
     * is still the same geometry (nameMatch.js), so names survive commands that give no history.
     */
    put(id, shape, history) {
        const nf = count(shape, 'TopAbs_FACE'), ne = numberedEdges(shape).length;
        const old = this.refs.get(id), before = this.shapes.get(id);
        const inherit = (n, pairs, from) => {
            const out = new Array(n).fill(null);
            if (history && from) for (const [a, b] of pairs) if (out[b] === null && from[a] !== undefined) out[b] = from[a];
            return out;
        };
        const faces = inherit(nf, history?.faces[0] ?? [], old?.faces), edges = inherit(ne, history?.edges[0] ?? [], old?.edges);
        if (old && before && before !== shape && (faces.includes(null) || edges.includes(null))) {
            try {
                const was = fingerprints(before), now = fingerprints(shape);
                const fill = (out, names, match, a, b) => {
                    if (!out.includes(null) || a.length !== names.length || b.length !== out.length) return;
                    const inUse = new Set(out.filter(r => r !== null));
                    match(a, b, { taken: out.map(r => r !== null), spent: names.map(r => inUse.has(r)) }).forEach((from, i) => { if (from >= 0 && out[i] === null) out[i] = names[from]; });
                };
                fill(faces, old.faces, matchFaces, was.faces, now.faces);
                fill(edges, old.edges, matchEdges, was.edges, now.edges);
            } catch { /* new names for what is left */ }
        }
        this.shapes.set(id, shape);
        this.refs.set(id, { faces: faces.map(r => r ?? this.fresh(1)[0]), edges: edges.map(r => r ?? this.fresh(1)[0]) });
    }

    body(id, shape) {
        const { mesh, polylines } = tessellate(shape, { deflection: 0.05 / (this.meshQuality ?? 1), angle: 0.15 / (this.meshQuality ?? 1) });
        const index = mesh.index.array, faceIndex = mesh.getAttribute('faceIndex').array;
        const faceIds = new Uint32Array(index.length / 3);
        for (let t = 0; t < faceIds.length; t++) faceIds[t] = faceIndex[index[3 * t]];
        const facePlanes = planesOf(shape).map(p => p ? { origin: p.origin.toArray(), normal: p.normal.toArray() } : null);
        return { id, positions: mesh.getAttribute('position').array, indices: Array.from(index), faceIds, facePlanes, edges: polylines, volume: isSheet(shape) ? 0 : volume(shape), sheet: isSheet(shape), faceRefs: [], edgeRefs: [], revision: 0 };
    }

    /** Preferences › Performance › CPU facet quality: finer (above 1) or coarser facets; the scene redrawn. */
    async setMeshQuality(q) {
        if (!(q >= 0.25 && q <= 4)) throw new Error('the facet quality runs from 0.25 to 4');
        this.meshQuality = q;
        // OCCT keeps a shape's facets when they are already finer than asked, so drop them first.
        const o = oc();
        for (const s of this.shapes.values()) o.BRepTools.Clean(s, true);
        return this.bodies();
    }

    bodies() {
        return [...this.shapes].map(([id, s]) => {
            const { faces, edges } = this.refs.get(id);
            return { ...this.body(id, s), faceRefs: faces, edgeRefs: edges, revision: this.revision };
        });
    }

    /** Run the extrude through Plasticity's factory logic (ExtrudeFactory.calculate). */
    async run(req) {
        const f = new ExtrudeFactory({ shape: id => this.shapes.get(id) });
        if (req.arrangement?.length) {
            // Regions of crossing, touching or nested curves (Plasticity's regions of all coplanar
            // curves together): the picked pieces, joined.
            const faces = this.regionFaces(req.arrangement);
            const picked = (req.pieces ?? []).map(n => faces[n]);
            if (!picked.length || picked.some(f => !f)) throw new Error('that region no longer exists');
            f.baseFace = picked[0];
            for (const m of picked.slice(1)) f.moreFaces.push({ face: m, hole: false });
            const c = this.curveMap.get(req.arrangement[0]);
            f.origin.copy(v3(c.origin)); f.normal.copy(v3(c.normal)); f.xAxis.copy(v3(c.x));
        } else if (req.region !== undefined && req.region !== null) {
            const c = this.curveMap.get(req.region);
            if (!c) throw new Error('that curve no longer exists');
            if (!isClosed(c)) throw new Error('only a closed curve has a region to extrude');
            f.baseFace = regionFace(c);
            const holes = req.holes ?? [];
            for (const id of [...(req.moreRegions ?? []), ...holes].filter(id => id !== req.region)) {
                const m = this.curveMap.get(id);
                if (!m) throw new Error('that curve no longer exists');
                if (!isClosed(m)) throw new Error('only a closed curve has a region to extrude');
                f.moreFaces.push({ face: regionFace(m), hole: holes.includes(id) });
            }
            f.origin.copy(v3(c.origin)); f.normal.copy(v3(c.normal)); f.xAxis.copy(v3(c.x));
        } else if (req.face !== undefined && req.face !== null) {
            f.face = req.face;
        } else {
            f.profile = req.profile.kind === 'circle'
                ? new THREE.Shape().absarc(0, 0, req.profile.radius, 0, Math.PI * 2, false)
                : new THREE.Shape().moveTo(-req.profile.width / 2, -req.profile.height / 2).lineTo(req.profile.width / 2, -req.profile.height / 2)
                    .lineTo(req.profile.width / 2, req.profile.height / 2).lineTo(-req.profile.width / 2, req.profile.height / 2).closePath();
            f.origin.copy(v3(req.origin));
            f.normal.copy(v3(req.normal));
            f.xAxis.copy(v3(req.xAxis));
        }
        f.distance = req.distance;
        Object.assign(f, { back: req.back ?? 0, angle: req.angle ?? 0, thickness: req.thickness ?? 0, outer: req.thickness2 ?? 0 });
        if (req.direction) f.direction = v3(req.direction);
        if (req.faces?.length) f.faces = req.faces;
        f.individual = !!req.individual;
        f.target = req.target ?? undefined;
        f.operation = req.newBody || req.op === 'new' ? 'new' : ({ union: 'union', difference: 'difference', intersect: 'intersection', slice: 'slice' })[req.op] ?? 'auto';
        const [r, piece] = await f.calculate();
        const outcome = r.replaces === undefined ? 'new' : ({ union: 'join', difference: 'cut', intersection: 'intersect', slice: 'slice' })[f.operationType];
        return { f, r, piece, outcome };
    }

    /**
     * Plasticity's Extrude with several targets (as Document::preview_extrude_many): `req.targets` are
     * more bodies. A union (or an extrude pulled out) joins them all into the first, the others
     * folded in; a cut, intersect or slice works on each target the shape reaches and leaves the
     * rest. Returns null for one target, else { changed: [{ id, shape, history, piece? }], shape (a
     * new body), folded }.
     */
    manyTargets(req, f, r, outcome) {
        const more = [...new Set(req.targets ?? [])].filter(id => id !== req.target);
        if (!more.length || req.target === undefined || req.target === null || req.newBody || req.op === 'new') return null;
        for (const id of more) if (!this.shapes.has(id)) throw new Error('that body no longer exists');
        const unite = req.op === 'union' || outcome === 'join' || (req.op === 'auto' && outcome === 'new' && req.distance > 0);
        if (unite) {
            let shape = r.shape, history = r.history;
            for (const id of more) {
                const u = booleanWithHistory(shape, this.shapes.get(id), 'union');
                history = history && chain(history, u.history);
                shape = u.shape;
            }
            return r.replaces === undefined ? { changed: [], shape, folded: more } : { changed: [{ id: r.replaces, shape, history }], folded: more };
        }
        const op = req.op === 'intersect' ? 'intersection' : req.op === 'slice' ? 'slice' : 'difference';
        const tool = f.tool(), changed = [];
        for (const id of [req.target, ...more]) {
            const body = this.shapes.get(id);
            if (id === req.target && r.replaces === id) { changed.push({ id, shape: r.shape, history: r.history }); continue; }
            if (op === 'slice') {
                const rest = booleanWithHistory(body, tool, 'difference'), piece = boolean(body, tool, 'intersection');
                if (count(rest.shape, 'TopAbs_SOLID') && count(piece, 'TopAbs_SOLID') && count(piece, 'TopAbs_FACE')) changed.push({ id, ...rest, piece });
                continue;
            }
            const u = booleanWithHistory(body, tool, op);
            const met = op === 'difference' ? u.history.faces[1].length > 0 || count(u.shape, 'TopAbs_FACE') !== count(body, 'TopAbs_FACE') : count(u.shape, 'TopAbs_FACE') > 0;
            if (met && count(u.shape, 'TopAbs_SOLID')) changed.push({ id, ...u });
        }
        return changed.length ? { changed, folded: [] } : null;
    }

    /** The region faces of drawn curves taken together (see Forms.js curveRegions). */
    regionFaces(ids) {
        const cs = ids.map(id => this.curveMap.get(id));
        if (cs.some(c => !c)) throw new Error('that curve no longer exists');
        return curveRegions(cs);
    }

    /** Plasticity's regions of drawn curves taken together, each as a body (id 0) to draw and pick. */
    async curveRegions({ curves }) {
        return this.regionFaces(curves).map(f => this.body(0, f));
    }

    /** Drawn curves, as { id, ...curve }. */
    curves() { return [...this.curveMap].map(([id, c]) => ({ ...structuredClone(c), id, ...((c.kind === 'spline' || c.kind === 'contour') && { samples: splineSamples(c) }) })) }

    /**
     * Keep a curve under a new id. Edits hand back copies of listed curves, which carry the old id
     * and display samples; neither is the curve's own, and a stale id would hide the new one.
     */
    keepCurve(c) {
        const { id: _id, samples: _samples, ...curve } = structuredClone(c);
        const id = this.nextCurve++;
        this.curveMap.set(id, curve);
        return id;
    }

    /** Add drawn curves, as one undo step. */
    async addCurves(list) {
        if (!list.length) throw new Error('nothing to do');
        for (const c of list) checkCurve(c);
        this.checkpoint();
        return { ids: list.map(c => this.keepCurve(c)) };
    }

    /** Join Curves (J): the curves replaced by their joined runs, as one undo step. */
    async joinCurves(ids) {
        if (ids.some(id => !this.curveMap.has(id))) throw new Error('that curve no longer exists');
        const joined = join(ids.map(id => this.curveMap.get(id)));
        for (const c of joined) checkCurve(c);
        this.checkpoint();
        for (const id of ids) this.curveMap.delete(id);
        return { ids: joined.map(c => this.keepCurve(c)) };
    }

    /** Curve edits (Trim, Fillet Curve, Explode): the curves `ids` replaced by `list`, as one undo step. */
    async replaceCurves(ids, list) {
        if (!ids?.length && !list?.length) throw new Error('nothing to do');
        if (ids.some(id => !this.curveMap.has(id))) throw new Error('that curve no longer exists');
        for (const c of list) checkCurve(c);
        this.checkpoint();
        for (const id of ids) this.curveMap.delete(id);
        return { ids: list.map(c => this.keepCurve(c)) };
    }

    /** Delete bodies and curves together, as one undo step. */
    async deleteItems(bodies = [], curves = []) {
        if (!bodies.length && !curves.length) throw new Error('nothing to do');
        if (bodies.some(id => !this.shapes.has(id))) throw new Error('that body no longer exists');
        if (curves.some(id => !this.curveMap.has(id))) throw new Error('that curve no longer exists');
        this.checkpoint();
        for (const id of bodies) { this.shapes.delete(id); this.refs.delete(id); }
        for (const id of curves) this.curveMap.delete(id);
        return this.bodies();
    }

    /** The target after a boolean with each tool in turn, and the chained history. */
    booleanResult({ target, tools, op, targetMaterial = 'default', toolMaterial = 'default' }) {
        const kind = { union: 'union', auto: 'union', difference: 'difference', intersect: 'intersection' }[op];
        if (!kind) throw new Error('a boolean needs union, difference or intersect');
        if (!tools?.length) throw new Error('select a tool body as well as the target');
        if (tools.includes(target)) throw new Error("the target can't also be a tool");
        if (![target, ...tools].every(id => this.shapes.has(id))) throw new Error('that body no longer exists');
        const t0 = withMaterial(this.shapes.get(target), targetMaterial);
        let shape = t0.shape, history = null, open = t0.unbounded;
        for (const t of tools) {
            const tool = withMaterial(this.shapes.get(t), toolMaterial);
            open = endless(kind, open, tool.unbounded);
            if (open) throw new Error('that leaves a solid without end; change the target or tool material');
            const r = booleanWithHistory(shape, tool.shape, kind);
            history = history ? chain(history, r.history) : r.history;
            shape = r.shape;
        }
        if (count(shape, 'TopAbs_FACE') === 0) throw new Error('the boolean leaves nothing');
        return { shape, history };
    }

    /** Shift+Q: the target with the tools cut away, and for each tool the piece of the target inside it. */
    sliceResult(req) {
        const rest = this.booleanResult({ ...req, op: 'difference' }), body = withMaterial(this.shapes.get(req.target), req.targetMaterial).shape;
        const pieces = req.tools.map(t => {
            const piece = booleanWithHistory(body, withMaterial(this.shapes.get(t), req.toolMaterial).shape, 'intersection').shape;
            if (count(piece, 'TopAbs_FACE') === 0) throw new Error('a tool does not meet the body');
            return piece;
        });
        return { ...rest, pieces };
    }

    /** Region: a solid for each part of space the target and tools close off, the largest first. */
    regionResult({ target, tools = [] }) {
        if (tools.includes(target)) throw new Error("the target can't also be a tool");
        if (![target, ...tools].every(id => this.shapes.has(id))) throw new Error('that body no longer exists');
        const [first, ...pieces] = regions([target, ...tools].map(id => this.shapes.get(id)));
        return { shape: first, history: undefined, pieces };
    }

    previewBoolean(req) {
        return this.latest(async () => {
            if (req.region) {
                const r = this.regionResult(req);
                return { ...this.body(req.target, r.shape), pieces: r.pieces.map(p => this.body(0, p)) };
            }
            if (req.op !== 'slice') return this.body(req.target, this.booleanResult(req).shape);
            const r = this.sliceResult(req);
            return { ...this.body(req.target, r.shape), pieces: r.pieces.map(p => this.body(0, p)) };
        });
    }

    /** Plasticity's Boolean: the target changes and the tools go unless kept, as one undo step; a slice adds its pieces. */
    async commitBoolean(req) {
        const { shape, history, pieces = [] } = req.region ? this.regionResult(req) : req.op === 'slice' ? this.sliceResult(req) : this.booleanResult(req);
        this.checkpoint();
        if (req.region) this.refs.delete(req.target);
        this.put(req.target, shape, history);
        if (!req.keepTools) for (const id of req.tools) { this.shapes.delete(id); this.refs.delete(id); }
        for (const p of pieces) this.put(this.nextId++, p);
        return { id: req.target, scene: this.bodies() };
    }

    /**
     * Revolve, Loft or Sweep of drawn regions: the new shape, and the target after the boolean when
     * Q, W or Shift+E asked for one (as the desktop's form.rs). Null when there is nothing to make.
     */
    form(req) {
        // Revolve and Sweep of a profile given whole (a face's outline) in place of the regions.
        if (req.profile && req.kind !== 'loft') { const { profile, ...rest } = req; return this.form({ ...rest, regions: [profile] }); }
        const c = id => { if (typeof id === 'object' && id) return id; const x = this.curveMap.get(id); if (!x) throw new Error('that curve no longer exists'); return x; };
        // A guide is a drawn curve's id, or a curve given whole (a body edge picked as a guide).
        const guide = g => typeof g === 'object' && g ? g : c(g);
        // Sweep Distance: the shortened path, given whole, in place of the drawn one.
        const path = () => req.pathCurve ?? c(req.path);
        let tool;
        // A curved face (req.face, {body, n}) revolved or swept whole, as the desktop's face form.
        if (req.face && req.kind !== 'loft') {
            const shape = this.shapes.get(req.face.body);
            if (!shape) throw new Error('that body no longer exists');
            if (req.kind === 'revolve') {
                if (Math.abs(req.thickness ?? 0) > 1e-12) throw new Error('walls (Shift+T) take a flat face or region; set the thickness back to 0');
                tool = formFace(shape, req.face.n, { kind: 'revolve', axisPoint: req.axisPoint ?? [0, 0, 0], axisDir: req.axisDir ?? [0, 1, 0], angle: req.angle ?? 2 * Math.PI });
            } else {
                if (Math.abs(req.twist ?? 0) > 1e-12 || Math.abs((req.scale ?? 1) - 1) > 1e-12 || req.guides?.length || (req.align ?? 'normal') !== 'normal' || (req.corner ?? 'mitre') !== 'mitre') throw new Error('a curved face sweeps along its path only: no twist, scale, guides, Parallel or Round');
                if (req.path === undefined || req.path === null) throw new Error('pick the path to sweep along');
                tool = formFace(shape, req.face.n, { kind: 'sweep', path: path() });
            }
        } else {
            if (!req.regions?.length) throw new Error('select a region first');
            // An open curve revolves or sweeps into a sheet, a new body (manual: a curve makes a sheet).
            if ((req.kind === 'revolve' || req.kind === 'sweep') && curveIsOpen(c(req.regions[0]))) {
                if (!['new', 'auto', undefined].includes(req.op)) throw new Error('a curve makes a sheet, a new body; pick a region to join, cut or intersect');
                let sheet;
                if (req.kind === 'revolve') sheet = revolveCurve(c(req.regions[0]), req.axisPoint ?? [0, 0, 0], req.axisDir ?? [0, 1, 0], req.angle ?? 2 * Math.PI);
                else {
                    if (req.path === undefined || req.path === null) throw new Error('pick the path to sweep along');
                    if (req.regions.includes(req.path)) throw new Error('pick a path other than the profile');
                    if (Math.abs(req.twist ?? 0) > 1e-12 || Math.abs((req.scale ?? 1) - 1) > 1e-12) throw new Error('twist and scale take a region; set them back to 0 and 1');
                    sheet = sweepCurve(c(req.regions[0]), path());
                    if (sheet && req.simplify) sheet = simplifyFlat(sheet);
                }
                return sheet ? { tool: sheet, outcome: 'new' } : null;
            }
            // Revolve and Sweep take every selected region, each its own shape, fused into one tool.
            if (req.kind !== 'loft' && req.regions.length > 1) {
                const tools = req.regions.map(r => this.form({ ...req, regions: [r], op: 'new', target: null })?.tool);
                if (tools.some(t => !t)) return null;
                tool = tools.reduce((a, b) => boolean(a, b, 'union'));
            } else if (req.kind === 'revolve') tool = revolve(c(req.regions[0]), req.axisPoint ?? [0, 0, 0], req.axisDir ?? [0, 1, 0], req.angle ?? 2 * Math.PI, req.thickness ?? 0);
            else if (req.kind === 'loft') {
                const guides = req.guides ?? [];
                if (guides.some(g => req.regions.includes(g))) throw new Error("a curve can't be both a profile and a guide");
                tool = guides.length ? loftGuided(req.regions.map(c), guides.map(guide)) : loft(req.regions.map(c));
            } else if (req.kind === 'sweep') {
                if (req.path === undefined || req.path === null) throw new Error('pick the path to sweep along');
                if (req.regions.includes(req.path)) throw new Error('pick a path other than the profile');
                const guides = req.guides ?? [], align = req.align ?? 'normal', corner = req.corner ?? 'mitre';
                if (!guides.length && align === 'normal' && corner !== 'round') tool = sweep(c(req.regions[0]), path(), req.twist ?? 0, req.scale ?? 1);
                else {
                    if (Math.abs(req.twist ?? 0) > 1e-12 || Math.abs((req.scale ?? 1) - 1) > 1e-12) throw new Error("twist and scale don't go with a guide, Parallel alignment or Round corners; set them back to 0 and 1");
                    if (guides.some(g => g === req.path || req.regions.includes(g))) throw new Error('pick a guide other than the path and the profile');
                    tool = sweepGuided(c(req.regions[0]), path(), guides.map(guide), req.method ?? 'point', align, corner);
                }
                if (tool && req.simplify) tool = simplifyFlat(tool);
            } else throw new Error('a form is a revolve, a loft or a sweep');
        }
        if (!tool) return null;
        // A face's holes (req.holes, curves given whole) formed the same way and cut out of the shape.
        if (req.kind !== 'loft') for (const h of req.holes ?? []) {
            const t = this.form({ ...req, regions: [h], holes: [], op: 'new', target: null })?.tool;
            if (t) tool = boolean(tool, t, 'difference');
        }
        const o = oc();
        if (!new o.BRepCheck_Analyzer(tool, true, false, false).IsValid() || count(tool, 'TopAbs_SOLID') === 0) throw new Error('the shape crosses itself; change the axis, path or profiles');
        const kind = { union: 'union', difference: 'difference', intersect: 'intersection', slice: 'difference' }[req.op];
        if (!kind || !this.shapes.has(req.target)) return { tool, outcome: 'new' };
        const body = this.shapes.get(req.target);
        const r = booleanWithHistory(body, tool, kind);
        // Shift+Q: the body cut where the shape goes, and the piece inside it a body of its own.
        if (req.op === 'slice') {
            if (!(r.history.faces[1].length > 0 || count(r.shape, 'TopAbs_FACE') !== count(body, 'TopAbs_FACE'))) throw new Error('the shape does not meet the body');
            return { tool, result: r, piece: booleanWithHistory(body, tool, 'intersection').shape, outcome: 'slice' };
        }
        const met = kind === 'union' ? count(r.shape, 'TopAbs_SOLID') === count(body, 'TopAbs_SOLID')
            : kind === 'difference' ? r.history.faces[1].length > 0 || count(r.shape, 'TopAbs_FACE') !== count(body, 'TopAbs_FACE')
            : count(r.shape, 'TopAbs_FACE') > 0;
        if (!met) { if (kind === 'union') return { tool, outcome: 'new' }; throw new Error('the shape does not meet the body'); }
        return { tool, result: r, outcome: { union: 'join', difference: 'cut', intersection: 'intersect' }[kind] };
    }

    previewForm(req) {
        return this.latest(async () => {
            const f = this.form(req);
            if (!f) return { outcome: 'none', tool: null, result: null };
            return { outcome: f.outcome, tool: this.body(0, f.tool), result: f.result ? this.body(req.target, f.result.shape) : null };
        });
    }

    async commitForm(req) {
        // A live Loft or Sweep made again keeps its body's place and id (a new shape only).
        if (req.replace != null) {
            if (!this.shapes.has(req.replace)) throw new Error('that body no longer exists');
            const f = this.form({ ...req, op: 'new', target: null, replace: undefined });
            if (!f?.tool) throw new Error('nothing to do');
            this.checkpoint();
            this.put(req.replace, f.tool);
            return { id: req.replace, scene: this.bodies() };
        }
        const f = this.form(req);
        if (!f) throw new Error('nothing to do');
        this.checkpoint();
        if (f.result) {
            this.put(req.target, f.result.shape, f.result.history);
            if (f.piece) this.put(this.nextId++, f.piece);
            // T: the new shape stays as a body of its own too.
            if (req.keep) this.put(this.nextId++, f.tool);
            return { id: req.target, scene: this.bodies() };
        }
        const id = this.nextId++;
        this.put(id, f.tool);
        return { id, scene: this.bodies() };
    }

    /**
     * Offset Face. This build has no per-face offset, so flat faces are pushed by joining or cutting slabs,
     * and curved ones whose neighbours meet them square on by slabs along their normals (offsetCurved.js).
     */
    offset({ body, faces, distance, angle = 0, grow = 'moving', chamfer }) {
        const shape = this.shapes.get(body);
        if (!shape) throw new Error('that body no longer exists');
        if (!faces?.length) throw new Error('select at least one face');
        if (!Number.isFinite(distance)) throw new Error('the distance is not a number');
        if (!Number.isFinite(angle) || Math.abs(angle) >= Math.PI / 2) throw new Error('the angle must be between -90° and 90°');
        if (Math.abs(distance) < 1e-9 && Math.abs(angle) < 1e-9) return null;
        // Curved faces (a boss's or hole's wall): a slab joined or cut along each (offsetCurved.js).
        if (faces.some(f => !facePlane(shape, f))) {
            if (Math.abs(angle) > 1e-9) throw new Error('the browser demo turns flat faces only (A); the desktop app any face');
            // A ball's faces (a dimple or dome a sphere left): the sphere itself resized (featureFaces.js).
            if (featureOf(shape, faces)?.kind === 'sphere') return offsetFeatureFaces(shape, [...new Set(faces)], distance);
            return offsetCurvedFaces(shape, [...new Set(faces)], distance);
        }
        // A chamfer's new distance (Dimension): the faces beside it carried along.
        if (chamfer && Math.abs(angle) < 1e-9) return { shape: rechamfer(shape, chamfer) };
        const picked = [...new Set(faces)];
        let r = Math.abs(distance) < 1e-9 ? null : offsetFlatFaces(shape, picked, distance, booleanWithHistory, chain, grow);
        if (Math.abs(angle) < 1e-9) return r;
        // Then the adjacent angle (A) on what the picked faces became.
        const now = r ? picked.flatMap(f => r.history.faces[0].filter(([a]) => a === f).map(([, b]) => b)) : picked;
        const d = draftWithHistory(r ? r.shape : shape, now, angle);
        return { shape: d.shape, history: r ? chain(r.history, d.history) : d.history };
    }

    previewOffset(req) {
        return this.latest(async () => { const r = this.offset(req); return this.body(req.body, (r ?? { shape: this.shapes.get(req.body) }).shape); });
    }

    async commitOffset(req) {
        const r = this.offset(req);
        if (!r) throw new Error('nothing to do');
        this.checkpoint();
        this.put(req.body, r.shape, r.history);
        return { id: req.body, scene: this.bodies() };
    }

    /**
     * Move Face (G with faces selected): the faces carried by `offset`, the faces round them
     * following. A flat face moved along itself looks the same, so here only the move across it
     * counts: the faces are offset that far (they must all be flat). Faces moved different distances
     * across, or several turned at once, go by their planes on bodies with flat faces and straight edges
     * (moveEdges.js moveFlatFaces). Moving round faces is the desktop's (document.rs preview_move_faces).
     * Edges on their own (straight ones) move and turn where the faces round them are flat, holes kept (moveEdges.js).
     */
    moveFacesResult(req) {
        const { body, faces, edges, offset = [0, 0, 0], angle = 0, chamfer } = req;
        const shape = this.shapes.get(body);
        if (!shape) throw new Error('that body no longer exists');
        // A chamfer turned to a new setback on one side (Dimension).
        if (chamfer) return { shape: rechamfer(shape, chamfer) };
        // Edges on their own (Move Edge): the faces at their corners tilt to them.
        if (!faces?.length && edges?.length) {
            // Circular edges round a flat cap move along their axis with the cap (Move Circular Edges).
            const caps = circleEdgeCaps(shape, edges);
            if (caps) {
                if (Math.abs(angle) > 1e-12) throw new Error('a circular edge moves along its axis; turn the solid or its faces instead');
                const len = Math.hypot(...offset);
                const along = caps.map(c => Math.abs(c.axis[0] * offset[0] + c.axis[1] * offset[1] + c.axis[2] * offset[2]));
                if (along.some(a => len - a > 1e-6 * Math.max(1, len))) throw new Error('a circular edge keeps its circle by moving along its axis; press the axis key for it (X, Y or Z) or use Normal orientation (W)');
                const capFaces = [...new Set(caps.map(c => c.face))];
                const across = capFaces.map(f => { const n = facePlane(shape, f).normal; return offset[0] * n.x + offset[1] * n.y + offset[2] * n.z; });
                if (across.some(d => Math.abs(d - across[0]) > 1e-9)) throw new Error('the circular edges would move different distances along their axes; move one at a time');
                if (Math.abs(across[0]) < 1e-9) return null;
                return this.offset({ body, faces: capFaces, distance: across[0], grow: 'none' });
            }
            return { shape: moveEdges(shape, edges, { offset, pivot: req.pivot, axis: req.axis, angle }) };
        }
        if (!faces?.length) throw new Error('select the faces to move');
        if (req.step && Math.abs(angle) <= 1e-12) return stepFaces(shape, faces, offset);
        if (Math.abs(angle) > 1e-12) {
            // A ball's or a through hole's faces turn as the whole sphere or cylinder (featureFaces.js).
            if (faces.some(f => !facePlane(shape, f))) {
                const how = { pivot: req.pivot, axis: req.axis, angle };
                // A boss, a pin, a blind hole: the whole round wall turns between the flat faces at its ends.
                const turned = featureOrWall(shape, faces, offset, how);
                if (turned) return turned;
            }
            // Several faces turn together on bodies with flat faces and straight edges.
            if (faces.length !== 1) { const r = moveFlatFaces(shape, faces, { offset, pivot: req.pivot, axis: req.axis, angle }); return r && { shape: r }; }
            // Fillets running into the face come off, the face turns, and they are rounded again.
            const turn = (s, f) => { const how = { pivot: req.pivot, axis: req.axis, angle, offset }; return turnFilletedFace(s, f, how) ?? turnFlatFace(s, f, how); };
            // A face with dimples or bored holes in it turns whole, the cuts made again where they were.
            return { shape: withCutsFilled(shape, faces[0], turn) ?? turn(shape, faces[0]) };
        }
        const planes = faces.map(f => facePlane(shape, f));
        if (planes.some(p => !p)) {
            // A ball's or a through hole's faces: the sphere or cylinder moved and the body cut or
            // joined again, the faces round them following (featureFaces.js).
            const moved = featureOrWall(shape, faces, offset);
            if (moved) return moved.shape === shape ? null : moved;
            throw new Error('the browser demo moves flat faces, a ball\'s faces and whole round walls; the desktop app moves any face');
        }
        const across = planes.map(p => offset[0] * p.normal.x + offset[1] * p.normal.y + offset[2] * p.normal.z);
        // Faces moved different distances across themselves: each plane carried, corners where they meet.
        if (across.some(d => Math.abs(d - across[0]) > 1e-9)) { const r = moveFlatFaces(shape, faces, { offset }); return r && { shape: r }; }
        if (Math.abs(across[0]) < 1e-9) return null;
        // Grow (Moving, Fixed or None) says what a face moved out past the outer wall does.
        return this.offset({ body, faces, distance: across[0], grow: req.grow ?? 'moving' });
    }

    previewMoveFaces(req) {
        return this.latest(async () => { const r = this.moveFacesResult(req); return this.body(req.body, (r ?? { shape: this.shapes.get(req.body) }).shape); });
    }

    async commitMoveFaces(req) {
        const r = this.moveFacesResult(req);
        if (!r) throw new Error('nothing to do');
        this.checkpoint();
        this.put(req.body, r.shape, r.history);
        return { id: req.body, scene: this.bodies() };
    }

    // --- Round 6: Box, Cylinder, Sphere, Shell, Mirror and arrays (as document.rs) ---------------

    /**
     * Box, Cylinder or Sphere (see Kernel.primitive), and with `op` union, difference, intersect or
     * slice the body `target` it was drawn on, as Plasticity's Q, W, Shift+E and Shift+Q do; 'new' (B,
     * the default) leaves it a separate body. Mirrors document.rs preview_primitive.
     */
    primitiveResult(req) {
        const tool = primitive(req);
        const op = req.op ?? 'new';
        if (op === 'new' || req.target === undefined || req.target === null) return { tool, outcome: 'new' };
        const body = this.shapes.get(req.target);
        if (!body) throw new Error('that body no longer exists');
        if (op === 'slice') {
            const rest = booleanWithHistory(body, tool, 'difference'), piece = booleanWithHistory(body, tool, 'intersection').shape;
            if (count(piece, 'TopAbs_FACE') === 0) throw new Error('the solid does not meet the body');
            return { tool, result: rest, piece, outcome: 'slice' };
        }
        const kind = { union: 'union', difference: 'difference', intersect: 'intersection' }[op];
        if (!kind) throw new Error('a primitive is new, or a union, difference, intersect or slice');
        const r = booleanWithHistory(body, tool, kind);
        const met = kind === 'union' ? count(r.shape, 'TopAbs_SOLID') === count(body, 'TopAbs_SOLID')
            : kind === 'difference' ? r.history.faces[1].length > 0
            : count(r.shape, 'TopAbs_FACE') > 0;
        if (!met) throw new Error('the solid does not meet the body');
        return { tool, result: r, outcome: { union: 'join', difference: 'cut', intersection: 'intersect' }[kind] };
    }

    previewPrimitive(req) {
        return this.latest(async () => {
            const p = this.primitiveResult(req);
            return { outcome: p.outcome, tool: this.body(0, p.tool), result: p.result ? this.body(req.target, p.result.shape) : null, ...(p.piece && { piece: this.body(this.nextId, p.piece) }) };
        });
    }

    /** The primitive as one undo step: a new body, or the target changed (and a slice's piece added). */
    /** The asset library: name → STEP text, in the browser's storage (a map of its own without one). */
    assetStore(write) {
        const ls = globalThis.localStorage;
        if (!ls) { this.assetMap ??= {}; if (write) this.assetMap = write; return this.assetMap; }
        if (write) {
            try { ls.setItem('w3d-assets', JSON.stringify(write)); } catch { throw new Error('the asset library is full; delete an asset first'); }
            return write;
        }
        try { return JSON.parse(ls.getItem('w3d-assets') || '{}'); } catch { return {}; }
    }
    /** Mark as Asset: the body kept in the library under `name` (replacing one of that name). */
    async markAsset({ id, name }) {
        if (!this.shapes.has(id)) throw new Error('that body no longer exists');
        if (!name) throw new Error('an asset needs a name');
        this.assetStore({ ...this.assetStore(), [name]: new TextDecoder().decode(exportSTEP(this.placedShape(id, null, null))) });
    }
    async listAssets() { return Object.keys(this.assetStore()).sort(); }
    /** An asset's STEP text (for an asset pack). */
    async assetData({ name }) {
        const text = this.assetStore()[name];
        if (!text) throw new Error('that asset is no longer in the library');
        return text;
    }
    /** An asset from a pack put into the library under `name` (replacing one of that name). */
    async putAssetData({ name, text }) {
        if (!name) throw new Error('an asset needs a name');
        if (typeof text !== 'string' || !text.length) throw new Error(`the asset ${name} has no shape`);
        this.assetStore({ ...this.assetStore(), [name]: text });
    }
    /** The asset as a new body, one undo step. */
    async insertAsset({ name }) {
        const text = this.assetStore()[name];
        if (!text) throw new Error('that asset is no longer in the library');
        return this.importStepData(new TextEncoder().encode(text), { whole: true });
    }
    async deleteAsset({ name }) {
        const all = { ...this.assetStore() };
        delete all[name];
        this.assetStore(all);
    }

    /**
     * File › Import of a STEP file's bytes, one undo step (as the desktop). Each solid and each free
     * sheet in the file becomes a body: `ids`, with `id` the first. `whole` keeps the file as one body.
     */
    async importStepData(bytes, { whole = false } = {}) {
        if (whole) {
            const shape = importSTEP(bytes);
            this.checkpoint();
            const id = this.nextId++;
            this.put(id, shape);
            return { id, ids: [id], scene: this.bodies() };
        }
        // The file's own names and colours for its solids and sheets, where it gives them.
        let meta = [];
        try { meta = stepParts(new TextDecoder().decode(bytes)).slice(0, 4000); } catch { /* geometry only */ }
        const { shape, made } = importSTEPParts(bytes, meta.map(m => m.entity));
        let pieces = [shape];
        try { pieces = unjoin(shape, false); } catch { /* one piece */ }
        const from = meta.filter(m => made.has(m.entity)).map(m => {
            const s = made.get(m.entity);
            return { ...m, shapes: [s, ...numbered(s, 'TopAbs_SOLID'), ...numbered(s, 'TopAbs_SHELL')] };
        });
        this.checkpoint();
        const parts = pieces.map(p => {
            const id = this.nextId++;
            this.put(id, p);
            const m = from.find(m => m.shapes.some(s => p.IsPartner(s))) ?? (pieces.length === 1 && meta.length === 1 ? meta[0] : null);
            return { id, name: m?.name ?? '', color: m?.color ? hexOf(m.color) : null };
        });
        return { id: parts[0].id, ids: parts.map(p => p.id), parts, scene: this.bodies() };
    }

    /** File › Import of a Rhino .3dm file's bytes. */
    async import3dmData(bytes) {
        const shape = import3DM(bytes);
        this.checkpoint();
        const id = this.nextId++;
        this.put(id, shape);
        return { id, scene: this.bodies() };
    }

    /** File › Import of an IGES file's bytes. */
    /** Whether this kernel build reads and writes IGES (the browser's opencascade.js has no IGES). */
    get igesSupported() { return typeof oc().IGESControl_Writer === 'function'; }
    async importIGESData(bytes) {
        if (!this.igesSupported) throw new Error('IGES import is not in this build; use the desktop app, or a STEP file');
        const shape = importIGES(bytes);
        this.checkpoint();
        const id = this.nextId++;
        this.put(id, shape);
        return { id, scene: this.bodies() };
    }

    async commitPrimitive(req) {
        const p = this.primitiveResult(req);
        this.checkpoint();
        if (!p.result) { const id = this.nextId++; this.put(id, p.tool); return { id, scene: this.bodies() }; }
        this.put(req.target, p.result.shape, p.result.history);
        if (p.piece) this.put(this.nextId++, p.piece);
        // T keeps the primitive as a body of its own too.
        if (req.keep) this.put(this.nextId++, p.tool);
        return { id: req.target, scene: this.bodies() };
    }

    shell({ body, faces, thickness }) {
        const shape = this.shapes.get(body);
        if (!shape) throw new Error('that body no longer exists');
        return shellFaces(shape, faces, thickness);
    }

    previewShell(req) { return this.latest(async () => this.body(req.body, this.shell(req).shape)) }

    /** Shell as one undo step; the outer faces and edges keep their refs. */
    async commitShell(req) {
        const { shape, history } = this.shell(req);
        this.checkpoint();
        this.put(req.body, shape, history);
        return { id: req.body, scene: this.bodies() };
    }

    /** Per body, the copies `make` returns for it. */
    copies(bodies, make) {
        if (!bodies?.length) throw new Error('select a solid first');
        if (bodies.some(id => !this.shapes.has(id))) throw new Error('that body no longer exists');
        return bodies.map(id => [id, make(this.shapes.get(id))]);
    }

    /** Copies fused into their bodies when `join`, else added as new bodies; one undo step. */
    placeCopies(all, join) {
        if (join) {
            const fused = all.map(([id, cs]) => {
                let shape = this.shapes.get(id), history = null;
                for (const c of cs) {
                    const r = booleanWithHistory(shape, c, 'union');
                    history = history ? chain(history, r.history) : r.history;
                    shape = r.shape;
                }
                if (!history) throw new Error('nothing to do');
                return [id, shape, history];
            });
            this.checkpoint();
            for (const [id, shape, history] of fused) this.put(id, shape, history);
            return { ids: fused.map(([id]) => id), scene: this.bodies() };
        }
        const shapes = all.flatMap(([, cs]) => cs);
        if (!shapes.length) throw new Error('nothing to do');
        this.checkpoint();
        const ids = shapes.map(sh => { const id = this.nextId++; this.put(id, sh); return id; });
        return { ids, scene: this.bodies() };
    }

    mirrorCopies({ bodies, origin, normal }) { return this.copies(bodies, s => [mirror(s, origin, normal)]) }
    /** Mirror's Cut down mirror plane: the body less everything on the normal's side of the plane. */
    halfBehind(shape, origin, normal) {
        const o = oc(), size = this.sheetSize(), l = Math.hypot(...normal), n = normal.map(x => x / l);
        if (!(l > 1e-9)) throw new Error('the mirror plane has no direction');
        const front = new o.BRepPrimAPI_MakePrism(planeSheet(origin, n, size), new o.gp_Vec(n[0] * size, n[1] * size, n[2] * size), false, true).Shape();
        return booleanWithHistory(shape, front, 'difference');
    }
    /** Per body: its half behind the plane (with history) and that half mirrored. */
    mirrorCut({ bodies, origin, normal }) {
        if (!bodies?.length) throw new Error('select a solid first');
        if (bodies.some(id => !this.shapes.has(id))) throw new Error('that body no longer exists');
        return bodies.map(id => {
            const half = this.halfBehind(this.shapes.get(id), origin, normal), o = oc();
            // A body that is all in front of the plane has no half to keep: say so, do not make it empty.
            if (!new o.TopExp_Explorer(half.shape, o.TopAbs_ShapeEnum.TopAbs_FACE, o.TopAbs_ShapeEnum.TopAbs_SHAPE).More()) throw new Error('the body is all on the side that Cut removes; set Cut off or use the other direction');
            return [id, half, mirror(half.shape, origin, normal)];
        });
    }
    previewMirror(req) {
        return this.latest(async () => req.cut ? this.mirrorCut(req).flatMap(([, h, c]) => [this.body(0, h.shape), this.body(0, c)]) : this.mirrorCopies(req).flatMap(([, cs]) => cs.map(c => this.body(0, c))));
    }
    async commitMirror(req) {
        if (!req.cut) return this.placeCopies(this.mirrorCopies(req), !!req.join);
        const parts = this.mirrorCut(req).map(([id, half, copy]) => {
            if (!req.join) return [id, half.shape, half.history, copy];
            const r = booleanWithHistory(half.shape, copy, 'union');
            return [id, r.shape, chain(half.history, r.history), null];
        });
        this.checkpoint();
        const ids = [];
        for (const [id, shape, history, copy] of parts) {
            this.put(id, shape, history);
            ids.push(id);
            if (copy) { const n = this.nextId++; this.put(n, copy); ids.push(n); }
        }
        return { ids, scene: this.bodies() };
    }

    arrayCopies({ bodies, spec }) {
        const motions = arrayMotions(spec);
        return this.copies(bodies, s => motions.map(m => transform(s, m)));
    }
    previewArray(req) { return this.latest(async () => this.arrayCopies(req).flatMap(([, cs]) => cs.map(c => this.body(0, c)))) }
    async commitArray(req) { return this.placeCopies(this.arrayCopies(req), !!req.join) }

    /** Deform Solid and Sheet (see deformBody.js and document.rs preview_deform): the bodies wrapped onto the target face. */
    deformResult(req) {
        if (!req.bodies?.length) throw new Error('select the solids or sheets to deform');
        const get = (id, what) => { const s = this.shapes.get(id); if (!s) throw new Error(`${what} no longer exists`); return s; };
        const all = req.bodies.map(b => get(b, 'that body'));
        // Along curves (req.along), the reference and target are curves, packed in the request.
        const curves = !!req.along?.length;
        const ref = curves ? null : get(req.reference, 'the reference body'), target = curves ? null : get(req.target, 'the target body');
        if (!curves && req.bodies.includes(req.target)) throw new Error("deform onto another body's face, not one being deformed");
        return (req.reblend ? deformReblend : deformBodies)(all, ref, req.rface, target, req.tface, req);
    }

    previewDeform(req) { return this.latest(async () => this.deformResult(req).map((s, i) => this.body(req.bodies[i], s))) }

    async commitDeform(req) {
        const made = this.deformResult(req);
        this.checkpoint();
        let ids = req.bodies;
        if (req.keep) ids = made.map(s => { const id = this.nextId++; this.put(id, s); return id; });
        else req.bodies.forEach((id, i) => this.put(id, made[i]));
        return { ids, scene: this.bodies() };
    }

    /** Remove Face (see removeFace.js): the faces gone and the gap closed by their flat neighbours. */
    removeFacesResult({ body, faces }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        return removeFaces(s, faces);
    }
    previewRemoveFaces(req) { return this.latest(async () => this.body(req.body, this.removeFacesResult(req))) }
    async commitRemoveFaces(req) {
        const made = this.removeFacesResult(req);
        this.checkpoint();
        this.put(req.body, made);
        return { id: req.body, scene: this.bodies() };
    }

    /** Remove Fillets: the fillet faces of a body, or the fillet chains holding `faces`. */
    async filletFaces({ body, faces = [] }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        const found = filletFaces(s, faces);
        if (!found.length) throw new Error(faces.length ? 'those faces are not fillets' : 'no fillets found on that body');
        return found;
    }

    /** Dimension on a fillet: the chain `faces` of `body` made again at `radius`. */
    refilletResult({ body, faces, radius }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        return refilletFaces(s, faces, radius);
    }
    previewRefillet(req) { return this.latest(async () => this.body(req.body, this.refilletResult(req))) }
    async commitRefillet(req) {
        const made = this.refilletResult(req);
        this.checkpoint();
        this.put(req.body, made);
        return { id: req.body, scene: this.bodies() };
    }

    /** Deform Curve: points on a face to (s, t, n) face coordinates, or back with `map` (see faceUvn.js). */
    async faceUvn({ body, face, map = false, points }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        return faceUvn(s, face, map, points);
    }

    /** Toggle Points: each face's control points, as rows (see facePoles.js). */
    async facePoles({ body }) {
        const shape = this.shapes.get(body);
        if (!shape) throw new Error('that body no longer exists');
        return facePoles(shape);
    }

    /** Dimension: what each face of a body lies on (see dimension.js). */
    async faceSurfaces({ body }) {
        const shape = this.shapes.get(body);
        if (!shape) throw new Error('that body no longer exists');
        return faceSurfaces(shape);
    }

    /**
     * Plasticity's Place: the bodies copied by one motion (scale, then turn, about the pivot, then
     * move), and with `op` combined with the body `target` one copy at a time. Mirrors document.rs
     * preview_place: a slice's pieces, and copies a union misses, become new bodies.
     */
    placeResult({ bodies = [], clipboard = false, motion, target = null, op = 'new' }) {
        const m = motion ?? {};
        const nums = [m.offset, m.pivot, m.axis].every(v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite));
        const scale = m.scale ?? 1;
        if (!nums || !Number.isFinite(m.angle ?? 0) || !Number.isFinite(scale)) throw new Error('the placement is not a number');
        if (scale <= 1e-9) throw new Error('the scale must be above zero');
        if (Math.abs(m.angle ?? 0) > 1e-12 && Math.hypot(...m.axis) < 1e-9) throw new Error("the placement's axis has no direction");
        const move = s => transform(s, { ...m, axis: Math.hypot(...m.axis) < 1e-9 ? [0, 1, 0] : m.axis, scale });
        // Paste with Placement places the copied bodies instead.
        if (clipboard && !this.clipboard.length) throw new Error('nothing is copied; select solids and copy them with Ctrl+Shift+C');
        const copies = clipboard ? this.clipboard.map(move) : this.copies(bodies, s => [move(s)]).flatMap(([, cs]) => cs);
        bodies = clipboard ? [] : bodies;
        if (op === 'new' || op === 'auto' || target === null || target === undefined) return { copies, result: null, pieces: [], loose: [] };
        if (bodies.includes(target)) throw new Error('place the copies on another body to combine with it');
        let shape = this.shapes.get(target), history = null;
        if (!shape) throw new Error('that body no longer exists');
        const pieces = [], loose = [];
        for (const c of copies) {
            if (op === 'slice') {
                const rest = booleanWithHistory(shape, c, 'difference'), piece = booleanWithHistory(shape, c, 'intersection').shape;
                if (count(piece, 'TopAbs_FACE') === 0) throw new Error('the slice does not cut through the body');
                pieces.push(piece);
                history = history ? chain(history, rest.history) : rest.history;
                shape = rest.shape;
                continue;
            }
            const kind = { union: 'union', difference: 'difference', intersect: 'intersection' }[op];
            if (!kind) throw new Error('a placement is new, or a union, difference, intersect or slice');
            const r = booleanWithHistory(shape, c, kind);
            const met = kind === 'union' ? count(r.shape, 'TopAbs_SOLID') === count(shape, 'TopAbs_SOLID')
                : kind === 'difference' ? r.history.faces[1].length > 0 || count(r.shape, 'TopAbs_FACE') !== count(shape, 'TopAbs_FACE')
                : count(r.shape, 'TopAbs_FACE') > 0;
            if (!met) {
                if (kind === 'union') { loose.push(c); continue; }
                throw new Error('the copy does not meet the body');
            }
            history = history ? chain(history, r.history) : r.history;
            shape = r.shape;
        }
        return { copies, result: history ? { shape, history } : null, pieces, loose };
    }

    previewPlace(req) {
        return this.latest(async () => {
            const p = this.placeResult(req);
            return {
                tools: p.copies.map(c => this.body(0, c)),
                result: p.result ? this.body(req.target, p.result.shape) : null,
                pieces: [...p.pieces, ...p.loose].map((s, i) => this.body(this.nextId + i, s)),
            };
        });
    }

    /**
     * Plasticity's Copy with Placement: the bodies kept to paste later, here or in a file opened
     * after; nothing in the document changes. Returns how many were copied.
     */
    async copyBodies(bodies) {
        this.clipboard = this.copies(bodies, s => [s]).flatMap(([, cs]) => cs);
        return this.clipboard.length;
    }

    /**
     * The copy shared with other tabs (Paste with Placement in another file, as Plasticity pastes
     * across files): the copied bodies as STEP and `meta` (the UI's copy point, curves and stamp)
     * kept in localStorage. Returns how many bodies; 0 when storage refuses it.
     */
    async shareClipboard(meta) {
        try {
            let step = '';
            if (this.clipboard.length) {
                const bytes = exportSTEP(compound(this.clipboard));
                let bin = '';
                for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
                step = btoa(bin);
            }
            localStorage.setItem('w3d-clipboard', JSON.stringify({ ...meta, count: this.clipboard.length, step }));
            return this.clipboard.length;
        } catch { return 0; }
    }

    /** What another tab last shared (see shareClipboard), without its bodies, or null. */
    async sharedClipboard() {
        try { const { step, ...meta } = JSON.parse(localStorage.getItem('w3d-clipboard') ?? 'null') ?? {}; return step === undefined ? null : meta; } catch { return null; }
    }

    /** The shared copy's bodies taken as this document's bodies to paste. Returns how many. */
    async loadClipboard() {
        let shared;
        try { shared = JSON.parse(localStorage.getItem('w3d-clipboard') ?? 'null'); } catch { shared = null; }
        if (!shared?.step) { this.clipboard = []; return 0; }
        const o = oc(), bin = atob(shared.step), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const all = importSTEP(bytes), out = [];
        if (all.ShapeType() === o.TopAbs_ShapeEnum.TopAbs_COMPOUND) for (const it = new o.TopoDS_Iterator(all, true, true); it.More(); it.Next()) out.push(it.Value());
        else out.push(all);
        this.clipboard = out;
        return out.length;
    }

    /** Place as one undo step: the bodies made, the target first when it changed. */
    async commitPlace(req) {
        const p = this.placeResult(req);
        this.checkpoint();
        const ids = [];
        if (p.result) { this.put(req.target, p.result.shape, p.result.history); ids.push(req.target); }
        else if (!p.pieces.length && !p.loose.length) for (const c of p.copies) { const id = this.nextId++; this.put(id, c); ids.push(id); }
        for (const s of [...p.pieces, ...p.loose]) { const id = this.nextId++; this.put(id, s); ids.push(id); }
        return { ids, scene: this.bodies() };
    }

    /** Plasticity's Cut: each body split by sheets grown from the curves. [[id, { pieces, history }]]. */
    cutResult({ bodies, curves = [], tools = {} }) {
        if (!bodies?.length) throw new Error('select a solid to cut');
        const size = this.sheetSize(), sheets = this.toolSheets(curves, tools, size);
        if (!sheets.length && !tools.bodies?.length) throw new Error('select curves, faces or a plane to cut with');
        return bodies.map(id => {
            const s = this.shapes.get(id);
            if (!s) throw new Error('that body no longer exists');
            return [id, splitWithHistory(s, [...sheets, ...this.toolBodies(tools, id)])];
        });
    }

    /** How far cutting sheets reach: well past everything in the document. */
    sheetSize() {
        const box = new THREE.Box3();
        for (const s of this.shapes.values()) box.union(bounds(s));
        return 4 * box.getSize(new THREE.Vector3()).length() + 1000;
    }

    /** Cut and Imprint's sheets: the curves swept both ways, then faces grown past their body and the plane. */
    toolSheets(curves, { faces = [], plane = null, shapes = [], dir = null } = {}, size) {
        const cs = curves.map(id => { const c = this.curveMap.get(id); if (!c) throw new Error('that curve no longer exists'); return c; });
        // Curves not kept in the document (Offset Edge's offsets).
        for (const c of shapes) { checkCurve(c); cs.push(c); }
        const out = cs.length ? cutSheets(cs, size, dir) : [];
        for (const { body, face } of faces) {
            const s = this.shapes.get(body);
            if (!s) throw new Error('that body no longer exists');
            out.push(faceSheet(s, face, size, wideSurface));
        }
        if (plane) out.push(planeSheet(plane.origin, plane.normal, size));
        return out;
    }

    /**
     * The tool bodies other than `target`. With `complete` (Imprint Body Body's Complete Edge, as
     * Document::completed does it on the desktop), each sheet among them is carried straight on
     * past every open edge that points at the target, through it to its far side, so where it
     * meets the target runs on to the target's own edges; edges that never meet it stay.
     */
    toolBodies({ bodies = [], complete = false } = {}, target) {
        const t = complete ? this.shapes.get(target) : null;
        return bodies.filter(b => b !== target).map(b => {
            const s = this.shapes.get(b);
            if (!s) throw new Error('that body no longer exists');
            if (!t || !isSheet(s)) return s;
            const reach = boundaryEdges(s).filter(e => { try { extendSheetTo(s, e, t, 'linear', 'outside'); return true } catch { return false } });
            if (!reach.length) return s;
            try {
                const mids = reach.slice(1).map(e => edgeMiddle(s, e));
                let out = extendSheetTo(s, reach[0], t, 'linear', 'outside');
                for (const m of mids) out = extendSheetTo(out, edgeThrough(out, m), t, 'linear', 'outside');
                return out;
            } catch { return s }
        });
    }

    previewCut(req) {
        return this.latest(async () => this.cutResult(req).flatMap(([id, r]) => r.pieces.map((p, i) => this.body(i ? 0 : id, p))));
    }

    /** Cut as one undo step: the biggest piece keeps each body's id and refs; the others are new bodies. */
    async commitCut(req) {
        const all = this.cutResult(req);
        this.checkpoint();
        const ids = [];
        for (const [id, { pieces, history }] of all) {
            this.put(id, pieces[0], history);
            ids.push(id);
            for (const p of pieces.slice(1)) { const n = this.nextId++; this.put(n, p); ids.push(n); }
        }
        return { ids, scene: this.bodies() };
    }

    /**
     * Live Trim (beyond Plasticity): one-face sheet `body` taken back to its whole surface and cut
     * again by Cut's `curves` and `tools`, keeping the piece nearest `keepAt` (where the kept piece
     * was). The piece, or throws when the cutters no longer cross the sheet.
     */
    retrimResult({ body, curves = [], tools = {}, keepAt }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        if (!isSheet(s) || count(s, 'TopAbs_FACE') !== 1) throw new Error('a live trim holds a sheet of one face');
        const full = untrimFace(s, 0);
        const sheets = this.toolSheets(curves, tools, this.sheetSize());
        const { pieces } = splitWithHistory(full, [...sheets, ...this.toolBodies(tools, body)]);
        if (pieces.length < 2) throw new Error('the cutters no longer cross the sheet');
        // By centre of area: a trimmed face's bounding box is its whole surface's.
        const o = oc(), far = p => { const g = new o.GProp_GProps(); o.BRepGProp.SurfaceProperties(p, g, false, false); const c = g.CentreOfMass(); return Math.hypot(c.X() - keepAt[0], c.Y() - keepAt[1], c.Z() - keepAt[2]); };
        return pieces.reduce((best, p) => far(p) < far(best) ? p : best);
    }

    /** Live Trim as one undo step: the sheet keeps its id. */
    async commitRetrim(req) {
        const piece = this.retrimResult(req);
        this.checkpoint();
        this.put(req.body, piece);
        return { id: req.body, scene: this.bodies() };
    }

    /**
     * Plasticity's Project, by `mode`: curves onto a body ('curve-body', along `dir`, `both` ways,
     * `hide` occluded), where two bodies meet ('body-body') or two curves' sheets cross
     * ('curve-curve'). The curves it would make; Add Curves keeps them.
     */
    projectResult(req) {
        const shape = id => { const s = this.shapes.get(id); if (!s) throw new Error('that body no longer exists'); return s; };
        const curve = id => { const c = this.curveMap.get(id); if (!c) throw new Error('that curve no longer exists'); return c; };
        if (req.mode === 'body-body') {
            if (req.bodies[0] === req.bodies[1]) throw new Error('select two different bodies');
            // Curves that are not flat get a plane facing up.
            return meetCurves(shape(req.bodies[0]), shape(req.bodies[1])).map(p => curveFromNurbs(p, [0, -1, 0]));
        }
        if (req.mode === 'curve-curve') {
            if (req.curves[0] === req.curves[1]) throw new Error('select two different curves');
            const [a, b] = req.curves.map(curve);
            return projectCurveCurve(a, b, this.sheetSize()).map(p => curveFromNurbs(p, a.normal.map(v => -v)));
        }
        if (req.mode === 'section') {
            // Where the plane crosses the faces (all when none are given); Cut Curve cuts with faces by these.
            const normal = new THREE.Vector3(...req.normal);
            if (!(normal.length() > 1e-12)) throw new Error('the plane has no direction');
            normal.normalize();
            return sectionCurves(shape(req.body), req.faces ?? [], planeSheet(req.origin, normal.toArray(), this.sheetSize())).map(p => curveFromNurbs(p, normal.clone().negate().toArray()));
        }
        if (req.mode === 'isoparam') return [curveFromNurbs(isoparam(shape(req.body), req.face, req.point, !!req.u), [0, -1, 0])];
        if (req.mode === 'outline') {
            const normal = new THREE.Vector3(...req.normal);
            if (!(normal.length() > 1e-12)) throw new Error('the plane has no normal');
            normal.normalize();
            const x = Math.abs(normal.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
            x.addScaledVector(normal, -x.dot(normal)).normalize();
            const out = projectOutline(shape(req.body), new THREE.Vector3(...req.origin), normal, x);
            return out.map(p => curveFromNurbs(p, normal.clone().negate().toArray()));
        }
        if (!req.curves?.length) throw new Error('select the curves to project');
        const dir = new THREE.Vector3(...req.dir);
        if (!(dir.length() > 1e-12)) throw new Error('the projection has no direction');
        dir.normalize();
        const out = projectCurves(shape(req.body), req.faces ?? [], req.curves.map(curve), dir, { length: this.sheetSize(), both: !!req.both, hide: !!req.hide });
        return out.map(p => curveFromNurbs(p, dir.toArray()));
    }

    previewProject(req) { return this.latest(async () => this.projectResult(req)) }

    /** Plasticity's Imprint: the body's faces (all when `faces` is empty) split where the curves cross them. */
    imprintResult({ body, faces = [], curves = [], tools = {}, projection = null }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        if (projection) return this.imprintProjected(s, body, faces, curves, tools, projection);
        const all = [...this.toolSheets(curves, tools, this.sheetSize()), ...this.toolBodies(tools, body)];
        if (!all.length) throw new Error('select curves or another body to imprint');
        return imprintWithHistory(s, faces, all);
    }

    /**
     * Imprint Curve Body's options: the curves carried along their normals (Normal) or `dir`
     * (Vector), forwards or `both` ways, onto faces seen along the way with `hide`, carried on
     * past their ends with `complete` (Completion Edge), only until they meet each other with
     * `connect` (Completion Boundary); then other bodies imprint where they meet.
     */
    imprintProjected(s, body, faces, curves, tools, { dir = null, both = false, hide = false, complete = false, connect = false }) {
        const cs = curves.map(id => { const c = this.curveMap.get(id); if (!c) throw new Error('that curve no longer exists'); return c; });
        for (const c of tools.shapes ?? []) { checkCurve(c); cs.push(c); }
        let fixed = null;
        if (dir) {
            fixed = new THREE.Vector3(...dir);
            if (!(fixed.length() > 1e-12)) throw new Error('the projection has no direction');
            fixed.normalize();
        }
        const dirOf = c => fixed ?? new THREE.Vector3(...c.normal).normalize();
        let r = cs.length ? imprintEdgesWithHistory(s, projectedEdges(s, faces, cs, dirOf, { length: this.sheetSize(), both, hide, extend: connect ? 'boundary' : complete })) : null;
        const others = this.toolBodies(tools, body);
        if (others.length) {
            const next = imprintWithHistory(r ? r.shape : s, r ? [] : faces, others);
            r = r ? { shape: next.shape, history: chain(r.history, next.history) } : next;
        }
        if (!r) throw new Error('select curves or another body to imprint');
        return r;
    }

    previewImprint(req) { return this.latest(async () => this.body(req.body, this.imprintResult(req).shape)) }

    /** Plasticity's Isoparam: face `face` of `body` split along u (`u`) or v at `params` (0 to 1), or through `point`. */
    isoparamSplitResult({ body, face, u, point = [0, 0, 0], params = [], subdivide = false }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        return isoparamSplit(s, face, !!u, point, params, !!subdivide);
    }

    previewIsoparamSplit(req) { return this.latest(async () => this.body(req.body, this.isoparamSplitResult(req).shape)) }

    /** Isoparam's edges as one undo step. */
    async commitIsoparamSplit(req) {
        const { shape, history } = this.isoparamSplitResult(req);
        this.checkpoint();
        this.put(req.body, shape, history);
        return { id: req.body, scene: this.bodies() };
    }

    /** Plasticity's Reverse Sheet: the sheets turned to face the other way, as one undo step; refs kept. */
    async commitReverseSheets({ bodies }) {
        if (!bodies?.length) throw new Error('select the sheets to reverse');
        const done = bodies.map(id => {
            const s = this.shapes.get(id);
            if (!s) throw new Error('that body no longer exists');
            if (count(s, 'TopAbs_SOLID') > 0) throw new Error('Reverse Sheet works on sheets; a solid always faces out');
            return [id, s.Reversed()];
        });
        this.checkpoint();
        for (const [id, s] of done) this.shapes.set(id, s);
        return this.bodies();
    }

    /** Plasticity's Find Boundary Edges: each body's edges that bound only one face. */
    async boundaryEdges({ bodies }) {
        return bodies.map(id => {
            const s = this.shapes.get(id);
            if (!s) throw new Error('that body no longer exists');
            return { body: id, edges: boundaryEdges(s) };
        });
    }

    /** Plasticity's Delete Redundant Topology on the bodies, as one undo step; says how many faces and edges went. */
    async commitUnify({ bodies, edges: picked }) {
        if (!bodies?.length) throw new Error('select the bodies to clean up');
        // Dissolve (Backspace): only across the picked edges of the first body.
        if (picked?.length) {
            const s = this.shapes.get(bodies[0]);
            if (!s) throw new Error('that body no longer exists');
            const r = dissolveEdgesWithHistory(s, picked);
            const faces = count(s, 'TopAbs_FACE') - count(r.shape, 'TopAbs_FACE');
            this.checkpoint();
            this.put(bodies[0], r.shape, r.history);
            return { faces, edges: picked.length, scene: this.bodies() };
        }
        let faces = 0, edges = 0;
        const done = bodies.map(id => {
            const s = this.shapes.get(id);
            if (!s) throw new Error('that body no longer exists');
            const r = unifyWithHistory(s);
            faces += count(s, 'TopAbs_FACE') - count(r.shape, 'TopAbs_FACE');
            edges += numberedEdges(s).length - numberedEdges(r.shape).length;
            return [id, r];
        });
        this.checkpoint();
        for (const [id, { shape, history }] of done) this.put(id, shape, history);
        return { faces, edges, scene: this.bodies() };
    }

    /** Imprint as one undo step; `consume` deletes the curves as well (the knife, K). */
    async commitImprint(req) {
        const { shape, history } = this.imprintResult(req);
        this.checkpoint();
        this.put(req.body, shape, history);
        if (req.consume) for (const id of req.curves ?? []) this.curveMap.delete(id);
        return { id: req.body, scene: this.bodies() };
    }

    /** Offset Edge on curved faces or several faces: `edges` moved `distance` across the faces on `side` (or away from face `away`). */
    offsetEdgesResult({ body, edges, distance, side = 0, away = null, more = [] }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        return offsetEdges(s, edges, distance, side, away ?? null, more);
    }

    previewOffsetEdges(req) { return this.latest(async () => this.body(req.body, this.offsetEdgesResult(req).shape)) }

    /** Offset Edge on any faces as one undo step. */
    async commitOffsetEdges(req) {
        const { shape, history } = this.offsetEdgesResult(req);
        this.checkpoint();
        this.put(req.body, shape, history);
        return { id: req.body, scene: this.bodies() };
    }

    /** Plasticity's Bridge Surface: a sheet from one body edge to another, tangent to their faces. */
    bridgeSurfaceResult({ a, b, tension = 1 }) {
        const side = ({ body, edge }) => { const shape = this.shapes.get(body); if (!shape) throw new Error('that body no longer exists'); return { shape, n: edge }; };
        return bridgeSurface(side(a), side(b), tension);
    }

    previewBridgeSurface(req) { return this.latest(async () => this.body(0, this.bridgeSurfaceResult(req))) }

    /** Bridge Surface as one undo step: the sheet becomes a body of its own. */
    async commitBridgeSurface(req) {
        const sheet = this.bridgeSurfaceResult(req);
        if (req.replace != null && !this.shapes.has(req.replace)) throw new Error('that body no longer exists');
        this.checkpoint();
        // A live bridge made again keeps its body's place and id.
        const id = req.replace ?? this.nextId++;
        this.put(id, sheet);
        return { id, scene: this.bodies() };
    }

    /**
     * Bridge Surface between two crossing sheets (sheetFillet.js): what becomes of each sheet and
     * the bridge, as w3d_sheet_fillet, and which of them to show.
     */
    sheetBridgeResult({ a, b, width, shape = 'g2', trim = 'both', sense = [false, false] }) {
        if (a === b) throw new Error('select two different sheets');
        const sa = this.shapes.get(a), sb = this.shapes.get(b);
        if (!sa || !sb) throw new Error('that body no longer exists');
        const w = trimWalls(sa, sb, sheetFillet(sa, sb, { width, shape, sense }), trim);
        const out = [w.a, w.b, w.bridge];
        const shown = trim === 'both' ? 0 : trim === 'none' ? 2 : out[0] !== sa ? 0 : 1;
        return { out, shown };
    }

    previewSheetBridge(req) { return this.latest(async () => { const { out, shown } = this.sheetBridgeResult(req); return this.body(0, out[shown]); }) }

    /** As one undo step: each sheet replaced by what it became (or gone), the bridge a body where it stands alone. */
    async commitSheetBridge(req) {
        const { out: [na, nb, bridge], shown } = this.sheetBridgeResult(req);
        this.checkpoint();
        for (const [id, s] of [[req.a, na], [req.b, nb]]) {
            if (s) this.put(id, s);
            else { this.shapes.delete(id); this.refs.delete(id); }
        }
        // `replace`: the bridge body made before, which keeps its id (a live link's remake).
        let added = null;
        if (bridge) { added = req.replace ?? this.nextId++; this.put(added, bridge); }
        else if (req.replace != null) throw new Error('the walls no longer leave a bridge of its own');
        return { id: shown === 2 ? added : shown === 1 ? req.b : req.a, bridge: added, scene: this.bodies() };
    }

    /** Plasticity's Patch: a sheet filling one closed loop of curves and body edges. */
    patchResult({ curves = [], edges = [], tolerance, target, method, guides = [] }) {
        if (target !== undefined && target !== null) return this.patchTrimResult(target, edges, method);
        const cs = curves.map(id => { const c = this.curveMap.get(id); if (!c) throw new Error('that curve no longer exists'); return c; });
        const es = edges.map(({ body, edge, tangent, continuity }) => {
            const shape = this.shapes.get(body);
            if (!shape) throw new Error('that body no longer exists');
            // Continuity with the face along the edge: 0 none, 1 tangent (G1), 2 its curvature too.
            return { shape, n: edge, continuity: Math.min(2, continuity ?? (tangent ? 1 : 0)) };
        });
        const gs = guides.map(id => { const c = this.curveMap.get(id); if (!c) throw new Error('that guide curve no longer exists'); return c; });
        return patch(cs, es, tolerance, gs);
    }

    /** Patch with quality metrics: returns the sheet and G0/G1/G2 errors. */
    async patchWithQualityResult({ curves = [], edges = [], tolerance, guides = [] }) {
        const cs = curves.map(id => { const c = this.curveMap.get(id); if (!c) throw new Error('that curve no longer exists'); return c; });
        const es = edges.map(({ body, edge, tangent, continuity }) => {
            const shape = this.shapes.get(body);
            if (!shape) throw new Error('that body no longer exists');
            return { shape, n: edge, continuity: Math.min(2, continuity ?? (tangent ? 1 : 0)) };
        });
        const gs = guides.map(id => { const c = this.curveMap.get(id); if (!c) throw new Error('that guide curve no longer exists'); return c; });
        return patchWithQuality(cs, es, tolerance, gs);
    }

    /** Patch › Method: the `target` sheet trimmed by edges of one base sheet (Trim to hole / sheet). */
    patchTrimResult(target, edges, method = 'hole') {
        if (!edges.length) throw new Error('select the edges of the base sheet to trim to');
        const base = edges[0].body;
        if (edges.some(e => e.body !== base)) throw new Error('the edges to trim to must be on one sheet');
        if (base === target) throw new Error("the target sheet must be another body than the edges'");
        const t = this.shapes.get(target), b = this.shapes.get(base);
        if (!t || !b) throw new Error('that body no longer exists');
        const all = numberedEdges(b);
        return patchTrim(t, b, edges.map(e => { if (!all[e.edge]) throw new Error('no such edge'); return all[e.edge]; }), method === 'sheet' ? 'sheet' : 'hole');
    }

    /** Loft of curves: a sheet through `req.curves` in order, closed back on the first with `req.loop`. */
    loftSheetResult(req) {
        const c = id => { const x = this.curveMap.get(id); if (!x) throw new Error('that curve no longer exists'); return x; };
        // A drawn curve's id, or a curve given whole (a body edge picked as a profile).
        // Loft of faces: (body, face number) pairs, in order; a solid.
        if (req.faces?.length) return loftFaces(req.faces.map(([b, n]) => {
            const s = this.shapes.get(b);
            if (!s) throw new Error('that body no longer exists');
            const f = numbered(s, 'TopAbs_FACE')[n];
            if (!f) throw new Error('that face no longer exists');
            return f;
        }));
        const of = g => typeof g === 'object' && g ? g : c(g), guides = req.guides ?? [];
        if (!guides.length) return loftSheet((req.curves ?? []).map(of), !!req.loop, req.simplify ?? true);
        // Guides (Shift+click): the sheet's sides run along them.
        if (req.loop) throw new Error("a loop doesn't go with guides; turn Loop off");
        if (guides.some(g => typeof g !== 'object' && (req.curves ?? []).includes(g))) throw new Error("a curve can't be both a profile and a guide");
        return loftSheetGuided((req.curves ?? []).map(of), guides.map(of), req.simplify ?? true, { guides: req.trimGuides ?? true, profiles: req.trimProfiles ?? true });
    }

    previewLoftSheet(req) { return this.latest(async () => this.body(0, this.loftSheetResult(req))) }

    async commitLoftSheet(req) {
        const sheet = this.loftSheetResult(req);
        this.checkpoint();
        const id = this.nextId++;
        this.put(id, sheet);
        return { id, scene: this.bodies() };
    }

    previewPatch(req) { return this.latest(async () => this.body(0, this.patchResult(req))) }

    /** Patch with quality metrics preview: returns the body and G0/G1/G2 errors. */
    async previewPatchWithQuality(req) {
        return this.latest(async () => {
            const { shape, g0, g1, g2 } = await this.patchWithQualityResult(req);
            const body = await this.body(0, shape);
            return body && { ...body, g0, g1, g2 };
        });
    }

    /** Patch as one undo step: the sheet becomes a body of its own, and the loop stays. */
    async commitPatch(req) {
        const sheet = this.patchResult(req);
        this.checkpoint();
        if (req.target !== undefined && req.target !== null) {
            this.put(req.target, sheet);
            return { id: req.target, scene: this.bodies() };
        }
        const id = this.nextId++;
        this.put(id, sheet);
        return { id, scene: this.bodies() };
    }

    /** Patch with quality metrics as one undo step: returns the body ID and G0/G1/G2 errors. */
    async commitPatchWithQuality(req) {
        const { shape, g0, g1, g2 } = await this.patchWithQualityResult(req);
        this.checkpoint();
        const id = this.nextId++;
        this.put(id, shape);
        return { id, g0, g1, g2, scene: this.bodies() };
    }

    /** Plasticity's Pipe: a tube along each of `curves`, round (`sides` 0) or polygonal, hollow with a `thickness`. */
    pipeResult({ curves = [], radius, thickness = 0, sides = 0, angle = 0, scale = 1, profile = null }) {
        if (!curves.length) throw new Error('select the curves to run pipes along');
        const o = oc();
        // The custom profile (C): a drawn closed curve by id, or one given whole.
        const section = profile === null || profile === undefined ? null : typeof profile === 'object' ? profile : this.curveMap.get(profile);
        if (profile !== null && profile !== undefined && !section) throw new Error('that profile no longer exists');
        return curves.map(id => {
            // A drawn curve by id, or a path given whole (Distance 1 and 2 moved its ends).
            const c = typeof id === 'object' && id ? id : this.curveMap.get(id);
            if (!c) throw new Error('that curve no longer exists');
            const tube = pipe(c, radius, thickness, sides, angle, scale, section);
            if (!new o.BRepCheck_Analyzer(tube, true, false, false).IsValid() || count(tube, 'TopAbs_SOLID') === 0) throw new Error('the pipe crosses itself; use a smaller radius');
            return tube;
        });
    }

    /** Pipe's booleans (Q union, W difference, Shift+E intersect): the target with each tube in turn, or null for new bodies. */
    pipeInto(req, tubes) {
        const op = { union: 'union', difference: 'difference', intersect: 'intersection', slice: 'difference' }[req.op];
        if (!op || req.target === null || req.target === undefined) return null;
        let s = this.shapes.get(req.target), history = null;
        if (!s) throw new Error('that body no longer exists');
        for (const t of tubes) {
            const r = booleanWithHistory(s, t, op);
            history = history ? chain(history, r.history) : r.history;
            s = r.shape;
        }
        if (count(s, 'TopAbs_FACE') === 0) throw new Error('the boolean leaves nothing');
        // Shift+Q: the pieces of the body inside the tubes become bodies of their own.
        if (req.op === 'slice') {
            const body = this.shapes.get(req.target);
            const pieces = tubes.map(t => booleanWithHistory(body, t, 'intersection').shape).filter(p => count(p, 'TopAbs_FACE') > 0);
            if (!pieces.length) throw new Error('the pipe does not meet the body');
            return { shape: s, history, pieces };
        }
        return { shape: s, history };
    }

    /** The tubes as one preview shape. */
    previewPipe(req) {
        return this.latest(async () => {
            const tubes = this.pipeResult(req), into = this.pipeInto(req, tubes);
            if (into) return this.body(req.target, into.shape);
            return this.body(0, tubes.length === 1 ? tubes[0] : compound(tubes));
        });
    }

    /** Pipe as one undo step: each tube is a body of its own and the curves stay. */
    async commitPipe(req) {
        const tubes = this.pipeResult(req), into = this.pipeInto(req, tubes);
        if (into) {
            this.checkpoint();
            this.put(req.target, into.shape, into.history);
            const ids = [req.target];
            for (const p of into.pieces ?? []) { const id = this.nextId++; this.put(id, p); ids.push(id); }
            if (req.keepTools) for (const t of tubes) { const id = this.nextId++; this.put(id, t); ids.push(id); }
            return { ids, scene: this.bodies() };
        }
        this.checkpoint();
        const ids = tubes.map(t => { const id = this.nextId++; this.put(id, t); return id; });
        return { ids, scene: this.bodies() };
    }

    /**
     * Plasticity's Thicken: sheet `body` made solid, `front` along its normals and `back` behind. With
     * `faces`, Thicken Face: those faces of the body made a solid of their own, the body kept.
     */
    thickenResult({ body, front, back = 0, faces = [] }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        if (!faces.length) return thicken(s, front, back);
        if (!isSheet(s)) return thickenFaces(s, faces, front, back);
        // On a sheet the faces are copied into a sheet of their own and thickened.
        if (new Set(faces).size !== faces.length) throw new Error('a face is picked twice');
        const pieces = count(s, 'TopAbs_FACE') === 1 ? [s] : unjoin(s, true);
        const picked = faces.map(f => { if (!pieces[f]) throw new Error('no such face'); return pieces[f]; });
        return thicken(picked.length === 1 ? picked[0] : joinSheets(picked), front, back);
    }

    previewThicken(req) { return this.latest(async () => this.body(req.body, this.thickenResult(req))) }

    /** Thicken as one undo step: the sheet becomes the solid, keeping its body; Thicken Face adds a body. */
    async commitThicken(req) {
        const solid = this.thickenResult(req);
        this.checkpoint();
        const id = req.faces?.length ? this.nextId++ : req.body;
        this.put(id, solid);
        return { id, scene: this.bodies() };
    }

    /** Plasticity's Extend Sheet: sheet `body` grown `distance` past its open `edge`. */
    /** Plasticity's Subdivide on `faces` of `body` as one undo step: spans doubled, shape unchanged. */
    async commitSubdivideFaces({ body, faces }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        // Plasticity's Subdivide: twice the spans and one degree more (the manual), shape unchanged.
        const { shape } = raiseFaces(subdivideFaces(s, faces), faces);
        this.checkpoint();
        this.put(body, shape);
        return { id: body, scene: this.bodies() };
    }

    /** Surface control points of `body` moved: `moves` is [[face, pole, [dx, dy, dz]]] (see movePoles.js). */
    movePolesResult({ body, moves }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        return moveFacePoles(s, moves);
    }

    previewMoveFacePoles(req) { return this.latest(async () => this.body(req.body, this.movePolesResult(req))) }

    /** LABS Rib and Boss (partFeatures.js): `kind` 'rib' or 'boss' grown onto `body`. */
    partFeatureResult({ body, kind, ...how }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        if (isSheet(s)) throw new Error('a rib or boss needs a solid; thicken the sheet first');
        return kind === 'boss' ? bossShape(s, how) : ribShape(s, how);
    }
    previewPartFeature(req) { return this.latest(async () => { const r = this.partFeatureResult(req); return { body: this.body(req.body, r.shape), height: r.height, tip: r.tip }; }) }
    async commitPartFeature(req) {
        const r = this.partFeatureResult(req);
        this.checkpoint();
        this.put(req.body, r.shape);
        return { id: req.body, height: r.height, tip: r.tip, scene: this.bodies() };
    }

    /** Moving surface control points as one undo step: the body keeps its id. `more` moves other bodies' in the same step. */
    async commitMoveFacePoles(req) {
        const all = [req, ...(req.more ?? [])].map(r => [r.body, this.movePolesResult(r)]);
        this.checkpoint();
        for (const [body, shape] of all) this.put(body, shape);
        return { id: req.body, scene: this.bodies() };
    }

    /** Plasticity's Rebuild Face: `faces` of `body` given new B-spline surfaces (see rebuildFace.js). */
    rebuildResult({ body, faces, ...how }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        return rebuildFaces(s, faces, how);
    }

    previewRebuildFaces(req) {
        return this.latest(async () => { const { shape, rebuilt } = this.rebuildResult(req); return { ...this.body(req.body, shape), rebuilt }; });
    }

    /** Plasticity's Match Face: `faces` of `body` replaced by the surface of face `tface` of body `target`. */
    matchResult({ body, faces, target, tface, grow = 'moving', solver = 'constrained', skew = 0 }) {
        const s = this.shapes.get(body), t = this.shapes.get(target);
        if (!s) throw new Error('that body no longer exists');
        if (!t) throw new Error('the target body no longer exists');
        if (target === body && faces.includes(tface)) throw new Error('match the faces to another face, not one of themselves');
        return matchFacesGrow(s, faces, t, tface, grow || 'moving', target === body ? tface : -1, solver, skew);
    }

    previewMatchFaces(req) { return this.latest(async () => this.body(req.body, this.matchResult(req))) }

    /** Match Face as one undo step: the body keeps its id. */
    async commitMatchFaces(req) {
        const shape = this.matchResult(req);
        this.checkpoint();
        this.put(req.body, shape);
        return { id: req.body, scene: this.bodies() };
    }

    /** Plasticity's Toggle Surface Curvature: comb teeth { at, dir, k } along edge `edge` of `body`. */
    /** Align Surface: the faces along edge `edge` of `body` and their frames at `points` (see alignSurface.js). */
    async edgeFaces({ body, edge, points = [] }) {
        const s = this.measured(body);
        if (!s) throw new Error('that body no longer exists');
        return edgeFaces(s, edge, points);
    }

    /**
     * The shape an edge request reads: a body, or a fillet preview ('preview:<body>' for that body's
     * last preview, 'preview' for the last of all).
     */
    measured(body) {
        if (body === 'preview') return this.ghost;
        if (typeof body === 'string' && body.startsWith('preview:')) return this.ghosts?.get(+body.slice(8));
        return this.shapes.get(body);
    }

    async edgeCurvature({ body, edge, n = 160 }) {
        const s = this.measured(body);
        if (!s) throw new Error('that body no longer exists');
        return edgeCurvature(s, edge, Math.min(2000, Math.max(1, n)));
    }

    /** Constrained Surface: the sheet of the surface fitted through the clicked points (splineSheet.js numbers). */
    previewSplineSheet({ data, more = [] }) {
        return this.latest(async () => this.body(0, splineSheets(data, more)));
    }

    /** Constrained Surface as one undo step: the sheet is a new body (an N-sided fill's patches sewn into one). */
    async commitSplineSheet({ data, more = [], replace = null }) {
        const sheet = splineSheets(data, more);
        if (replace != null && !this.shapes.has(replace)) throw new Error('that body no longer exists');
        this.checkpoint();
        // Square's Refit: the sheet takes the replaced body's place and id.
        const id = replace ?? this.nextId++;
        this.put(id, sheet);
        return { ids: [id], scene: this.bodies() };
    }

    /**
     * Objects from Blender's Outbox (outbox.js), in one undo step: B-spline patches sewn into a sheet
     * or a plain mesh of flat faces, each a new body or in the place of the one it replaces. Per item
     * its id, or its error when it could not be made.
     */
    async commitOutbox({ items = [] }) {
        const made = items.map(it => {
            try { return { shape: it.mesh ? polyhedron(it.mesh) : splineSheets(it.data, it.more ?? []) }; }
            catch (e) { return { error: e.message ?? String(e) }; }
        });
        if (made.some(m => m.shape)) this.checkpoint();
        const ids = made.map((m, i) => {
            if (!m.shape) return null;
            const r = items[i].replace;
            const id = r != null && this.shapes.has(r) ? r : this.nextId++;
            this.put(id, m.shape);
            return id;
        });
        return { ids, errors: made.map(m => m.error ?? null), scene: this.bodies() };
    }

    /** Plasticity's Untrim: a sheet of the whole surface under each of `faces` of `body`, edges imprinted with `keep`. */
    untrimResult({ body, faces = [], keep = false }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        if (!faces.length) throw new Error('select the faces to untrim');
        return faces.map(f => untrimFace(s, f, keep));
    }

    previewUntrim(req) {
        return this.latest(async () => { const sheets = this.untrimResult(req); return this.body(0, sheets.length === 1 ? sheets[0] : compound(sheets)); });
    }

    /** Untrim as one undo step: each sheet is a body of its own and the faces' body stays. */
    async commitUntrim(req) {
        const sheets = this.untrimResult(req);
        this.checkpoint();
        const ids = sheets.map(s => { const id = this.nextId++; this.put(id, s); return id; });
        return { ids, scene: this.bodies() };
    }

    /** Plasticity's Unwrap Face: each of `faces` of `body` laid flat on the XY plane. */
    unwrapResult({ body, faces = [] }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        if (!faces.length) throw new Error('select the faces to unwrap');
        return faces.map(f => unwrapFace(s, f));
    }

    previewUnwrap(req) {
        return this.latest(async () => { const sheets = this.unwrapResult(req); return this.body(0, sheets.length === 1 ? sheets[0] : compound(sheets)); });
    }

    /** Unwrap as one undo step: each flat sheet is a body of its own and the faces' body stays. */
    async commitUnwrap(req) {
        const sheets = this.unwrapResult(req);
        this.checkpoint();
        const ids = sheets.map(s => { const id = this.nextId++; this.put(id, s); return id; });
        return { ids, scene: this.bodies() };
    }

    /** Plasticity's Raise Surface Degree as one undo step: `faces` of `body`, or all of them. */
    async commitRaiseFaces({ body, faces = [] }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        const { shape, rebuilt } = raiseFaces(s, faces);
        this.checkpoint();
        this.put(body, shape);
        return { id: body, scene: this.bodies(), rebuilt };
    }

    /** Plasticity's Remove Nominal Surface as one undo step: `faces` of `body` made B-splines, degree kept. */
    async commitNominalFaces({ body, faces = [] }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        if (!faces.length) throw new Error('select the faces to remove the nominal surface of');
        const { shape, rebuilt } = raiseFaces(s, faces, 0);
        this.checkpoint();
        this.put(body, shape);
        return { id: body, scene: this.bodies(), rebuilt };
    }

    /** Rebuild Face as one undo step: the body keeps its id. */
    async commitRebuildFaces(req) {
        const { shape, rebuilt } = this.rebuildResult(req);
        this.checkpoint();
        this.put(req.body, shape);
        return { id: req.body, scene: this.bodies(), rebuilt };
    }

    extendSheetResult({ body, edge, more = [], distance, natural = false, shape, limit, outside = false, inside = false, modify = true }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        let grow = (x, e) => extendSheet(x, e, distance, shape ?? natural);
        if (limit != null) {
            if (limit === body) throw new Error('limit the sheet by another body, not itself');
            const t = this.shapes.get(limit);
            if (!t) throw new Error('the limiting body no longer exists');
            grow = (x, e) => extendSheetTo(x, e, t, shape ?? (natural ? 'natural' : 'linear'), inside ? 'inside' : outside ? 'outside' : 'minimal');
        }
        // More edges: each found again in the grown sheet by its old middle, as on the desktop.
        const mids = [...new Set(more)].filter(e => e !== edge).map(e => edgeMiddle(s, e));
        let out = grow(s, edge);
        for (const m of mids) out = grow(out, edgeThrough(out, m));
        // Modify off: the extension alone, a sheet of its own (inferred).
        return modify ? out : extensionOnly(s, out);
    }

    previewExtendSheet(req) { return this.latest(async () => this.body(req.modify === false ? this.nextId : req.body, this.extendSheetResult(req))) }

    /** Extend Sheet as one undo step: the sheet keeps its body. */
    async commitExtendSheet(req) {
        const sheet = this.extendSheetResult(req);
        this.checkpoint();
        if (req.modify === false) {
            const id = this.nextId++;
            this.put(id, sheet);
            return { id, scene: this.bodies() };
        }
        this.put(req.body, sheet);
        return { id: req.body, scene: this.bodies() };
    }

    /** Plasticity's Join for sheets: `bodies` sewn into one; a closed result is a solid. */
    joinResult({ bodies }) {
        const ids = [...new Set(bodies ?? [])];
        if (ids.length < 2) throw new Error('select two or more sheets to join');
        return joinSheets(ids.map(id => { const s = this.shapes.get(id); if (!s) throw new Error('that body no longer exists'); return s; }));
    }

    previewJoinSheets(req) { return this.latest(async () => this.body(req.bodies[0], this.joinResult(req))) }

    /** Join as one undo step: the first body becomes the joined one, the others go. */
    async commitJoinSheets(req) {
        const joined = this.joinResult(req);
        this.checkpoint();
        const [first, ...rest] = [...new Set(req.bodies)];
        this.put(first, joined);
        for (const id of rest) { this.shapes.delete(id); this.refs.delete(id); }
        return { id: first, scene: this.bodies() };
    }

    /** Plasticity's Unjoin: `body` taken apart into its faces (`faces`) or its separate pieces. */
    unjoinResult({ body, faces, picked }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        return picked?.length ? unjoinFaces(s, picked) : unjoin(s, !!faces);
    }

    /** Unjoin as one undo step: the body keeps the first piece and the rest become new bodies. */
    async commitUnjoin(req) {
        // Duplicate of faces: the copies as new sheets, the body left as it is.
        if (req.copy) {
            const s = this.shapes.get(req.body);
            if (!s) throw new Error('that body no longer exists');
            const copies = copyFaces(s, req.picked);
            this.checkpoint();
            const ids = copies.map(p => { const id = this.nextId++; this.put(id, p); return id; });
            return { ids, scene: this.bodies() };
        }
        if (req.drop) {
            const s = this.shapes.get(req.body);
            if (!s) throw new Error('that body no longer exists');
            const [first, ...rest] = dropFaces(s, req.picked);
            this.checkpoint();
            this.put(req.body, first);
            const ids = [req.body];
            for (const p of rest) { const id = this.nextId++; this.put(id, p); ids.push(id); }
            return { ids, scene: this.bodies() };
        }
        const [first, ...rest] = this.unjoinResult(req);
        this.checkpoint();
        this.put(req.body, first);
        const ids = [req.body];
        for (const p of rest) { const id = this.nextId++; this.put(id, p); ids.push(id); }
        return { ids, scene: this.bodies() };
    }

    /** Plasticity's Draft Face: `faces` of `body` tilted by `angle` about the neutral plane through `origin` square to `pull`. */
    draftResult({ body, faces = [], pull, origin, angle, grow = 'moving', neutral = null, each = null }) {
        const s = this.shapes.get(body);
        if (!s) throw new Error('that body no longer exists');
        let { shape, history } = draftFaces(s, faces, pull, origin, angle, neutral, each);
        if (grow === 'none') return { shape, history };
        // The manual's Grow, for an inner face drafted out past the body's outer wall beyond it (as
        // document.rs): Moving takes the wall's flat faces out as far, Fixed stops the face at the wall.
        const o = oc(), tol = 1e-6;
        const corners = sh => {
            const out = [];
            for (const ex = new o.TopExp_Explorer(sh, o.TopAbs_ShapeEnum.TopAbs_VERTEX, o.TopAbs_ShapeEnum.TopAbs_SHAPE); ex.More(); ex.Next()) {
                const p = o.BRep_Tool.Pnt(o.TopoDS.Vertex(ex.Current()));
                out.push(new THREE.Vector3(p.X(), p.Y(), p.Z()));
            }
            return out;
        };
        const before = corners(s), planes = Array.from({ length: count(s, 'TopAbs_FACE') }, (_, j) => facePlane(s, j));
        const reach = (pts, p) => Math.max(0, ...pts.map(q => q.clone().sub(p.origin).dot(p.normal)));
        const size = 4 * Math.max(1, ...before.map(q => q.length()));
        for (const f of faces) {
            const p = planes[f];
            if (!p) continue;
            const wall = reach(before, p);
            if (wall <= tol) continue;
            const past = reach(corners(shape), p) - wall;
            if (past <= tol) continue;
            let tool = null, op = 'union';
            if (grow === 'fixed') {
                const at = p.origin.clone().addScaledVector(p.normal, wall), n = p.normal;
                tool = new o.BRepPrimAPI_MakePrism(planeSheet(at.toArray(), n.toArray(), size), new o.gp_Vec(n.x * size, n.y * size, n.z * size), false, true).Shape();
                op = 'difference';
            } else {
                planes.forEach((q, g) => {
                    if (!q || q.normal.dot(p.normal) < 1 - 1e-9 || Math.abs(q.origin.clone().sub(p.origin).dot(p.normal) - wall) > 10 * tol) return;
                    const slab = extrudeFace(s, g, past);
                    tool = tool ? booleanWithHistory(tool, slab, 'union').shape : slab;
                });
                if (!tool) continue;
            }
            const r = booleanWithHistory(shape, tool, op);
            history = chain(history, r.history);
            shape = r.shape;
        }
        return { shape, history };
    }

    previewDraft(req) { return this.latest(async () => this.body(req.body, this.draftResult(req).shape)) }

    async commitDraft(req) {
        const { shape, history } = this.draftResult(req);
        this.checkpoint();
        this.put(req.body, shape, history);
        return { id: req.body, scene: this.bodies() };
    }

    scene() { return this.bodies() }

    /** Only the newest of the requests queued during a computation runs; the others resolve to null. */
    preview(req) {
        return this.latest(async () => {
            if (req.curves?.length) {
                try {
                    const [tool, ...more] = this.extrudeCurves(req).map(s => this.body(0, s));
                    return { outcome: 'new', tool, result: null, more };
                } catch (e) {
                    if (e instanceof NoOpError) return { outcome: 'none', tool: null, result: null };
                    throw e;
                }
            }
            try {
                const { f, r, piece, outcome } = await this.run(req);
                const many = this.manyTargets(req, f, r, outcome);
                if (many) {
                    const [first, ...rest] = many.changed;
                    const out = many.shape ? { outcome: 'new', tool: this.body(0, many.shape), result: null }
                        : { outcome: outcome === 'new' ? ({ intersection: 'intersect', slice: 'slice' })[req.op === 'intersect' ? 'intersection' : req.op] ?? (req.op === 'union' ? 'join' : 'cut') : outcome, tool: this.body(0, f.tool()), result: this.body(first.id, first.shape) };
                    let next = this.nextId;
                    const pieces = many.changed.filter(c => c.piece).map(c => this.body(next++, c.piece));
                    if (pieces.length) out.piece = pieces.shift();
                    return this.withSheets(req, { ...out, others: rest.map(c => this.body(c.id, c.shape)), folded: many.folded, ...(pieces.length && { more: pieces }) });
                }
                return this.withSheets(req, { outcome, tool: this.body(0, f.tool()), result: r.replaces === undefined ? null : this.body(r.replaces, r.shape), ...(piece && { piece: this.body(this.nextId, piece.shape) }) });
            } catch (e) {
                if (e instanceof NoOpError) return { outcome: 'none', tool: null, result: null };
                throw e;
            }
        });
    }

    /** The body as it would be after a fillet or chamfer; throws BlendError (with `edges`) on failure. */
    previewBlend(req) {
        // The previewed shape is kept (body 'preview' in edgeFaces and edgeCurvature), so a
        // fillet's seams can be measured before it is made (the fillet seam readout).
        return this.latest(async () => {
            const shape = this.blend(req);
            this.ghost = shape;
            (this.ghosts ??= new Map()).set(req.body, shape);
            return this.body(req.body, shape);
        });
    }

    /** Whether the last preview can be measured as body 'preview' (the fillet seam readout). */
    get previewSeams() { return true }

    blend(req, withHistory = false) {
        const { body, edges, kind, limits = [] } = req;
        if (kind === 'chamfer' || !limits.length) return this.blendWhole(req, withHistory);
        const shape = this.shapes.get(body);
        if (!shape) throw new Error('that body no longer exists');
        const rounded = this.blendWhole(req, false);
        const r = limitRound(shape, rounded, [...new Set(edges)], limits, booleanWithHistory);
        return withHistory ? r : r.shape;
    }

    blendWhole({ body, edges, size, kind, angle = Math.PI / 4, variable = [], shape: section = 'round', tension = 0.5, yblend = false }, withHistory = false) {
        const shape = this.shapes.get(body);
        if (!shape) throw new Error('that body no longer exists');
        if (!edges.length) throw new Error('select at least one edge');
        if (kind !== 'chamfer' && section === 'full') {
            const r = fullRound(shape, [...new Set(edges)], booleanWithHistory);
            return withHistory ? r : r.shape;
        }
        if (!(size > 0)) throw new Error(`the ${kind === 'chamfer' ? 'distance' : 'radius'} must be greater than zero`);
        if (kind === 'chamfer' && !(angle > 0 && angle < Math.PI / 2)) throw new Error('the chamfer angle must be between 0 and 90 degrees');
        const unique = [...new Set(edges)];
        if (kind !== 'chamfer' && (section === 'conic' || section === 'g2')) {
            if (variable.length) throw new Error('a conic or G2 round takes one radius; remove the variable points');
            const r = blendEdges(shape, unique, size, false, true, angle);
            const rounds = [...new Set(r.history.generatedFaces.map(([, f]) => f))];
            const out = reshapeRounds(r.shape, rounds, section, tension);
            return withHistory ? { shape: out, history: undefined } : out;
        }
        if (kind !== 'chamfer' && section === 'chordal') {
            if (variable.length) throw new Error('a chordal round takes one distance; remove the variable points');
            const c = chordal(shape, unique, size);
            return blendEdges(shape, unique, c.size, false, withHistory, angle, c.variable);
        }
        // Variable chamfer (equal ones only): the variable round whose spring lines sit at the
        // chamfer's setbacks (r·tan(t/2) between faces turning through t), made flat between them.
        if (kind === 'chamfer' && variable.length && section !== 'apex') {
            const turns = unique.map(e => edgeTurn(shape, e));
            if (turns.some(t => !(t > 1e-6 && t < Math.PI - 1e-6))) throw new Error('a variable chamfer needs faces that meet at an angle');
            if (turns.some(t => Math.abs(t - turns[0]) > 1e-6)) throw new Error("a variable chamfer's edges must all join their faces at the same angle");
            const r = blendEdges(shape, unique, size / Math.tan(turns[0] / 2), false, true, angle, variable);
            const rounds = [...new Set(r.history.generatedFaces.map(([, f]) => f))];
            const out = reshapeRounds(r.shape, rounds, 'chamfer', 0.5);
            return withHistory ? { shape: out, history: undefined } : out;
        }
        // Y-blend Attempt: corner patches where the kernel can't close a corner of three or more rounds.
        if (yblend && kind !== 'chamfer' && section === 'round') return blendEdgesWithYBlend(shape, unique, size, false, withHistory, angle, variable);
        // Apex chamfer: the distance is the throat (see Kernel.js blendEdges, THROAT).
        return blendEdges(shape, unique, size, kind === 'chamfer', withHistory, kind === 'chamfer' && section === 'apex' ? THROAT : angle, variable);
    }

    async commitBlend(req) {
        const { shape, history } = this.blend(req, true);
        this.checkpoint();
        this.put(req.body, shape, history);
        return { id: req.body, scene: this.bodies() };
    }

    /** Fillet Shell: hollow the body and fillet both outer and inner edges. */
    filletShell({ body, openFaces = [], outerEdges = [], innerEdges = [], thickness, radius, outerVariable = [], innerVariable = [], shape: shapeType = 'round' }) {
        const shape = this.shapes.get(body);
        if (!shape) throw new Error('that body no longer exists');
        if (!outerEdges.length && !innerEdges.length) throw new Error('select at least one edge to fillet');
        if (!(thickness > 0)) throw new Error('the thickness must be greater than zero');
        if (!(radius > 0)) throw new Error('the radius must be greater than zero');
        return filletShell(shape, openFaces, outerEdges, innerEdges, thickness, radius, outerVariable, innerVariable, shapeType);
    }

    /** Preview Fillet Shell. */
    previewFilletShell(req) {
        return this.latest(async () => {
            const { shape } = this.filletShell(req);
            return this.body(req.body, shape);
        });
    }

    /** Commit Fillet Shell. */
    async commitFilletShell(req) {
        const { shape, history } = this.filletShell(req);
        this.checkpoint();
        this.put(req.body, shape, history);
        return { id: req.body, scene: this.bodies() };
    }

    /** Move, turn or scale bodies about one pivot. Faces and edges keep their numbers and refs. */
    async commitMotion({ bodies, offset = [0, 0, 0], pivot = [0, 0, 0], axis = [0, 1, 0], angle = 0, scale = 1 }) {
        if (!bodies?.length) throw new Error('select something to transform');
        if (bodies.some(id => !this.shapes.has(id))) throw new Error('that body no longer exists');
        if ([...offset, ...pivot, ...axis, angle, scale].some(v => !Number.isFinite(v))) throw new Error('the move, turn or scale is not a valid number');
        if (!(scale > 0)) throw new Error('the scale must be greater than zero');
        if (Math.hypot(...offset) < 1e-12 && Math.abs(angle) < 1e-12 && Math.abs(scale - 1) < 1e-12) throw new Error('nothing to do');
        this.checkpoint();
        for (const id of bodies) this.shapes.set(id, transform(this.shapes.get(id), { offset, pivot, axis, angle, scale }));
        return { id: bodies[0], scene: this.bodies() };
    }

    /** Scale along X, Y or Z: bodies stretched about `pivot` by a 3 × 3 matrix (column by column), then moved. */
    async commitStretch({ bodies, pivot = [0, 0, 0], matrix, offset = [0, 0, 0] }) {
        if (!bodies?.length) throw new Error('select something to scale');
        if (bodies.some(id => !this.shapes.has(id))) throw new Error('that body no longer exists');
        if (matrix?.length !== 9 || [...pivot, ...matrix, ...offset].some(v => !Number.isFinite(v))) throw new Error('the scale is not a valid number');
        const [a, b, c, d, e, f, g, h, i] = matrix;
        if (!(Math.abs(a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e)) > 1e-9)) throw new Error('the scale must be greater than zero along every axis');
        // This OpenCascade build has no general (affine) transform, so each face is refitted
        // through the stretched points (Deform's warp), within 0.01 mm.
        const at = (r, col) => matrix[col * 3 + r];
        const warp = p => [0, 1, 2].map(r => pivot[r] + offset[r] + at(r, 0) * (p[0] - pivot[0]) + at(r, 1) * (p[1] - pivot[1]) + at(r, 2) * (p[2] - pivot[2]));
        const shapes = warpBodies(bodies.map(id => this.shapes.get(id)), warp, 0.01);
        const made = bodies.map((id, i) => [id, shapes[i]]);
        this.checkpoint();
        for (const [id, s] of made) this.shapes.set(id, s);
        return { id: bodies[0], scene: this.bodies() };
    }

    /** Delete bodies, as one undo step. */
    /** A live result made again: body `into` takes body `from`'s shape and `from` goes (one undo step). */
    async adoptBody({ into, from }) {
        if (into === from || !this.shapes.has(into) || !this.shapes.has(from)) throw new Error('that body no longer exists');
        this.checkpoint();
        this.put(into, this.shapes.get(from));
        this.shapes.delete(from); this.refs.delete(from);
        return this.bodies();
    }

    async deleteBodies(ids) {
        if (!ids.length) throw new Error('nothing to do');
        if (ids.some(id => !this.shapes.has(id))) throw new Error('that body no longer exists');
        this.checkpoint();
        for (const id of ids) { this.shapes.delete(id); this.refs.delete(id); }
        return this.bodies();
    }

    /** Copy bodies in place, as one undo step; the copies get new ids and refs. */
    async duplicateBodies(ids) {
        if (!ids.length) throw new Error('nothing to do');
        if (ids.some(id => !this.shapes.has(id))) throw new Error('that body no longer exists');
        this.checkpoint();
        const out = ids.map(id => { const n = this.nextId++; this.put(n, transform(this.shapes.get(id), {})); return n; });
        return { ids: out, scene: this.bodies() };
    }

    latest(job) {
        return new Promise((resolve, reject) => {
            this.pending?.resolve(null);
            this.pending = { job, resolve, reject };
            this.pump();
        });
    }

    async pump() {
        if (this.running) return;
        this.running = true;
        // Let pointer events that queued up during the last computation arrive first.
        while (await new Promise(r => setTimeout(r)), this.pending) {
            const { job, resolve, reject } = this.pending;
            this.pending = null;
            try { resolve(await job()); } catch (e) { reject(e); }
        }
        this.running = false;
    }

    snapshot() { return { shapes: new Map(this.shapes), refs: new Map(this.refs), curves: new Map(this.curveMap) } }
    restore(s) { this.shapes = s.shapes; this.refs = s.refs; this.curveMap = s.curves; this.revision++ }

    checkpoint() {
        this.undoStack.push(this.snapshot());
        this.redoStack = [];
        this.revision++;
    }

    /**
     * Plasticity's Extrude of curves: each curve drawn out `distance` along `direction` (and `back`
     * the other way) into a sheet of its own (as Document::preview_extrude_curves).
     */
    extrudeCurves({ curves, direction, distance = 0, back = 0, op = 'auto', angle = 0, thickness = 0 }) {
        if (!['auto', 'new', undefined].includes(op)) throw new Error('a curve makes a sheet, a new body; pick a region or face to join, cut or intersect');
        if (Math.abs(angle) > 1e-12 || Math.abs(thickness) > 1e-12) throw new Error('angle and thickness take a region or face; set them back to 0');
        const d = new THREE.Vector3(...(direction ?? []));
        if (!direction || !(d.length() > 1e-9)) throw new Error('say which way to extrude the curves');
        if (![distance, back].every(Number.isFinite)) throw new Error('the distance is not a valid number');
        d.normalize();
        const [from, to] = distance >= 0 ? [-Math.abs(back), distance] : [distance, Math.abs(back)];
        if (to - from < 1e-9) throw new NoOpError();
        return curves.map(id => {
            const c = this.curveMap.get(id);
            if (!c) throw new Error('that curve no longer exists');
            return extrudeCurve(c, d.clone().multiplyScalar(from).toArray(), d.clone().multiplyScalar(to - from).toArray());
        });
    }

    /** A mixed selection's curves (`req.sheets`), drawn out into sheets along `req.sheetDirection`. */
    sheetsOf(req) {
        return this.extrudeCurves({ curves: req.sheets, direction: req.sheetDirection, distance: req.distance, back: req.back });
    }

    /** A preview with the mixed selection's sheets added to `more`. */
    withSheets(req, p) {
        if (!req.sheets?.length) return p;
        return { ...p, more: [...(p.more ?? []), ...this.sheetsOf(req).map(s => this.body(0, s))] };
    }

    async commit(req) {
        // A mixed selection (Plasticity's Extrude of regions or faces with curves): the curves become
        // sheets in the same undo step.
        if (req.sheets?.length && !req.curves?.length) {
            const sheets = this.sheetsOf(req);
            const { id } = await this.commit({ ...req, sheets: [] });
            for (const s of sheets) this.put(this.nextId++, s);
            return { id, scene: this.bodies() };
        }
        if (req.curves?.length) {
            const sheets = this.extrudeCurves(req);
            this.checkpoint();
            let id;
            for (const s of sheets) { id = this.nextId++; this.put(id, s); }
            return { id, scene: this.bodies() };
        }
        // T keep tools: the extruded shape on its own, read before the boolean changes the target.
        const tool = req.keep && req.target != null && req.op !== 'new' ? (await this.run({ ...req, op: 'new', targets: [] }).catch(() => null))?.r.shape : null;
        const { f, r, piece, outcome } = await this.run(req);
        const many = this.manyTargets(req, f, r, outcome);
        if (many) {
            this.checkpoint();
            for (const c of many.changed) { this.put(c.id, c.shape, c.history); if (c.piece) this.put(this.nextId++, c.piece); }
            let id = many.changed[0]?.id;
            if (many.shape) { id = this.nextId++; this.put(id, many.shape); }
            else if (tool) this.put(this.nextId++, tool);
            for (const b of many.folded) { this.shapes.delete(b); this.refs.delete(b); }
            return { id, scene: this.bodies() };
        }
        this.checkpoint();
        const id = r.replaces ?? this.nextId++;
        this.put(id, r.shape, r.history);
        if (piece) this.put(this.nextId++, piece.shape);
        if (tool && r.replaces !== undefined) this.put(this.nextId++, tool);
        return { id, scene: this.bodies() };
    }

    undo() {
        if (this.undoStack.length) { this.redoStack.push(this.snapshot()); this.restore(this.undoStack.pop()); }
        return this.bodies();
    }

    redo() {
        if (this.redoStack.length) { this.undoStack.push(this.snapshot()); this.restore(this.redoStack.pop()); }
        return this.bodies();
    }

    /**
     * Triangle meshes of bodies for export, at `tolerance` mm from the true surface and `angle` radians
     * between neighbouring normals (Plasticity's export-mesh angle tolerance). Any finer display mesh is
     * cleared first, so a coarser export really is coarser.
     */
    supportsInflectionRefinement = true;

    async meshBodies(ids, { tolerance = 0.05, angle = 0.25, edgeTolerance = tolerance, edgeAngle = angle, inflect = false, radial = false } = {}) {
        if (!(tolerance > 0) || !(angle > 0) || !(edgeTolerance > 0) || !(edgeAngle > 0)) throw new Error('the tolerances and angles must be greater than zero');
        // opencascade.js has no binding for separate edge and face settings, so the browser meshes
        // both at the finer of the two (the desktop keeps them apart).
        const deflection = Math.min(tolerance, edgeTolerance), turn = Math.min(angle, edgeAngle);
        return ids.map(id => {
            const s = this.shapes.get(id);
            if (!s) throw new Error('that body no longer exists');
            oc().BRepTools.Clean(s, true);
            const factor = inflect && hasSurfaceInflection(s) ? 0.5 : 1;
            const { mesh } = tessellate(s, { deflection: deflection * factor, angle: turn * factor, radial });
            return { id, ...dropUnused(Array.from(mesh.getAttribute('position').array), Array.from(mesh.index.array)) };
        });
    }

    /** The hidden-line drawing of bodies seen from the camera (see Drawing.js). */
    async hiddenLines({ bodies, placed = [], origin, toward, x, deflection = 0.01 }) {
        const shapes = [...bodies.map(id => this.placedShape(id)), ...placed.map(p => this.placedShape(p.body, p.motion, p.mirror))];
        return hiddenLines(shapes, origin, toward, x, deflection);
    }

    /** Hand the user a file: the browser downloads it. */
    saveExport(name, data) {
        const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
        Object.assign(document.createElement('a'), { href: url, download: name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return `SAVED ${name.toUpperCase()}`;
    }

    /** Body `id`'s shape, or with `motion` (an instance's motionOf) where an instance of it stands,
     * reflected in `mirror` ({ origin, normal }) first for a mirrored instance. */
    placedShape(id, motion = null, mirror = null) {
        let shape = this.shapes.get(id);
        if (!shape) throw new Error('that body no longer exists');
        if (mirror) shape = mirrorShape(shape, mirror.origin, mirror.normal);
        return motion ? transform(shape, { ...motion, axis: Math.hypot(...motion.axis) < 1e-9 ? [0, 1, 0] : motion.axis }) : shape;
    }

    /**
     * Bodies `ids` as one CAD file's bytes, for the MCP export tool (the server writes the file):
     * `format` is 'step' or 'iges'. Several bodies go in as one compound.
     */
    exportData(ids, format) {
        const shapes = ids.map(id => this.placedShape(id));
        if (!shapes.length) throw new Error('there is nothing to export');
        const write = { step: exportSTEP, iges: exportIGES }[format];
        if (!write) throw new Error(`${format} is not a CAD format here; use step or iges`);
        if (format === 'iges' && this.igesSupported === false) throw new Error('IGES is not in this build; use step');
        return write(shapes.length === 1 ? shapes[0] : compound(shapes));
    }

    /** Body `id` as a STEP download; with `motion`, where an instance of it stands. */
    exportStep(id, { motion = null, mirror = null, name: what = `body-${id}` } = {}) {
        const name = `witness3d-${what}.step`;
        const url = URL.createObjectURL(new Blob([exportSTEP(this.placedShape(id, motion, mirror))], { type: 'application/step' }));
        Object.assign(document.createElement('a'), { href: url, download: name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return `SAVED ${name.toUpperCase()}`;
    }

    /** Body `id` as a Rhino .3dm download; with `motion`, where an instance of it stands. */
    export3dm(id, { motion = null, mirror = null, name: what = `body-${id}` } = {}) {
        const name = `witness3d-${what}.3dm`;
        const url = URL.createObjectURL(new Blob([export3DM(this.placedShape(id, motion, mirror))], { type: 'application/x-rhino3dm' }));
        Object.assign(document.createElement('a'), { href: url, download: name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return `SAVED ${name.toUpperCase()}`;
    }

    /** Body `id` as an IGES download; with `motion`, where an instance of it stands. */
    exportIGES(id, { motion = null, mirror = null, name: what = `body-${id}` } = {}) {
        const name = `witness3d-${what}.igs`;
        const url = URL.createObjectURL(new Blob([exportIGES(this.placedShape(id, motion, mirror))], { type: 'application/iges' }));
        Object.assign(document.createElement('a'), { href: url, download: name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return `SAVED ${name.toUpperCase()}`;
    }
}

/** Whether the curve encloses a region. */
const isClosed = c => c.kind === 'circle' || c.kind === 'ellipse' || (c.kind === 'nurbs' && nurbsLoop(c)) || (['polyline', 'spline', 'cv'].includes(c.kind) && c.closed && c.points.length >= 3) || (c.kind === 'contour' && loops(c.pieces));

function checkCurve(c) {
    const finite = a => Array.isArray(a) && a.every(Number.isFinite);
    const x = v3(c.x ?? []), n = v3(c.normal ?? []);
    if (!finite(c.origin) || !finite(c.x) || !finite(c.normal) || n.length() < 1e-9 || x.clone().cross(n).length() < 1e-9) throw new Error("the curve's plane is not valid");
    checkShape(c);
}

function checkShape(c) {
    const finite = a => Array.isArray(a) && a.every(Number.isFinite);
    if (c.kind === 'ellipse') {
        if (!finite(c.center) || !finite(c.major)) throw new Error('a point is not a number');
        if (!(Math.hypot(...c.major) > 1e-9) || !(c.minor > 1e-9) || !Number.isFinite(c.minor)) throw new Error('an ellipse needs two radii greater than zero');
    } else if (c.kind === 'contour') {
        if (!c.pieces?.length) throw new Error('a contour needs a piece');
        for (const p of c.pieces) {
            if (!ends(p)) throw new Error('a contour is made of lines, arcs and splines with two ends');
            checkShape(p);
        }
        for (let i = 1; i < c.pieces.length; i++) {
            const a = ends(c.pieces[i - 1])[1], b = ends(c.pieces[i])[0];
            if (Math.hypot(a[0] - b[0], a[1] - b[1]) > MEET) throw new Error('the pieces of a contour must meet end to end');
        }
    } else if (c.kind === 'circle') { if (!finite(c.center) || !(c.radius > 0)) throw new Error("the circle's radius must be greater than zero"); }
    else if (c.kind === 'polyline') {
        if (!Array.isArray(c.points) || c.points.length < 2 || (c.closed && c.points.length < 3)) throw new Error('a line needs two points, a closed one three');
        if (!c.points.every(finite)) throw new Error('a point is not a number');
    } else if (c.kind === 'spline') {
        if (!Array.isArray(c.points) || c.points.length < 2 || (c.closed && c.points.length < 3)) throw new Error('a curve needs two points, a closed one three');
        if (!c.points.every(finite)) throw new Error('a point is not a number');
        if (c.points.some((p, i) => i > 0 && Math.hypot(p[0] - c.points[i - 1][0], p[1] - c.points[i - 1][1]) < 1e-6)) throw new Error('two points of the curve are in the same place');
    } else if (c.kind === 'cv') {
        if (!Array.isArray(c.points) || c.points.length < 2 || (c.closed && c.points.length < 3)) throw new Error('a curve needs two control points, a closed one three');
        if (!c.points.every(finite)) throw new Error('a point is not a number');
    } else if (c.kind === 'arc') {
        if (![c.start, c.mid, c.end].every(finite)) throw new Error('a point is not a number');
        const cross = (c.mid[0] - c.start[0]) * (c.end[1] - c.start[1]) - (c.mid[1] - c.start[1]) * (c.end[0] - c.start[0]);
        if (Math.abs(cross) < 1e-9) throw new Error('the three points of an arc must not lie on a line');
    } else if (c.kind === 'spiral') {
        const ok = v => Number.isFinite(v) && v > 1e-9;
        if (!ok(c.radius) || !ok(c.length) || !ok(c.turns)) throw new Error('a spiral needs a radius, a length and turns greater than zero');
    } else if (c.kind === 'nurbs') {
        const n = c.poles?.length ?? 0, d = c.degree;
        if (!(Number.isInteger(d) && d >= 1) || n < d + 1 || c.weights?.length !== n || c.knots?.length !== n + d + 1) throw new Error("a NURBS curve's knots and weights do not match its poles");
        if (!c.poles.every(p => finite(p) && p.length === 3) || !finite(c.knots)) throw new Error('a point is not a number');
        if (!c.weights.every(w => Number.isFinite(w) && w > 0)) throw new Error("a NURBS curve's weights must be positive");
        if (c.knots.some((k, i) => i > 0 && k < c.knots[i - 1]) || !(c.knots[n] - c.knots[d] > 1e-12)) throw new Error("a NURBS curve's knots must increase");
    } else throw new Error('a curve is a line, circle, spline, control-point curve, arc, ellipse, contour, spiral or projected curve');
}

/** The history of doing `a` then `b`, for the body being changed (input 0). */
function chain(a, b) {
    const compose = (x, y) => {
        const out = [];
        for (const [f, m] of x) for (const [m2, t] of y) if (m === m2 && !out.some(([p, q]) => p === f && q === t)) out.push([f, t]);
        return out;
    };
    return { faces: [compose(a.faces[0], b.faces[0]), []], edges: [compose(a.edges[0], b.edges[0]), []], generatedFaces: [] };
}

/** A B-spline sheet, or several (an N-sided fill's patches) sewn into one. */
function splineSheets(data, more) {
    return more.length ? joinSheets([splineSheet(data), ...more.map(d => splineSheet(d))]) : splineSheet(data);
}
