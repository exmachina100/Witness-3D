import test from 'node:test';
import assert from 'node:assert/strict';
import { localModel, toChat, fromChat, reply, request } from '../src/app/ai.js';

test('local model: request as OpenAI chat with functions, reply back as a tool call', async () => {
  const body = request('round the top edges by 3', { bodies: [], curves: [] });
  const chat = toChat(body, 'qwen2.5:14b');
  assert.equal(chat.model, 'qwen2.5:14b');
  assert.equal(chat.messages[0].role, 'system');
  assert.ok(chat.tools.some(t => t.type === 'function' && t.function.name === 'fillet'));
  let sent = null;
  const send = localModel({ url: 'http://localhost:11434/v1/', model: 'qwen2.5:14b', fetch: async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return { ok: true, json: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { content: '', tool_calls: [{ function: { name: 'fillet', arguments: '{"edges":[1,2],"distance":3}' } }] } }] }) }; } });
  const r = reply(await send(body));
  assert.equal(sent.url, 'http://localhost:11434/v1/chat/completions');
  assert.deepEqual(r, { tool: 'fillet', args: { edges: [1, 2], distance: 3 }, text: '' });
  assert.deepEqual(reply(fromChat({ choices: [{ finish_reason: 'stop', message: { content: 'No tool for that.' } }] })), { text: 'No tool for that.' });
  assert.throws(() => localModel({ url: 'https://example.com/v1', model: 'x' }), /this computer/);
});
