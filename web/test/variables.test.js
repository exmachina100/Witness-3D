import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, resolve, dependencies, checkName, cleanVariables, isExpression } from '../src/variables.js';

test('expressions: precedence, brackets, functions, constants', () => {
  assert.equal(evaluate('=2+3*4'), 14);
  assert.equal(evaluate('(2+3)*4'), 20);
  assert.equal(evaluate('-2^2'), -4);
  assert.equal(evaluate('2^3^2'), 512);
  assert.equal(evaluate('=wall*2 + 1', { wall: 1.5 }), 4);
  assert.ok(Math.abs(evaluate('sin(30)') - 0.5) < 1e-12);
  assert.equal(evaluate('max(1, w, 3)', { w: 7 }), 7);
  assert.ok(Math.abs(evaluate('2*pi') - 2 * Math.PI) < 1e-12);
  assert.throws(() => evaluate('1/0'), /division by zero/);
  assert.throws(() => evaluate('foo + 1'), /no variable foo/);
  assert.throws(() => evaluate('alert(1)'), /no function alert/);
  assert.throws(() => evaluate('2 +'), /ends too soon/);
  assert.throws(() => evaluate('2 3'), /unexpected 3/);
});

test('variables resolve in order of use, cycles reported', () => {
  const { values, errors } = resolve([{ name: 'h', expr: 'w*2' }, { name: 'w', expr: '10' }, { name: 'a', expr: 'b' }, { name: 'b', expr: 'a+1' }, { name: 'sin', expr: '1' }]);
  assert.deepEqual(values, { w: 10, h: 20 });
  assert.match(errors.a, /circle|problem/);
  assert.match(errors.b, /circle|problem/);
  assert.match(errors.sin, /built-in/);
  assert.deepEqual(dependencies('=w*h + pi'), ['w', 'h']);
  assert.equal(checkName('2x') !== null, true);
  assert.equal(isExpression(' =w'), true);
  assert.equal(isExpression('12'), false);
  assert.deepEqual(cleanVariables([{ name: 'w', expr: '1' }, { name: 'w', expr: '2' }, { name: '9', expr: '1' }, null]), [{ name: 'w', expr: '1' }]);
});

test('numbers may carry units, turned into mm and degrees', async () => {
    const { evaluate } = await import('../src/variables.js');
    assert.equal(evaluate('=25mm'), 25);
    assert.equal(evaluate('=2.5cm + 1in'), 25 + 25.4);
    assert.equal(evaluate('=0.1m'), 100);
    assert.ok(Math.abs(evaluate('=1rad') - 57.29577951308232) < 1e-9);
    assert.equal(evaluate('=w*2mm', { w: 3 }), 6);
    assert.equal(evaluate('=2*m', { m: 4 }), 8);   // a variable named m is still a variable
});

test('variable sets apply onto the variables and keep the ones they do not name', async () => {
    const { cleanSets, applySet, snapshotSet, cleanVariables } = await import('../src/variables.js');
    const vars = [{ name: 'w', expr: '10' }, { name: 'h', expr: 'w*2' }];
    const big = snapshotSet([{ name: 'w', expr: '40' }], 'Large');
    assert.deepEqual(applySet(vars, big), [{ name: 'w', expr: '40' }, { name: 'h', expr: 'w*2' }]);
    assert.deepEqual(cleanSets([big, { name: 'Large', values: {} }, { name: '', values: {} }, { name: 'x', values: { 'bad name': '1' } }]).map(s => s.name), ['Large', 'x']);
    assert.deepEqual(cleanVariables([{ name: 'r', expr: '5', min: 1, max: 20, note: 'fillet' }, { name: 's', expr: '1', min: 5, max: 2 }]),
        [{ name: 'r', expr: '5', note: 'fillet', min: 1, max: 20 }, { name: 's', expr: '1' }]);
});
