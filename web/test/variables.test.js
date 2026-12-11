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
