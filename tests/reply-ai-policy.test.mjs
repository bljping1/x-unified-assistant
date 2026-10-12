import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {installAI, trustedXReplySender, AI_HOST} from '../extension/suite/ai.js';
globalThis.crypto ??= webcrypto;
const id = 'a'.repeat(32);
const xSender = {id, url: 'https://x.com/home', frameId: 0, documentId: 'doc-x', tab: {id: 7, url: 'https://x.com/home'}};
const event = () => { const l = new Set(); return {addListener: x => l.add(x), removeListener: x => l.delete(x), emit: x => { for (const fn of l) fn(x); }}; };
function fixture() {
  const sent = [];
  const port = {onMessage: event(), onDisconnect: event(), disconnect() {}, postMessage(m) { sent.push(m); queueMicrotask(() => port.onMessage.emit({ok: true, requestId: m.requestId, result: '1. 好\n2. 对\n3. 行'})); }};
  const api = {runtime: {id, getURL: p => `chrome-extension://${id}/${p}`, onMessage: event(), connectNative(h) { assert.equal(h, AI_HOST); return port; }}, storage: {local: {get: async () => ({})}}};
  return {api, sent};
}

test('x.com content script may only run the x_reply task, without choosing a provider', async () => {
  const f = fixture(), ai = installAI(f.api);
  try {
    const ok = await ai.handle({type: 'X_SUITE_AI', task: 'x_reply', input: '原帖内容：你好', requestId: 'xr-000000001'}, xSender);
    assert.equal(ok.ok, true);
    const packet = f.sent.at(-1);
    assert.deepEqual({...packet, input: undefined}, {op: 'run', requestId: 'xr-000000001', task: 'x_reply', input: undefined, provider: 'api'});
    assert.match(packet.input, /^【我的风格】/); assert.match(packet.input, /例1：/); assert.ok(packet.input.endsWith('【要回复的帖子】\n原帖内容：你好'));
    for (const message of [
      {type: 'X_SUITE_AI', task: 'reply', input: 'x'},
      {type: 'X_SUITE_AI', task: 'summary', input: 'x'},
      {type: 'X_SUITE_AI', task: 'x_reply', input: 'x', provider: 'codex'},
      {type: 'X_SUITE_AI', task: 'x_reply', input: 'x'.repeat(6001)},
      {type: 'X_SUITE_AI_STATUS'}, {type: 'X_SUITE_AI_CONFIG_GET'},
    ]) assert.equal((await ai.handle(message, xSender)).error, 'UNTRUSTED_SENDER', JSON.stringify(message).slice(0, 80));
  } finally { ai.dispose(); }
});

test('only top-frame x.com tabs count as the reply page', () => {
  const api = {runtime: {id}};
  assert.equal(trustedXReplySender(api, xSender), true);
  for (const bad of [
    {...xSender, frameId: 1}, {...xSender, id: 'other'}, {...xSender, tab: undefined},
    {...xSender, url: 'https://evil.example/x.com'}, {...xSender, url: 'https://x.com.evil.example/'},
    {...xSender, tab: {id: 7, url: 'https://evil.example/'}}, {...xSender, url: 'http://x.com/home'},
  ]) assert.equal(trustedXReplySender(api, bad), false);
});
