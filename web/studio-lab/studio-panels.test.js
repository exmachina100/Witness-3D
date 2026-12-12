import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_NAMES, fieldName } from './studio-panels.js';
import { steProblems } from '../src/app/ste.js';

test('Studio drag field names are short and pass the STE check', () => {
    for (const [id, name] of Object.entries(FIELD_NAMES)) {
        assert.ok(name.length <= 12, `${id}: ${name}`);
        assert.deepEqual(steProblems(name), [], `${id}: ${name}`);
    }
});

test('a field takes its short name, else its aria-label, else the row text', () => {
    const input = (id, aria = null) => ({ id, getAttribute: k => (k === 'aria-label' ? aria : null) });
    assert.equal(fieldName(input('key-az', 'Key light direction round the model')), 'Key turn');
    assert.equal(fieldName(input('other', 'Some label')), 'Some label');
    assert.equal(fieldName(input('other'), '  Row text '), 'Row text');
});
