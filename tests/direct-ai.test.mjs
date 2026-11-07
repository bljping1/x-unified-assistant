import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {installAI, directRun, validDirect, DIRECT_KEY} from '../extension/suite/ai.js';
globalThis.crypto ??= webcrypto;
const id = 'a'.repeat(32);
const xSender = {id, url: 'https://x.com/home', frameId: 0, documentId: 'd', tab: {id: 3, url: 'https://x.com/home'}};
const event = () => { const l = new Set(); return {addListener: x => l.add(x), removeListener: x => l.delete(x)}; };
const settings = {provider: 'deepseek', model: 'deepseek-chat', apiKey: 'sk-test-0123456789'};
const reply = (status, body) => async () => ({ok: status >= 200 && status < 300, status, json: async () => body});

test('directRun posts to the fixed provider endpoint with bearer key and returns text', async () => {
  const calls = [];
  const r = await directRun(settings, 'x_reply', '原帖内容：你好', async (url, init) => { calls.push({url, init}); return {ok: true, status: 200, json: async () => ({choices: [{message: {content: '1. 好\n2. 对\n3. 行'}}]})}; });
  assert.equal(r.ok, true); assert.equal(r.result, '1. 好\n2. 对\n3. 行');
  assert.equal(calls[0].url, 'https://api.deepseek.com/chat/completions');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test-0123456789');
  assert.equal(calls[0].init.redirect, 'error'); assert.equal(calls[0].init.credentials, 'omit');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, 'deepseek-chat'); assert.match(body.messages[0].content, /只输出三条/); assert.match(body.messages[1].content, /你好/);
  assert.doesNotMatch(JSON.stringify(r), /sk-test/);
});

test('HTTP and network failures map to stable error codes', async () => {
  for (const [status, code] of [[401, 'API_KEY_INVALID'], [402, 'API_BALANCE'], [429, 'API_RATE_LIMIT'], [404, 'API_MODEL_INVALID'], [500, 'API_HTTP_ERROR']])
    assert.equal((await directRun(settings, 'x_reply', 'x', reply(status, {}))).error, code);
  assert.equal((await directRun(settings, 'x_reply', 'x', async () => { throw new TypeError('fetch failed'); })).error, 'API_NETWORK_ERROR');
  assert.equal((await directRun(settings, 'x_reply', 'x', reply(200, {choices: []}))).error, 'API_RESPONSE_INVALID');
  assert.equal((await directRun(settings, 'summary', 'x', reply(200, {}))).error, 'NOT_CONFIGURED');
});

test('settings validation rejects unknown providers and bad keys', () => {
  assert.equal(validDirect(settings), true);
  for (const bad of [{...settings, provider: 'evil'}, {...settings, apiKey: 'short'}, {...settings, apiKey: 'sk bad key with spaces'}, {...settings, model: 'x;rm'}, null])
    assert.equal(validDirect(bad), false);
});

test('x_reply uses direct API when configured; native host is never contacted', async () => {
  let native = 0; const fetched = [];
  const api = {runtime: {id, getURL: p => `chrome-extension://${id}/${p}`, onMessage: event(), connectNative() { native++; throw new Error('no'); }},
    storage: {local: {get: async keys => ([].concat(keys).includes(DIRECT_KEY) ? {[DIRECT_KEY]: settings} : {})}}};
  const ai = installAI(api, {fetcher: async (url) => { fetched.push(url); return {ok: true, status: 200, json: async () => ({choices: [{message: {content: '1. 好'}}]})}; }});
  try {
    const r = await ai.handle({type: 'X_SUITE_AI', task: 'x_reply', input: '原帖', requestId: 'xr-00000001'}, xSender);
    assert.equal(r.ok, true); assert.equal(r.requestId, 'xr-00000001'); assert.equal(native, 0); assert.equal(fetched.length, 1);
  } finally { ai.dispose(); }
});

test('x_reply prompt carries the saved style; custom style replaces defaults', async () => {
  const {styleBlock, normalizeStyle} = await import('../extension/suite/ai.js');
  const calls = [];
  const fetcher = async (url, init) => { calls.push(JSON.parse(init.body)); return {ok: true, status: 200, json: async () => ({choices: [{message: {content: '1. 好'}}]})}; };
  await directRun(settings, 'x_reply', '原帖', fetcher, null);
  assert.match(calls[0].messages[0].content, /例1：这个可以/); assert.match(calls[0].messages[0].content, /基本只用😂/);
  await directRun(settings, 'x_reply', '原帖', fetcher, {guide: '只用英文', samples: ['lol nice', '', 5]});
  assert.match(calls[1].messages[0].content, /只用英文/); assert.match(calls[1].messages[0].content, /例1：lol nice/); assert.doesNotMatch(calls[1].messages[0].content, /这个可以/);
  assert.equal(normalizeStyle({samples: Array(100).fill('x')}).samples.length, 60);
  assert.equal(styleBlock({guide: '', samples: []}), '');
});

test('审稿 over API direct asks for one JSON object, with low temperature and the user style', async () => {
  const calls = [];
  const r = await directRun(settings, 'x_review', '【待审稿子】\n测试', async (url, init) => { calls.push(JSON.parse(init.body)); return {ok: true, status: 200, json: async () => ({choices: [{message: {content: '{"verdict":"能发"}'}}]})}; }, {guide: '口语', samples: ['兄弟们😂']});
  assert.equal(r.ok, true); assert.equal(calls[0].temperature, 0.3); assert.equal(calls[0].max_tokens, 1500);
  assert.match(calls[0].messages[0].content, /只输出一个 JSON 对象/); assert.match(calls[0].messages[0].content, /"verdict" 只能是/);
  assert.match(calls[0].messages[0].content, /兄弟们😂/);
});
