import test from 'node:test';
import assert from 'node:assert/strict';
import { installHotspots, normalizeNewsNow, HOTSPOT_KEY, HOTSPOT_SOURCES, AUTO_CACHE_MS, MIN_REFRESH_MS } from '../extension/suite/hotspots-background.js';

const START = 1_800_000_000_000;
const links = { weibo: 'https://s.weibo.com/weibo?q=topic', zhihu: 'https://www.zhihu.com/question/123', baidu: 'https://www.baidu.com/s?wd=topic', douyin: 'https://www.douyin.com/hot/123' };
const payload = (id, patch = {}) => ({ id, status: 'success', updatedTime: START - 10000, items: [{ title: `${id} fixture topic`, url: links[id] }], ...patch });
const response = (value, patch = {}) => ({ ok: true, status: 200, text: async () => JSON.stringify(value), ...patch });
const saved = (id, at, patch = {}) => ({ id, label: HOTSPOT_SOURCES.find(s => s.id === id).label, items: [{ rank: 3, title: 'previous snapshot', url: links[id] }], fetchedAt: at, providerReportedUpdatedAt: at - 1000, providerStatus: 'cache', lastAttemptAt: at, error: null, ...patch });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

function fixture({ fetchImpl, cache = {}, timeoutMs = 1000 } = {}) {
  const stored = structuredClone(cache), writes = [], calls = [], listeners = new Set();
  let time = START;
  const api = {
    runtime: { id: 'hotspots-fixture', getURL: p => `chrome-extension://hotspots-fixture/${p}`, onMessage: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) } },
    storage: { local: {
      async get(key) { return { [key]: structuredClone(stored[key]) }; },
      async set(values) { writes.push(structuredClone(values)); Object.assign(stored, structuredClone(values)); },
    } },
  };
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    return fetchImpl ? fetchImpl(url, options) : response(payload(new URL(url).searchParams.get('id')));
  };
  const installed = installHotspots(api, { fetchImpl: fetcher, now: () => time, timeoutMs });
  const sender = { id: api.runtime.id, url: api.runtime.getURL('suite/index.html#hotspots'), frameId: 0 };
  const send = (request, from = sender) => installed.message(request, from);
  return { stored, writes, calls, listeners, sender, send, installed, setTime: n => { time = n; }, advance: n => { time += n; },
    get: () => send({ type: 'X_SUITE_HOTSPOTS_GET' }), refresh: (source = 'all', force = false) => send({ type: 'X_SUITE_HOTSPOTS_REFRESH', source, force }) };
}

test('normalization keeps source-local rank gaps, plain bounded titles and only allowed output fields', () => {
  const input = payload('weibo', { status: 'cache', items: [
    { title: '  <img src=x onerror=alert(1)>  ', url: links.weibo, rank: 99, html: 'untrusted', extra: { secret: true } },
    { title: 'script URL', url: 'javascript:alert(1)' },
    { title: { toString: () => 'not a string' }, url: links.weibo },
    { title: 'x'.repeat(700), url: 'https://m.weibo.cn/detail/123' },
  ] });
  const result = normalizeNewsNow(input, 'weibo', START);
  assert.deepEqual(result.items.map(i => i.rank), [1, 4]);
  assert.equal(result.items[0].title, '<img src=x onerror=alert(1)>'); // Plain text; rendering must use textContent.
  assert.equal(result.items[1].title.length, 500);
  assert.deepEqual(Object.keys(result.items[0]).sort(), ['rank', 'title', 'url']);
  assert.equal(input.items[0].rank, 99); assert.equal(result.providerStatus, 'cache');
  assert.equal(result.providerReportedUpdatedAt, START - 10000); assert.equal(result.fetchedAt, START);
});

test('normalization rejects wrong source/status and filters credentialed, cross-domain or non-HTTPS links', () => {
  for (const source of HOTSPOT_SOURCES) {
    const wrongDomain = source.id === 'zhihu' ? links.weibo : links.zhihu;
    const unsafe = ['http://www.' + source.domains[0] + '/', 'javascript:alert(1)', '/relative', 'https://' + source.domains[0] + '.evil.invalid/', 'https://evil.invalid/' + source.domains[0], 'https://u:p@' + source.domains[0] + '/', 'https://' + source.domains[0] + ':8443/', 'https://' + source.domains[0] + '/\npath', wrongDomain];
    const result = normalizeNewsNow(payload(source.id, { items: [...unsafe.map(url => ({ title: 'bad', url })), { title: 'good', url: links[source.id] }] }), source.id, START);
    assert.deepEqual(result.items, [{ rank: unsafe.length + 1, title: 'good', url: links[source.id] }]);
    assert.throws(() => normalizeNewsNow(payload(source.id, { id: 'another-source' }), source.id, START));
    assert.throws(() => normalizeNewsNow(payload(source.id, { status: 'error' }), source.id, START));
  }
  assert.throws(() => normalizeNewsNow(payload('weibo'), '__proto__', START));
  assert.throws(() => normalizeNewsNow(null, 'weibo', START));
  assert.throws(() => normalizeNewsNow(payload('weibo', { items: Array(1001).fill({ title: 'x', url: links.weibo }) }), 'weibo', START));
  assert.equal(normalizeNewsNow(payload('weibo', { items: Array(101).fill({ title: 'x', url: links.weibo }) }), 'weibo', START).items.length, 100);
  assert.equal(normalizeNewsNow(payload('weibo', { updatedTime: START + 600000 }), 'weibo', START).providerReportedUpdatedAt, null);
});

test('cold GET is read-only and returns all four explicitly empty source snapshots', async () => {
  const f = fixture(), result = await f.get();
  assert.equal(result.ok, true); assert.deepEqual(result.sources.map(s => s.id), ['weibo', 'zhihu', 'baidu', 'douyin']);
  for (const s of result.sources) { assert.deepEqual(s.items, []); assert.equal(s.fetchedAt, null); assert.equal(s.lastAttemptAt, null); }
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
});

test('only the extension suite index top frame can refresh; invalid source/force have no effects', async () => {
  const f = fixture(), request = { type: 'X_SUITE_HOTSPOTS_REFRESH', source: 'weibo' };
  const badSenders = [
    null, {}, { ...f.sender, id: 'other-extension' }, { ...f.sender, frameId: 7 },
    { ...f.sender, url: 'https://x.com/home' }, { ...f.sender, url: 'https://hotspots-fixture/suite/index.html' },
    { ...f.sender, url: 'chrome-extension://other-extension/suite/index.html' },
    { ...f.sender, url: 'chrome-extension://hotspots-fixture/suite/popup.html' },
    { ...f.sender, url: 'chrome-extension://hotspots-fixture/ui/index.html' },
    { ...f.sender, url: 'chrome-extension://hotspots-fixture/suite/index.html.evil' },
  ];
  for (const sender of badSenders) assert.equal((await f.send(request, sender)).ok, false);
  for (const patch of [{ source: 'https://evil.invalid/' }, { source: 'Weibo' }, { source: '__proto__' }, { force: 'true' }, { force: 1 }]) assert.equal((await f.send({ ...request, ...patch })).ok, false);
  assert.equal((await f.send({ type: 'UNKNOWN' })).ok, false);
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
  const permitted = { ...f.sender, url: 'chrome-extension://hotspots-fixture/suite/index.html?view=hotspots#hotspots' };
  assert.equal((await f.send(request, permitted)).ok, true); assert.equal(f.calls.length, 1);
});

test('refresh uses the fixed public endpoint with cookies, referrer and redirects disabled', async () => {
  const f = fixture(), result = await f.send({ type: 'X_SUITE_HOTSPOTS_REFRESH', source: 'all', url: 'https://evil.invalid/', cookies: 'do-not-send' });
  assert.equal(result.ok, true); assert.equal(f.calls.length, HOTSPOT_SOURCES.length);
  assert.deepEqual(f.calls.map(c => c.url).sort(), ['baidu', 'douyin', 'weibo', 'zhihu'].map(id => `https://newsnow.busiyi.world/api/s?id=${id}`));
  for (const { options } of f.calls) {
    assert.equal(options.method, 'GET'); assert.equal(options.credentials, 'omit'); assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error'); assert.equal(options.cache, 'no-store');
    assert.deepEqual(options.headers, { Accept: 'application/json' }); assert.equal(options.body, undefined); assert.ok(options.signal instanceof AbortSignal);
  }
  assert.deepEqual(Object.keys(f.stored).sort(), HOTSPOT_SOURCES.map(s => HOTSPOT_KEY + s.id).sort());
  assert.equal(f.writes.length, HOTSPOT_SOURCES.length); assert.ok(f.writes.every(write => Object.keys(write).length === 1));
});

test('automatic refresh reuses a snapshot strictly inside 15 minutes and fetches at expiration', async () => {
  const old = saved('weibo', START - AUTO_CACHE_MS + 1), f = fixture({ cache: { [HOTSPOT_KEY + 'weibo']: old } });
  let result = await f.refresh('weibo');
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0); assert.match(result.sources[0].skippedReason, /15/);
  assert.deepEqual(result.sources[0].items, old.items);
  f.advance(1); result = await f.refresh('weibo');
  assert.equal(f.calls.length, 1); assert.equal(result.sources[0].fetchedAt, START + 1);
});

test('manual force bypasses automatic cache but never bypasses the 60-second per-source limit', async () => {
  const old = saved('weibo', START - MIN_REFRESH_MS + 1), f = fixture({ cache: { [HOTSPOT_KEY + 'weibo']: old } });
  let result = await f.refresh('weibo', true);
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0); assert.match(result.sources[0].skippedReason, /1 分钟/);
  f.advance(1); result = await f.refresh('weibo', true);
  assert.equal(f.calls.length, 1); assert.equal(result.sources[0].fetchedAt, START + 1);
  f.advance(MIN_REFRESH_MS - 1); await f.refresh('weibo', true); assert.equal(f.calls.length, 1);
  f.advance(1); await f.refresh('weibo', true); assert.equal(f.calls.length, 2);
  // A throttled source does not throttle another source.
  await f.refresh('zhihu', true); assert.equal(f.calls.length, 3);
});

test('failed refresh preserves old items and timestamps, records attempt, and can recover after cooldown', async () => {
  let fail = true;
  const old = saved('weibo', START - AUTO_CACHE_MS), f = fixture({ cache: { [HOTSPOT_KEY + 'weibo']: old }, fetchImpl: async () => fail ? response(null, { ok: false, status: 503 }) : response(payload('weibo')) });
  let result = (await f.refresh('weibo', true)).sources[0];
  assert.deepEqual(result.items, old.items); assert.equal(result.fetchedAt, old.fetchedAt); assert.equal(result.providerReportedUpdatedAt, old.providerReportedUpdatedAt);
  assert.equal(result.providerStatus, old.providerStatus); assert.equal(result.lastAttemptAt, START); assert.match(result.error, /HTTP 503/);
  assert.deepEqual(f.stored[HOTSPOT_KEY + 'weibo'], result);
  f.advance(MIN_REFRESH_MS - 1); result = (await f.refresh('weibo', true)).sources[0]; assert.equal(f.calls.length, 1); assert.match(result.error, /503/);
  fail = false; f.advance(1); result = (await f.refresh('weibo', true)).sources[0]; assert.equal(f.calls.length, 2); assert.equal(result.error, null); assert.equal(result.fetchedAt, START + MIN_REFRESH_MS);
});

test('failed attempts without cache never manufacture a successful fetchedAt', async () => {
  const f = fixture({ fetchImpl: async () => { throw new Error('网络连接失败'); } });
  const source = (await f.refresh('weibo')).sources[0];
  assert.deepEqual(source.items, []); assert.equal(source.fetchedAt, null); assert.equal(source.lastAttemptAt, START); assert.match(source.error, /网络连接失败/);
  f.advance(MIN_REFRESH_MS - 1); await f.refresh('weibo'); assert.equal(f.calls.length, 1);
});

test('overlapping all-source and single-source requests share work while source writes settle independently', async t => {
  const gates = Object.fromEntries(HOTSPOT_SOURCES.map(s => [s.id, deferred()])), started = deferred();
  let startedCount = 0;
  const f = fixture({ fetchImpl: async url => { const id = new URL(url).searchParams.get('id'); if (++startedCount === HOTSPOT_SOURCES.length) started.resolve(); await gates[id].promise; return response(payload(id)); } });
  t.after(() => Object.values(gates).forEach(g => g.resolve()));
  let allSettled = false;
  const all = f.refresh('all', true).then(r => { allSettled = true; return r; });
  const onlyWeibo = f.refresh('weibo', true), secondAll = f.refresh('all');
  await started.promise; assert.equal(f.calls.length, HOTSPOT_SOURCES.length);
  gates.weibo.resolve();
  const weiboResult = await onlyWeibo;
  assert.equal(weiboResult.ok, true); assert.equal(allSettled, false);
  assert.ok(f.stored[HOTSPOT_KEY + 'weibo']); for (const s of HOTSPOT_SOURCES.filter(s => s.id !== 'weibo')) assert.equal(f.stored[HOTSPOT_KEY + s.id], undefined);
  for (const s of HOTSPOT_SOURCES.filter(s => s.id !== 'weibo')) gates[s.id].resolve();
  const results = await Promise.all([all, secondAll]); assert.ok(results.every(r => r.ok));
  assert.equal(f.calls.length, HOTSPOT_SOURCES.length); assert.equal(f.writes.length, HOTSPOT_SOURCES.length); assert.equal(Object.keys(f.stored).length, HOTSPOT_SOURCES.length);
});

test('one provider failure is isolated and does not erase its cache or block other providers', async () => {
  const old = saved('zhihu', START - AUTO_CACHE_MS), f = fixture({ cache: { [HOTSPOT_KEY + 'zhihu']: old }, fetchImpl: async url => { const id = new URL(url).searchParams.get('id'); if (id === 'zhihu') throw new Error('知乎榜单服务暂不可用'); return response(payload(id)); } });
  const result = await f.refresh('all', true); assert.equal(result.ok, true);
  const byId = Object.fromEntries(result.sources.map(s => [s.id, s]));
  for (const s of HOTSPOT_SOURCES.filter(s => s.id !== 'zhihu')) assert.equal(byId[s.id].error, null); assert.match(byId.zhihu.error, /暂不可用/);
  assert.deepEqual(byId.zhihu.items, old.items); assert.equal(byId.zhihu.fetchedAt, old.fetchedAt);
  assert.deepEqual(Object.keys(f.stored).sort(), HOTSPOT_SOURCES.map(s => HOTSPOT_KEY + s.id).sort());
});

for (const [name, makeResponse, expected] of [
  ['empty body', () => response(null, { text: async () => '' }), /有效 JSON/],
  ['malformed JSON', () => response(null, { text: async () => '<html>upstream error</html>' }), /有效 JSON/],
  ['HTTP failure', () => response(null, { ok: false, status: 429, text: async () => { throw new Error('must not read failed HTTP body'); } }), /HTTP 429/],
  ['provider error status', () => response(payload('weibo', { status: 'error' })), /有效榜单/],
  ['mismatched provider id', () => response(payload('zhihu')), /有效榜单/],
  ['empty items', () => response(payload('weibo', { items: [] })), /可用条目/],
  ['invalid items shape', () => response(payload('weibo', { items: {} })), /格式异常/],
  ['no safe links', () => response(payload('weibo', { items: [{ title: 'unsafe', url: 'https://evil.invalid/' }] })), /可用条目/],
  ['oversized response', () => response(null, { text: async () => ' '.repeat(2 * 1024 * 1024 + 1) }), /内容过大/],
]) {
  test(`${name} exposes a readable source error and preserves the previous snapshot`, async () => {
    const old = saved('weibo', START - AUTO_CACHE_MS), f = fixture({ cache: { [HOTSPOT_KEY + 'weibo']: old }, fetchImpl: async () => makeResponse() });
    const result = await f.refresh('weibo', true), source = result.sources[0];
    assert.equal(result.ok, true); assert.match(source.error, expected); assert.deepEqual(source.items, old.items); assert.equal(source.fetchedAt, old.fetchedAt); assert.equal(source.lastAttemptAt, START);
  });
}

for (const stage of ['headers', 'body']) {
  test(`timeout bounds stalled ${stage}, aborts fetch, and preserves cached data`, async () => {
    const old = saved('weibo', START - AUTO_CACHE_MS);
    const f = fixture({ cache: { [HOTSPOT_KEY + 'weibo']: old }, timeoutMs: 10, fetchImpl: async () => stage === 'headers' ? new Promise(() => {}) : response(null, { text: async () => new Promise(() => {}) }) });
    const result = await f.refresh('weibo', true), source = result.sources[0];
    assert.equal(result.ok, true); assert.match(source.error, /超时/); assert.deepEqual(source.items, old.items); assert.equal(source.fetchedAt, old.fetchedAt); assert.equal(source.lastAttemptAt, START);
    assert.equal(f.calls[0].options.signal.aborted, true);
  });
}

test('GET sanitizes stored items without reindexing valid ranks and rejects a mismatched cache identity', async () => {
  const cached = saved('weibo', START - 1000, { items: [{ rank: 1, title: 'bad URL', url: 'javascript:alert(1)' }, { rank: 7, title: ' valid ', url: links.weibo, extra: 'drop' }, { rank: 1000, title: 'bad rank', url: links.weibo }] });
  const f = fixture({ cache: { [HOTSPOT_KEY + 'weibo']: cached, [HOTSPOT_KEY + 'zhihu']: saved('baidu', START - 1000) } });
  const result = await f.get();
  assert.deepEqual(result.sources[0].items, [{ rank: 7, title: 'valid', url: links.weibo }]);
  assert.deepEqual(result.sources[1].items, []); assert.equal(result.sources[1].fetchedAt, null); assert.match(result.sources[1].error, /缓存格式异常/);
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
});

test('installed message listener responds only to hotspot messages and can be disposed', async () => {
  const f = fixture(); assert.equal(f.listeners.size, 1); const listener = [...f.listeners][0], answer = deferred();
  assert.equal(listener({ type: 'UNRELATED' }, f.sender, () => assert.fail('unrelated response')), false);
  assert.equal(listener({ type: 'X_SUITE_HOTSPOTS_GET' }, f.sender, answer.resolve), true);
  assert.equal((await answer.promise).ok, true); f.installed.dispose(); assert.equal(f.listeners.size, 0);
});

test('same-extension X and Twitter top-level pages may read caches and refresh only one named source', async () => {
  const f = fixture();
  for (const [index, origin] of ['https://x.com', 'https://twitter.com'].entries()) {
    const sender = { id: f.sender.id, url: origin + '/home', frameId: 0, tab: { id: 7, url: origin + '/home' } };
    assert.equal((await f.send({ type: 'X_SUITE_HOTSPOTS_GET' }, sender)).ok, true);
    assert.equal(f.calls.length, index);
    const source = index ? 'douyin' : 'weibo';
    assert.equal((await f.send({ type: 'X_SUITE_HOTSPOTS_REFRESH', source, force: true }, sender)).ok, true);
    assert.equal(f.calls.length, index + 1); assert.equal(new URL(f.calls.at(-1).url).searchParams.get('id'), source);
  }
});

test('content refresh rejects all, omitted/unknown source and malformed force without any fetch', async () => {
  const f = fixture(), sender = { id: f.sender.id, url: 'https://x.com/home', frameId: 0, tab: { id: 7, url: 'https://x.com/home' } };
  for (const patch of [{}, { source: 'all' }, { source: '__proto__' }, { source: ['weibo'] }, { source: 'xiaohongshu' }, { source: 'weibo', force: 'true' }]) {
    assert.equal((await f.send({ type: 'X_SUITE_HOTSPOTS_REFRESH', ...patch }, sender)).ok, false);
  }
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
});

test('content sender rejects foreign ids, frames, malformed tabs, credentials and cross-origin tab URLs', async () => {
  const f = fixture(), base = { id: f.sender.id, url: 'https://x.com/home', frameId: 0, tab: { id: 7, url: 'https://x.com/home' } };
  const bad = [{ ...base, id: 'foreign' }, { ...base, frameId: 1 }, { ...base, frameId: undefined }, { ...base, tab: undefined },
    ...[-1, 1.2, '7', null].map(id => ({ ...base, tab: { ...base.tab, id } })),
    ...['https://evil.invalid/home', 'https://twitter.com/home', 'http://x.com/home', 'https://x.com.evil.invalid/', 'https://u:p@x.com/home', 'not-url'].map(url => ({ ...base, tab: { ...base.tab, url } })),
    ...['https://u:p@x.com/home', 'https://www.x.com/home', 'https://x.com:8443/', 'https://x.com.evil.invalid/'].map(url => ({ ...base, url }))];
  for (const sender of bad) for (const request of [{ type: 'X_SUITE_HOTSPOTS_GET' }, { type: 'X_SUITE_HOTSPOTS_REFRESH', source: 'weibo', force: true }]) assert.equal((await f.send(request, sender)).ok, false);
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
});
