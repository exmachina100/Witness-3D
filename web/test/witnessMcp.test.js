// The Witness 3D MCP server: headless modelling on its own model, and the app link that hands the
// tools over to the running app (a stand-in app here, using the same client the app uses).
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createWitnessMcp, HEADLESS_TOOLS } from '../mcp/witnessMcp.js';
import { startAppLink } from '../mcp/appLink.js';
import { frame, parseFrames, acceptKey } from '../mcp/ws.js';
import { clientConfigs, connectMcp, mcpResult } from '../src/app/mcpLink.js';
import { fromUser, toUser } from '../mcp/headlessTools.js';

const rpc = (mcp, id, method, params) => mcp.handle({ jsonrpc: '2.0', id, method, params });
const call = async (mcp, id, name, args = {}) => {
    const r = (await rpc(mcp, id, 'tools/call', { name, arguments: args })).result;
    return { isError: r.isError, data: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
};
const until = async (fn, ms = 3000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 10)); } };

test('user and model coordinates turn both ways', () => {
    assert.deepEqual(toUser(fromUser([1, 2, 3])), [1, 2, 3]);
    assert.deepEqual(fromUser([0, 0, 1]), [0, 1, 0], 'user z is the model\'s y');
});

test('websocket frames round trip, masked and long', () => {
    const big = 'x'.repeat(70000);
    for (const text of ['hi', 'y'.repeat(300), big]) {
        const f = frame(1, Buffer.from(text));
        const { frames, rest } = parseFrames(Buffer.concat([f, Buffer.from([0x81])]));
        assert.equal(frames[0].data.toString(), text);
        assert.equal(rest.length, 1, 'a part frame waits for more');
    }
    // A client frame is masked.
    const mask = Buffer.from([1, 2, 3, 4]), data = Buffer.from('mask');
    const masked = Buffer.concat([Buffer.from([0x81, 0x80 | data.length]), mask, Buffer.from(data.map((b, i) => b ^ mask[i & 3]))]);
    assert.equal(parseFrames(masked).frames[0].data.toString(), 'mask');
    assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=', 'the RFC 6455 example');
});

test('headless: build a box, round its top edges, cut a hole, measure, undo and save as STEP', async () => {
    const mcp = createWitnessMcp();
    const init = await rpc(mcp, 1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    assert.equal(init.result.serverInfo.name, 'witness-3d');
    assert.equal(init.result.capabilities.tools.listChanged, true);
    const names = (await rpc(mcp, 2, 'tools/list')).result.tools.map(t => t.name);
    for (const n of ['witness_status', 'describe_model', 'box', 'cylinder', 'fillet', 'boolean', 'seam_check', 'class_a_fit', 'open_step', 'save_step', 'undo_last', 'redo']) assert.ok(names.includes(n), n);
    assert.equal(new Set(names).size, names.length, 'no tool twice');

    const status = await call(mcp, 3, 'witness_status');
    assert.equal(status.data.mode, 'headless');

    const box = await call(mcp, 4, 'box', { at: [0, 0, 0], width: 40, depth: 30, height: 20 });
    assert.equal(box.isError, false, box.data);
    let model = (await call(mcp, 5, 'describe_model')).data;
    const b = model.bodies[0];
    assert.deepEqual(b.box, { min: [0, 0, 0], max: [40, 30, 20] }, 'x right, y back, z up');
    assert.ok(Math.abs(b.volume_mm3 - 24000) < 1);
    const top = b.edges.filter(e => e.from[2] > 19.99 && e.to[2] > 19.99).map(e => e.edge);
    assert.equal(top.length, 4);

    const fillet = await call(mcp, 6, 'fillet', { body: b.id, edges: top, distance: 3 });
    assert.equal(fillet.isError, false, fillet.data);
    const cyl = await call(mcp, 7, 'cylinder', { at: [20, 15, -5], radius: 5, height: 40 });
    assert.equal(cyl.isError, false, cyl.data);
    const cut = await call(mcp, 8, 'boolean', { target: b.id, tools: [cyl.data.body], op: 'difference' });
    assert.equal(cut.isError, false, cut.data);
    model = (await call(mcp, 9, 'describe_model')).data;
    assert.equal(model.bodies.length, 1, 'the cylinder went into the cut');
    const v = model.bodies[0].volume_mm3;
    assert.ok(v < 24000 - Math.PI * 25 * 20 + 1 && v > 20000, `rounded and drilled: ${v}`);

    const bad = await call(mcp, 10, 'fillet', { body: b.id, edges: [999], distance: 1 });
    assert.equal(bad.isError, true);
    assert.match(bad.data, /no edge 999/);

    const undo = await call(mcp, 11, 'undo_last');
    assert.equal(undo.data.undone, 'boolean difference');
    assert.equal((await call(mcp, 12, 'describe_model')).data.bodies.length, 2);

    const dir = await mkdtemp(join(tmpdir(), 'w3d-mcp-'));
    const saved = await call(mcp, 13, 'save_step', { path: join(dir, 'part.step') });
    assert.equal(saved.data.bodies, 2);
    assert.match(await readFile(join(dir, 'part.step'), 'utf8'), /ISO-10303-21/);

    const missing = await rpc(mcp, 14, 'tools/call', { name: 'screenshot', arguments: {} });
    assert.equal(missing.error.code, -32602, 'app-only tools are not offered headless');
});

test('--tools leaves out whole groups', async () => {
    const mcp = createWitnessMcp({ groups: ['labs'] });
    const names = (await rpc(mcp, 1, 'tools/list')).result.tools.map(t => t.name);
    assert.ok(names.includes('seam_check'));
    assert.ok(!names.includes('box') && !names.includes('open_step'));
    assert.equal(names.length, 1 + HEADLESS_TOOLS.filter(t => t.group === 'labs').length);
});

test('the app link: the app attaches, its tools take over, calls go through, and it leaves', async () => {
    const notes = [];
    let mcp;
    const link = await startAppLink({ port: 0, onChange: () => mcp.changed(), mcp: { handle: m => mcp.handle(m) }, token: 'secret', info: { version: 't' } });
    mcp = createWitnessMcp({ link, notify: m => notes.push(m.method) });
    const base = `http://127.0.0.1:${link.port}`;
    try {
        assert.equal((await (await fetch(`${base}/status`)).json()).app, null);

        // The stand-in app uses the app's own client (mcpLink.js) over node's WebSocket.
        const calls = [];
        const app = connectMcp({
            port: link.port,
            hello: async () => ({ app: 'browser', document: 'part.w3d', tools: [
                { name: 'describe_model', description: 'the model', inputSchema: { type: 'object', properties: {} }, group: 'model' },
                { name: 'fillet', description: 'round edges', inputSchema: { type: 'object', properties: { edges: { type: 'array' } } }, group: 'model' },
                { name: 'screenshot', description: 'a PNG', inputSchema: { type: 'object', properties: {} }, group: 'view' },
            ] }),
            call: async (name, args) => { calls.push([name, args]); if (name === 'fillet' && !args.edges) throw new Error('give the edges'); return mcpResult({ ok: name }, name === 'screenshot' ? 'data:image/png;base64,AAAA' : null); },
        });
        await until(() => link.connected);
        assert.ok(notes.includes('notifications/tools/list_changed'));
        const st = await (await fetch(`${base}/status`)).json();
        assert.deepEqual(st.app, { app: 'browser', document: 'part.w3d' });

        const names = (await rpc(mcp, 1, 'tools/list')).result.tools.map(t => t.name);
        assert.deepEqual(names, ['witness_status', 'describe_model', 'fillet', 'screenshot']);
        assert.equal((await call(mcp, 2, 'witness_status')).data.mode, 'attached');
        assert.deepEqual((await call(mcp, 3, 'fillet', { edges: [1, 2] })).data, { ok: 'fillet' });
        assert.deepEqual(calls.at(-1), ['fillet', { edges: [1, 2] }]);
        const failed = await call(mcp, 4, 'fillet', {});
        assert.equal(failed.isError, true);
        assert.equal(failed.data, 'give the edges');
        const shot = (await rpc(mcp, 5, 'tools/call', { name: 'screenshot', arguments: {} })).result;
        assert.deepEqual(shot.content[1], { type: 'image', data: 'AAAA', mimeType: 'image/png' });

        // MCP over HTTP: needs the token, refuses browser pages.
        const post = (body, headers = {}) => fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
        assert.equal((await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 401);
        assert.equal((await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: 'Bearer secret', origin: 'https://evil.example' })).status, 403);
        const listed = await (await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: 'Bearer secret' })).json();
        assert.equal(listed.result.tools.length, 4);
        assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { authorization: 'Bearer secret' })).status, 202);

        app.stop();
        await until(() => !link.connected);
        assert.equal((await call(mcp, 6, 'witness_status')).data.mode, 'headless');
        assert.ok((await rpc(mcp, 7, 'tools/list')).result.tools.some(t => t.name === 'box'), 'back to the headless tools');
    } finally { link.close(); }
});

test('the app keeps trying while the server is not running', async () => {
    const states = [], timers = [];
    class Refused { constructor() { setTimeout(() => this.onclose?.(), 0); } close() {} }
    const conn = connectMcp({ port: 1, hello: async () => ({}), call: async () => ({}), onState: s => states.push(s), WebSocketImpl: Refused, setTimer: (fn, ms) => { timers.push(ms); return 0; }, clearTimer: () => {} });
    await until(() => timers.length);
    assert.deepEqual(states.slice(0, 2), ['connecting', 'waiting']);
    conn.stop();
    assert.equal(conn.state, 'off');
});

test('config snippets for MCP clients', () => {
    const c = clientConfigs({ server: '/opt/Witness 3D/web/mcp/server.mjs' });
    assert.deepEqual(JSON.parse(c.claudeDesktop), { mcpServers: { 'witness-3d': { command: 'node', args: ['/opt/Witness 3D/web/mcp/server.mjs'] } } });
    assert.equal(c.claudeCode, 'claude mcp add witness-3d -- node "/opt/Witness 3D/web/mcp/server.mjs"');
    const p = clientConfigs({ server: 's.mjs', port: 9000, groups: ['model', 'view'] });
    assert.deepEqual(JSON.parse(p.other).mcpServers['witness-3d'].args, ['s.mjs', '--port', '9000', '--tools', 'model,view']);
    assert.match(p.http, /http:\/\/127\.0\.0\.1:9000\/mcp/);
});
