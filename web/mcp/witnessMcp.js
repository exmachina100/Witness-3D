// Witness 3D as an MCP server (Model Context Protocol): any MCP client, so Claude Desktop, Claude
// Code, Cursor, ChatGPT's connectors or another model's agent, builds and edits models with it. The
// client brings the model, so no API key is needed here.
//
// Two ways it works, switched on its own as the app comes and goes (tools/list_changed tells the
// client):
//   attached  the running app (browser or desktop) is connected through the app link (appLink.js):
//             every tool in the app's registry, the command palette, selection, view, screenshots
//             and the LABS tools act on the open document, each change one undo step in its history.
//   headless  nothing attached: modelling, LABS and file tools on a model of the server's own
//             (LocalBackend on the browser build's kernel), opened from and saved to STEP files.
//
// `createWitnessMcp()` answers one JSON-RPC message at a time (test/witnessMcp.test.js); server.mjs
// wires it to stdio and the app link.

import { LABS_TOOLS, labsSession } from '../src/labsTools.js';
import { loadKernel } from '../src/Kernel.js';
import { FILE_TOOLS } from './labsMcp.js';
import { MODEL_TOOLS } from './headlessTools.js';

import { readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { MEASURE_DESCRIPTION, MEASURE_SCHEMA, measure } from '../src/measureTool.js';
import { EXPORT_FORMATS } from '../src/app/mcpLink.js';
import { createRecorder, readRecipe } from './recipe.js';

export const SERVER_INFO = { name: 'witness-3d', version: '0.3.0' };
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

/** Tool groups, as Preferences › MCP and `--tools` name them. */
export const GROUPS = ['model', 'labs', 'files', 'view', 'commands', 'blueprint'];

const describeTool = MODEL_TOOLS.find(t => t.name === 'describe_model');
const fileTools = FILE_TOOLS.map(t => t.name !== 'open_step' ? t : {
    ...t,
    async run(s, a) { await t.run(s, a); return describeTool.run(s, {}); },
});
fileTools.push({
    name: 'new_model',
    description: 'Start an empty model, dropping what is open (headless only).',
    input_schema: { type: 'object', properties: {} },
    async run(s) {
        const { LocalBackend } = await import('../src/app/LocalBackend.js');
        s.backend = new LocalBackend({ seed: 'empty' });
        s.steps = 0; s.log = []; s.scene = [];
        return { bodies: [] };
    },
}, {
    name: 'redo',
    description: 'Redo the last undone change.',
    input_schema: { type: 'object', properties: {} },
    async run(s) { const list = await s.backend.redo(); s.show(list); return { bodies: list.map(b => b.id) }; },
});

const EXPORT_EXT = { stp: 'step', igs: 'iges' };
fileTools.push({
    name: 'import',
    description: 'Add a STEP or IGES file (absolute path) to the model: a body for each solid or sheet of a STEP file. One undo step. IGES needs a kernel build that reads it. (open_step replaces the model instead. With the app attached, import also reads DXF, SVG, STL, 3MF, FBX and OBJ.)',
    input_schema: { type: 'object', properties: { path: { type: 'string', description: 'absolute path of the file' } }, required: ['path'] },
    async run(s, a) {
        const path = resolve(a.path), bytes = new Uint8Array(await readFile(path));
        const before = new Set(s.scene.map(b => b.id));
        let r;
        if (/\.(step|stp)$/i.test(path)) r = await s.backend.importStepData(bytes);
        else if (/\.(igs|iges)$/i.test(path)) r = await s.backend.importIGESData(bytes);
        else throw new Error('headless import reads STEP and IGES; attach the app for DXF, SVG and mesh files');
        await s.committed(r.scene, 'import', r.id);
        return { imported: basename(path), made: r.scene.map(b => b.id).filter(id => !before.has(id)) };
    },
}, {
    name: 'export',
    description: `Write bodies to a file (absolute path). The format comes from format or the extension of path: ${EXPORT_FORMATS.join(', ')}. Without bodies, every body goes in one file.`,
    input_schema: { type: 'object', properties: { path: { type: 'string' }, format: { type: 'string', enum: EXPORT_FORMATS }, bodies: { type: 'array', items: { type: 'integer' }, description: 'body ids' } }, required: ['path'] },
    async run(s, a) {
        const path = resolve(a.path), ext = path.split('.').pop().toLowerCase();
        const format = EXPORT_EXT[a.format ?? ext] ?? String(a.format ?? ext).toLowerCase();
        if (!EXPORT_FORMATS.includes(format)) throw new Error(`format must be one of ${EXPORT_FORMATS.join(', ')}; "${format}" is not`);
        const ids = a.bodies?.length ? a.bodies : s.scene.map(b => b.id);
        for (const id of ids) if (!s.scene.some(b => b.id === id)) throw new Error(`there is no body ${id}`);
        if (!ids.length) throw new Error('the model is empty; there is nothing to export');
        let data, triangles;
        if (format === 'step' || format === 'iges') data = s.backend.exportData(ids, format);
        else {
            const { toObj, toStl, toGlb, to3mf } = await import('../src/meshExport.js');
            const meshes = (await s.backend.meshBodies(ids, {})).map(m => ({ name: `BODY ${m.id}`, sheet: !!s.scene.find(b => b.id === m.id)?.sheet, positions: m.positions, indices: m.indices }));
            triangles = meshes.reduce((n, m) => n + m.indices.length / 3, 0);
            data = { obj: toObj, stl: toStl, glb: toGlb, '3mf': to3mf }[format](meshes);
        }
        await writeFile(path, data);
        return { saved: path, format, bodies: ids, bytes: data.length, ...(triangles !== undefined && { triangles }) };
    },
});
const MEASURE_TOOL = {
    name: 'measure',
    description: MEASURE_DESCRIPTION,
    input_schema: MEASURE_SCHEMA,
    async run(s, a) { return measure(s.scene.length ? s.scene : (await s.backend.bodies?.()) ?? [], a); },
};

// The recipe tools need the session's recorder and the other tools: createWitnessMcp fills `run`.
const RECIPE_TOOLS = [
    {
        name: 'save_recipe',
        description: 'Write the recipe of this headless session to a JSON file (absolute path): every model-changing tool call in order, with faces and edges by ref. run_recipe or `node web/mcp/replay.mjs` makes the same model from it.',
        input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
    {
        name: 'run_recipe',
        description: 'Start an empty model and run a recipe file (absolute path) step by step. Stops at the first step that fails and says which and why. Returns the bodies as describe_model does.',
        input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
];

/** The headless tools, each with its group. */
export const HEADLESS_TOOLS = [
    ...MODEL_TOOLS.map(t => ({ ...t, group: 'model' })),
    { ...MEASURE_TOOL, group: 'model' },
    ...LABS_TOOLS.filter(t => t.name !== 'describe_model').map(t => ({ ...t, group: t.name === 'undo_last' ? 'model' : 'labs' })),
    ...fileTools.map(t => ({ ...t, group: t.name === 'redo' ? 'model' : 'files' })),
    ...RECIPE_TOOLS.map(t => ({ ...t, group: 'files' })),
];

const STATUS_TOOL = {
    name: 'witness_status',
    description: 'Say whether the Witness 3D app is attached (tools act on its open document) or the server is headless (tools act on its own model, opened from STEP files), and what to do next.',
    inputSchema: { type: 'object', properties: {} },
};

const INSTRUCTIONS = `Witness 3D, a CAD modeller with Plasticity's tools. Units are millimetres; coordinates x right, y back, z up.
Start with describe_model to find body ids and face and edge numbers or refs; check results with describe_model again (and screenshot when the app is attached).
Attached to the app, each registry tool starts the command as a user would and keeps it (one undo step) unless the app asks the user to confirm; run_command runs any palette command by its id (list_commands).
measure answers questions about the model (distance, angle, area, volume, size); import and export read and write files by their extension. Attached, organize groups, renames, hides and locks.
Headless, tools act on the server's own model: open_step or build from primitives, then save_step. save_recipe writes the steps so run_recipe can make the model again.
LABS surfacing targets: gap 0.001 mm, angle 0.05 deg, G2 0.5 %, fit 0.05 mm; seam_check before and after any surfacing change.`;

/**
 * A server. `link` is the app link (or null: headless only); `groups` limits the tools by group;
 * `notify(message)` sends a notification to the client (tools/list_changed).
 */
export function createWitnessMcp({ backend = null, link = null, groups = GROUPS, notify = () => {} } = {}) {
    let session = null;
    const recorder = createRecorder();
    /** One headless tool call, noted in the recipe when it changed the model. */
    async function run(name, args) {
        if (name === 'save_recipe') {
            const path = resolve(args.path), recipe = recorder.recipe();
            await writeFile(path, JSON.stringify(recipe, null, 2) + '\n');
            return { saved: path, steps: recipe.steps.length };
        }
        if (name === 'run_recipe') {
            const steps = readRecipe(await readFile(resolve(args.path), 'utf8'));
            await run('new_model', {});
            for (const [i, step] of steps.entries()) {
                if (step.tool === 'run_recipe' || step.tool === 'save_recipe') throw new Error(`step ${i + 1}: a recipe cannot run ${step.tool}`);
                try { await run(step.tool, step.args); }
                catch (e) { throw new Error(`step ${i + 1} (${step.tool}) failed: ${e?.message ?? e}; the ${i} step${i === 1 ? '' : 's'} before it ran`); }
            }
            return { steps: steps.length, ...(await describeTool.run(session, {})) };
        }
        const t = HEADLESS_TOOLS.find(x => x.name === name);
        if (!t || !allowed(t)) throw new Error(`no tool called ${name}`);
        const before = recorder.mark(session);
        const result = await t.run(session, args);
        recorder.note(name, args, before, session);
        return result;
    }
    const ready = (async () => {
        await loadKernel();
        if (!backend) { const { LocalBackend } = await import('../src/app/LocalBackend.js'); backend = new LocalBackend({ seed: 'empty' }); }
        session = labsSession(backend, { scene: backend.bodies?.() ?? [] });
    })();
    const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
    const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
    const allowed = t => !t.group || groups.includes(t.group);
    const attached = () => !!link?.connected;

    function tools() {
        const list = attached()
            ? link.tools.filter(allowed).map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema ?? { type: 'object', properties: {} } }))
            : HEADLESS_TOOLS.filter(allowed).map(t => ({ name: t.name, description: t.description, inputSchema: t.input_schema }));
        return [STATUS_TOOL, ...list];
    }
    function status() {
        if (attached()) return { mode: 'attached', app: link.app.app, document: link.app.document, tools: tools().length - 1, next: 'Tools act on the open document in the app. Call describe_model.' };
        return {
            mode: 'headless', tools: tools().length - 1,
            app_link: link ? `waiting for the app on 127.0.0.1:${link.port} (Preferences › MCP › Connect)` : 'off (another server may hold the port)',
            next: 'Tools act on the server\'s own model: open_step, or make bodies with box/cylinder/sphere; save_step to write it.',
        };
    }
    /** The app came or went, or changed its tools. */
    function changed() { notify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }); }

    async function handle(msg) {
        const { id, method, params = {} } = msg ?? {};
        const note = id === undefined || id === null;
        if (method === 'initialize') {
            const asked = params.protocolVersion;
            return ok(id, {
                protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
                capabilities: { tools: { listChanged: true } },
                serverInfo: SERVER_INFO,
                instructions: INSTRUCTIONS,
            });
        }
        if (note) return null;
        if (method === 'ping') return ok(id, {});
        if (method === 'tools/list') return ok(id, { tools: tools() });
        if (method === 'tools/call') {
            const name = params.name, args = params.arguments ?? {};
            if (name === STATUS_TOOL.name) return ok(id, { content: [{ type: 'text', text: JSON.stringify(status()) }], isError: false });
            if (attached()) {
                const t = link.tools.find(x => x.name === name);
                if (!t || !allowed(t)) return fail(id, -32602, `no tool called ${name}`);
                // The app has no file system (a browser page): the server reads and writes the files.
                try {
                    if (name === 'import') {
                        const path = resolve(String(args.path ?? ''));
                        const data = await readFile(path);
                        return ok(id, await link.call(name, { path, name: basename(path), data: data.toString('base64') }));
                    }
                    if (name === 'blueprint_load') {
                        const path = resolve(String(args.path ?? ''));
                        const data = await readFile(path);
                        return ok(id, await link.call(name, { name: basename(path), data: data.toString('base64') }));
                    }
                    if (name === 'export') {
                        const path = resolve(String(args.path ?? ''));
                        const r = await link.call(name, { ...args, path });
                        let j = null;
                        try { j = JSON.parse(r.content?.[0]?.text); } catch { /* an error text */ }
                        if (r.isError || typeof j?.base64 !== 'string') return ok(id, r);
                        const bytes = Buffer.from(j.base64, 'base64');
                        await writeFile(path, bytes);
                        delete j.base64;
                        return ok(id, { content: [{ type: 'text', text: JSON.stringify({ saved: path, bytes: bytes.length, ...j }) }], isError: false });
                    }
                } catch (e) { return ok(id, { content: [{ type: 'text', text: String(e?.message ?? e) }], isError: true }); }
                return ok(id, await link.call(name, args));
            }
            await ready;
            const t = HEADLESS_TOOLS.find(x => x.name === name);
            if (!t || !allowed(t)) {
                const hint = link ? ' (it needs the app: turn on Preferences › MCP in Witness 3D)' : '';
                return fail(id, -32602, `no tool called ${name}${hint}`);
            }
            try { return ok(id, { content: [{ type: 'text', text: JSON.stringify(await run(name, args)) }], isError: false }); }
            catch (e) { return ok(id, { content: [{ type: 'text', text: String(e?.message ?? e) }], isError: true }); }
        }
        return fail(id, -32601, `no method ${method}`);
    }
    return { handle, ready, changed, tools, status, session: () => session, recipe: () => recorder.recipe() };
}
