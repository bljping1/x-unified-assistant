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

const said = (id, u, t, text, opts = {}) => { const tw = tweet(id, u, t, opts); tw.legacy.full_text = text; return tw; };

test('my own posts keep their text (others only when viral); replies lose the auto @ and trailing media link', () => {
  const me = user('9', 'me', 100), bob = user('2', 'bob', 5000), s = G.emptyState();
  G.apply(s, 'me', G.extract(page(
    said('1', me, NOW - DAY, '兄弟们，评论区是被低估的涨粉入口 &amp; 我试过 https://t.co/AbC123', { views: 900 }),
    said('2', me, NOW - DAY, '@bob @carol_x 这个我同意😂', { reply: true, likes: 4 }),
    said('3', bob, NOW - DAY, '别人的普通帖子正文不该被存下', { views: 4999, likes: 49 }))), NOW);
  const posts = s.accounts.me.posts;
  assert.equal(posts['1'].x, '兄弟们，评论区是被低估的涨粉入口 & 我试过');
  assert.equal(posts['2'].x, '这个我同意😂');
  assert.equal(posts['3'].x, undefined); assert.equal(posts['3'].v, 4999);
  // 以后只更新数字的批次不会把正文冲掉
  const update = G.extract(page(tweet('1', me, NOW - DAY, { views: 1200 }))); delete update.posts[0].text;
  G.apply(s, 'me', update, NOW); assert.equal(posts['1'].x, '兄弟们，评论区是被低估的涨粉入口 & 我试过'); assert.equal(posts['1'].v, 1200);
  assert.throws(() => G.validate({ posts: [{ id: '5', authorId: '9', t: NOW, reply: false, text: 'x'.repeat(501) }], users: [] }));
});

test('style candidates pick my best originals by views and replies by likes + 2×comments', () => {
  const me = user('9', 'me', 100), s = G.emptyState();
  const items = [
    said('1', me, NOW - 2 * DAY, '平平无奇的一条帖子内容', { views: 100 }),
    said('2', me, NOW - 3 * DAY, '这条爆了，兄弟们冲😂😂', { views: 1000 }),
    said('3', me, NOW - 4 * DAY, '中等表现的一条帖子', { views: 300 }),
    said('4', me, NOW - 5 * DAY, '这条爆了，兄弟们冲😂😂', { views: 50 }),   // 重复正文只留表现好的那条
    said('5', me, NOW - 6 * DAY, 'https://t.co/onlylink', { views: 99999 }), // 没有正文的不选
    said('6', me, NOW - 80 * DAY, '太久以前的帖子不算', { views: 99999 }),
    said('7', me, NOW - DAY, '@bob 回复里说得最好的一句话', { reply: true, likes: 3, replies: 2 }),
    said('8', me, NOW - DAY, '@bob 一条没人理的回复内容', { reply: true, likes: 0, replies: 0 }),
  ];
  G.apply(s, 'me', G.extract(page(...items)), NOW);
  const c = G.styleCandidates(s, { viewer: 'me', days: 60 }, NOW);
  assert.deepEqual(c.originals.map(x => x.id), ['2', '3', '1']);
  assert.equal(c.originals[0].ratio, 3.3); assert.equal(c.originals[0].url, 'https://x.com/me/status/2');
  assert.deepEqual(c.replies.map(x => [x.id, x.text]), [['7', '回复里说得最好的一句话']]);
  assert.equal(c.mine, 7); assert.equal(c.handle, 'me');
  assert.throws(() => G.styleCandidates(s, { viewer: 'me', days: 7 }, NOW));
  assert.deepEqual(G.styleCandidates(G.emptyState(), { viewer: 'me' }, NOW).originals, []);
});

test('style candidates are served to the suite page only', async () => {
  const api = fakeApi(); installGrowth(api, { now: () => NOW });
  const x = { id: 'ext', frameId: 0, url: 'https://x.com/home', tab: { id: 1, url: 'https://x.com/home' } };
  await call(api, { type: 'X_SUITE_GROWTH_OBSERVE', viewer: 'me', batch: G.extract(page(said('10', user('9', 'me', 42), NOW - 3600000, '我自己写的一条测试帖子', { views: 77 }))) }, x);
  assert.equal((await call(api, { type: 'X_SUITE_GROWTH_STYLE' }, x)).ok, false);
  const r = await call(api, { type: 'X_SUITE_GROWTH_STYLE', days: 60 }, { id: 'ext', url: 'chrome-extension://ext/suite/index.html#ai' });
  assert.equal(r.ok, true); assert.equal(r.style.originals[0].text, '我自己写的一条测试帖子');
});

test('number formatting', () => {
  assert.equal(compact(12345), '1.2万'); assert.equal(compact(250000), '25万'); assert.equal(compact(-30), '-30'); assert.equal(compact(null), '—');
  assert.equal(change(150, 100), 50); assert.equal(change(5, 0), null);
});

const media = (tw, type) => { tw.legacy.extended_entities = { media: [{ type }] }; return tw; };
test('爆文库：别人的原创够 5000 浏览或 50 赞（或是监控账号）才存正文和形式；回复不存', () => {
  const me = user('9', 'me', 100), bob = user('2', 'bob', 5000), amy = user('3', 'Amy_W', 300), s = G.emptyState();
  G.apply(s, 'me', G.extract(page(
    media(said('31', bob, NOW - 3600000, '这条视频爆了', { views: 20000, likes: 10 }), 'video'),
    media(said('32', bob, NOW - 3600000, '图文，赞多', { views: 100, likes: 60 }), 'photo'),
    said('33', bob, NOW - 3600000, '数字不够', { views: 4000, likes: 3 }),
    said('34', amy, NOW - 3600000, '监控账号随手一条', { views: 12, likes: 0 }),
    said('35', amy, NOW - 3600000, '@bob 监控账号的回复不存', { views: 9000, reply: true }),
    media(said('36', me, NOW - 3600000, '我自己的帖子', { views: 3 }), 'animated_gif'))), NOW, { watch: ['amy_w', '@bad', 'x'.repeat(16)] });
  const p = s.accounts.me.posts;
  assert.deepEqual([p['31'].x, p['31'].m], ['这条视频爆了', 'v']);
  assert.deepEqual([p['32'].x, p['32'].m], ['图文，赞多', 'p']);
  assert.equal(p['33'].x, undefined); assert.equal(p['33'].m, undefined);
  assert.equal(p['34'].x, '监控账号随手一条');
  assert.equal(p['35'].x, undefined);
  assert.deepEqual([p['36'].x, p['36'].m], ['我自己的帖子', 'v']);
  // 之后只更新数字、没有正文的批次不冲掉正文
  const update = G.extract(page(tweet('31', bob, NOW - 3600000, { views: 30000 }))); delete update.posts[0].text;
  G.apply(s, 'me', update, NOW); assert.equal(p['31'].x, '这条视频爆了'); assert.equal(p['31'].v, 30000);
  assert.throws(() => G.validate({ posts: [{ id: '5', authorId: '9', t: NOW, reply: false, media: 'gif' }], users: [] }));
});

test('爆文筛选：爆发指数、级别、形式、门槛、只看监控、时间范围和排序', () => {
  const s = G.emptyState(), bob = user('2', 'bob', 5000), amy = user('3', 'amy', 300), me = user('9', 'me', 100);
  G.apply(s, 'me', G.extract(page(
    media(said('41', bob, NOW - 2 * 3600000, '两小时 1 万浏览', { views: 10000, likes: 80 }), 'photo'),   // 5000/小时 → 爆发
    said('42', bob, NOW - 10 * 3600000, '十小时 1 万浏览', { views: 10000, likes: 300 }),                 // 1000/小时 → 高速
    media(said('43', amy, NOW - 3600000, '监控账号的视频', { views: 200, likes: 2 }), 'video'),            // 200/小时 → 普通
    said('44', bob, NOW - 5 * DAY, '五天前的', { views: 900000, likes: 9000 }),
    said('45', me, NOW - 3600000, '自己的不进爆文', { views: 99999 }))), NOW, { watch: ['amy'] });
  const run = f => G.viral(s, { viewer: 'me', watch: ['amy'], ...f }, NOW);
  let r = run({});
  assert.deepEqual(r.rows.map(x => x.id), ['41', '42', '43']); assert.equal(r.total, 3);
  assert.deepEqual(r.rows.map(x => [x.burst, x.tier, x.media]), [[5000, 'hot', 'photo'], [1000, 'fast', 'text'], [200, 'normal', 'video']]);
  assert.equal(r.rows[0].url, 'https://x.com/bob/status/41'); assert.equal(r.rows[2].watched, true);
  assert.deepEqual(run({ level: 'fast' }).rows.map(x => x.id), ['41', '42']);
  assert.deepEqual(run({ level: 'hot' }).rows.map(x => x.id), ['41']);
  assert.deepEqual(run({ form: 'video' }).rows.map(x => x.id), ['43']);
  assert.deepEqual(run({ form: 'text' }).rows.map(x => x.id), ['42']);
  assert.deepEqual(run({ minLikes: 100 }).rows.map(x => x.id), ['42']);
  assert.deepEqual(run({ minViews: 10000, sort: 'time' }).rows.map(x => x.id), ['41', '42']);
  assert.deepEqual(run({ scope: 'watch' }).rows.map(x => x.id), ['43']);
  assert.deepEqual(run({ days: 7, sort: 'views' }).rows.map(x => x.id), ['44', '41', '42', '43']);
  assert.throws(() => run({ sort: 'evil' })); assert.throws(() => run({ days: 2 })); assert.throws(() => run({ minViews: -1 }));
});

test('爆文库最多保留 800 条别人的正文：超出时去掉最旧的正文，数字保留', () => {
  const s = G.emptyState(), bob = user('2', 'bob', 5000), tweets = [];
  for (let i = 0; i < 805; i++) tweets.push(said(String(1000 + i), bob, NOW - (900 - i) * 60000, `第 ${i} 条爆文`, { views: 6000 }));
  for (let i = 0; i < tweets.length; i += 250) G.apply(s, 'me', G.extract(page(...tweets.slice(i, i + 250))), NOW);
  const p = s.accounts.me.posts, kept = Object.values(p).filter(x => x.x);
  assert.equal(kept.length, 800); assert.equal(p['1000'].x, undefined); assert.equal(p['1000'].v, 6000); assert.equal(p['1804'].x, '第 804 条爆文');
});

test('爆文只给助手主页面读；收集时读监控名单', async () => {
  const api = fakeApi(); installGrowth(api, { now: () => NOW });
  api.store['x-suite:watch:v1'] = ['amy'];
  const x = { id: 'ext', frameId: 0, url: 'https://x.com/home', tab: { id: 1, url: 'https://x.com/home' } };
  const batch = G.extract(page(user('9', 'me', 42), said('51', user('3', 'amy', 300), NOW - 3600000, '监控账号的新帖', { views: 10 })));
  assert.deepEqual(await call(api, { type: 'X_SUITE_GROWTH_OBSERVE', viewer: 'me', batch }, x), { ok: true });
  assert.equal((await call(api, { type: 'X_SUITE_GROWTH_VIRAL', viewer: 'me', filters: {} }, x)).ok, false);
  const r = await call(api, { type: 'X_SUITE_GROWTH_VIRAL', viewer: 'me', filters: { scope: 'watch', days: 1, sort: 'time' } }, { id: 'ext', url: 'chrome-extension://ext/suite/index.html#viral' });
  assert.equal(r.ok, true); assert.deepEqual(r.viral.rows.map(x => [x.handle, x.text, x.watched]), [['amy', '监控账号的新帖', true]]);
  const bad = await call(api, { type: 'X_SUITE_GROWTH_VIRAL', filters: { sort: 'evil' } }, { id: 'ext', url: 'chrome-extension://ext/suite/index.html#viral' });
  assert.equal(bad.ok, false);
});

// —— 粉丝体检 ——
const fan = (id, h, { followers = 3, following = 2000, posts = 0, created = NOW - 10 * DAY, avatar = 'https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png', bio = '', blue = false, followsMe = true, interstitial } = {}) => ({
  __typename: 'User', rest_id: id, is_blue_verified: blue, core: { screen_name: h, name: h, created_at: new Date(created).toUTCString() }, avatar: { image_url: avatar }, profile_bio: { description: bio },
  relationship_perspectives: { following: false, followed_by: followsMe }, legacy: { followers_count: followers, friends_count: following, statuses_count: posts, favourites_count: 0, ...(interstitial ? { profile_interstitial_type: interstitial } : {}) } });
const followersPage = (...users) => ({ data: { user: { result: { timeline: { timeline: { instructions: [{ type: 'TimelineAddEntries', entries: users.map(u => ({ content: { entryType: 'TimelineTimelineItem', itemContent: { itemType: 'TimelineUser', user_results: { result: u } } } })) }] } } } } } });

test('粉丝资料：粉丝列表里的公开资料（关注数、帖子数、注册时间、默认头像、简介、是否关注我）都记下，下次没带的字段沿用', () => {
  const s = G.emptyState();
  const b = G.extract(followersPage(fan('11', 'zombie12345678'), fan('12', 'RealPerson', { followers: 800, following: 300, posts: 2400, created: NOW - 900 * DAY, avatar: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg', bio: '写代码的', blue: true })));
  const z = b.users.find(u => u.id === '11');
  assert.deepEqual({ ...z, created: !!z.created }, { id: '11', handle: 'zombie12345678', name: 'zombie12345678', followers: 3, following: 2000, posts: 0, likes: 0, created: true, defaultAvatar: true, bio: false, blue: false, followsMe: true, iFollow: false, adultTerm: '' });
  G.apply(s, 'me', JSON.parse(JSON.stringify(b)), NOW);
  const u = s.accounts.me.users['11'];
  assert.deepEqual([u.fg, u.pc, u.da, u.bi, u.fb, u.fbAt], [2000, 0, true, false, true, NOW]);
  G.apply(s, 'me', { posts: [], users: [{ id: '11', handle: 'zombie12345678', name: '', followers: 4 }] }, NOW + 1000);
  assert.deepEqual([s.accounts.me.users['11'].followers, s.accounts.me.users['11'].pc, s.accounts.me.users['11'].fb, s.accounts.me.users['11'].fbAt], [4, 0, true, NOW]);
  assert.throws(() => G.validate({ posts: [], users: [{ id: '1', handle: 'a', followers: 1, followsMe: 'yes' }] }));
  assert.throws(() => G.validate({ posts: [], users: [{ id: '1', handle: 'a', followers: 1, posts: -1 }] }));
});

test('僵尸分：默认头像、零帖子、刚注册、疯狂关注、数字用户名会加分；蓝 V、老号、粉丝多会减分', () => {
  const z = G.zombieScore({ handle: 'zombie12345678', followers: 1, fg: 2500, pc: 0, ca: NOW - 5 * DAY, da: true, bi: false }, NOW);
  assert.equal(z.level, 'zombie'); assert.equal(z.score, 100);
  assert.deepEqual(z.reasons, ['默认头像', '没有简介', '一条帖子都没发过', '粉丝只有 1 个', '关注了 2500 人、粉丝却只有 1', '注册不到 30 天', '用户名结尾一长串数字（像系统默认生成的）']);
  const low = G.zombieScore({ handle: 'quiet_guy', followers: 6, fg: 120, pc: 3, ca: NOW - 400 * DAY, da: false, bi: false }, NOW);
  assert.deepEqual([low.level, low.score], ['low', 36]);
  const real = G.zombieScore({ handle: 'writer', followers: 900, fg: 300, pc: 3000, ca: NOW - 1000 * DAY, da: false, bi: true, bv: true }, NOW);
  assert.deepEqual([real.level, real.score, real.reasons], ['ok', 0, []]);
  assert.equal(G.zombieScore({ handle: 'x', followers: 50, rs: true }, NOW).reasons[0], 'X 标记为受限或可疑账号');
});

test('粉丝体检：只算关注我的人，分档计数、筛选、排序；后台只给助手主页面读', async () => {
  const s = G.emptyState();
  G.apply(s, 'me', G.extract(page(user('9', 'me', 300))), NOW);
  G.apply(s, 'me', G.extract(followersPage(fan('11', 'zombie12345678'), fan('12', 'writer', { followers: 900, following: 300, posts: 3000, created: NOW - 1000 * DAY, avatar: 'https://pbs.twimg.com/a.jpg', bio: 'hi', blue: true }),
    fan('13', 'quiet_guy', { followers: 6, following: 120, posts: 3, created: NOW - 400 * DAY, avatar: 'https://pbs.twimg.com/b.jpg' }), fan('14', 'notafan', { followsMe: false }))), NOW);
  const all = G.fans(s, { viewer: 'me', level: 'all' }, NOW);
  assert.deepEqual([all.total, all.counts, all.myFollowers, all.withPosts], [3, { zombie: 1, low: 1, ok: 1 }, 300, 3]);
  assert.deepEqual(all.rows.map(r => r.handle), ['zombie12345678', 'quiet_guy', 'writer']);
  assert.equal(all.rows[0].url, 'https://x.com/zombie12345678');
  assert.deepEqual(G.fans(s, { viewer: 'me' }, NOW).rows.map(r => r.handle), ['zombie12345678']);
  assert.deepEqual(G.fans(s, { viewer: 'me', level: 'low' }, NOW).rows.map(r => r.handle), ['quiet_guy']);
  assert.throws(() => G.fans(s, { level: 'evil' }, NOW));
  const api = fakeApi(); installGrowth(api, { now: () => NOW }); api.store[GROWTH_KEY] = s;
  const x = { id: 'ext', frameId: 0, url: 'https://x.com/home', tab: { id: 1, url: 'https://x.com/home' } };
  assert.equal((await call(api, { type: 'X_SUITE_GROWTH_FANS', level: 'all' }, x)).ok, false);
  const r = await call(api, { type: 'X_SUITE_GROWTH_FANS', level: 'all', viewer: 'me' }, { id: 'ext', url: 'chrome-extension://ext/suite/index.html#fans' });
  assert.equal(r.ok, true); assert.equal(r.fans.total, 3);
});

test('账号太多要清理时，关注我的人最后才删', () => {
  const s = G.emptyState(), a = G.apply(s, 'me', { posts: [], users: [] }, NOW);
  for (let i = 0; i < G.LIMITS.people + 50; i++) a.users[String(1000 + i)] = { handle: 'u' + i, name: '', followers: 1, seen: NOW - i, snaps: [], ...(i >= G.LIMITS.people ? { fb: true } : {}) };
  G.apply(s, 'me', { posts: [], users: [] }, NOW);
  const left = Object.values(s.accounts.me.users);
  assert.equal(left.length, G.LIMITS.people - 1); assert.equal(left.filter(u => u.fb).length, 50);
});
