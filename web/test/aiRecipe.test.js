import test from 'node:test';
import assert from 'node:assert/strict';
import { RECIPE_MAX, readRecipe, refs, resolveArgs, stepLine } from '../src/app/aiRecipe.js';

test('a recipe is read as registered tools with checked values', () => {
    const r = readRecipe({ name: 'Plate with a boss', steps: [{ tool: 'box', args: { width: 40, depth: 30, height: 5 } }, { tool: 'move', args: { body: '$1', offset: [0, 0, 10] } }] });
    assert.equal(r.name, 'Plate with a boss');
    assert.equal(r.steps.length, 2);
    assert.deepEqual(r.steps[1].args.offset, [0, 0, 10]);
});

test('a recipe with an unknown tool, a wrong value or a forward reference is refused with the step number', () => {
    assert.throws(() => readRecipe({ steps: [{ tool: 'python', args: { code: 'x' } }] }), /step 1: there is no tool "python"/);
    assert.throws(() => readRecipe({ steps: [{ tool: 'box', args: { width: 'wide' } }, { tool: 'box' }] }), /step 1 \(box\): width/);
    assert.throws(() => readRecipe({ steps: [{ tool: 'move', args: { body: '$2' } }, { tool: 'box' }] }), /"\$2" must name a step before this one/);
    assert.throws(() => readRecipe({ steps: [] }), /no steps/);
    assert.throws(() => readRecipe({ steps: Array.from({ length: RECIPE_MAX + 1 }, () => ({ tool: 'box' })) }), /limit/);
});

test('"$n" becomes the body that step n made', () => {
    assert.deepEqual(refs({ body: '$1', with: ['$2', 7], offset: [1, 2, 3] }), [1, 2]);
    assert.deepEqual(resolveArgs({ body: '$1', with: ['$2', 7], offset: [1, 2, 3] }, [[4], [9, 10]]), { body: 4, with: [9, 7], offset: [1, 2, 3] });
    assert.throws(() => resolveArgs({ body: '$1' }, [[]]), /step 1 made no body/);
});

test('a step is shown as its label and values', () => {
    assert.equal(stepLine({ tool: 'box', args: { width: 40, height: 5 } }), 'CORNER BOX · WIDTH 40 · HEIGHT 5');
    assert.equal(stepLine({ tool: 'move', args: { body: '$1', offset: [0, 0, 10] } }), 'MOVE · BODY $1 · OFFSET [0, 0, 10]');
});

test('organize and export are steps when the caller names them', () => {
    const steps = [{ tool: 'box' }, { tool: 'organize', args: { action: 'group', bodies: ['$1'] } }, { tool: 'export', args: { format: 'step', bodies: ['$1'] } }];
    assert.throws(() => readRecipe({ steps }), /there is no tool "organize"/);
    assert.equal(readRecipe({ steps }, ['organize', 'export']).steps.length, 3);
    assert.throws(() => readRecipe({ steps: [{ tool: 'export', args: { bodies: ['$3'] } }, { tool: 'box' }] }, ['export']), /"\$3" must name a step before this one/);
    assert.equal(stepLine({ tool: 'export', args: { format: 'step' } }), 'EXPORT · FORMAT STEP');
});
