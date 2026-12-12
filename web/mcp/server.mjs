#!/usr/bin/env node
// Witness 3D as an MCP server. Add it to Claude Desktop, Claude Code or any MCP client as a command
// (stdio, the default), or run it with --http and give the client its URL. See docs/mcp.md, and
// Preferences › MCP in the app for ready-made config.
//
//   node web/mcp/server.mjs [--port 8982] [--tools model,labs,files,view,commands,blueprint] [--no-app]
//   node web/mcp/server.mjs --http [--port 8982] [--token <secret>]
//
// The app link listens on 127.0.0.1:<port>; with Preferences › MCP on, the running app connects to
// it and the tools act on its open document. Anything the kernel prints goes to stderr so stdout
// stays JSON.

import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';

const out = process.stdout.write.bind(process.stdout);
const log = (...a) => process.stderr.write(a.join(' ') + '\n');
console.log = console.info = console.warn = console.debug = log;
process.stdout.write = (chunk, ...rest) => process.stderr.write(chunk, ...rest);

const argv = process.argv.slice(2);
const flag = name => argv.includes(`--${name}`);
const value = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt; };

const { createWitnessMcp, GROUPS, SERVER_INFO } = await import('./witnessMcp.js');
const { startAppLink, DEFAULT_PORT } = await import('./appLink.js');

const port = Number(value('port', process.env.WITNESS_MCP_PORT ?? DEFAULT_PORT));
const groups = value('tools', GROUPS.join(',')).split(',').map(s => s.trim()).filter(g => GROUPS.includes(g));
const http = flag('http');
const token = http ? (value('token', process.env.WITNESS_MCP_TOKEN) ?? randomBytes(18).toString('base64url')) : null;

let mcp = null;
const send = msg => { if (!http) out(JSON.stringify(msg) + '\n'); };
let link = null;
if (!flag('no-app')) {
    try {
        link = await startAppLink({
            port, onChange: () => mcp?.changed(), token,
            mcp: http ? { handle: m => mcp.handle(m) } : null,
            info: { version: SERVER_INFO.version, groups },
        });
        log(`witness-3d: app link on 127.0.0.1:${link.port}${http ? `, MCP at http://127.0.0.1:${link.port}/mcp` : ''}`);
        if (http && !value('token', process.env.WITNESS_MCP_TOKEN)) log(`witness-3d: token ${token} (send it as Authorization: Bearer <token>)`);
    } catch (e) {
        if (http) { log(`witness-3d: cannot listen on ${port}: ${e.message}`); process.exit(1); }
        log(`witness-3d: port ${port} is taken (${e.code ?? e.message}); running headless without the app`);
    }
}
mcp = createWitnessMcp({ link, groups, notify: send });

if (!http) {
    let queue = Promise.resolve();
    const rl = createInterface({ input: process.stdin });
    rl.on('line', line => {
        if (!line.trim()) return;
        queue = queue.then(async () => {
            let msg;
            try { msg = JSON.parse(line); } catch { return out(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'not JSON' } }) + '\n'); }
            const reply = await mcp.handle(msg).catch(e => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32603, message: String(e?.message ?? e) } }));
            if (reply) out(JSON.stringify(reply) + '\n');
        });
    });
    // The client closing stdin ends the server (and frees the port for the next one).
    rl.on('close', () => queue.then(() => { link?.close(); process.exit(0); }));
}
