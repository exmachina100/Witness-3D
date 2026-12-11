import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { readThreeDm, writeThreeDm, refitRational, surfacePoint, unitScale } from '../src/threeDm.js';

const require = createRequire(import.meta.url);
const dir = require.resolve('rhino3dm/package.json').replace(/package\.json$/, '');
const rhino = await (await import('rhino3dm')).default({ wasmBinary: readFileSync(`${dir}rhino3dm.wasm`) });
const P = (X, Y, Z) => ({ X, Y, Z });

test('units to millimetres', () => {
  assert.equal(unitScale(rhino.UnitSystem.Millimeters), 1);
  assert.equal(unitScale(rhino.UnitSystem.Inches), 25.4);
  assert.equal(unitScale(rhino.UnitSystem.Meters), 1000);
});

test('rational refit stays on a sphere', () => {
  const ns = rhino.NurbsSurface.createFromSphere(new rhino.Sphere(P(0, 0, 0), 10));
  const doc = new rhino.File3dm();
  doc.objects.add(rhino.Brep.createFromSurface(ns), null);
  const out = readThreeDm(rhino, doc.toByteArray());
  assert.equal(out.bodies.length, 1);
  assert.match(out.notes.join(' '), /refitted/);
  const d = out.bodies[0].sheets[0];
  assert.equal(d[0], 3);
  // Poles of a bicubic interpolant sit near the sphere; check fit directly too.
  const S = { du: 2, dv: 2, uKnots: [0, 0, 0, 1, 1, 1], vKnots: [0, 0, 0, 1, 1, 1], poles: [[[1, 0, 0], [1, 1, 0], [0, 1, 0]], [[1, 0, 1], [1, 1, 1], [0, 1, 1]], [[1, 0, 2], [1, 1, 2], [0, 1, 2]]], weights: [[1, Math.SQRT1_2, 1], [1, Math.SQRT1_2, 1], [1, Math.SQRT1_2, 1]] };
  const { fit, deviation } = refitRational(S);
  assert.ok(deviation < 1e-4, `deviation ${deviation}`);
  const p = surfacePoint(fit, 0.5, 0.3);
  assert.ok(Math.abs(Math.hypot(p[0], p[1]) - 1) < 1e-4);
});

test('box brep, curve, mesh, cloud and units come in; y-up model', () => {
  const doc = new rhino.File3dm();
  doc.settings.modelUnitSystem = rhino.UnitSystem.Centimeters;
  const a = new rhino.ObjectAttributes();
  a.name = 'Block';
  doc.objects.add(rhino.Brep.createFromBox(rhino.BoundingBox.create(0, 0, 0, 5, 4, 3)), a);
  doc.objects.add(rhino.Curve.createControlPointCurve([P(0, 0, 0), P(10, 5, 0), P(20, 0, 0)], 2), null);
  const m = new rhino.Mesh(); m.vertices.add(0, 0, 0); m.vertices.add(1, 0, 0); m.vertices.add(0, 1, 0); m.faces.addFace(0, 1, 2);
  doc.objects.add(m, null);
  const pc = new rhino.PointCloud(); pc.add(P(1, 2, 3)); doc.objects.add(pc, null);
  const out = readThreeDm(rhino, doc.toByteArray());
  assert.equal(out.scale, 10);
  const block = out.bodies.find(b => b.sheets);
  assert.equal(block.name, 'Block');
  assert.equal(block.sheets.length, 6);
  const allPoles = block.sheets.flatMap(d => { const at = 6 + d[4] + d[5]; return d.slice(at); });
  assert.equal(Math.max(...allPoles.filter((_, i) => i % 3 === 1)), 30);     // model y = Rhino z, cm to mm
  assert.equal(Math.min(...allPoles.filter((_, i) => i % 3 === 2)), -40);    // model z = -Rhino y
  assert.equal(out.curves[0].nurbs.degree, 2);
  assert.deepEqual(out.curves[0].nurbs.knots, [0, 0, 0, 1, 1, 1].map(k => k * out.curves[0].nurbs.knots.at(-1)));
  assert.deepEqual(out.bodies.find(b => b.mesh).mesh.faces, [[0, 1, 2]]);
  assert.deepEqual([...out.clouds[0].positions], [10, 20, 30]);
});

test('write then read back', () => {
  const bytes = writeThreeDm(rhino, {
    meshes: [{ name: 'Tri', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] }],
    curves: [{ name: 'Arc', degree: 2, poles: [[0, 0, 0], [5, 0, -5], [10, 0, 0]], weights: [1, Math.SQRT1_2, 1], knots: [0, 0, 0, 1, 1, 1] }],
    clouds: [{ name: 'Scan', positions: new Float32Array([1, 2, 3]), colors: null }],
  });
  const back = readThreeDm(rhino, bytes);
  assert.equal(back.scale, 1);
  assert.equal(back.bodies[0].name, 'Tri');
  assert.deepEqual(back.bodies[0].mesh.vertices[2], [0, 1, 0]);
  const c = back.curves[0].nurbs;
  assert.ok(Math.abs(c.weights[1] - Math.SQRT1_2) < 1e-12);
  assert.deepEqual(c.poles[1].map(v => +v.toFixed(9)), [5, 0, -5]);
  assert.deepEqual([...back.clouds[0].positions], [1, 2, 3]);
});
