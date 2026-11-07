import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {installAI, resolveSource, SOURCE_KEY, DIRECT_KEY, AI_SETTINGS_KEY, AI_HOST} from '../extension/suite/ai.js';
globalThis.crypto ??= webcrypto;
const id = 'a'.repeat(32);
const xSender = {id, url: 'https://x.com/home', frameId: 0, documentId: 'doc-x', tab: {id: 7, url: 'https://x.com/home'}};
const page = {id, url: `chrome-extension://${id}/suite/index.html`, frameId: 0, documentId: 'doc-p'};
const event = () => { const l = new Set(); return {addListener: x => l.add(x), removeListener: x => l.delete(x), emit: x => { for (const fn of l) fn(x); }}; };
const direct = {provider: 'deepseek', model: 'deepseek-chat', apiKey: 'sk-test-0123456789'};
function fixture(store) {
  const sent = [], fetched = [];
  const port = {onMessage: event(), onDisconnect: event(), disconnect() {}, postMessage(m) { sent.push(m); queueMicrotask(() => port.onMessage.emit({ok: true, requestId: m.requestId, result: '1. 本机'})); }};
  const api = {runtime: {id, getURL: p => `chrome-extension://${id}/${p}`, onMessage: event(), connectNative(h) { assert.equal(h, AI_HOST); return port; }},
    storage: {local: {get: async keys => Object.fromEntries([keys].flat().filter(k => k in store).map(k => [k, store[k]]))}}};
  const fetcher = async (url, init) => { fetched.push(url); return {ok: true, status: 200, json: async () => ({choices: [{message: {content: '1. 直连'}}]})}; };
  return {api, sent, fetched, fetcher};
}
async function run(store, message = {type: 'X_SUITE_AI', task: 'x_reply', input: '原帖内容：你好'}, sender = xSender) {
  const f = fixture(store), ai = installAI(f.api, {fetcher: f.fetcher});
  try { return {r: await ai.handle(message, sender), ...f}; } finally { ai.dispose(); }
}

test('chosen local ChatGPT / Claude goes to the native connector even when an API key is saved', async () => {
  for (const source of ['codex', 'claude']) {
    const {r, sent, fetched} = await run({[SOURCE_KEY]: source, [DIRECT_KEY]: direct});
    assert.equal(r.ok, true); assert.equal(fetched.length, 0);
    assert.equal(sent.at(-1).provider, source); assert.match(sent.at(-1).input, /^【我的风格】/);
  }
  const post = await run({[SOURCE_KEY]: 'claude'}, {type: 'X_SUITE_AI', task: 'x_post', input: '【热点】某事'}, page);
  assert.equal(post.sent.at(-1).provider, 'claude'); assert.equal(post.sent.at(-1).task, 'x_post');
});

test('API direct is used only when chosen (or, for old installs, when a key is saved and nothing was chosen)', async () => {
  let x = await run({[SOURCE_KEY]: 'direct', [DIRECT_KEY]: direct});
  assert.equal(x.r.result, '1. 直连'); assert.equal(x.sent.length, 0); assert.equal(x.fetched[0], 'https://api.deepseek.com/chat/completions');
  x = await run({[SOURCE_KEY]: 'direct'});
  assert.equal(x.r.error, 'NOT_CONFIGURED'); assert.equal(x.sent.length, 0); assert.equal(x.fetched.length, 0);
  x = await run({[DIRECT_KEY]: direct});
  assert.equal(x.r.result, '1. 直连');
});

test('explicit provider from the AI workbench still wins; bad stored values fall back safely', async () => {
  const x = await run({[SOURCE_KEY]: 'claude'}, {type: 'X_SUITE_AI', task: 'summary', input: '材料', provider: 'codex'}, page);
  assert.equal(x.sent.at(-1).provider, 'codex');
  assert.equal(resolveSource('evil', null, null, 'x_reply'), 'codex');
  assert.equal(resolveSource(undefined, null, {provider: 'claude'}, 'x_reply'), 'claude');
  assert.equal(resolveSource('direct', direct, {provider: 'api'}, 'summary'), 'api');
  // X 页面依然不能自己指定提供方。
  assert.equal((await run({}, {type: 'X_SUITE_AI', task: 'x_reply', input: 'x', provider: 'claude'})).r.error, 'UNTRUSTED_SENDER');
});
