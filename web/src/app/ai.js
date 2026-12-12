// AI text commands: a sentence in, one registered tool call out, which the app starts as an
// ordinary command with its live preview for the user to adjust and finish (or abort). The model
// can only name tools from the registry (tools.js); its arguments are checked there like typed
// values; nothing it sends is run as code. Requests go to the Claude API through the official SDK,
// with the user's own key, which never goes into the repo or a document.

import { schema } from './tools.js';

export const MODEL = 'claude-opus-5-5';

const SYSTEM = `You turn a CAD user's request into one call to a Witness 3D modelling tool.

Witness 3D is a solid modeller with Plasticity's tools and keys. Units are millimetres. Coordinates are the user's: x right, y back, z up. Each request comes with the current model inside <model> tags: the bodies with their faces and edges (named by ref), the drawn curves, what is selected, and the construction plane.

To answer a question about the model (a distance, a wall thickness, an angle, an area, a volume, a size), call measure with the faces, edges or bodies it is about (face_ref and edge_ref are the refs in <model>). You get its result back; then answer in one short sentence with the number and its unit, and call no other tool.

To change the model with one step, call exactly one modelling tool. For a job that needs two or more steps (for example a box, then a cylinder on it, then a boolean), call recipe with all the steps; the user sees the list and runs it. One modelling tool does not change the model yet: it starts that command with a live preview, which the user adjusts or confirms, so pick the most likely reading rather than asking. Name edges and faces by their refs from <model>. "The outer edges" of a body are all its edges; "the top edges" are those whose points all have the body's highest z; "vertical edges" run along z. When the selection already holds what the request refers to, act on it.

To group, rename, hide, show or lock bodies and curves, call organize. To give the user a file of bodies (STEP, IGES, STL, OBJ, 3MF, GLB), call export. For two or more of these in one request, call recipe.

When <model> has "waiting", that tool waits with a live preview and the values shown. To change it, call the same tool with the same edges, faces or bodies and only the values to change; the other values stay. A question does not change the tool that waits.
When <model> has "blueprint", a sheet with views of an object is loaded in the Blueprint panel. When the user gives a real size (for example the length of the car), call blueprint_scale with it; do not guess a size, the app measures the drawing. blueprint_views finds or sets the view rectangles; blueprint_place stands the views on their planes. To trace a line of the drawing, call trace_assist with rough sheet pixels first, then trace_curve with the points it returns; trace the same line in two views and call curve_from_views for the 3D curve. To check the model against the drawing, call outline_deviation for a view and say the numbers. To make a sheet through curves that cross as a grid, call network_surface with the curve ids each way; sections gives curves across at flat cuts.

If no tool can do what was asked, or the request is not about the model, do not call a tool; answer in one short sentence instead.`;

const r = v => Math.round(v * 100) / 100;

/**
 * The model as the AI sees it, in user coordinates (z up). `toUser` turns viewport points into
 * user ones. Large bodies list counts instead of every edge, so a request stays small.
 */
export function describe({ bodies, curves, hidden = [], context, toUser }) {
    const P = (a, i) => toUser([a[i], a[i + 1], a[i + 2]]).map(r);
    return {
        bodies: bodies.map(b => {
            const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
            for (let i = 0; i < b.positions.length; i += 3) P(b.positions, i).forEach((c, k) => { lo[k] = Math.min(lo[k], c); hi[k] = Math.max(hi[k], c); });
            const out = { id: b.id, hidden: hidden.includes(b.id), volume: r(b.volume), box: { min: lo, max: hi } };
            out.faces = b.facePlanes.map((p, n) => p
                ? { ref: b.faceRefs?.[n], normal: toUser(p.normal).map(r), point: toUser(p.origin).map(r) }
                : { ref: b.faceRefs?.[n], curved: true });
            if (b.edges.length <= 400) out.edges = b.edges.map((e, n) => {
                let length = 0;
                for (let i = 3; i < e.length; i += 3) length += Math.hypot(e[i] - e[i - 3], e[i + 1] - e[i - 2], e[i + 2] - e[i - 1]);
                const edge = { ref: b.edgeRefs?.[n], from: P(e, 0), to: P(e, e.length - 3), length: r(length) };
                if (e.length > 6) { edge.curved = true; edge.middle = P(e, Math.floor(e.length / 6) * 3); }
                return edge;
            });
            else out.edgeCount = b.edges.length;
            return out;
        }),
        curves: curves.map(c => ({ id: c.id, kind: c.kind, closed: c.kind === 'circle' || !!c.closed })),
        selection: context,
    };
}

/**
 * The Messages API request for `prompt` against the model `described`. `tools` are read-only tools
 * offered beside the registry (measure); `history` is the turns after the request (a measure call
 * and its result), so the model can answer from them.
 */
export function request(prompt, described, { tools = [], history = [] } = {}) {
    return {
        model: MODEL,
        max_tokens: 16000,
        // A safety decline is re-run on a fallback model instead of coming back empty.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: SYSTEM,
        tools: [...schema(), ...tools],
        tool_choice: { type: 'auto', disable_parallel_tool_use: true },
        messages: [{ role: 'user', content: `<model>${JSON.stringify(described)}</model>\n\n${prompt}` }, ...history],
    };
}

/** A request of the blueprint job (blueprintJob.js): its own system text, tools and turns. */
export function jobRequest({ system, tools, messages }) {
    return { model: MODEL, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort: 'medium' }, system, tools, tool_choice: { type: 'auto', disable_parallel_tool_use: true }, messages };
}

/** The tool call in a reply as { tool, args, text }, or { text } when there is none. */
export function reply(message) {
    if (message.stop_reason === 'refusal') return { text: 'The model declined that request.' };
    const text = message.content.filter(b => b.type === 'text').map(b => b.text).join(' ').trim();
    const call = message.content.find(b => b.type === 'tool_use');
    if (call) return { tool: call.name, args: call.input ?? {}, text };
    if (message.stop_reason === 'max_tokens') return { text: 'The reply was cut off; try a shorter request.' };
    return { text: text || 'No command came back.' };
}

/**
 * Send requests to Claude with the official SDK and the user's key. Loaded only when first used.
 * `send(body, { signal })`; `model` replaces the request's model. Other models: aiProviders.js.
 */
export async function claude(apiKey, model = MODEL) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    // The key is the user's own and stays on their machine; the app is the only client.
    const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    return (body, { signal } = {}) => client.beta.messages.create({ ...body, model: model || body.model }, signal ? { signal } : undefined);
}
