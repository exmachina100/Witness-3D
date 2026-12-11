// AI connections for the Ask box and the LABS agent: Claude, any OpenAI-compatible API (OpenAI,
// OpenRouter, Gemini, Mistral, Groq and others) or a model on this computer (Ollama, LM Studio,
// llama.cpp, vLLM, Jan). The app writes each request in the Claude Messages shape (ai.js,
// labsAgent.js); for the other connections `toChat` turns it into a chat-completions request and
// `fromChat` turns the answer back, so the callers stay the same for every model. Keys are the
// user's own and never go into the repo or a document.

/** The connections, in the order the Ask box shows them. `key`: the API needs one. */
export const PROVIDERS = [
    { id: 'claude', label: 'CLAUDE', key: true, url: '', model: 'claude-opus-5-5' },
    { id: 'openai', label: 'OPENAI API', key: true, url: 'https://api.openai.com/v1', model: '' },
    { id: 'local', label: 'LOCAL', key: false, url: 'http://127.0.0.1:11434/v1', model: '' },
];
export const providerOf = id => PROVIDERS.find(p => p.id === id) ?? PROVIDERS[0];

/** Where local model servers listen by default, for Discover. */
export const LOCAL_SERVERS = [
    { name: 'OLLAMA', url: 'http://127.0.0.1:11434/v1' },
    { name: 'LM STUDIO', url: 'http://127.0.0.1:1234/v1' },
    { name: 'LLAMA.CPP', url: 'http://127.0.0.1:8080/v1' },
    { name: 'VLLM', url: 'http://127.0.0.1:8000/v1' },
    { name: 'JAN', url: 'http://127.0.0.1:1337/v1' },
];

/** The connection the preferences (prefs.ai) name: { id, label, key, url, model }. */
export function connection(ai = {}) {
    const p = providerOf(ai.provider);
    const clean = u => String(u || '').trim().replace(/\/+$/, '');
    if (p.id === 'claude') return { ...p, model: ai.claudeModel || p.model };
    if (p.id === 'openai') return { ...p, url: clean(ai.openaiUrl) || p.url, model: ai.openaiModel || '' };
    return { ...p, url: clean(ai.localUrl) || p.url, model: ai.localModel || '' };
}

const textOf = content => (typeof content === 'string' ? content : (content ?? []).filter(b => b.type === 'text').map(b => b.text).join('\n'));

/** A Messages request as a chat-completions request. */
export function toChat(body) {
    const messages = [];
    if (body.system) messages.push({ role: 'system', content: body.system });
    for (const m of body.messages ?? []) {
        if (typeof m.content === 'string') { messages.push({ role: m.role, content: m.content }); continue; }
        if (m.role === 'assistant') {
            const calls = m.content.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
            const out = { role: 'assistant', content: textOf(m.content) || null };
            if (calls.length) out.tool_calls = calls;
            messages.push(out);
            continue;
        }
        // A user turn: tool results first (each its own message), then the text and pictures.
        const rest = [];
        for (const b of m.content) {
            if (b.type === 'tool_result') {
                const pictures = Array.isArray(b.content) ? b.content.filter(c => c.type === 'image') : [];
                const text = textOf(b.content) || (pictures.length ? 'The picture follows.' : '');
                messages.push({ role: 'tool', tool_call_id: b.tool_use_id, content: b.is_error ? `Error: ${text}` : text });
                rest.push(...pictures);
            } else rest.push(b);
        }
        const parts = rest.map(b => (b.type === 'image'
            ? { type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } }
            : { type: 'text', text: b.text ?? '' }));
        if (parts.length) messages.push({ role: 'user', content: parts.every(p => p.type === 'text') ? parts.map(p => p.text).join('\n') : parts });
    }
    const out = { model: body.model, messages };
    if (body.tools?.length) {
        out.tools = body.tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema ?? { type: 'object', properties: {} } } }));
        out.tool_choice = 'auto';
    }
    return out;
}

/** The first JSON object in `text` that names one of `tools`, as { name, input }: small local models often write the call as text. */
function callInText(text, tools) {
    const names = new Set((tools ?? []).map(t => t.name));
    for (let from = text.indexOf('{'); from >= 0; from = text.indexOf('{', from + 1)) {
        let depth = 0, inString = false;
        for (let i = from; i < text.length; i++) {
            const ch = text[i];
            if (inString) { if (ch === '\\') i++; else if (ch === '"') inString = false; continue; }
            if (ch === '"') inString = true;
            else if (ch === '{') depth++;
            else if (ch === '}' && --depth === 0) {
                try {
                    const o = JSON.parse(text.slice(from, i + 1));
                    const name = o.name ?? o.tool ?? o.function?.name;
                    let input = o.arguments ?? o.args ?? o.parameters ?? o.input ?? o.function?.arguments ?? {};
                    if (typeof input === 'string') input = JSON.parse(input);
                    if (names.has(name) && input && typeof input === 'object') return { name, input };
                } catch { /* not a call */ }
                break;
            }
        }
    }
    return null;
}

/** A chat-completions answer as a Messages reply: { content, stop_reason }. `tools` are the request's. */
export function fromChat(json, tools = []) {
    const choice = json?.choices?.[0], msg = choice?.message ?? {};
    // Reasoning models that run locally put their thoughts in <think> tags: not part of the answer.
    const text = (typeof msg.content === 'string' ? msg.content : textOf(msg.content)).replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const content = [];
    const calls = (msg.tool_calls ?? []).filter(c => c.function?.name);
    if (text && !(calls.length === 0 && callInText(text, tools))) content.push({ type: 'text', text });
    calls.forEach((c, i) => {
        let input = c.function.arguments ?? {};
        if (typeof input === 'string') { try { input = input.trim() ? JSON.parse(input) : {}; } catch { input = {}; } }
        content.push({ type: 'tool_use', id: c.id ?? `call_${i}`, name: c.function.name, input });
    });
    if (!calls.length && text) {
        const c = callInText(text, tools);
        if (c) content.push({ type: 'tool_use', id: 'call_0', ...c });
    }
    const used = content.some(b => b.type === 'tool_use');
    const stop_reason = used ? 'tool_use' : choice?.finish_reason === 'length' ? 'max_tokens' : choice?.finish_reason === 'content_filter' ? 'refusal' : 'end_turn';
    return { role: 'assistant', content, stop_reason };
}

/** An error from a reply that is not 2xx, with `status` as the SDK's errors have. */
async function httpError(res) {
    let message = '';
    try { const j = await res.json(); message = j?.error?.message ?? (typeof j?.error === 'string' ? j.error : ''); } catch { /* no JSON */ }
    const e = new Error(message || `the AI server answered ${res.status}`);
    e.status = res.status;
    return e;
}

/**
 * A sender for an OpenAI-compatible API: `send(body, { signal })` takes a Messages request and
 * resolves to a Messages reply. `model` replaces the request's model.
 */
export function chatSender({ url, key = '', model, fetchImpl = globalThis.fetch }) {
    return async (body, { signal } = {}) => {
        if (!model) throw new Error('set the model name first');
        const res = await fetchImpl(`${url}/chat/completions`, {
            method: 'POST', signal,
            headers: { 'Content-Type': 'application/json', ...(key && { Authorization: `Bearer ${key}` }) },
            body: JSON.stringify(toChat({ ...body, model })),
        });
        if (!res.ok) throw await httpError(res);
        return fromChat(await res.json(), body.tools);
    };
}

/** The model names an OpenAI-compatible server offers (GET <url>/models), [] when it does not answer in time. */
export async function listModels({ url, key = '', fetchImpl = globalThis.fetch, timeout = 1500 }) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout);
    try {
        const res = await fetchImpl(`${url}/models`, { signal: stop.signal, headers: key ? { Authorization: `Bearer ${key}` } : {} });
        if (!res.ok) return [];
        const j = await res.json();
        return (j?.data ?? j?.models ?? []).map(m => m.id ?? m.name).filter(Boolean);
    } catch { return []; } finally { clearTimeout(timer); }
}

/** Discover: the local model servers that answer now, each { name, url, models }. `extra` is one more URL to try first. */
export async function discover({ fetchImpl = globalThis.fetch, extra = '', timeout = 1500 } = {}) {
    const list = [...(extra && !LOCAL_SERVERS.some(s => s.url === extra) ? [{ name: 'CUSTOM', url: extra }] : []), ...LOCAL_SERVERS];
    const found = await Promise.all(list.map(async s => ({ ...s, models: await listModels({ url: s.url, fetchImpl, timeout }) })));
    return found.filter(s => s.models.length);
}
