#!/usr/bin/env node
// Make a model again from a recipe (save_recipe in the MCP server), headless:
//
//   node web/mcp/replay.mjs recipe.json [--out model.step] [--json]
//
// Prints each body (kind, faces, volume). Exit codes: 0 made, 1 a step failed, 2 could not run.

import { resolve } from 'node:path';

const say = process.stdout.write.bind(process.stdout);
console.log = console.info = console.warn = console.debug = (...a) => process.stderr.write(a.join(' ') + '\n');

const argv = process.argv.slice(2);
const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
const file = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out');
if (!file) { process.stderr.write('usage: node web/mcp/replay.mjs recipe.json [--out model.step] [--json]\n'); process.exit(2); }

try {
    const { createWitnessMcp } = await import('./witnessMcp.js');
    const mcp = createWitnessMcp({});
    await mcp.ready;
    const call = async (name, args) => {
        const r = (await mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;
        if (r.isError) throw Object.assign(new Error(r.content[0].text), { step: true });
        return JSON.parse(r.content[0].text);
    };
    const made = await call('run_recipe', { path: resolve(file) });
    if (out) await call('save_step', { path: resolve(out) });
    const bodies = made.bodies.map(b => ({ id: b.id, kind: b.kind, faces: b.faces.length, volume_mm3: b.volume_mm3 }));
    say(argv.includes('--json') ? JSON.stringify({ steps: made.steps, bodies, saved: out ? resolve(out) : null }, null, 2) + '\n'
        : `${made.steps} steps\n${bodies.map(b => `body ${b.id}: ${b.kind}, ${b.faces} faces, ${b.volume_mm3} mm3`).join('\n')}\n${out ? `saved ${resolve(out)}\n` : ''}`);
    process.exit(0);
} catch (e) {
    process.stderr.write(`replay: ${e?.message ?? e}\n`);
    process.exit(e?.step ? 1 : 2);
}
