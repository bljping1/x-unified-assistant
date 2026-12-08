import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeXBangdan, installXHotspots, X_HOTSPOT_KEY, X_CACHE_MS, X_MIN_REFRESH_MS } from '../extension/suite/x-hotspots-background.js';

const START = 1_800_000_000_000;
const item = (id = '123', patch = {}) => ({ id, h: 'Author_1', n: '测试作者', t: '一个关于软件开发的公开讨论', v: 4567, r: 12.5, l: 32, age: 2.25, c: 'ai_coding', ...patch });
const payload = (patch = {}) => ({ updated: (START - 90000) / 1000, rate: [item('123')], views: [item('456', { h: 'Writer2', c: 'growth', v: 0, r: 0, l: 0, age: 0 })], ...patch });
const reply = (body, patch = {}) => ({ ok: true, status: 200, text: async () => JSON.stringify(body), ...patch });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { resolve, promise }; };

function fixture({ fetchImpl, cache, timeoutMs = 1000 } = {}) {
  let clock = START;
  const stored = cache ? { [X_HOTSPOT_KEY]: structuredClone(cache) } : {}, calls = [], writes = [], listeners = new Set();
  const api = {
    runtime: { id: 'x-hotspots-test', getURL: p => `chrome-extension://x-hotspots-test/${p}`, onMessage: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) } },
    storage: { local: {
      async get(key) { return { [key]: structuredClone(stored[key]) }; },
      async set(value) { writes.push(structuredClone(value)); Object.assign(stored, structuredClone(value)); },
    } },
  };
  const installed = installXHotspots(api, { now: () => clock, timeoutMs, fetchImpl: async (url, options) => { calls.push({ url, options }); return fetchImpl ? fetchImpl(url, options) : reply(payload()); } });
  const sender = { id: api.runtime.id, url: api.runtime.getURL('suite/index.html#hotspots'), frameId: 0 };
  const send = (request, from = sender) => installed.message(request, from);
  return { api, stored, calls, writes, listeners, installed, sender, send, clock: () => clock, advance: n => { clock += n; },
    get: () => send({ type: 'X_SUITE_X_HOTSPOTS_GET' }), refresh: force => send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', ...(force === undefined ? {} : { force }) }) };
}

test('normalization preserves source order and raw metrics, generates only X status links, and does not invent publication or follower fields', () => {
  const input = payload({ rate: [item('12', { v: 1, r: 2, rank: 99, url: 'https://evil.invalid/', fo: 999999 }), item('13', { v: 999, r: 999 })] });
  const normalized = normalizeXBangdan(input, START);
  assert.deepEqual(normalized.boards.rate.map(p => [p.id, p.rank, p.views, p.viewsPerHour]), [['12', 1, 1, 2], ['13', 2, 999, 999]]);
  assert.deepEqual(normalized.boards.rate[0], { id: '12', handle: 'Author_1', name: '测试作者', text: '一个关于软件开发的公开讨论', url: 'https://x.com/Author_1/status/12', rank: 1, views: 1, viewsPerHour: 2, likes: 32, ageHours: 2.25, category: 'ai_coding' });
  assert.equal(normalized.sourceUpdatedAt, START - 90000); assert.equal(normalized.fetchedAt, START);
  assert.equal('publishedAt' in normalized.boards.rate[0], false); assert.equal('followers' in normalized.boards.rate[0], false); assert.equal('fo' in normalized.boards.rate[0], false);
  assert.equal(input.rate[0].url, 'https://evil.invalid/'); // Input is not rewritten.
});

test('Web3 hiding and per-board ID deduplication preserve original rank gaps and count only excluded valid unique entries', () => {
  const data = normalizeXBangdan(payload({
    rate: [item('1'), item('2', { t: '比特币与代币市场' }), item('bad'), item('1', { t: '重复条目' }), item('3'), item('4', { n: 'Crypto observer' })],
    views: [item('1'), item('9', { t: 'A new NFT launch' }), item('8', { t: 'ethics in software' })],
  }), START);
  assert.deepEqual(data.boards.rate.map(p => [p.id, p.rank]), [['1', 1], ['3', 5]]);
  assert.deepEqual(data.boards.views.map(p => [p.id, p.rank]), [['1', 1], ['8', 3]]);
  assert.deepEqual(data.excluded, { rate: 2, views: 1 });
  const longText = '软件讨论 '.repeat(100) + ' Web3';
  const afterTruncation = normalizeXBangdan(payload({ rate: [item('1', { t: longText }), item('2')] }), START);
  assert.deepEqual(afterTruncation.boards.rate.map(p => p.rank), [2]); assert.equal(afterTruncation.excluded.rate, 1);
});

test('malformed identities are omitted, text/name are bounded, unsupported categories become none, and invalid metrics stay unknown', () => {
  const invalid = [item(123), item('-1'), item('1'.repeat(26)), item('1', { h: 'a/../../evil' }), item('1', { h: 'a'.repeat(16) }), item('1', { t: '   ' })];
  const data = normalizeXBangdan(payload({ rate: [...invalid, item('99', { n: '名'.repeat(150), t: '文'.repeat(500), v: '500', r: Infinity, l: -1, age: NaN, c: 'external-category' })] }), START);
  assert.equal(data.boards.rate.length, 1); const p = data.boards.rate[0];
  assert.equal(p.rank, invalid.length + 1); assert.equal(p.name.length, 100); assert.equal(p.text.length, 280); assert.equal(p.category, 'none');
  assert.deepEqual([p.views, p.viewsPerHour, p.likes, p.ageHours], [null, null, null, null]);
  assert.throws(() => normalizeXBangdan(payload({ rate: [] }), START), /可用推文/);
  assert.throws(() => normalizeXBangdan(payload({ views: Array(1001).fill(item()) }), START), /条目数量/);
  assert.equal(normalizeXBangdan(payload({ updated: (START + 600000) / 1000 }), START).sourceUpdatedAt, null);
});

test('numeric metrics beyond the safe number range are unknown, counts require integers, and rates/ages retain fractions', () => {
  const data = normalizeXBangdan(payload({ rate: [item('1', { v: Number.MAX_SAFE_INTEGER + 1, r: 1e100, l: Number.MAX_SAFE_INTEGER + 1, age: 1e100 }), item('2', { v: 12.5, l: 3.25, r: 123.75, age: 3.5 }), item('3', { v: Number.MAX_SAFE_INTEGER, l: Number.MAX_SAFE_INTEGER })] }), START);
  const p = data.boards.rate[0]; assert.deepEqual([p.views, p.viewsPerHour, p.likes, p.ageHours], [null, null, null, null]);
  assert.deepEqual([data.boards.rate[1].views, data.boards.rate[1].likes], [null, null]); assert.equal(data.boards.rate[1].viewsPerHour, 123.75); assert.equal(data.boards.rate[1].ageHours, 3.5);
  assert.deepEqual([data.boards.rate[2].views, data.boards.rate[2].likes], [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]);
});

test('successful cache roundtrip preserves every normalized field including rank gaps, zero metrics and exclusion counts', async () => {
  const f = fixture({ fetchImpl: async () => reply(payload({ rate: [item('10', { t: 'USDT market' }), item('11', { t: '<b>literal text</b>', r: 7.25, age: 0.5, c: 'finance' })] })) });
  const fresh = await f.refresh(); assert.equal(fresh.ok, true);
  const cached = await f.get(); assert.deepEqual(cached, fresh); assert.deepEqual(f.stored[X_HOTSPOT_KEY], fresh.data);
  assert.equal(cached.data.boards.rate[0].rank, 2); assert.equal(cached.data.excluded.rate, 1);
  assert.deepEqual([cached.data.boards.views[0].views, cached.data.boards.views[0].viewsPerHour, cached.data.boards.views[0].likes, cached.data.boards.views[0].ageHours], [0, 0, 0, 0]);
  assert.equal(f.calls.length, 1); assert.equal(f.writes.length, 2);
});

test('a valid source with only Web3 items caches an explicitly empty filtered board and retained excluded count', async () => {
  const f = fixture({ fetchImpl: async () => reply(payload({ rate: [item('1', { t: 'Web3 observation' })], views: [item('2', { n: 'Bitcoin author' })] })) });
  const fresh = await f.refresh(); assert.equal(fresh.ok, true); assert.equal(fresh.data.error, null);
  assert.deepEqual(fresh.data.boards, { rate: [], views: [] }); assert.deepEqual(fresh.data.excluded, { rate: 1, views: 1 }); assert.equal(fresh.data.fetchedAt, START);
  assert.deepEqual(await f.get(), fresh);
});

test('fetch uses only the public endpoint and sends no cookies, referrer, redirect, body or caller-supplied endpoint', async () => {
  const f = fixture(); const result = await f.send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', url: 'https://evil.invalid/', cookie: 'never-send' });
  assert.equal(result.ok, true); assert.equal(f.calls.length, 1);
  const { url, options } = f.calls[0]; assert.equal(url, `https://xbangdan.com/hot.json?t=${START}`);
  assert.equal(options.method, 'GET'); assert.equal(options.credentials, 'omit'); assert.equal(options.referrerPolicy, 'no-referrer'); assert.equal(options.redirect, 'error'); assert.equal(options.cache, 'no-store');
  assert.deepEqual(options.headers, { Accept: 'application/json' }); assert.equal(options.body, undefined); assert.ok(options.signal instanceof AbortSignal);
});

test('GET is read-only and untrusted extension pages or invalid force are rejected before fetching', async () => {
  const f = fixture(), empty = await f.get(); assert.equal(empty.ok, true); assert.equal(empty.data.fetchedAt, null); assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
  for (const from of [null, { ...f.sender, id: 'other' }, { ...f.sender, frameId: 1 }, { ...f.sender, url: 'https://x.com/home' }, { ...f.sender, url: 'chrome-extension://x-hotspots-test/ui/index.html' }, { ...f.sender, url: 'chrome-extension://x-hotspots-test/suite/index.html.evil' }]) assert.equal((await f.send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH' }, from)).ok, false);
  assert.equal((await f.refresh('true')).ok, false); assert.equal((await f.send({ type: 'UNKNOWN' })).ok, false); assert.equal(f.calls.length, 0);
  const accepted = await f.send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH' }, { ...f.sender, url: 'chrome-extension://x-hotspots-test/suite/index.html?view=hotspots#x' }); assert.equal(accepted.ok, true);
});

test('manual and automatic refresh share exactly three minutes', async () => {
  const f = fixture(); await f.refresh(); assert.equal(f.calls.length, 1);
  f.advance(X_MIN_REFRESH_MS - 1); let result = await f.refresh(true); assert.equal(f.calls.length, 1); assert.match(result.data.skippedReason, /3 分钟/);
  f.advance(1); result = await f.refresh(true); assert.equal(f.calls.length, 2); const latest = result.data.fetchedAt;
  f.advance(X_CACHE_MS - 1); result = await f.refresh(false); assert.equal(f.calls.length, 2); assert.match(result.data.skippedReason, /3 分钟/); assert.equal(result.data.fetchedAt, latest);
  f.advance(1); result = await f.refresh(false); assert.equal(f.calls.length, 3); assert.equal(result.data.fetchedAt, latest + X_CACHE_MS);
});

test('concurrent refreshes merge into one fetch and persist completion time separately from attempt time', async t => {
  const gate = deferred(), started = deferred(); t.after(() => gate.resolve());
  const f = fixture({ fetchImpl: async () => { started.resolve(); await gate.promise; return reply(payload()); } });
  const requests = [f.refresh(true), f.refresh(false), f.refresh(true)]; await started.promise; assert.equal(f.calls.length, 1);
  f.advance(5000); gate.resolve(); const results = await Promise.all(requests);
  assert.ok(results.every(r => r.ok)); assert.deepEqual(results[0], results[1]); assert.deepEqual(results[1], results[2]); assert.equal(f.writes.length, 2);
  assert.equal(results[0].data.lastAttemptAt, START); assert.equal(results[0].data.fetchedAt, START + 5000); assert.equal(results[0].data.sourceUpdatedAt, START - 90000);
});

test('invalid provider payload and network failure retain the complete previous boards and source times', async () => {
  let mode = 'good';
  const f = fixture({ fetchImpl: async () => { if (mode === 'network') throw new Error('网络连接暂不可用'); return mode === 'good' ? reply(payload()) : mode === 'empty' ? reply(payload({ rate: [], views: [] })) : mode === 'json' ? reply(null, { text: async () => '<html>unavailable</html>' }) : reply(null, { ok: false, status: 503 }); } });
  const original = (await f.refresh()).data;
  for (const failure of ['empty', 'json', 'http', 'network']) {
    mode = failure; f.advance(X_MIN_REFRESH_MS); const failed = await f.refresh(true);
    assert.equal(failed.ok, true); assert.equal(typeof failed.data.error, 'string'); assert.ok(failed.data.error.length > 5);
    assert.deepEqual(failed.data.boards, original.boards); assert.deepEqual(failed.data.excluded, original.excluded);
    assert.equal(failed.data.fetchedAt, original.fetchedAt); assert.equal(failed.data.sourceUpdatedAt, original.sourceUpdatedAt); assert.ok(failed.data.lastAttemptAt > original.lastAttemptAt);
    const calls = f.calls.length; await f.refresh(true); assert.equal(f.calls.length, calls); assert.deepEqual((await f.get()).data, failed.data);
  }
  mode = 'good'; f.advance(X_MIN_REFRESH_MS); assert.equal((await f.refresh(true)).data.error, null);
});

for (const stage of ['headers', 'body']) {
  test(`stalled ${stage} times out, aborts the request and leaves old source/fetch timestamps unchanged`, async () => {
    const cache = normalizeXBangdan(payload({ updated: (START - X_CACHE_MS - 90000) / 1000 }), START - X_CACHE_MS);
    const f = fixture({ cache, timeoutMs: 10, fetchImpl: async () => stage === 'headers' ? new Promise(() => {}) : reply(null, { text: async () => new Promise(() => {}) }) });
    const result = await f.refresh(true); assert.equal(result.ok, true); assert.match(result.data.error, /超时/);
    assert.deepEqual(result.data.boards, cache.boards); assert.equal(result.data.fetchedAt, cache.fetchedAt); assert.equal(result.data.sourceUpdatedAt, cache.sourceUpdatedAt); assert.equal(result.data.lastAttemptAt, START);
    assert.equal(f.calls[0].options.signal.aborted, true);
  });
}

test('cached URLs are regenerated from validated identity and cached metadata cannot invent additional output fields', async () => {
  const cache = normalizeXBangdan(payload(), START - 1000); cache.boards.rate[0].url = 'javascript:alert(1)'; cache.boards.rate[0].followers = 100000;
  const f = fixture({ cache }); const result = await f.get();
  assert.equal(result.data.boards.rate[0].url, 'https://x.com/Author_1/status/123'); assert.equal('followers' in result.data.boards.rate[0], false);
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
});

const contentSender = (f, url = 'https://x.com/home', tabId = 7, tabUrl = url) => ({ id: f.sender.id, frameId: 0, url, tab: { id: tabId, url: tabUrl } });

test('top-level X and Twitter scripts plus suite index are accepted while GET remains read-only', async () => {
  const f = fixture();
  for (const from of [
    contentSender(f), contentSender(f, 'https://x.com/i/lists/12345', 8), contentSender(f, 'https://twitter.com/home', 9),
    { ...f.sender, url: 'chrome-extension://x-hotspots-test/suite/index.html?view=xhotspots#xhotspots' },
  ]) assert.equal((await f.send({ type: 'X_SUITE_X_HOTSPOTS_GET' }, from)).ok, true);
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
  assert.equal((await f.send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH' }, contentSender(f))).ok, true);
  assert.equal(f.calls.length, 1);
});

test('content sender rejects fake domains, schemes, userinfo, mismatched origins, invalid tab IDs and subframes', async () => {
  const f = fixture(), good = contentSender(f);
  const badURLs = ['http://x.com/home', 'https://www.x.com/home', 'https://x.com.evil.invalid/home', 'https://x.com@evil.invalid/home', 'https://user@x.com/home', 'https://user:pass@twitter.com/home', 'https://x.com:444/home', 'javascript:alert(1)', 'https://www.twitter.com/home'];
  const invalid = [
    ...badURLs.map(url => contentSender(f, url)),
    ...badURLs.map(url => contentSender(f, 'https://x.com/home', 7, url)),
    contentSender(f, 'https://x.com/home', 7, 'https://twitter.com/home'),
    ...[-1, 1.5, NaN, null, undefined, '7'].map(id => ({ ...good, tab: { id, url: good.url } })),
    { ...good, frameId: 1 }, { ...good, frameId: undefined }, { ...good, id: 'other' },
    { ...good, tab: undefined }, { ...good, url: 'https://x.com/home', tab: { id: 7 } },
    { ...f.sender, url: 'chrome-extension://x-hotspots-test/suite/unknown.html' },
    { ...f.sender, url: 'chrome-extension://x-hotspots-test/suite/popup.html' },
    { ...f.sender, url: 'chrome-extension://x-hotspots-test/suite/index.html', frameId: 2 },
  ];
  for (const from of invalid) assert.equal((await f.send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH' }, from)).ok, false, JSON.stringify(from));
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
});

test('two X tabs, Twitter and workbench share one in-flight request and exact request-start window', async t => {
  const gate = deferred(), started = deferred(); t.after(() => gate.resolve());
  let delay = true;
  const f = fixture({ fetchImpl: async () => { if (delay) { started.resolve(); await gate.promise; } return reply(payload()); } });
  const refresh = (from, force = false) => f.send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', force }, from);
  const first = refresh(contentSender(f)); await started.promise;
  const others = [refresh(contentSender(f, 'https://x.com/i/lists/12345', 8), true), refresh(contentSender(f, 'https://twitter.com/home', 9)), f.refresh(true)];
  assert.equal(f.calls.length, 1); assert.equal(f.stored[X_HOTSPOT_KEY].lastAttemptAt, START);
  assert.equal((await f.get()).data.fetchedAt, null); // GET neither fetches nor hides an in-flight attempt.
  f.advance(5000); gate.resolve(); await Promise.all([first, ...others]); delay = false;
  f.advance(X_MIN_REFRESH_MS - 5001); const skipped = await refresh(contentSender(f, 'https://twitter.com/home', 9), true);
  assert.match(skipped.data.skippedReason, /3 分钟/); assert.equal(f.calls.length, 1);
  f.advance(1); await refresh(contentSender(f, 'https://x.com/i/lists/12345', 8)); assert.equal(f.calls.length, 2);
  assert.equal(X_CACHE_MS, X_MIN_REFRESH_MS); assert.equal(f.stored[X_HOTSPOT_KEY].lastAttemptAt, START + X_MIN_REFRESH_MS);
});

test('persisted attempt prevents immediate repeat after MV3 worker restart, including empty initial cache', async t => {
  const gate = deferred(), started = deferred(); t.after(() => gate.resolve());
  const f = fixture({ fetchImpl: async () => { started.resolve(); await gate.promise; return reply(payload()); } });
  const first = f.refresh(); await started.promise;
  let restartedCalls = 0;
  const restarted = installXHotspots(f.api, { now: f.clock, fetchImpl: async () => { restartedCalls++; return reply(payload()); } });
  t.after(() => restarted.dispose());
  const result = await restarted.message({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', force: true }, contentSender(f));
  assert.equal(result.ok, true); assert.match(result.data.skippedReason, /3 分钟/); assert.equal(restartedCalls, 0);
  gate.resolve(); await first;
});

test('older CDN source snapshot cannot replace newer cached data or source/fetch times', async () => {
  let updated = (START - 90000) / 1000, text = '第一份来源快照';
  const f = fixture({ fetchImpl: async () => reply(payload({ updated, rate: [item('123', { t: text })] })) });
  const original = (await f.refresh()).data;
  f.advance(X_MIN_REFRESH_MS); updated -= 10; text = '不能覆盖的新正文但旧来源时间';
  const stale = (await f.refresh()).data;
  assert.match(stale.error, /早于/); assert.deepEqual(stale.boards, original.boards); assert.deepEqual(stale.excluded, original.excluded);
  assert.equal(stale.sourceUpdatedAt, original.sourceUpdatedAt); assert.equal(stale.fetchedAt, original.fetchedAt); assert.equal(stale.lastAttemptAt, START + X_MIN_REFRESH_MS);
  f.advance(X_MIN_REFRESH_MS); updated = (START - 80000) / 1000; text = '来源时间向前更新';
  const fresh = (await f.refresh()).data; assert.equal(fresh.error, null); assert.equal(fresh.boards.rate[0].text, text); assert.equal(fresh.sourceUpdatedAt, updated * 1000);
});

test('unknown source times remain unknown initially, then cannot replace a cache with a known source time', async () => {
  let updated;
  const f = fixture({ fetchImpl: async () => reply(payload({ updated })) });
  let next = (await f.refresh()).data; assert.equal(next.error, null); assert.equal(next.sourceUpdatedAt, null);
  f.advance(X_MIN_REFRESH_MS); next = (await f.refresh()).data; assert.equal(next.error, null); assert.equal(next.sourceUpdatedAt, null);
  f.advance(X_MIN_REFRESH_MS); updated = (START - 90000) / 1000; const known = (await f.refresh()).data;
  for (const invalid of [undefined, null, '2026-01-01', 0, (f.clock() + 600000) / 1000]) {
    f.advance(X_MIN_REFRESH_MS); updated = invalid;
    // Keep the future timestamp beyond the normalization tolerance after advancing.
    if (typeof invalid === 'number' && invalid > START / 1000) updated = (f.clock() + 600000) / 1000;
    next = (await f.refresh()).data; assert.match(next.error, /更新时间缺失或异常/);
    assert.deepEqual(next.boards, known.boards); assert.equal(next.sourceUpdatedAt, known.sourceUpdatedAt); assert.equal(next.fetchedAt, known.fetchedAt);
  }
});

test('force cannot bypass recent legacy cache without an attempt time and invalid force never fetches from X', async () => {
  const cache = normalizeXBangdan(payload(), START - 1000); delete cache.lastAttemptAt;
  const f = fixture({ cache });
  const blocked = await f.send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', force: true }, contentSender(f));
  assert.match(blocked.data.skippedReason, /3 分钟/); assert.equal(f.calls.length, 0);
  for (const force of ['true', 1, null, {}, []]) assert.equal((await f.send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', force }, contentSender(f))).ok, false);
  assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
});

test('ten-minute clock rollback followed by network failure retains cached boards, source and fetch times', async () => {
  let offline = false;
  const f = fixture({ fetchImpl: async () => { if (offline) throw new Error('网络已断开'); return reply(payload()); } });
  const original = (await f.refresh()).data, originalStore = structuredClone(f.stored[X_HOTSPOT_KEY]);
  f.advance(-10 * 60 * 1000); offline = true;
  const writesBefore = f.writes.length, cached = (await f.get()).data;
  assert.deepEqual(cached.boards, original.boards); assert.deepEqual(cached.excluded, original.excluded);
  assert.equal(cached.fetchedAt, original.fetchedAt); assert.equal(cached.sourceUpdatedAt, original.sourceUpdatedAt); assert.equal(cached.lastAttemptAt, original.lastAttemptAt);
  assert.match(cached.error, /时钟回拨/); assert.equal(f.writes.length, writesBefore); assert.deepEqual(f.stored[X_HOTSPOT_KEY], originalStore);
  const failure = (await f.refresh(true)).data;
  assert.equal(f.calls.length, 4); assert.deepEqual(failure.boards, original.boards); assert.deepEqual(failure.excluded, original.excluded);
  assert.equal(failure.fetchedAt, original.fetchedAt); assert.equal(failure.sourceUpdatedAt, original.sourceUpdatedAt);
  assert.equal(failure.lastAttemptAt, f.clock()); assert.match(failure.error, /时钟回拨/); assert.match(failure.error, /网络已断开/);
  assert.deepEqual(f.stored[X_HOTSPOT_KEY], failure);
  const preserved = (await f.get()).data; assert.deepEqual(preserved.boards, original.boards); assert.equal(preserved.sourceUpdatedAt, original.sourceUpdatedAt); assert.equal(preserved.fetchedAt, original.fetchedAt);
  const skipped = (await f.refresh()).data; assert.match(skipped.skippedReason, /3 分钟/); assert.equal(f.calls.length, 4);
  f.advance(X_MIN_REFRESH_MS - 1); await f.refresh(true); assert.equal(f.calls.length, 4);
  f.advance(1); const retried = (await f.refresh()).data; assert.equal(f.calls.length, 7); assert.deepEqual(retried.boards, original.boards); assert.equal(retried.lastAttemptAt, f.clock());
});

test('rebased clock request window survives MV3 restart while still preserving future-dated old cache', async t => {
  const cache = normalizeXBangdan(payload(), START), f = fixture({ cache, fetchImpl: async () => { throw new Error('offline'); } });
  f.advance(-10 * 60 * 1000); await f.refresh();
  let calls = 0;
  const restarted = installXHotspots(f.api, { now: f.clock, fetchImpl: async () => { calls++; throw new Error('offline'); } });
  t.after(() => restarted.dispose());
  let result = await restarted.message({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', force: true }, contentSender(f));
  assert.equal(calls, 0); assert.match(result.data.skippedReason, /3 分钟/); assert.deepEqual(result.data.boards, cache.boards);
  f.advance(X_MIN_REFRESH_MS);
  result = await restarted.message({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', force: false }, contentSender(f));
  assert.equal(calls, 3); assert.deepEqual(result.data.boards, cache.boards); assert.equal(result.data.fetchedAt, cache.fetchedAt); assert.equal(result.data.sourceUpdatedAt, cache.sourceUpdatedAt);
});

test('clock rollback never relaxes validation of new remote timestamps or source monotonicity', async () => {
  const cache = normalizeXBangdan(payload(), START); let updated = payload().updated;
  const f = fixture({ cache, fetchImpl: async () => reply(payload({ updated, rate: [item('999', { t: '不应替换原榜的新响应' })] })) });
  f.advance(-10 * 60 * 1000);
  let result = (await f.refresh()).data; assert.match(result.error, /更新时间缺失或异常/); assert.deepEqual(result.boards, cache.boards); assert.equal(result.sourceUpdatedAt, cache.sourceUpdatedAt);
  f.advance(X_MIN_REFRESH_MS); updated = undefined;
  result = (await f.refresh()).data; assert.match(result.error, /更新时间缺失或异常/); assert.deepEqual(result.boards, cache.boards);
  f.advance(X_MIN_REFRESH_MS); updated = (f.clock() - 90000) / 1000;
  result = (await f.refresh()).data; assert.match(result.error, /早于/); assert.deepEqual(result.boards, cache.boards);
});

test('403 switches both boards together, respects the shared request window and remembers the primary timestamp on recovery', async () => {
  let mode = 'primary';
  const row = { id: '777', text: '公开中文内容', created_at: new Date(START - 3600000).toISOString(),
    views: 999, likes: 1, per_hour: 37, rate: 0.5, account: { handle: 'Writer', name: '作者', track: 'ai' } };
  const f = fixture({ fetchImpl: async (url, options) => {
    const u = new URL(url);
    if (u.hostname === 'xbangdan.com') {
      if (mode === 'stale') return reply(payload({ updated: (START - 120000) / 1000 }));
      return mode === 'primary' ? reply(payload()) : reply(null, { ok: false, status: 403 });
    }
    assert.equal(u.origin + u.pathname, 'https://lanbuzhu.org/api/open/v1/hot');
    assert.equal(u.searchParams.get('hours'), '24'); assert.equal(u.searchParams.get('limit'), '30');
    assert.equal(options.credentials, 'omit'); assert.equal(options.referrerPolicy, 'no-referrer');
    const sort = u.searchParams.get('sort');
    if (mode === 'partial' && sort === 'views') return reply({ rows: [] });
    return reply({ hours: 24, sort, rows: [
      { ...row, id: '700', account: { ...row.account, track: 'crypto' } },
      { ...row, id: sort === 'views' ? '888' : '777', url: 'https://example.invalid/' }
    ] });
  } });
  const original = (await f.refresh()).data;
  assert.equal(f.calls.length, 1);
  mode = 'blocked'; f.advance(X_MIN_REFRESH_MS);
  const backup = (await f.refresh()).data;
  assert.equal(backup.source, 'lanbuzhu'); assert.equal(backup.sourceUpdatedAt, null);
  assert.equal(backup.primaryUpdatedAt, original.sourceUpdatedAt); assert.equal(backup.error, null);
  assert.deepEqual(backup.excluded, { rate: 1, views: 1 });
  const [heat] = backup.boards.rate;
  assert.deepEqual([heat.rank, heat.category, heat.viewsPerHour, heat.ageHours, heat.url],
    [2, 'ai_coding', 37, 1.05, 'https://x.com/Writer/status/777']);
  assert.equal(backup.boards.views[0].id, '888'); assert.deepEqual((await f.get()).data, backup);
  await f.refresh(true); assert.equal(f.calls.length, 4);
  mode = 'partial'; f.advance(X_MIN_REFRESH_MS);
  const retained = (await f.refresh()).data;
  assert.equal(retained.source, 'lanbuzhu'); assert.match(retained.error, /403.*蓝不住/);
  assert.equal(retained.fetchedAt, backup.fetchedAt); assert.deepEqual(retained.boards, backup.boards);
  mode = 'stale'; f.advance(X_MIN_REFRESH_MS);
  assert.equal((await f.refresh()).data.source, 'lanbuzhu');
  mode = 'primary'; f.advance(X_MIN_REFRESH_MS);
  const restored = (await f.refresh()).data;
  assert.equal(restored.source, 'xbangdan'); assert.deepEqual(restored.boards, original.boards);
});
