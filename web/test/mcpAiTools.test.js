import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadKernel } from '../src/Kernel.js';
import { LocalBackend } from '../src/app/LocalBackend.js';
import { Organise, curveKey } from '../src/app/Organise.js';
import { measure, measureLine } from '../src/measureTool.js';
import { organisation, organize } from '../src/app/organizeTool.js';
import { argReport } from '../src/app/tools.js';
import { clientConfigs } from '../src/app/mcpLink.js';
import { createWitnessMcp } from '../mcp/witnessMcp.js';

before(async () => { await loadKernel(); });

// The enclosure seed: a box 80 × 50 × 30, x -40..40, y -25..25 (user), z 0..30.
const scene = () => new LocalBackend({ seed: 'enclosure' }).scene();
const faceWith = (b, normal) => b.facePlanes.findIndex(p => p && p.normal.every((v, i) => Math.abs(v - normal[i]) < 1e-9));

test('measure: wall thickness between parallel faces, size, volume, area', () => {
    const s = scene(), b = s[0];
    const left = faceWith(b, [-1, 0, 0]), right = faceWith(b, [1, 0, 0]), top = faceWith(b, [0, 1, 0]);
    const d = measure(s, { what: 'distance', items: [{ body: 1, face: left }, { body: 1, face: right }] });
    assert.equal(d.distance_mm, 80);
    assert.equal(d.exact, true);
    assert.equal(d.between, 'parallel planes');
    // By ref too, as the Ask box names faces.
    assert.equal(measure(s, { what: 'distance', items: [{ body: 1, face_ref: b.faceRefs[left] }, { body: 1, face_ref: b.faceRefs[right] }] }).distance_mm, 80);
    assert.deepEqual(measure(s, { what: 'size' }).size_mm, [80, 50, 30]);
    assert.equal(measure(s, { what: 'volume', items: [{ body: 1 }] }).volume_mm3, 120000);
    assert.equal(measure(s, { what: 'area', items: [{ body: 1, face: top }] }).area_mm2, 4000);
    assert.equal(measure(s, { what: 'area' }).area_mm2, 2 * (4000 + 2400 + 1500));
    assert.equal(measure(s, { what: 'angle', items: [{ body: 1, face: left }, { body: 1, face: top }] }).angle_deg, 90);
    assert.match(measureLine(d), /^Distance 80 mm/);
});

test('measure: points, edges, nearest points and clear errors', () => {
    const s = scene(), b = s[0];
    // A point 10 mm above the top face (user z up).
    const top = faceWith(b, [0, 1, 0]);
    const d = measure(s, { what: 'distance', items: [{ point: [0, 0, 40] }, { body: 1, face: top }] });
    assert.equal(d.distance_mm, 10);
    assert.deepEqual(d.to, [0, 0, 30]);
    assert.equal(measure(s, { what: 'distance', items: [{ point: [0, 0, 0] }, { point: [3, 4, 0] }] }).distance_mm, 5);
    const len = measure(s, { what: 'length', items: b.edges.map((_, n) => ({ body: 1, edge: n })) });
    assert.equal(len.length_mm, 4 * (80 + 50 + 30));
    // With no items the selection is measured.
    assert.equal(measure(s, { what: 'length' }, { selection: [{ body: 1, edge: 0 }] }).each.length, 1);
    assert.throws(() => measure(s, { what: 'distance', items: [{ body: 1 }] }), /needs two items; 1 given/);
    assert.throws(() => measure(s, { what: 'volume', items: [{ body: 9 }] }), /no body 9/);
    assert.throws(() => measure(s, { what: 'weight' }), /what must be one of/);
    assert.throws(() => measure(s, { what: 'area', items: [{ body: 1, face: 99 }] }), /no face 99/);
});

test('organize: group, rename, hide, lock, ungroup, and what describe_model shows', () => {
    const org = new Organise(), known = { bodies: [1, 2, 3], curves: [7] };
    const g = organize(org, { action: 'group', bodies: [1, 2], name: 'Screws' }, known);
    assert.equal(g.name, 'Screws');
    organize(org, { action: 'rename', bodies: [3], name: 'Cover' }, known);
    organize(org, { action: 'hide', bodies: [3] }, known);
    organize(org, { action: 'lock', group: g.group }, known);
    organize(org, { action: 'hide', curves: [7] }, known);
    assert.ok(org.hidden.has(3) && org.hidden.has(curveKey(7)));
    assert.ok(org.locked.has(1) && org.locked.has(2));
    assert.deepEqual(organisation(org, known), {
        groups: [{ id: g.group, name: 'Screws' }],
        bodies: [{ id: 1, group: g.group, locked: true }, { id: 2, group: g.group, locked: true }, { id: 3, name: 'Cover', hidden: true }],
        curves: [{ id: 7, hidden: true }],
    });
    organize(org, { action: 'show', bodies: [3] }, known);
    assert.ok(!org.hidden.has(3));
    organize(org, { action: 'rename', group: g.group, name: 'Fasteners' }, known);
    assert.equal(org.group(g.group).name, 'Fasteners');
    assert.equal(organize(org, { action: 'ungroup', bodies: [1] }, known).moved, 1);
    assert.equal(organize(org, { action: 'ungroup', group: g.group }, known).dissolved, g.group);
    assert.equal(org.groups.length, 0);
    assert.throws(() => organize(org, { action: 'group' }, known), /give bodies/);
    assert.throws(() => organize(org, { action: 'hide', bodies: [8] }, known), /no body 8/);
    assert.throws(() => organize(org, { action: 'rename', bodies: [1, 2], name: 'x' }, known), /one body/);
    assert.throws(() => organize(org, { action: 'paint' }, known), /action must be one of/);
});

test('an argument report says which value went to which setting', () => {
    const lines = argReport('fillet', { edges: [1, 2], radius: 4 });
    assert.match(lines[0], /^edges = \[1,2\]: the edges to act on/);
    assert.match(lines[1], /^radius = 4: NOT USED, fillet has no "radius"/);
    assert.match(lines.at(-1), /^fillet takes: edges, .*distance/);
    assert.deepEqual(argReport('fillet', { edges: [1], distance: 2 }).length, 2);
    assert.match(argReport('fillet', { distance: 2 }).join('; '), /missing: edges/);
});

test('config snippets for Codex, Gemini and VS Code', () => {
    const c = clientConfigs({ server: '/opt/w3d/server.mjs' });
    assert.equal(c.codex, '[mcp_servers.witness-3d]\ncommand = "node"\nargs = ["/opt/w3d/server.mjs"]');
    assert.deepEqual(JSON.parse(c.vscode), { servers: { 'witness-3d': { type: 'stdio', command: 'node', args: ['/opt/w3d/server.mjs'] } } });
    assert.deepEqual(JSON.parse(c.gemini).mcpServers['witness-3d'].command, 'node');
});

const call = async (mcp, name, args = {}) => {
    const r = await mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    const text = r.result.content[0].text;
    return r.result.isError ? { error: text } : JSON.parse(text);
};

test('headless server: measure, export by extension and import back', async () => {
    const mcp = createWitnessMcp();
    await mcp.ready;
    const dir = await mkdtemp(join(tmpdir(), 'w3d-mcp-'));
    await call(mcp, 'box', { width: 40, depth: 30, height: 20 });
    assert.deepEqual((await call(mcp, 'measure', { what: 'size' })).size_mm, [40, 30, 20]);
    assert.equal((await call(mcp, 'measure', { what: 'volume' })).volume_mm3, 24000);
    const step = await call(mcp, 'export', { path: join(dir, 'part.stp') });
    assert.equal(step.format, 'step');
    assert.match(await readFile(step.saved, 'utf8'), /^ISO-10303-21/);
    const stl = await call(mcp, 'export', { path: join(dir, 'part.stl') });
    assert.equal(stl.triangles, 12);
    assert.equal((await stat(stl.saved)).size, 84 + 50 * 12);
    const obj = await call(mcp, 'export', { path: join(dir, 'part.bin'), format: 'obj' });
    assert.match(await readFile(obj.saved, 'utf8'), /\nv /);
    assert.match((await call(mcp, 'export', { path: join(dir, 'part.xyz') })).error, /format must be one of/);
    const back = await call(mcp, 'import', { path: step.saved });
    assert.equal(back.made.length, 1);
    assert.equal((await call(mcp, 'measure', { what: 'volume' })).volume_mm3, 48000);
    assert.match((await call(mcp, 'import', { path: join(dir, 'part.stl') })).error, /attach the app/);
});

test('attached server: it reads the import file and writes the export file for the app', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'w3d-mcp-'));
    const seen = [];
    const link = {
        connected: true, port: 1, app: { app: 'browser', document: 'x' },
        tools: [{ name: 'import', group: 'model' }, { name: 'export', group: 'model' }],
        async call(name, args) {
            seen.push({ name, args });
            if (name === 'export') return { content: [{ type: 'text', text: JSON.stringify({ format: 'step', bodies: [1], base64: Buffer.from('ISO-10303-21;').toString('base64') }) }], isError: false };
            return { content: [{ type: 'text', text: JSON.stringify({ imported: args.name }) }], isError: false };
        },
    };
    const mcp = createWitnessMcp({ link });
    const out = await call(mcp, 'export', { path: join(dir, 'a.step') });
    assert.equal(out.bytes, 13);
    assert.ok(!('base64' in out));
    assert.equal(await readFile(out.saved, 'utf8'), 'ISO-10303-21;');
    const back = await call(mcp, 'import', { path: out.saved });
    assert.equal(back.imported, 'a.step');
    assert.equal(Buffer.from(seen[1].args.data, 'base64').toString(), 'ISO-10303-21;');
    assert.match((await call(mcp, 'import', { path: join(dir, 'missing.step') })).error, /ENOENT/);
});
