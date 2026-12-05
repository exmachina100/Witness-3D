// Move Face and Offset Face on a ball's or a through hole's faces in the browser build (src/featureFaces.js).
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { boolean, box, bounds, loadKernel, numbered, oc, volume } from '../src/Kernel.js';
import { featureOf, moveFeatureFaces, offsetFeatureFaces } from '../src/featureFaces.js';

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
