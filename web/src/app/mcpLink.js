// The app's end of the MCP app link (web/mcp/appLink.js): with Preferences › MCP on, the app
// connects to the Witness 3D MCP server on this computer (ws://127.0.0.1:<port>/app), says which
// tools it offers, and runs the calls an AI client sends through the server on the open document.
// It keeps trying while the server is not running, backing off to a try every 10 s.

export const MCP_PORT = 8982;

/** The formats the export tool writes: CAD (exact) and mesh. */
export const EXPORT_FORMATS = ['step', 'iges', 'stl', 'obj', '3mf', 'glb'];

/** The tool groups Preferences › MCP can switch off, with what each holds. */
export const MCP_GROUPS = [
    { key: 'model', label: 'MODELLING', describe: 'every registry tool (Extrude, Fillet, Boolean, primitives, Move…), describe_model, measure, organize, import, export, set_material, undo, redo' },
    { key: 'labs', label: 'LABS SURFACING', describe: 'Seam Check, Seam Solver, G3 Blend, Class-A Fit, Patch Layout' },
    { key: 'view', label: 'VIEW AND SELECTION', describe: 'select, set_view, screenshot, render_shot (Rendered or Path traced PNG)' },
    { key: 'commands', label: 'COMMAND PALETTE', describe: 'list_commands and run_command: any command the palette (F) has' },
    { key: 'blueprint', label: 'BLUEPRINT', describe: 'blueprint_load, blueprint_views, blueprint_scale, blueprint_place: a sheet of views set to scale and put on its planes; trace_assist, trace_curve, curve_from_views: curves traced from the views; overlay_shot, outline_deviation: the model checked against the drawing' },
    { key: 'files', label: 'FILES', describe: 'headless only: open_step, save_step, new_model' },
];

/**
 * Keep a link open. `hello()` gives { app, document, tools }; `call(name, args)` resolves to an MCP
 * result { content, isError }; `onState(state)` hears 'connecting', 'connected' or 'waiting'.
 * Returns { stop(), refresh(), state }.
 */
export function connectMcp({ port = MCP_PORT, hello, call, onState = () => {}, WebSocketImpl = globalThis.WebSocket, setTimer = setTimeout, clearTimer = clearTimeout }) {
    let ws = null, stopped = false, delay = 500, timer = null, state = 'connecting';
    const set = s => { state = s; onState(s); };
    const open = () => {
        if (stopped) return;
        set('connecting');
        try { ws = new WebSocketImpl(`ws://127.0.0.1:${port}/app`); } catch { return later(); }
        ws.onopen = async () => { delay = 500; ws.send(JSON.stringify({ type: 'hello', ...(await hello()) })); set('connected'); };
        ws.onmessage = async ev => {
            let m;
            try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
            if (m.type !== 'call') return;
            let r;
            try { r = await call(m.name, m.arguments ?? {}); } catch (e) { r = { content: [{ type: 'text', text: String(e?.message ?? e) }], isError: true }; }
            if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'result', id: m.id, content: r.content, isError: !!r.isError }));
        };
        ws.onclose = () => { ws = null; later(); };
        ws.onerror = () => { /* onclose follows */ };
    };
    const later = () => {
        if (stopped) return;
        set('waiting');
        timer = setTimer(open, delay);
        delay = Math.min(10000, delay * 2);
    };
    open();
    return {
        get state() { return state; },
        /** The tools or document changed: tell the server. */
        async refresh() { if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'tools', ...(await hello()) })); },
        stop() { stopped = true; clearTimer(timer); try { ws?.close(); } catch { /* gone */ } ws = null; set('off'); },
    };
}

/** A tool result as MCP content: JSON text, or an image too. */
export function mcpResult(value, image = null) {
    const content = [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }];
    if (image) content.push({ type: 'image', data: image.replace(/^data:image\/png;base64,/, ''), mimeType: 'image/png' });
    return { content, isError: false };
}
export const mcpError = e => ({ content: [{ type: 'text', text: String(e?.message ?? e) }], isError: true });

/** Config for MCP clients, for Preferences › MCP: the server command at `server` (a path to web/mcp/server.mjs). */
export function clientConfigs({ server = '<path to Witness-3D>/web/mcp/server.mjs', port = MCP_PORT, groups = null } = {}) {
    const args = [server, ...(port !== MCP_PORT ? ['--port', String(port)] : []), ...(groups ? ['--tools', groups.join(',')] : [])];
    const json = { mcpServers: { 'witness-3d': { command: 'node', args } } };
    const q = a => (/[\s"]/.test(a) ? JSON.stringify(a) : a);
    return {
        claudeDesktop: JSON.stringify(json, null, 2),
        claudeCode: `claude mcp add witness-3d -- node ${args.map(q).join(' ')}`,
        // Cursor, Windsurf, LM Studio, Cline and most others read the same mcpServers shape.
        other: JSON.stringify(json, null, 2),
        // OpenAI's Codex CLI: ~/.codex/config.toml.
        codex: `[mcp_servers.witness-3d]\ncommand = "node"\nargs = ${JSON.stringify(args)}`,
        // Google's Gemini CLI: ~/.gemini/settings.json has the mcpServers shape too.
        gemini: JSON.stringify(json, null, 2),
        // VS Code (GitHub Copilot agent mode): .vscode/mcp.json names them "servers".
        vscode: JSON.stringify({ servers: { 'witness-3d': { type: 'stdio', command: 'node', args } } }, null, 2),
        http: `node ${[server, '--http', ...(port !== MCP_PORT ? ['--port', String(port)] : [])].map(q).join(' ')}\nURL http://127.0.0.1:${port}/mcp · header Authorization: Bearer <token it prints>\nclaude mcp add --transport http witness-3d http://127.0.0.1:${port}/mcp --header "Authorization: Bearer <token>"`,
    };
}
