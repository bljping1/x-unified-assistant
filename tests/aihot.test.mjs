import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanAihot, installAihot, AIHOT_KEY } from '../extension/suite/aihot-background.js';
const hot = { items: [{ title: 'Karpathy：漏斗', links: { aihot: 'https://aihot.news/items/a', original: 'https://x.com/karpathy/status/1' }, sourceCount: 7, sourceNames: ['X：A', 'IT之家'], latestAt: '2026-10-12T01:40:20.000Z' }, { title: '', links: {} }, { title: '坏链接', links: { original: 'javascript:alert(1)' } }] };
const picks = { items: [{ title: '七步教程', summary: '摘要', score: 70, category: 'tip', source: { name: 'X：Meshy' }, links: { original: 'https://x.com/MeshyAI/status/2', aihot: 'https://aihot.news/items/b' }, publishedAt: '2026-10-12T07:44:47.000Z' }] };
test('cleanAihot keeps safe fields and https links only', () => {
  const d = cleanAihot(hot, picks, 5);
  assert.equal(d.topics.length, 2); assert.equal(d.topics[0].url, 'https://x.com/karpathy/status/1'); assert.equal(d.topics[1].url, null);
  assert.equal(d.items[0].category, '技巧'); assert.equal(d.items[0].score, 70); assert.equal(d.fetchedAt, 5);
  assert.throws(() => cleanAihot({}, picks));
});
test('background caches, rejects page senders and falls back to cache on errors', async () => {
  const store = {}, listeners = []; let t = 1_000_000, calls = 0, fail = false;
  const api = { runtime: { id: 'ext', getURL: p => 'chrome-extension://ext/' + p, onMessage: { addListener: f => listeners.push(f), removeListener() {} } }, storage: { local: { get: async keys => Object.fromEntries(keys.map(key => [key, store[key]])), set: async v => Object.assign(store, v) } } };
  installAihot(api, { now: () => t, fetcher: async url => { calls++; if (fail) return { ok: false, status: 503 }; return { ok: true, status: 200, json: async () => url.includes('hot-topics') ? hot : picks }; } });
  const call = (type, url = 'chrome-extension://ext/suite/index.html') => new Promise(r => { if (!listeners[0]({ type }, { id: 'ext', url }, r)) setTimeout(() => r('sync'), 0); });
  const a = await call('X_SUITE_AIHOT_GET'); assert.equal(a.ok, true); assert.equal(calls, 2); assert.ok(store[AIHOT_KEY]);
  await call('X_SUITE_AIHOT_GET'); assert.equal(calls, 2);
  t += 20 * 60 * 1000; fail = true; const c = await call('X_SUITE_AIHOT_REFRESH'); assert.equal(c.ok, true); assert.ok(c.warning);
  const evil = await new Promise(r => listeners[0]({ type: 'X_SUITE_AIHOT_GET' }, { id: 'ext', url: 'https://x.com/home' }, r)); assert.equal(evil.ok, false);
});

test('AIHOT protection persists a retry delay across workers and preserves cached results', async () => {
  const store = { [AIHOT_KEY]: cleanAihot(hot, picks, 1) };
  let now = 20 * 60 * 1000, calls = 0, restricted = true, listener;
  const api = {
    runtime: { id: 'ext', getURL: p => 'chrome-extension://ext/' + p,
      onMessage: { addListener: fn => { listener = fn; }, removeListener: () => { listener = null; } } },
    storage: { local: {
      get: async keys => Object.fromEntries(keys.map(key => [key, store[key]])),
      set: async data => Object.assign(store, data),
    } },
  };
  const worker = () => installAihot(api, {
    now: () => now,
    fetcher: async url => {
      calls++;
      const isHot = url.endsWith('hot-topics');
      if (restricted) return { ok: false, status: isHot ? 503 : 567 };
      return { ok: true, status: 200, json: async () => isHot ? hot : picks };
    },
  });
  const refresh = () => new Promise(resolve => listener(
    { type: 'X_SUITE_AIHOT_REFRESH' }, { id: 'ext', url: 'chrome-extension://ext/suite/index.html' }, resolve,
  ));
  const original = worker();
  const deferred = await refresh();
  assert.deepEqual(deferred.data, store[AIHOT_KEY]);
  assert.match(deferred.warning, /567/);
  assert.equal(deferred.retryAt, now + 60 * 60 * 1000);
  assert.equal(calls, 2);
  original.dispose();

  const restarted = worker();
  assert.deepEqual(await refresh(), deferred);
  assert.equal(calls, 2);
  delete store[AIHOT_KEY];
  const withoutCache = await refresh();
  assert.equal(withoutCache.ok, false);
  assert.match(withoutCache.error, /567/);
  assert.equal(calls, 2);

  now = deferred.retryAt;
  restricted = false;
  assert.equal((await refresh()).data.fetchedAt, now);
  assert.equal(calls, 4);
  restarted.dispose();
});
