// The app link: a small local HTTP server (127.0.0.1 only) that the running Witness 3D app, browser
// or desktop, connects to over a WebSocket when Preferences › MCP is on. While it is connected the
// MCP tools act on the app's open document, with its whole tool set; without it the server works
// headless on its own model.
//
//   GET  /status   what is connected (Preferences shows it; no model data, open to any page)
//   WS   /app      the app: it says hello with its tool list, then answers calls
//   POST /mcp      MCP over Streamable HTTP, for clients that take a URL instead of a command
//                  (only with --http; needs the token, and refuses browser pages by their Origin)
//
// Messages on /app, one JSON object per frame:
//   app → server  { type: 'hello', app: 'browser'|'desktop', document, tools: [{ name, description, inputSchema, group }] }
//                 { type: 'tools', tools }         the tool list changed (Preferences › MCP)
//                 { type: 'result', id, content, isError }
//   server → app  { type: 'call', id, name, arguments }

import { createServer } from 'node:http';
import { upgrade } from './ws.js';

export const DEFAULT_PORT = 8982;
const CALL_TIMEOUT = 10 * 60 * 1000;

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

/**
 * Start the link on `port`. `onChange()` runs when the app connects, leaves or changes its tools;
 * `mcp` (optional) answers POST /mcp. Resolves to the link, or rejects when the port is taken.
 */
export function startAppLink({ port = DEFAULT_PORT, host = '127.0.0.1', onChange = () => {}, mcp = null, token = null, info = {} } = {}) {
    let app = null, next = 1;
    const waiting = new Map();
    const drop = why => {
        for (const [, w] of waiting) { clearTimeout(w.timer); w.resolve({ content: [{ type: 'text', text: why }], isError: true }); }
        waiting.clear();
    };
    const link = {
        get connected() { return !!app?.hello; },
        get app() { return app?.hello ? { app: app.hello.app, document: app.hello.document ?? null } : null; },
        get tools() { return app?.hello?.tools ?? []; },
        port,
        /** Run a tool in the app; resolves to an MCP tools/call result. */
        call(name, args) {
            if (!link.connected) return Promise.resolve({ content: [{ type: 'text', text: 'the app is not connected' }], isError: true });
            const id = next++;
            return new Promise(resolve => {
                const timer = setTimeout(() => { waiting.delete(id); resolve({ content: [{ type: 'text', text: `${name} took longer than ${CALL_TIMEOUT / 60000} minutes; it may still be running in the app` }], isError: true }); }, CALL_TIMEOUT);
                waiting.set(id, { resolve, timer });
                app.conn.send(JSON.stringify({ type: 'call', id, name, arguments: args ?? {} }));
            });
        },
        close() { app?.conn.close(); server.close(); },
    };

    const server = createServer(async (req, res) => {
        if (!LOCAL_HOST.test(req.headers.host ?? '')) { res.writeHead(403).end(); return; } // DNS rebinding
        const url = new URL(req.url, 'http://local');
        if (req.method === 'OPTIONS' && url.pathname === '/status') {
            res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-private-network': 'true', 'access-control-allow-methods': 'GET' }).end();
            return;
        }
        if (url.pathname === '/status') {
            res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-private-network': 'true', 'cache-control': 'no-store' });
            res.end(JSON.stringify({ name: 'witness-3d', ...info, http: !!mcp, app: link.app }));
            return;
        }
        if (url.pathname === '/mcp' && mcp) {
            // Browsers send an Origin; MCP clients don't. A page in a browser must not drive the model.
            if (req.headers.origin) { res.writeHead(403).end('browser pages may not use this endpoint'); return; }
            if (token && req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401, { 'www-authenticate': 'Bearer' }).end(); return; }
            if (req.method === 'GET') { res.writeHead(405, { allow: 'POST' }).end(); return; }
            if (req.method === 'DELETE') { res.writeHead(200).end(); return; }
            if (req.method !== 'POST') { res.writeHead(405).end(); return; }
            let body = '';
            for await (const chunk of req) body += chunk;
            let msg;
            try { msg = JSON.parse(body); } catch { res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'not JSON' } })); return; }
            const batch = Array.isArray(msg) ? msg : [msg];
            const replies = (await Promise.all(batch.map(m => mcp.handle(m).catch(e => ({ jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32603, message: String(e?.message ?? e) } }))))).filter(Boolean);
            if (!replies.length) { res.writeHead(202).end(); return; }
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify(Array.isArray(msg) ? replies : replies[0]));
            return;
        }
        res.writeHead(404).end();
    });
    server.on('upgrade', (req, socket) => {
        const url = new URL(req.url, 'http://local');
        if (url.pathname !== '/app' || !LOCAL_HOST.test(req.headers.host ?? '')) { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
        // One app at a time: a newer window takes over.
        if (app) { drop('the app reconnected'); app.conn.close(); }
        const me = { hello: null, conn: null };
        me.conn = upgrade(req, socket, {
            onText(text) {
                let m;
                try { m = JSON.parse(text); } catch { return; }
                if (m.type === 'hello') { me.hello = { app: m.app, document: m.document, tools: Array.isArray(m.tools) ? m.tools : [] }; onChange(); }
                else if (m.type === 'tools' && me.hello) { me.hello.tools = Array.isArray(m.tools) ? m.tools : []; if (m.document !== undefined) me.hello.document = m.document; onChange(); }
                else if (m.type === 'document' && me.hello) me.hello.document = m.document;
                else if (m.type === 'result') {
                    const w = waiting.get(m.id);
                    if (!w) return;
                    waiting.delete(m.id);
                    clearTimeout(w.timer);
                    w.resolve({ content: Array.isArray(m.content) ? m.content : [{ type: 'text', text: String(m.content ?? '') }], isError: !!m.isError });
                }
            },
            onClose() {
                if (app !== me) return;
                app = null;
                drop('the app closed the connection');
                onChange();
            },
        });
        if (me.conn) app = me;
    });
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => { server.off('error', reject); link.port = server.address().port; resolve(link); });
    });
}
