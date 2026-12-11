import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS } from '../src/app/keymap.js';
import { TOOLS } from '../src/app/tools.js';
import { RHINO_NAMES, RHINO_ALIASES, rhinoMatch } from '../src/app/rhinoNames.js';

test('every Rhino name points at a real palette action', () => {
  const known = new Set([...Object.keys(ACTIONS), ...TOOLS.map(t => `tool:${t.id}`)]);
  for (const [name, action] of Object.entries(RHINO_NAMES)) assert.ok(known.has(action), `${name} -> ${action}`);
  for (const [alias, name] of Object.entries(RHINO_ALIASES)) assert.ok(RHINO_NAMES[name], `${alias} -> ${name}`);
});

test('whole names and aliases rank first, prefixes of 3+ letters second', () => {
  assert.deepEqual(rhinoMatch('sweep2', 'tool:sweep'), { rank: 0, name: 'Sweep2' });
  assert.deepEqual(rhinoMatch('BooleanUnion', 'tool:boolean'), { rank: 0, name: 'BooleanUnion' });
  assert.deepEqual(rhinoMatch('bu', 'tool:boolean'), { rank: 0, name: 'BooleanUnion' });
  assert.deepEqual(rhinoMatch('netw', 'tool:patch'), { rank: 1, name: 'NetworkSrf' });
  assert.equal(rhinoMatch('ne', 'tool:patch'), null);
  assert.equal(rhinoMatch('sweep2', 'tool:loft'), null);
});
