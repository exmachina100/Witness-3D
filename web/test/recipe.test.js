// Recipes: the headless MCP session's steps written to JSON make the same model again.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createWitnessMcp } from '../mcp/witnessMcp.js';
import { createRecorder, named, readRecipe } from '../mcp/recipe.js';

const call = async (mcp, name, args = {}) => {
    const r = (await mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;
    return { isError: r.isError, data: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
};

test('numbers become refs, and only where the body has them', () => {
    const scene = [{ id: 1, edgeRefs: [11, 12, 13], faceRefs: [21, 22] }];
    assert.deepEqual(named({ body: 1, edges: [2, 0], distance: 3 }, scene), { body: 1, distance: 3, edge_refs: [13, 11] });
    assert.deepEqual(named({ body: 1, faces: [1] }, scene), { body: 1, face_refs: [22] });
    assert.deepEqual(named({ body: 1, edges: [7] }, scene), { body: 1, edges: [7] });
    assert.deepEqual(named({ body: 9, edges: [0] }, scene), { body: 9, edges: [0] });
});

test('the recorder keeps what changed the model, and follows undo and redo', () => {
    const r = createRecorder(), s = { backend: { revision: 0, bodies: () => [] }, scene: [] };
    const did = (name, args, changes = true) => { const m = r.mark(s); if (changes) s.backend.revision++; r.note(name, args, m, s); };
    did('box', { width: 1 });
    did('describe_model', {}, false);
    did('fillet', { body: 1 });
    assert.deepEqual(r.recipe().steps.map(x => x.tool), ['box', 'fillet']);
    did('undo_last', {});
    assert.deepEqual(r.recipe().steps.map(x => x.tool), ['box']);
    did('redo', {});
    assert.deepEqual(r.recipe().steps.map(x => x.tool), ['box', 'fillet']);
    did('new_model', {});
    assert.equal(r.recipe().steps.length, 0);
    assert.throws(() => readRecipe('{"steps":[]}'), /not a Witness 3D recipe/);
    assert.throws(() => readRecipe('nope'), /not JSON/);
});

test('a recipe makes the same model again, and still runs after an edit upstream', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'w3d-recipe-')), path = join(dir, 'part.json');
    const a = createWitnessMcp({});
    assert.equal((await call(a, 'box', { width: 40, depth: 30, height: 20 })).isError, false);
    const first = (await call(a, 'describe_model')).data.bodies[0];
    // Round the four edges that stand upright (z in the user's axes).
    const upright = first.edges.filter(e => Math.abs(e.from[0] - e.to[0]) < 1e-6 && Math.abs(e.from[1] - e.to[1]) < 1e-6).map(e => e.edge);
    assert.equal(upright.length, 4);
    const f = await call(a, 'fillet', { body: first.id, edges: upright, distance: 3 });
    assert.equal(f.isError, false, String(f.data));
    await call(a, 'cylinder', { radius: 5, height: 10 });
    await call(a, 'undo_last');
    const want = (await call(a, 'describe_model')).data.bodies;
    const saved = await call(a, 'save_recipe', { path });
    assert.equal(saved.data.steps, 2);
    const recipe = JSON.parse(await readFile(path, 'utf8'));
    assert.deepEqual(recipe.steps.map(s => s.tool), ['box', 'fillet']);
    assert.equal(recipe.steps[1].args.edge_refs.length, 4, 'edges are written by ref');
    assert.equal(recipe.steps[1].args.edges, undefined);

    const b = createWitnessMcp({});
    const again = await call(b, 'run_recipe', { path });
    assert.equal(again.isError, false, String(again.data));
    assert.equal(again.data.bodies.length, want.length);
    assert.equal(again.data.bodies[0].volume_mm3, want[0].volume_mm3);
    assert.equal(again.data.bodies[0].faces.length, want[0].faces.length);

    // A wider box: the fillet still finds its four edges by name.
    recipe.steps[0].args.width = 60;
    await writeFile(path, JSON.stringify(recipe));
    const wider = await call(b, 'run_recipe', { path });
    assert.equal(wider.isError, false, String(wider.data));
    assert.equal(wider.data.bodies[0].faces.length, want[0].faces.length);
    assert.ok(wider.data.bodies[0].volume_mm3 > want[0].volume_mm3 * 1.4);

    // A step that cannot run is named.
    recipe.steps[1].args.distance = 500;
    await writeFile(path, JSON.stringify(recipe));
    const bad = await call(b, 'run_recipe', { path });
    assert.equal(bad.isError, true);
    assert.match(bad.data, /step 2 \(fillet\) failed/);
});
