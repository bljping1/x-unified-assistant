import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {REWRITE_STYLES, splitSources, rewriteInput, anglesInput, imageInput, parseAngles, toggleBold, cleanRewrite, count} from '../extension/suite/rewrite-core.js';
import {installRewrite, statusId, htmlToText, tweetText, syndicationUrl, validImageApi, HANDOFF_KEY, IMAGE_API_KEY} from '../extension/suite/rewrite-background.js';
import {installAI, AI_HOST} from '../extension/suite/ai.js';
globalThis.crypto ??= webcrypto;
const id = 'a'.repeat(32);
const suite = {id, url: `chrome-extension://${id}/suite/index.html#rewrite`, frameId: 0};
const xTab = {id, url: 'https://x.com/home', frameId: 0, tab: {id: 3, url: 'https://x.com/home'}};
const event = () => { const l = new Set(); return {addListener: x => l.add(x), removeListener: x => l.delete(x), emit: x => { for (const fn of l) fn(x); }}; };
function fakeApi({allowed = []} = {}) {
  const store = {}, opened = [];
  return {store, opened, runtime: {id, getURL: p => `chrome-extension://${id}/${p}`, onMessage: event()},
    storage: {local: {get: async k => Object.fromEntries([k].flat().filter(x => x in store).map(x => [x, store[x]])), set: async o => Object.assign(store, o), remove: async k => { delete store[k]; }}},
    tabs: {create: async o => { opened.push(o.url); return {}; }}, permissions: {contains: async ({origins}) => origins.every(o => allowed.includes(o))}};
}
const res = (status, body, type = 'application/json') => ({ok: status >= 200 && status < 300, status, headers: {get: () => type}, json: async () => body, text: async () => String(body)});

test('sources: links and pasted text are split; junk left after removing links is ignored', () => {
  assert.deepEqual(splitSources('看这个 https://x.com/a/status/123456789 和 https://example.com/p?q=1，'), {links: ['https://x.com/a/status/123456789', 'https://example.com/p?q=1'], text: ''});
  assert.equal(splitSources('一段正文，讲了一件事\nhttps://x.com/b/status/987654321').text, '一段正文，讲了一件事');
  assert.equal(splitSources(Array.from({length: 7}, (_, i) => `https://a${i}.com/x`).join('\n')).links.length, 5);
});

test('rewrite input carries style, length, extra requirement and every source', () => {
  const s = rewriteInput({style: 'viral', length: '200', extra: '保留数据', sources: [{text: '原文一', title: '@a'}, {text: '原文二', title: '网页'}, {text: '  '}]});
  assert.match(s, /^【写法】X爆文体：X 爆文结构/); assert.match(s, /【字数】约 200 字/); assert.match(s, /【附加要求】保留数据/);
  assert.match(s, /（素材 1，@a）\n原文一\n\n（素材 2，网页）\n原文二$/);
  assert.match(rewriteInput({style: 'nope', length: 'source', extra: '', sources: [{text: 'x'}]}), /【写法】标准改写.*\n\n【字数】与原文篇幅相近\n\n【附加要求】无/s);
  assert.equal(REWRITE_STYLES.length, 6);
  assert.match(anglesInput('  美联储降息 '), /^【主题】\n美联储降息$/);
  assert.match(imageInput({text: '内容', style: 'data', ratio: '9:16'}), /【画面风格】数据涨势：数据可视化风.*【画幅】竖版 9:16（portrait 9:16）/s);
  assert.match(imageInput({text: '内容', style: 'data', ratio: '16:9', english: true}), /rising line charts/);
});

test('bold toggles letters and digits only; angles parse; output cleanup; counting ignores spaces', () => {
  assert.equal(toggleBold('AI 2026 改写'), '𝐀𝐈 𝟐𝟎𝟐𝟔 改写'); assert.equal(toggleBold('𝐀𝐈 𝟐𝟎𝟐𝟔 改写'), 'AI 2026 改写');
  assert.equal(toggleBold('𝐀b'), '𝐀𝐛');
  assert.deepEqual(parseAngles('好的：\n1. 反常识｜大家都想错了\n2、数据视角 | 用三组数字说话\n- 给普通人的建议｜怎么做'), [
    {name: '反常识', how: '大家都想错了'}, {name: '数据视角', how: '用三组数字说话'}, {name: '给普通人的建议', how: '怎么做'}]);
  assert.equal(cleanRewrite('```\n改写后的正文：兄弟们\n```'), '兄弟们'); assert.equal(count('a b\n中'), 3);
});

test('link helpers: X status ids, syndication token, page text, tweet text', () => {
  assert.equal(statusId('https://x.com/jack/status/12345?s=20'), '12345'); assert.equal(statusId('https://x.com/jack/status/20'), null); assert.equal(statusId('https://twitter.com/jack/statuses/1234567'), '1234567');
  assert.equal(statusId('https://evil.com/jack/status/1234567'), null);
  assert.match(syndicationUrl('1234567890123456789'), /^https:\/\/cdn\.syndication\.twimg\.com\/tweet-result\?id=1234567890123456789&lang=zh&token=[0-9a-z]+$/);
  const page = htmlToText('<html><head><title>标题 &amp; 副标</title><script>alert(1)</script></head><body><nav>菜单菜单菜单菜单</nav><article><h1>大标题在这里</h1><p>第一段正文内容比较长。</p><p>短</p><p>第二段 &lt;b&gt; 正文内容。</p></article><footer>版权所有版权所有</footer></body></html>');
  assert.equal(page.title, '标题 & 副标'); assert.equal(page.text, '大标题在这里\n第一段正文内容比较长。\n第二段 <b> 正文内容。');
  assert.deepEqual(tweetText({text: '新消息 https://t.co/abc', user: {screen_name: 'bob', name: 'Bob'}, quoted_tweet: {text: '被引用', user: {screen_name: 'amy'}}}),
    {author: 'bob', name: 'Bob', text: '新消息\n\n（引用 @amy）被引用'});
  assert.equal(tweetText({text: ''}), null);
});

test('link reading: X posts via the public endpoint, web pages only after the site is allowed', async () => {
  const urls = [], api = fakeApi({allowed: ['https://news.example/*']});
  const r = installRewrite(api, {fetcher: async (url, init) => { urls.push(url); assert.equal(init.credentials, 'omit');
    return url.startsWith('https://cdn.syndication') ? res(200, {text: '帖子正文', user: {screen_name: 'bob'}}) : res(200, '<article><p>网页正文第一段内容</p></article>', 'text/html'); }});
  const x = await r.handle({type: 'X_SUITE_LINK_READ', url: 'https://x.com/bob/status/123456789'}, suite);
  assert.deepEqual([x.ok, x.kind, x.author, x.text], [true, 'x', 'bob', '帖子正文']);
  const web = await r.handle({type: 'X_SUITE_LINK_READ', url: 'https://news.example/a'}, suite);
  assert.deepEqual([web.ok, web.text], [true, '网页正文第一段内容']);
  assert.equal((await r.handle({type: 'X_SUITE_LINK_READ', url: 'https://other.example/a'}, suite)).error, 'LINK_PERMISSION');
  assert.equal((await r.handle({type: 'X_SUITE_LINK_READ', url: 'http://news.example/a'}, suite)).error, 'LINK_INVALID');
  assert.equal((await r.handle({type: 'X_SUITE_LINK_READ', url: 'https://x.com/bob/status/123456789'}, xTab)).error, 'UNTRUSTED_SENDER');
  assert.equal(urls.length, 2); r.dispose();
});

test('X 页面面板的「配图 / 角度 →」带着原帖和改写结果打开改写页；只有 x.com 标签页能这么做', async () => {
  const api = fakeApi(), r = installRewrite(api, {fetcher: async () => { throw Error('no network'); }});
  assert.deepEqual(await r.handle({type: 'X_SUITE_OPEN_REWRITE', text: '原帖', author: 'bob', url: 'https://x.com/bob/status/123456789'}, xTab), {ok: true});
  assert.deepEqual({...api.store[HANDOFF_KEY], at: 0}, {text: '原帖', url: 'https://x.com/bob/status/123456789', author: 'bob', result: '', at: 0});
  await r.handle({type: 'X_SUITE_OPEN_REWRITE', text: '原帖', url: 'https://x.com/bob/status/123456789', result: '改好的'.repeat(4000)}, xTab);
  assert.equal(api.store[HANDOFF_KEY].result.length, 8000);
  assert.equal(api.opened[0], `chrome-extension://${id}/suite/index.html#rewrite`);
  assert.equal((await r.handle({type: 'X_SUITE_OPEN_REWRITE', text: 'x', url: 'https://evil.com/'}, suite)).error, 'UNTRUSTED_SENDER');
  await r.handle({type: 'X_SUITE_OPEN_REWRITE', text: '原帖', author: 'bad name!', url: 'https://evil.com/a/status/1'}, xTab);
  assert.deepEqual([api.store[HANDOFF_KEY].author, api.store[HANDOFF_KEY].url], ['', '']);
  r.dispose();
});

test('image API: OpenAI-compatible generations with the right size; base64 or url results; model detection', async () => {
  const api = fakeApi(), calls = [];
  api.store[IMAGE_API_KEY] = {preset: 'openai', baseURL: 'https://api.example.com/v1/', apiKey: 'sk-test-123456', model: 'gpt-image-1'};
  let reply = res(200, {data: [{b64_json: 'iVBORw0KGgo='}]});
  const r = installRewrite(api, {fetcher: async (url, init) => { calls.push({url, init}); return reply; }});
  let out = await r.handle({type: 'X_SUITE_IMAGE_API', prompt: 'a cat', ratio: '16:9'}, suite);
  assert.deepEqual([out.ok, out.image], [true, 'data:image/png;base64,iVBORw0KGgo=']);
  assert.equal(calls[0].url, 'https://api.example.com/v1/images/generations');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test-123456');
  assert.deepEqual(JSON.parse(calls[0].init.body), {model: 'gpt-image-1', prompt: 'a cat', n: 1, size: '1536x1024'});
  reply = res(200, {data: [{url: 'https://cdn.example.com/x.png'}]});
  out = await r.handle({type: 'X_SUITE_IMAGE_API', prompt: 'a cat', ratio: '9:16'}, suite);
  assert.deepEqual([out.image, out.remote], ['https://cdn.example.com/x.png', true]);
  for (const [status, code] of [[401, 'API_KEY_INVALID'], [400, 'IMAGE_API_REJECTED'], [429, 'API_RATE_LIMIT']]) {
    reply = res(status, {}); assert.equal((await r.handle({type: 'X_SUITE_IMAGE_API', prompt: 'x', ratio: '1:1'}, suite)).error, code);
  }
  assert.equal((await r.handle({type: 'X_SUITE_IMAGE_API', prompt: 'x', ratio: '4:3'}, suite)).error, 'INVALID_REQUEST');
  reply = res(200, {data: [{id: 'gpt-4o'}, {id: 'gpt-image-1'}, {id: 'doubao-seedream-4-0'}, {id: 'bad id!'}]});
  const models = await r.handle({type: 'X_SUITE_IMAGE_MODELS', baseURL: 'https://api.example.com/v1'}, suite);
  assert.deepEqual(models, {ok: true, models: ['gpt-image-1', 'doubao-seedream-4-0'], filtered: true});
  assert.equal(calls.at(-1).url, 'https://api.example.com/v1/models');
  delete api.store[IMAGE_API_KEY];
  assert.equal((await r.handle({type: 'X_SUITE_IMAGE_API', prompt: 'x', ratio: '1:1'}, suite)).error, 'IMAGE_API_NOT_CONFIGURED');
  assert.equal(validImageApi({baseURL: 'http://insecure.example', apiKey: 'sk-test-123456', model: 'm'}), false);
  r.dispose();
});

test('本机生图 always goes to local ChatGPT (Codex); Claude or other providers are refused; result must be an image', async () => {
  const sent = [];
  const port = {onMessage: event(), onDisconnect: event(), disconnect() {}, postMessage(m) { sent.push(m);
    queueMicrotask(() => port.onMessage.emit({ok: true, requestId: m.requestId, result: m.task === 'x_image' ? 'data:image/jpeg;base64,' + 'A'.repeat(300000) : '1. 好'})); }};
  const api = {runtime: {id, getURL: p => `chrome-extension://${id}/${p}`, onMessage: event(), connectNative(h) { assert.equal(h, AI_HOST); return port; }},
    storage: {local: {get: async () => ({'x-suite:ai-source:v1': 'claude'})}}};
  const ai = installAI(api);
  try {
    const r = await ai.handle({type: 'X_SUITE_AI', task: 'x_image', input: '【内容】\n测试'}, suite);
    assert.equal(r.ok, true); assert.equal(sent.at(-1).provider, 'codex'); assert.ok(r.result.length > 120000);
    assert.equal((await ai.handle({type: 'X_SUITE_AI', task: 'x_image', input: 'x', provider: 'claude'}, suite)).error, 'IMAGE_PROVIDER_UNSUPPORTED');
    assert.equal((await ai.handle({type: 'X_SUITE_AI', task: 'x_image', input: 'x'}, xTab)).error, 'UNTRUSTED_SENDER');
    const t = await ai.handle({type: 'X_SUITE_AI', task: 'x_rewrite', input: '【原文素材】\n原文'}, suite);
    assert.equal(sent.at(-1).provider, 'claude'); assert.match(sent.at(-1).input, /^【我的风格】/); assert.equal(t.ok, true);
    await ai.handle({type: 'X_SUITE_AI', task: 'x_rewrite_free', input: '【原文素材】\n原文'}, suite);
    assert.doesNotMatch(sent.at(-1).input, /我的风格/);
  } finally { ai.dispose(); }
});

test('X 页面面板读长文全文：只接受 x.com 标签页、只读 X 帖子链接', async () => {
  const api = fakeApi(), urls = [];
  const r = installRewrite(api, {fetcher: async url => { urls.push(String(url)); return res(200, {text: '很长的全文……', user: {screen_name: 'bob', name: 'Bob'}}); }});
  assert.deepEqual(await r.handle({type: 'X_SUITE_TWEET_TEXT', url: 'https://x.com/bob/status/123456789'}, xTab), {ok: true, text: '很长的全文……', author: 'bob'});
  assert.match(urls[0], /^https:\/\/cdn\.syndication\.twimg\.com\/tweet-result\?id=123456789&/);
  assert.equal((await r.handle({type: 'X_SUITE_TWEET_TEXT', url: 'https://news.example/a'}, xTab)).error, 'LINK_INVALID');
  assert.equal((await r.handle({type: 'X_SUITE_TWEET_TEXT', url: 'https://x.com/bob/status/123456789'}, suite)).error, 'UNTRUSTED_SENDER');
  assert.equal(urls.length, 1); r.dispose();
});

test('改写的写法和拼材料只有一份：X 页面面板（普通脚本）和扩展页（模块）拿到的是同一个对象', async () => {
  const core = await import('../extension/suite/rewrite-core.js');
  assert.equal(core.REWRITE_STYLES, globalThis.__xSuiteRewrite.REWRITE_STYLES);
  assert.equal(core.rewriteInput, globalThis.__xSuiteRewrite.rewriteInput);
  assert.ok(Object.isFrozen(globalThis.__xSuiteRewrite) && Object.isFrozen(core.REWRITE_STYLES[0]));
  const src = await import('node:fs').then(fs => fs.readFileSync(new URL('../extension/suite/rewrite-shared.js', import.meta.url), 'utf8'));
  assert.doesNotMatch(src, /^\s*(import|export)\b/m); // 内容脚本不能有 import / export
  assert.equal(core.xLength('中文ab https://example.com/x'), 2 * 2 + 2 + 1 + 23);
});
