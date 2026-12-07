import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bridgeContinuous } from '../src/curveEdit.js';
import { Constraints, bridgeGesture } from '../src/app/constraints.js';

const plane = { origin: [0, 0, 0], x: [1, 0, 0], normal: [0, 1, 0] };
const arc = { ...plane, kind: 'arc', start: [10, 0], mid: [10 * Math.SQRT1_2, 10 * Math.SQRT1_2], end: [0, 10] };
const line = { ...plane, kind: 'polyline', points: [[-20, 0], [-30, 0]], closed: false };
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const moved = (c, i, d) => ({ ...c, poles: c.poles.map((p, k) => k === i ? p.map((v, j) => v + d[j]) : p) });

test('a constrained bridge point slides along its tangent: off-line moves count only along it', () => {
    const options = { continuity: ['G2', 'G2'] };
    const made = bridgeContinuous(arc, 1, line, 0, options);
    const [p0, p1] = made.poles, T = p1.map((v, i) => v - p0[i]), l = Math.hypot(...T);
    // Pull the 2nd point out along its tangent by half its distance, and off to the side too.
    const side = [-T[1] / l * 3, T[0] / l * 3, 0];
    const edited = moved(made, 1, T.map((v, i) => v * 0.5 + side[i]));
    const o = bridgeGesture(made, edited, options);
    close(o.tension[0], 1.5);
    close(o.tension[1], 1);
    const again = bridgeContinuous(arc, 1, line, 0, o);
    // Its end stays on the arc, its 2nd point on the tangent line 1.5 times as far.
    for (let j = 0; j < 2; j++) close(again.poles[0][j], made.poles[0][j]);
    for (let j = 0; j < 2; j++) close(again.poles[1][j], p0[j] + T[j] * 1.5);
});

test('moving the 3rd point sets the G2 tension; end points do not move', () => {
    const options = { continuity: ['G2', 'G2'] };
    const made = bridgeContinuous(arc, 1, line, 0, options);
    const n = made.poles.length - 1, T = made.poles[n - 1].map((v, i) => v - made.poles[n][i]), l = Math.hypot(...T);
    const o = bridgeGesture(made, moved(made, n - 2, T.map(v => v / l * 2)), options);
    assert.ok(o.tension2[1] > 1);
    close(o.tension2[0], 1);
    const end = bridgeGesture(made, moved(made, 0, [5, 5, 0]), options);
    assert.deepEqual([end.tension, end.tension2], [[1, 1], [1, 1]]);
    assert.equal(bridgeGesture(made, { ...made, poles: made.poles.slice(1) }, options), null);
});

test('the constraint keeps a bridge whose points were moved, and swaps in the kept-to-line curve', () => {
    const k = new Constraints(), m = new Map([[1, arc], [2, line]]);
    const options = { continuity: ['G1', 'G1'] };
    const made = bridgeContinuous(arc, 1, line, 0, options);
    m.set(3, made);
    k.addBridge(3, 1, 1, 2, 0, options);
    const reshape = ({ k: c }, ins, edited) => {
        const o = bridgeGesture(bridgeContinuous(ins[0], c.ea, ins[1], c.eb, c.options), edited, c.options);
        return o && { options: o, curve: bridgeContinuous(ins[0], c.ea, ins[1], c.eb, o) };
    };
    const edited = moved(made, 1, [0, 0, 4]);
    const p = k.plan([3], [edited], id => m.get(id), () => { throw new Error('no remake'); }, reshape);
    assert.equal(p.swaps.size, 1);
    p.done([4]);
    assert.equal(k.list.length, 1);
    assert.deepEqual(k.list[0].out, [3, 4]);
});
