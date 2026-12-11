import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROVIDERS, chatSender, connection, discover, fromChat, listModels, toChat } from '../src/app/aiProviders.js';
import { request, reply } from '../src/app/ai.js';
import { defaultPrefs, setPref } from '../src/app/prefs.js';

const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });

test('the connection comes from the preferences, Claude by default', () => {
    let p = defaultPrefs();
    assert.deepEqual(PROVIDERS.map(x => x.id), ['claude', 'openai', 'local']);
    assert.equal(connection(p.ai).id, 'claude');
    assert.equal(connection(p.ai).model, 'claude-opus-5-5');
    p = setPref(setPref(setPref(p, 'ai', 'provider', 'local'), 'ai', 'localUrl', 'http://127.0.0.1:1234/v1/'), 'ai', 'localModel', 'qwen3');
    assert.deepEqual(connection(p.ai), { id: 'local', label: 'LOCAL', key: false, url: 'http://127.0.0.1:1234/v1', model: 'qwen3' });
    assert.equal(connection({ provider: 'openai' }).url, 'https://api.openai.com/v1');
});

test('an Ask request becomes a chat-completions request with the same tools', () => {
    const body = request('round the top edges by 4 mm', { bodies: [] });
    const chat = toChat({ ...body, model: 'gpt-x' });
    assert.equal(chat.model, 'gpt-x');
    assert.equal(chat.messages[0].role, 'system');
    assert.match(chat.messages[1].content, /round the top edges/);
    assert.equal(chat.tools.length, body.tools.length);
    assert.deepEqual(Object.keys(chat.tools[0]), ['type', 'function']);
    assert.equal(chat.tools[0].function.parameters, body.tools[0].input_schema);
    assert.equal(chat.tool_choice, 'auto');
    // Claude-only fields do not go to other APIs.
    for (const k of ['betas', 'fallbacks', 'output_config', 'system', 'max_tokens']) assert.ok(!(k in chat), k);
});

test('an agent conversation keeps its tool calls, results and pictures', () => {
    const chat = toChat({ model: 'm', messages: [
        { role: 'user', content: 'fix the seam' },
        { role: 'assistant', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Measuring.' }, { type: 'tool_use', id: 'a', name: 'seam_check', input: { body: 1 } }, { type: 'tool_use', id: 'b', name: 'capture_view', input: {} }] },
        { role: 'user', content: [
            { type: 'tool_result', tool_use_id: 'a', content: '{"gap":0.2}' },
            { type: 'tool_result', tool_use_id: 'b', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }] },
            { type: 'tool_result', tool_use_id: 'c', is_error: true, content: 'no body 9' },
        ] },
    ] });
    assert.deepEqual(chat.messages.map(m => m.role), ['user', 'assistant', 'tool', 'tool', 'tool', 'user']);
    assert.deepEqual(chat.messages[1].tool_calls[0], { id: 'a', type: 'function', function: { name: 'seam_check', arguments: '{"body":1}' } });
    assert.equal(chat.messages[2].content, '{"gap":0.2}');
    assert.equal(chat.messages[4].content, 'Error: no body 9');
    assert.equal(chat.messages[5].content[0].image_url.url, 'data:image/png;base64,AAAA');
});

test('a chat answer becomes one tool call, a sentence or a decline, as Claude replies do', () => {
    const tools = [{ name: 'fillet' }];
    const call = fromChat({ choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'x', type: 'function', function: { name: 'fillet', arguments: '{"edges":[3],"distance":4}' } }] } }] }, tools);
    assert.deepEqual(reply(call), { tool: 'fillet', args: { edges: [3], distance: 4 }, text: '' });
    assert.deepEqual(reply(fromChat({ choices: [{ finish_reason: 'stop', message: { content: '<think>hm</think>There is no hole tool.' } }] }, tools)), { text: 'There is no hole tool.' });
    assert.match(reply(fromChat({ choices: [{ finish_reason: 'content_filter', message: { content: '' } }] })).text, /declined/);
    assert.match(reply(fromChat({ choices: [{ finish_reason: 'length', message: { content: '' } }] })).text, /cut off/);
    // Bad argument JSON does not throw.
    assert.deepEqual(fromChat({ choices: [{ message: { tool_calls: [{ function: { name: 'fillet', arguments: '{oops' } }] } }] }).content[0].input, {});
});

test('a small model that writes the call as text still starts the tool', () => {
    const tools = [{ name: 'fillet' }, { name: 'box' }];
    const r = fromChat({ choices: [{ finish_reason: 'stop', message: { content: 'Sure:\n```json\n{"name": "fillet", "arguments": {"edges": [1, 2], "distance": 2}}\n```' } }] }, tools);
    assert.deepEqual(reply(r), { tool: 'fillet', args: { edges: [1, 2], distance: 2 }, text: '' });
    // JSON that names no registered tool stays text.
    assert.equal(fromChat({ choices: [{ message: { content: '{"name":"rm","arguments":{}}' } }] }, tools).stop_reason, 'end_turn');
});

test('the sender posts to <url>/chat/completions with the key and passes the stop signal', async () => {
    const seen = [];
    const fetchImpl = async (url, init) => { seen.push({ url, init }); return json({ choices: [{ message: { content: 'ok' } }] }); };
    const stop = new AbortController();
    const send = chatSender({ url: 'http://127.0.0.1:11434/v1', key: 'k', model: 'llama', fetchImpl });
    const r = await send(request('make a box', { bodies: [] }), { signal: stop.signal });
    assert.equal(r.content[0].text, 'ok');
    assert.equal(seen[0].url, 'http://127.0.0.1:11434/v1/chat/completions');
    assert.equal(seen[0].init.headers.Authorization, 'Bearer k');
    assert.equal(seen[0].init.signal, stop.signal);
    assert.equal(JSON.parse(seen[0].init.body).model, 'llama');
    // No key, no header; an error keeps its status and the server's message.
    const bare = chatSender({ url: 'u', model: 'm', fetchImpl: async (u, init) => { assert.ok(!('Authorization' in init.headers)); return json({ error: { message: 'bad key' } }, 401); } });
    await assert.rejects(bare({ messages: [] }), e => e.status === 401 && e.message === 'bad key');
    await assert.rejects(chatSender({ url: 'u', model: '', fetchImpl })({ messages: [] }), /model name/);
});

test('Discover lists the local servers that answer, with their models', async () => {
    const fetchImpl = async url => {
        if (url === 'http://127.0.0.1:11434/v1/models') return json({ object: 'list', data: [{ id: 'qwen3:8b' }, { id: 'llama3.3' }] });
        if (url === 'http://127.0.0.1:1234/v1/models') return json({ data: [] });
        throw new TypeError('connection refused');
    };
    assert.deepEqual(await discover({ fetchImpl }), [{ name: 'OLLAMA', url: 'http://127.0.0.1:11434/v1', models: ['qwen3:8b', 'llama3.3'] }]);
    assert.deepEqual(await listModels({ url: 'x', fetchImpl: async () => json({}, 500) }), []);
});
