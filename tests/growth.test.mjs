import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/suite/growth-core.js';
import { installGrowth, GROWTH_KEY } from '../extension/suite/growth-background.js';
import { compact, change } from '../extension/suite/growth.js';
const G = globalThis.XSuiteGrowthCore;
const DAY = 86400000, NOW = Date.UTC(2026, 9, 12, 12);
const user = (id, h, followers, name = h) => ({ __typename: 'User', rest_id: id, core: { screen_name: h, name }, legacy: { followers_count: followers } });
const tweet = (id, u, t, { views = 100, likes = 1, replies = 0, reposts = 0, quotes = 0, reply = false } = {}) => ({ __typename: 'Tweet', rest_id: id, core: { user_results: { result: u } }, views: { count: String(views) },
  legacy: { id_str: id, created_at: new Date(t).toUTCString(), favorite_count: likes, reply_count: replies, retweet_count: reposts, quote_count: quotes, ...(reply ? { in_reply_to_status_id_str: '1' } : {}) } });
const page = (...tweets) => ({ data: { home: { instructions: [{ entries: tweets.map(t => ({ content: { itemContent: { tweet_results: { result: t } } } })) }] } } });

test('extract reads public counts, skips repost wrappers and keeps author followers', () => {
  const me = user('9', 'Me', 120), bob = user('2', 'bob', 5000);
  const orig = tweet('20', bob, NOW - 3600000, { views: 900, likes: 7 });
  const wrapper = { rest_id: '21', core: { user_results: { result: me } }, legacy: { id_str: '21', created_at: new Date(NOW).toUTCString(), favorite_count: 7, retweeted_status_result: { result: orig } } };
  const b = G.extract(page(tweet('10', me, NOW - 7200000, { views: 1234, likes: 5, replies: 2 }), wrapper));
  assert.deepEqual(b.posts.map(p => p.id).sort(), ['10', '20']);
  assert.equal(b.posts.find(p => p.id === '10').views, 1234);
  assert.deepEqual(b.users.map(u => [u.handle, u.followers]).sort(), [['bob', 5000], ['me', 120]]);
  assert.deepEqual(G.validate(JSON.parse(JSON.stringify(b))).posts.length, 2);
});

test('validate rejects forged fields', () => {
  assert.throws(() => G.validate({ posts: [{ id: 'x', authorId: '1', t: NOW, reply: false }], users: [] }));
  assert.throws(() => G.validate({ posts: [], users: [{ id: '1', handle: 'a', followers: -1 }] }));
  const clean = G.validate({ posts: [{ id: '1', authorId: '2', t: NOW, reply: false, views: 3, extra: 'x' }], users: [] });
  assert.equal(clean.posts[0].extra, undefined);
});

test('growth dashboard windows, follower delta, previous period and top posts', () => {
  const s = G.emptyState();
  const meAt = n => user('9', 'me', n);
  G.apply(s, 'me', G.extract(page(tweet('1', meAt(100), NOW - 9 * DAY, { views: 50 }))), NOW - 9 * DAY);
  G.apply(s, 'me', G.extract(page(tweet('2', meAt(110), NOW - 3 * DAY, { views: 500, likes: 9, replies: 3 }))), NOW - 3 * DAY);
  G.apply(s, 'me', G.extract(page(tweet('3', meAt(130), NOW - 3600000, { views: 80, reply: true }))), NOW);
  const g7 = G.growth(s, { viewer: 'me', days: 7 }, NOW);
  assert.equal(g7.totals.posts, 1); assert.equal(g7.totals.replies, 1); assert.equal(g7.totals.views, 580);
  assert.equal(g7.totals.comments, 3); assert.equal(g7.previous.views, 50);
  assert.equal(g7.followers.current, 130); assert.equal(g7.followers.delta, 30); assert.equal(g7.followers.partial, false);
  assert.equal(g7.top[0].id, '2'); assert.match(g7.top[0].url, /x\.com\/me\/status\/2$/);
  assert.equal(g7.trend.length, 30); assert.equal(g7.trend.at(-1).followers, 130);
  const g1 = G.growth(s, { viewer: 'me', days: 1 }, NOW);
  assert.equal(g1.totals.replies, 1); assert.equal(g1.followers.delta, 20);
});

test('circle board ranks peers by posts, speed, engagement, growth and tier, and reports my rank', () => {
  const s = G.emptyState(), me = user('9', 'me', 300), bob = user('2', 'bob', 5000), amy = user('3', 'amy', 200000);
  G.apply(s, 'me', G.extract(page(tweet('30', amy, NOW - 2 * DAY))), NOW - 2 * DAY);
  G.apply(s, 'me', G.extract(page(
    tweet('10', me, NOW - 2 * 3600000, { views: 2000, likes: 50 }),
    tweet('11', bob, NOW - 10 * 3600000, { views: 1000 }), tweet('12', bob, NOW - 5 * 3600000, { views: 100, reply: true }),
    tweet('13', user('3', 'amy', 201000), NOW - 3600000, { views: 90000, likes: 400 }))), NOW);
  const posts = G.circle(s, { viewer: 'me', days: 7, board: 'posts' }, NOW);
  assert.deepEqual(posts.rows.map(r => r.handle), ['amy', 'bob', 'me']); // 同为 2 条时粉丝多者在前
  assert.equal(posts.me.rank, 3); assert.equal(posts.me.of, 3);
  const speed = G.circle(s, { viewer: 'me', days: 7, board: 'speed' }, NOW);
  assert.equal(speed.rows[0].handle, 'amy'); assert.equal(speed.rows[1].handle, 'me'); assert.equal(speed.rows[1].speed, 1000);
  const tier = G.circle(s, { viewer: 'me', days: 7, board: 'engage', tier: 'm' }, NOW);
  assert.deepEqual(tier.rows.map(r => r.handle), ['bob']); assert.equal(tier.me.rank, null);
  const growth = G.circle(s, { viewer: 'me', days: 7, board: 'growth' }, NOW);
  assert.deepEqual(growth.rows.map(r => [r.handle, r.growth]), [['amy', 1000]]);
  assert.throws(() => G.circle(s, { board: 'nope' }, NOW));
});

test('storage caps prune others before my own posts', () => {
  const s = G.emptyState(), me = user('9', 'me', 1);
  G.apply(s, 'me', G.extract(page(tweet('1', me, NOW - DAY))), NOW);
  const a = s.accounts.me;
  for (let i = 0; i < G.LIMITS.posts + 50; i++) a.posts[String(1000 + i)] = { a: '2', t: NOW - i * 1000, r: 0, s: NOW };
  G.apply(s, 'me', { posts: [], users: [] }, NOW);
  assert.ok(Object.keys(a.posts).length <= G.LIMITS.posts); assert.ok(a.posts['1']);
});

function fakeApi(senderUrl) {
  const store = {}, listeners = [];
  return { store, listeners, runtime: { id: 'ext', getURL: p => 'chrome-extension://ext/' + p, onMessage: { addListener: f => listeners.push(f), removeListener() {} } },
    storage: { local: { get: async k => ({ [k]: store[k] }), set: async v => Object.assign(store, v) } } };
}
const call = (api, msg, sender) => new Promise(r => api.listeners[0](msg, sender, r));

test('background accepts x.com observations and serves the suite only', async () => {
  const api = fakeApi(); installGrowth(api, { now: () => NOW });
  const x = { id: 'ext', frameId: 0, url: 'https://x.com/home', tab: { id: 1, url: 'https://x.com/home' } };
  const batch = G.extract(page(tweet('10', user('9', 'me', 42), NOW - 3600000, { views: 77 })));
  assert.deepEqual(await call(api, { type: 'X_SUITE_GROWTH_OBSERVE', viewer: 'me', batch }, x), { ok: true });
  assert.ok(api.store[GROWTH_KEY].accounts.me);
  const denied = await call(api, { type: 'X_SUITE_GROWTH_GET', days: 7 }, x); assert.equal(denied.ok, false);
  const evil = await call(api, { type: 'X_SUITE_GROWTH_OBSERVE', viewer: 'me', batch }, { ...x, url: 'https://evil.example/' }); assert.equal(evil.ok, false);
  const r = await call(api, { type: 'X_SUITE_GROWTH_GET', days: 7, viewer: 'me', board: 'posts', tier: 'all' }, { id: 'ext', url: 'chrome-extension://ext/suite/index.html#growth' });
  assert.equal(r.ok, true); assert.equal(r.growth.totals.views, 77); assert.equal(r.growth.followers.current, 42); assert.equal(r.circle.rows[0].handle, 'me');
});

test('number formatting', () => {
  assert.equal(compact(12345), '1.2万'); assert.equal(compact(250000), '25万'); assert.equal(compact(-30), '-30'); assert.equal(compact(null), '—');
  assert.equal(change(150, 100), 50); assert.equal(change(5, 0), null);
});
