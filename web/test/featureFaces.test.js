// Move Face and Offset Face on a ball's or a through hole's faces in the browser build (src/featureFaces.js).
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { blendEdges, boolean, box, bounds, loadKernel, numbered, numberedEdges, oc, volume } from '../src/Kernel.js';
import { featureOf, moveFeatureFaces, offsetFeatureFaces, turnRoundWall, withCutsFilled } from '../src/featureFaces.js';
import { filletFaces, turnFilletedFace, turnFlatFace } from '../src/removeFace.js';

before(async () => { await loadKernel() });

const close = (a, b, eps = 0.05) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const faces = s => numbered(s, 'TopAbs_FACE').map(f => oc().TopoDS.Face(f));
const ofType = (s, t) => faces(s).map((f, n) => [f, n]).filter(([f]) => new (oc().BRepAdaptor_Surface)(f, true).GetType() === oc().GeomAbs_SurfaceType[t]).map(([, n]) => n);
const ball = (c, r) => new (oc().BRepPrimAPI_MakeSphere)(new (oc().gp_Pnt)(...c), r).Shape();
const cap = (r, h) => Math.PI * h * h * (3 * r - h) / 3;
/** The centre of the sphere the dimple lies on. */
const centreOf = s => { const f = faces(s)[ofType(s, 'GeomAbs_Sphere')[0]]; const p = new (oc().BRepAdaptor_Surface)(f, true).Sphere().Location(); return [p.X(), p.Y(), p.Z()]; };

// A 50 mm block with a ball of radius 10 centred 4 mm below its top cut into it: a dimple 6 deep.
const block = () => box({ x: 0, y: 0, z: 0 }, { x: 50, y: 50, z: 50 });
const dimpled = () => boolean(block(), ball([25, 25, 54], 10), 'difference');

test('a dimple is read as a ball cut out of the body', () => {
    const s = dimpled(), f = featureOf(s, ofType(s, 'GeomAbs_Sphere'));
    assert.equal(f.kind, 'sphere');
    assert.equal(f.dent, true);
    close(f.radius, 10, 1e-6);
});

test('Move Face slides the dimple across the top, the top re-trimmed round it', () => {
    const s = dimpled(), before = volume(s);
    close(before, 125000 - cap(10, 6));
    const moved = moveFeatureFaces(s, ofType(s, 'GeomAbs_Sphere'), [10, -5, 0]).shape;
    close(volume(moved), before);
    const c = centreOf(moved);
    close(c[0], 35, 1e-6); close(c[1], 20, 1e-6); close(c[2], 54, 1e-6);
    assert.equal(numbered(moved, 'TopAbs_SOLID').length, 1);
});

test('Move Face down deepens the dimple, the ball whole as Plasticity moves it', () => {
    const s = dimpled();
    const moved = moveFeatureFaces(s, ofType(s, 'GeomAbs_Sphere'), [0, 0, -2]).shape;
    close(volume(moved), 125000 - cap(10, 8));
});

test('Offset Face out of the body makes the dimple smaller, into it larger', () => {
    const s = dimpled(), n = ofType(s, 'GeomAbs_Sphere');
    close(volume(offsetFeatureFaces(s, n, 2).shape), 125000 - cap(8, 4));
    close(volume(offsetFeatureFaces(s, n, -2).shape), 125000 - cap(12, 8));
});

test('a dome joined on moves and grows the other way', () => {
    const s = boolean(block(), ball([25, 25, 46], 10), 'union'), n = ofType(s, 'GeomAbs_Sphere');
    const f = featureOf(s, n);
    assert.equal(f.dent, false);
    close(volume(s), 125000 + cap(10, 6));
    close(volume(moveFeatureFaces(s, n, [5, 0, 0]).shape), 125000 + cap(10, 6));
    close(volume(offsetFeatureFaces(s, n, 1).shape), 125000 + cap(11, 7));
});

test('a hole bored through moves across its axis; along it nothing changes', () => {
    const o = oc();
    const rod = new o.BRepPrimAPI_MakeCylinder(new o.gp_Ax2(new o.gp_Pnt(25, 25, -1), new o.gp_Dir(0, 0, 1)), 5, 52).Shape();
    const s = boolean(block(), rod, 'difference'), n = ofType(s, 'GeomAbs_Cylinder');
    const moved = moveFeatureFaces(s, n, [10, 0, 7]).shape;
    close(volume(moved), 125000 - 25 * Math.PI * 50, 0.5);
    const b = bounds(moved);
    close(b.max.z, 50, 1e-6);
    const wall = new o.BRepAdaptor_Surface(faces(moved)[ofType(moved, 'GeomAbs_Cylinder')[0]], true).Cylinder().Location();
    close(wall.X(), 35, 1e-6);
});

test('a blind hole is left to the desktop (its floor would stay behind)', () => {
    const o = oc();
    const rod = new o.BRepPrimAPI_MakeCylinder(new o.gp_Ax2(new o.gp_Pnt(25, 25, 30), new o.gp_Dir(0, 0, 1)), 5, 30).Shape();
    const s = boolean(block(), rod, 'difference');
    assert.equal(featureOf(s, ofType(s, 'GeomAbs_Cylinder')), null);
});

test('moving the dimple off the block is refused with the reason', () => {
    const s = dimpled();
    assert.throws(() => moveFeatureFaces(s, ofType(s, 'GeomAbs_Sphere'), [0, 0, 20]), /move it less/);
});

test('Rotate turns the dimple about the pivot, as the whole ball', () => {
    const s = dimpled();
    // A quarter turn about the vertical through x = 25, y = 20: the ball's centre (25, 25) goes to (20, 20).
    const turned = moveFeatureFaces(s, ofType(s, 'GeomAbs_Sphere'), [0, 0, 0], { pivot: [25, 20, 0], axis: [0, 0, 1], angle: Math.PI / 2 }).shape;
    const c = centreOf(turned);
    close(c[0], 20, 1e-6); close(c[1], 20, 1e-6); close(c[2], 54, 1e-6);
    close(volume(turned), volume(s));
});

test('a dimple overlapping another moves too (filled from its own ball)', () => {
    const two = boolean(dimpled(), ball([35, 25, 54], 10), 'difference');
    const n = ofType(two, 'GeomAbs_Sphere');
    assert.equal(n.length, 2);
    // the right-hand dimple: its ball centre at x 35
    const right = n.find(k => new (oc().BRepAdaptor_Surface)(faces(two)[k], true).Sphere().Location().X() > 30);
    const moved = moveFeatureFaces(two, [right], [0, -15, 0]).shape;
    assert.equal(numbered(moved, 'TopAbs_SOLID').length, 1);
    // now two separate whole dimples (rims 8 mm round, centres 18 mm apart, both inside the top)
    close(volume(moved), 125000 - 2 * cap(10, 6), 0.1);
});

test('one piece of a dimple split by another cut turns the whole ball, the other cut kept', () => {
    // Two balls centred on the top, 18 mm apart: the dimples run into each other.
    let s = boolean(block(), ball([16, 25, 50], 10), 'difference');
    s = boolean(s, ball([34, 25, 50], 10), 'difference');
    const before = volume(s);
    const left = ofType(s, 'GeomAbs_Sphere').find(k => new (oc().BRepAdaptor_Surface)(faces(s)[k], true).Sphere().Location().X() < 25);
    // Turned about an axis through its own centre: nothing changes, the right-hand dimple stays.
    const same = moveFeatureFaces(s, [left], [0, 0, 0], { pivot: [16, 25, 40], axis: [0, 0, 1], angle: Math.PI / 6 }).shape;
    close(volume(same), before, 0.1);
    assert.equal(ofType(same, 'GeomAbs_Sphere').length, 2);
    // Turned about a far pivot: the ball goes deeper and the right-hand one is untouched.
    const turned = moveFeatureFaces(s, [left], [0, 0, 0], { pivot: [16, 25, 40], axis: [0, 1, 0], angle: Math.PI / 6 }).shape;
    assert.equal(numbered(turned, 'TopAbs_SOLID').length, 1);
    const centres = ofType(turned, 'GeomAbs_Sphere').map(k => new (oc().BRepAdaptor_Surface)(faces(turned)[k], true).Sphere().Location()).map(p => [p.X(), p.Y(), p.Z()]);
    assert.ok(centres.some(c => Math.abs(c[0] - 34) < 1e-6 && Math.abs(c[2] - 50) < 1e-6), JSON.stringify(centres));
    assert.ok(centres.some(c => Math.abs(c[0] - 21) < 1e-6 && Math.abs(c[2] - 48.66) < 0.01), JSON.stringify(centres));
});

test('the top face with dimples in it turns whole, the dimples cut again where they were', () => {
    let s = boolean(block(), ball([16, 25, 50], 10), 'difference');
    s = boolean(s, ball([34, 25, 50], 10), 'difference');
    const top = faces(s).findIndex(f => { const a = new (oc().BRepAdaptor_Surface)(f, true); return a.GetType() === oc().GeomAbs_SurfaceType.GeomAbs_Plane && Math.abs(a.Plane().Location().Z() - 50) < 1e-9 });
    const turn = { pivot: [50, 25, 50], axis: [0, 1, 0], angle: Math.PI / 18 };
    const made = withCutsFilled(s, top, (b, f) => turnFlatFace(b, f, turn));
    // The same as the plain block's top turned, then the two balls cut.
    let want = turnFlatFace(block(), 5, turn);
    for (const c of [[16, 25, 50], [34, 25, 50]]) want = boolean(want, new (oc().BRepPrimAPI_MakeSphere)(new (oc().gp_Ax2)(new (oc().gp_Pnt)(...c), new (oc().gp_Dir)(0.31, 0.83, 0.46)), 10).Shape(), 'difference');
    assert.ok(volume(want) > volume(s) + 5000); // the top tilts up away from the pivot
    close(volume(made), volume(want), 0.1);
    assert.equal(numbered(made, 'TopAbs_SOLID').length, 1);
    assert.equal(ofType(made, 'GeomAbs_Sphere').length, 2);
});

test('a face without cuts in it is left to the plain turn', () => {
    assert.equal(withCutsFilled(block(), 5, () => { throw new Error('not called') }), null);
});

// The top of a block whose walls stand square to it turns as its own outline carried on: a rounded
// corner, an inside corner and a bored hole all follow, each wall keeping its surface.
for (const [name, tool, kinds] of [
    ['a fillet between two walls', () => boolean(box({ x: -1, y: -1, z: -10 }, { x: 8, y: 8, z: 100 }), new (oc().BRepPrimAPI_MakeCylinder)(new (oc().gp_Ax2)(new (oc().gp_Pnt)(8, 8, -20), new (oc().gp_Dir)(0, 0, 1)), 8, 140).Shape(), 'difference'), { GeomAbs_Cylinder: 1 }],
    ['an inside corner', () => box({ x: -1, y: -1, z: -10 }, { x: 20, y: 20, z: 100 }), { GeomAbs_Cylinder: 0 }],
    ['a hole bored through', () => new (oc().BRepPrimAPI_MakeCylinder)(new (oc().gp_Ax2)(new (oc().gp_Pnt)(25, 25, -20), new (oc().gp_Dir)(0, 0, 1)), 6, 140).Shape(), { GeomAbs_Cylinder: 1 }],
]) {
    test(`the top turns with ${name} beside it`, () => {
        const s = boolean(block(), tool(), 'difference');
        const top = faces(s).findIndex(f => { const a = new (oc().BRepAdaptor_Surface)(f, true); return a.GetType() === oc().GeomAbs_SurfaceType.GeomAbs_Plane && Math.abs(a.Plane().Location().Z() - 50) < 1e-9 && Math.abs(a.Plane().Axis().Direction().Z()) > 0.99 });
        for (const angle of [Math.PI / 12, -Math.PI / 12]) {
            const turn = { pivot: [25, 25, 50], axis: [0, 1, 0], angle };
            const made = turnFlatFace(s, top, turn);
            const want = boolean(turnFlatFace(block(), 5, turn), tool(), 'difference');
            close(volume(made), volume(want), 0.01);
            assert.equal(numbered(made, 'TopAbs_SOLID').length, 1);
            assert.equal(faces(made).length, faces(s).length);
            assert.equal(ofType(made, 'GeomAbs_Cylinder').length, kinds.GeomAbs_Cylinder);
        }
    });
}

// A fillet running smoothly into the turned face comes off, the face turns, and the edge is rounded again.
test('the top turns with a fillet along one of its own edges, rounded again at its radius', () => {
    const topEdges = s => numberedEdges(s).map((e, n) => [e, n]).filter(([e]) => { const c = new (oc().BRepAdaptor_Curve)(e), a = c.Value(c.FirstParameter()), b = c.Value(c.LastParameter()); return Math.abs(a.Z() - 50) < 1e-9 && Math.abs(b.Z() - 50) < 1e-9 }).map(([, n]) => n);
    const topOf = s => faces(s).findIndex(f => { const a = new (oc().BRepAdaptor_Surface)(f, true); return a.GetType() === oc().GeomAbs_SurfaceType.GeomAbs_Plane && Math.abs(a.Plane().Location().Z() - 50) < 1e-9 && Math.abs(a.Plane().Axis().Direction().Z()) > 0.99 });
    for (const which of [[0], [0, 1, 2, 3]]) {
        const s = blendEdges(block(), which.map(k => topEdges(block())[k]), 5);
        assert.equal(filletFaces(s).length >= which.length, true);
        for (const axis of [[1, 0, 0], [0, 1, 0]]) for (const angle of [Math.PI / 18, -Math.PI / 18]) {
            const made = turnFilletedFace(s, topOf(s), { pivot: [25, 25, 50], axis, angle });
            assert.ok(made, 'the fillet was seen');
            assert.equal(numbered(made, 'TopAbs_SOLID').length, 1);
            assert.equal(filletFaces(made).length, filletFaces(s).length);
            // No face is left on the old top plane, and the body's size has changed little (the turn is about the middle).
            assert.equal(topOf(made), -1);
            close(volume(made), volume(s), 0.03 * volume(s));
        }
    }
    assert.equal(turnFilletedFace(block(), 5, { pivot: [25, 25, 50], axis: [1, 0, 0], angle: 0.1 }), null);
});

test('rounded corners at every wall stay one face each when the top turns either way', () => {
    const upright = s => numberedEdges(s).map((e, n) => [e, n]).filter(([e]) => { const c = new (oc().BRepAdaptor_Curve)(e); return Math.abs(c.Value(c.FirstParameter()).Z() - c.Value(c.LastParameter()).Z()) > 1 }).map(([, n]) => n);
    const s = blendEdges(block(), upright(block()), 8);
    const top = faces(s).findIndex(f => { const a = new (oc().BRepAdaptor_Surface)(f, true); return a.GetType() === oc().GeomAbs_SurfaceType.GeomAbs_Plane && Math.abs(a.Plane().Location().Z() - 50) < 1e-9 && Math.abs(a.Plane().Axis().Direction().Z()) > 0.99 });
    for (const axis of [[1, 0, 0], [0, 1, 0]]) for (const angle of [0.26, -0.26]) {
        const made = turnFlatFace(s, top, { pivot: [25, 25, 50], axis, angle });
        assert.equal(faces(made).length, faces(s).length);
        assert.equal(ofType(made, 'GeomAbs_Cylinder').length, 4);
        close(volume(made), volume(s), 1e-3);
    }
});

// Whole round walls between flat ends (turnRoundWall).
const rod = (c, r, h, dir = [0, 0, 1]) => new (oc().BRepPrimAPI_MakeCylinder)(new (oc().gp_Ax2)(new (oc().gp_Pnt)(...c), new (oc().gp_Dir)(...dir)), r, h).Shape();
const lean = { pivot: [25, 25, 50], axis: [1, 0, 0], angle: 0.17 };
// bounds() is loose on round faces; the corners say where the flat ends are.
const heights = s => numbered(s, 'TopAbs_VERTEX').map(x => oc().BRep_Tool.Pnt(oc().TopoDS.Vertex(x)).Z());
const roundWall = s => ofType(s, 'GeomAbs_Cylinder');

test('a lone cylinder\'s wall turns between its caps, the caps kept flat where they were', () => {
    const s = rod([25, 25, 0], 10, 50), out = turnRoundWall(s, roundWall(s), [0, 0, 0], lean).shape;
    assert.equal(faces(out).length, 3);
    assert.equal(numbered(out, 'TopAbs_SOLID').length, 1);
    const z = heights(out);
    close(Math.min(...z), 0, 1e-6); close(Math.max(...z), 50, 1e-6);
    assert.ok(Math.abs(volume(out) - volume(s)) > 1);
});

test('a boss on a block turns and slides, its top and the block\'s top still flat', () => {
    const s = boolean(block(), rod([25, 25, 50], 8, 20), 'union'), n = faces(s).length;
    const turned = turnRoundWall(s, roundWall(s), [0, 0, 0], lean).shape;
    assert.equal(faces(turned).length, n);
    assert.equal(numbered(turned, 'TopAbs_SOLID').length, 1);
    close(Math.max(...heights(turned)), 70, 1e-6);
    const slid = turnRoundWall(s, roundWall(s), [5, 0, 0]).shape;
    assert.equal(faces(slid).length, n);
    close(volume(slid), volume(s));
    assert.equal(turnRoundWall(s, roundWall(s), [0, 0, 3]).shape, s);
});

test('a blind hole\'s wall turns and slides, its floor kept at its depth', () => {
    const s = boolean(block(), rod([25, 25, 30], 8, 30), 'difference'), n = faces(s).length;
    const turned = turnRoundWall(s, roundWall(s), [0, 0, 0], lean).shape;
    assert.equal(faces(turned).length, n);
    assert.equal(numbered(turned, 'TopAbs_SOLID').length, 1);
    const slid = turnRoundWall(s, roundWall(s), [5, 0, 0]).shape;
    assert.equal(faces(slid).length, n);
    close(volume(slid), volume(s));
});

test('a half-round end moves along the walls beside it and turns about a line square to them', () => {
    const s = boolean(box({ x: 0, y: 0, z: 0 }, { x: 50, y: 20, z: 20 }), rod([50, 10, 0], 10, 20), 'union'), n = faces(s).length;
    for (const d of [5, -5]) {
        const out = turnRoundWall(s, roundWall(s), [d, 0, 0]).shape;
        assert.equal(faces(out).length, n);
        close(volume(out) - volume(s), d * 400, 1e-3);
    }
    assert.equal(turnRoundWall(s, roundWall(s), [0, 0, 3]).shape, s);
    const turned = turnRoundWall(s, roundWall(s), [0, 0, 0], { pivot: [50, 10, 10], axis: [0, 1, 0], angle: 0.2 }).shape;
    assert.equal(faces(turned).length, n);
    assert.equal(numbered(turned, 'TopAbs_SOLID').length, 1);
    // Off the walls beside it a step would appear: refused with the reason.
    assert.throws(() => turnRoundWall(s, roundWall(s), [0, 3, 0]), /do not meet it there/);
    assert.throws(() => turnRoundWall(s, roundWall(s), [0, 0, 0], { pivot: [50, 10, 10], axis: [1, 0, 0], angle: 0.2 }), /do not meet it there/);
});

test('a slot\'s round end moves the same way, the slot longer or shorter', () => {
    const cutter = boolean(box({ x: -1, y: 10, z: -1 }, { x: 50, y: 30, z: 21 }), rod([50, 20, -1], 10, 22), 'union');
    const s = boolean(box({ x: 0, y: 0, z: 0 }, { x: 80, y: 40, z: 20 }), cutter, 'difference'), n = faces(s).length;
    for (const d of [5, -5]) {
        const out = turnRoundWall(s, roundWall(s), [d, 0, 0]).shape;
        assert.equal(faces(out).length, n);
        close(volume(out) - volume(s), -d * 400, 1e-3);
    }
    assert.throws(() => turnRoundWall(s, roundWall(s), [0, 3, 0]), /do not meet it there/);
});
