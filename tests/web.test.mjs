import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, mergeBoard, normalize, SOURCES, validSession, makeSession } from '../web/src/core.js';
const NOW = 1_800_000_000_000, env = { ACCESS_PASSWORD: 'secret-123', DEEPSEEK_API_KEY: 'sk-test' };
const feeds = {
  weibo: { items: [{ title: '某大模型发布新版本', url: 'https://s.weibo.com/1' }, { title: '明星官宣', url: 'https://s.weibo.com/2' }] },
  zhihu: { items: [{ title: '如何评价某大模型发布新版本？', url: 'https://www.zhihu.com/q/1' }] },
  baidu: { items: [{ title: '台风登陆', url: 'https://www.baidu.com/s?wd=1' }] },
  douyin: { items: [{ title: '比特币大涨', url: 'https://www.douyin.com/1' }, { title: '某大模型发布新版本 网友热议', url: 'https://www.douyin.com/2' }] },
  x: { rate: [{ id: '123', h: 'bob', t: '有人用新模型做了个游戏', n: 'Bob', v: 1000, r: 50 }], views: [] },
  aihot: { items: [{ title: '某大模型发布新版本', links: { original: 'https://x.com/a/status/1' }, sourceCount: 7, sourceNames: ['IT之家'] }] },
  aipick: { items: [{ title: '七步教程', summary: '摘要', score: 70, links: { aihot: 'https://aihot.news/items/b' } }] },
};
function makeFetcher(log = [], overrides = {}) {
  return async (url, init) => {
    log.push(url);
    if (overrides[url]) return overrides[url](init);
    const s = SOURCES.find(s => s.url === url); if (s) return Response.json(feeds[s.id]);
    if (url.includes('deepseek')) { const body = JSON.parse(init.body); return Response.json({ choices: [{ message: { content: body.response_format ? JSON.stringify({ scores: [{ i: 0, fit: 88, category: 'AI 与大模型', angle: '说说普通人怎么用' }] }) : '“这次真有点东西😂”' } }] }); }
    if (url.includes('typesafe')) { const b = JSON.parse(init.body); assert.equal(b.model, 'jev-latest'); assert.equal(b.questions.fit.type, 'score'); return Response.json({ answers: { fit: { type: 'score', score: 0.75, confidence: 0.9 }, category: { type: 'choice', choice: 'ai' } } }); }
    throw Error('unexpected ' + url);
  };
}
const memCache = () => { const m = new Map(); return { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, structuredClone(v)); } }; };
async function login(app) {
  const r = await app.fetch(new Request('https://w.example/api/login', { method: 'POST', body: JSON.stringify({ password: 'secret-123' }), headers: { Origin: 'https://w.example' } }), env);
  assert.equal(r.status, 200); return r.headers.get('Set-Cookie').split(';')[0];
}
test('normalize filters web3 and unsafe links; x links built from id', () => {
  const d = normalize(SOURCES.find(s => s.id === 'douyin'), feeds.douyin); assert.equal(d.length, 1);
  const x = normalize(SOURCES.find(s => s.id === 'x'), feeds.x); assert.equal(x[0].url, 'https://x.com/bob/status/123');
  assert.equal(normalize({ kind: 'newsnow' }, { items: [{ title: 'a b c', url: 'javascript:1' }] })[0].url, null);
});
test('merge counts each platform once and ranks multi-platform events first', () => {
  const results = SOURCES.map(s => { try { return { ...s, items: normalize(s, feeds[s.id]) }; } catch { return { ...s, items: [] }; } });
  const b = mergeBoard(results);
  assert.match(b[0].title, /某大模型发布新版本/); assert.equal(b[0].platformCount, 4);
  assert.deepEqual(b[0].hits.map(h => h.id).sort(), ['aihot', 'douyin', 'weibo', 'zhihu']);
  assert.ok(!b.some(x => /比特币/.test(x.title)));
});
test('password gate, sessions, origin check', async () => {
  const app = createApp({ html: '<p>hi</p>', fetcher: makeFetcher(), cache: memCache(), now: () => NOW });
  assert.equal((await app.fetch(new Request('https://w.example/'), env)).status, 200);
  assert.equal((await app.fetch(new Request('https://w.example/api/board'), env)).status, 401);
  const bad = await app.fetch(new Request('https://w.example/api/login', { method: 'POST', body: JSON.stringify({ password: 'nope' }) }), env); assert.equal(bad.status, 401);
  const evil = await app.fetch(new Request('https://w.example/api/login', { method: 'POST', body: '{}', headers: { Origin: 'https://evil.example' } }), env); assert.equal(evil.status, 403);
  assert.equal((await app.fetch(new Request('https://w.example/api/board'), { DEEPSEEK_API_KEY: 'x' })).status, 503);
  const token = await makeSession('secret-123', NOW); assert.ok(await validSession('secret-123', token, NOW)); assert.ok(!(await validSession('other-pass', token, NOW)));
  assert.ok(!(await validSession('secret-123', token, NOW + 31 * 86400000)));
});
test('board caches sources, generate adds link, score uses Jev when configured', async () => {
  const log = [], app = createApp({ html: '', fetcher: makeFetcher(log), cache: memCache(), now: () => NOW });
  const c = await login(app), req = (p, body) => new Request('https://w.example' + p, body ? { method: 'POST', body: JSON.stringify(body), headers: { Cookie: c, Origin: 'https://w.example' } } : { headers: { Cookie: c } });
  const b = await (await app.fetch(req('/api/board'), env)).json(); assert.equal(b.sources.length, SOURCES.length); assert.equal(log.length, SOURCES.length);
  await app.fetch(req('/api/board'), env); assert.equal(log.length, SOURCES.length, 'second load is cached');
  const g = await (await app.fetch(req('/api/generate', { topic: { title: '某大模型发布新版本', source: '微博', url: 'https://x.com/a/status/1' }, style: 'mine' }), env)).json();
  assert.equal(g.post, '这次真有点东西😂\n\nhttps://x.com/a/status/1');
  const s1 = await (await app.fetch(req('/api/score', { items: [{ key: 'k1', title: '某大模型发布新版本' }] }), env)).json();
  assert.equal(s1.by, 'deepseek'); assert.equal(s1.scores.k1.fit, 88);
  const s2 = await (await app.fetch(req('/api/score', { items: [{ key: 'k1', title: '某大模型发布新版本' }] }), { ...env, TYPESAFE_API_KEY: 'ts-test' })).json();
  assert.equal(s2.by, 'jev'); assert.equal(s2.scores.k1.fit, 75); assert.equal(s2.scores.k1.category, 'AI 与大模型');
  const empty = await app.fetch(req('/api/generate', {}), env); assert.equal(empty.status, 400);
  const noKey = await app.fetch(req('/api/generate', { notes: 'x' }), { ACCESS_PASSWORD: 'secret-123' }); assert.equal(noKey.status, 503);
});
test('a failing source keeps the last good copy', async () => {
  let t = NOW, fail = false; const cache = memCache();
  const base = makeFetcher(), fetcher = async (url, init) => (fail && url.includes('weibo')) ? new Response('x', { status: 500 }) : base(url, init);
  const app = createApp({ html: '', fetcher, cache, now: () => t }), c = await login(app);
  await app.fetch(new Request('https://w.example/api/board', { headers: { Cookie: c } }), env);
  t += 3600000; fail = true;
  const b = await (await app.fetch(new Request('https://w.example/api/board?force=1', { headers: { Cookie: c } }), env)).json();
  const weibo = b.sources.find(s => s.id === 'weibo'); assert.equal(weibo.items.length, 2); assert.match(weibo.error, /上次/);
});
