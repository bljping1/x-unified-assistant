/* 成长看板与圈内榜：只用 X 页面本来就加载的数据，在本机统计。不是全站数据。 */
(() => {
  'use strict';
  const LIMITS = Object.freeze({ batch: 300, users: 600, nodes: 15000, depth: 26, accounts: 8, posts: 9000, mine: 1200, people: 2000, snapshots: 45, bytes: 900000, text: 500, viral: 800, watch: 50 });
  // 别人的帖子达到其中一条才保存正文进「爆文库」；监控账号的原创不看数字全保存。
  const VIRAL_KEEP = Object.freeze({ views: 5000, likes: 50 });
  // 爆发指数 = 最后一次看到时的浏览量 ÷ 发出后的小时数。
  const BURST = Object.freeze({ fast: 800, hot: 3000 });
  const MEDIA = { photo: 'p', video: 'v' };
  const DAY = 86400000;
  const id = x => typeof x === 'string' && /^\d{1,25}$/.test(x) ? x : null;
  const handle = x => typeof x === 'string' && /^[a-zA-Z0-9_]{1,15}$/.test(x) ? x.toLowerCase() : null;
  const plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const num = x => { const n = typeof x === 'string' && /^\d{1,15}$/.test(x) ? Number(x) : x; return Number.isSafeInteger(n) && n >= 0 ? n : null; };
  const label = x => typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, '').trim().slice(0, 50) : '';
  const time = x => Number.isSafeInteger(x) && x > 1104537600000 && x < 4102444800000 ? x : null;
  // 帖子正文：去掉回复开头自动带的 @、结尾的图片/引用短链和控制字符。自己的帖子、够得上爆文的别人的帖子才会存下（见 apply）。
  function cleanText(raw, reply) {
    let s = typeof raw === 'string' ? raw.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : '';
    if (reply) s = s.replace(/^(?:@[A-Za-z0-9_]{1,15}\s+)+/, '');
    s = s.replace(/(?:\s*https:\/\/t\.co\/[A-Za-z0-9]+)+\s*$/, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e]/g, '').trim();
    return Array.from(s).slice(0, LIMITS.text).join('');
  }
  const meaningful = text => typeof text === 'string' && Array.from(text.replace(/https?:\/\/\S+|@[A-Za-z0-9_]{1,15}|\s+/g, '')).length >= 6;
  // 本地日历日序号（按本机时区）。
  const dayOf = t => Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / DAY);
  function profile(u) {
    if (!plain(u)) return null;
    const uid = id(u.rest_id), h = handle(u.core?.screen_name || u.legacy?.screen_name);
    const followers = num(u.legacy?.followers_count ?? u.relationship_counts?.followers);
    if (!uid || !h || followers === null) return null;
    return { id: uid, handle: h, name: label(u.core?.name || u.legacy?.name), followers };
  }
  function extract(payload) {
    const posts = new Map(), users = new Map(), seen = new WeakSet(); let nodes = 0, truncated = false;
    function visit(value, depth) {
      if (!plain(value) && !Array.isArray(value) || seen.has(value)) return;
      if (++nodes > LIMITS.nodes || depth > LIMITS.depth) { truncated = true; return; }
      seen.add(value);
      if (!Array.isArray(value)) {
        const p = profile(value);
        if (p && (value.__typename === 'User' || plain(value.legacy) && 'followers_count' in value.legacy) && users.size < LIMITS.users) users.set(p.id, p);
        const legacy = value.legacy, au = value.core?.user_results?.result, authorId = id(au?.rest_id || legacy?.user_id_str), pid = id(value.rest_id || legacy?.id_str);
        // 转帖外壳的计数属于原帖；原帖本身也在响应里，会被单独读到。
        if (pid && authorId && plain(legacy) && typeof legacy.created_at === 'string' && !value.retweeted_status_result && !legacy.retweeted_status_result && !posts.has(pid)) {
          const t = time(Date.parse(legacy.created_at));
          if (t !== null) {
            if (posts.size >= LIMITS.batch) truncated = true;
            else {
              const media = (Array.isArray(legacy.extended_entities?.media) ? legacy.extended_entities.media : Array.isArray(legacy.entities?.media) ? legacy.entities.media : []).map(m => m?.type);
              posts.set(pid, { id: pid, authorId, t, reply: !!id(legacy.in_reply_to_status_id_str), text: cleanText(value.note_tweet?.note_tweet_results?.result?.text || legacy.full_text, !!id(legacy.in_reply_to_status_id_str)) || undefined, views: num(value.views?.count), likes: num(legacy.favorite_count), replies: num(legacy.reply_count), reposts: num(legacy.retweet_count), quotes: num(legacy.quote_count),
                media: media.some(x => x === 'video' || x === 'animated_gif') ? 'video' : media.includes('photo') ? 'photo' : undefined });
            }
          }
        }
      }
      for (const child of Object.values(value)) { if (nodes >= LIMITS.nodes) { truncated = true; break; } visit(child, depth + 1); }
    }
    visit(payload, 0);
    return { posts: [...posts.values()], users: [...users.values()], truncated };
  }
  function validate(batch) {
    if (!plain(batch) || !Array.isArray(batch.posts) || !Array.isArray(batch.users) || batch.posts.length > LIMITS.batch || batch.users.length > LIMITS.users || JSON.stringify(batch).length > LIMITS.bytes) throw Error('成长数据批次异常');
    const users = batch.users.map(u => {
      if (!id(u?.id) || !handle(u?.handle) || num(u?.followers) === null) throw Error('成长账号字段异常');
      return { id: u.id, handle: handle(u.handle), name: label(u.name), followers: u.followers };
    });
    const posts = batch.posts.map(p => {
      if (!id(p?.id) || !id(p?.authorId) || time(p?.t) === null || typeof p.reply !== 'boolean') throw Error('成长帖子字段异常');
      const out = { id: p.id, authorId: p.authorId, t: p.t, reply: p.reply };
      if (p.text != null) {
        if (typeof p.text !== 'string' || Array.from(p.text).length > LIMITS.text) throw Error('成长正文字段异常');
        const text = cleanText(p.text, false); if (text) out.text = text;
      }
      for (const k of ['views', 'likes', 'replies', 'reposts', 'quotes']) { if (p[k] != null && num(p[k]) === null) throw Error('成长计数字段异常'); out[k] = p[k] == null ? null : p[k]; }
      if (p.media != null) { if (!Object.hasOwn(MEDIA, p.media)) throw Error('成长媒体字段异常'); out.media = p.media; }
      return out;
    });
    return { posts, users, truncated: batch.truncated === true };
  }
  const emptyState = () => ({ version: 1, accounts: {} });
  // 监控名单：最多 50 个账号（小写，不带 @）。
  const watchList = list => [...new Set((Array.isArray(list) ? list : []).map(handle).filter(Boolean))].slice(0, LIMITS.watch);
  function apply(state, viewer, batch, now = Date.now(), { watch = [] } = {}) {
    const owner = handle(viewer); if (!owner) throw Error('等待识别当前账号');
    if (!plain(state) || state.version !== 1 || !plain(state.accounts)) throw Error('成长存储结构异常，已保留原数据');
    const clean = validate(batch);
    if (!Object.hasOwn(state.accounts, owner)) {
      if (Object.keys(state.accounts).length >= LIMITS.accounts) throw Error('成长记录账号数已满');
      state.accounts[owner] = { meId: null, users: {}, posts: {}, firstObservedAt: now, updatedAt: now };
    }
    const a = state.accounts[owner], today = dayOf(now), watched = new Set(watchList(watch));
    for (const u of clean.users) {
      if (u.handle === owner) a.meId = u.id;
      const old = a.users[u.id] || { snaps: [] }, snaps = Array.isArray(old.snaps) ? old.snaps : [];
      const last = snaps[snaps.length - 1];
      if (last && last[0] === today) last[1] = u.followers; else snaps.push([today, u.followers]);
      while (snaps.length > LIMITS.snapshots) snaps.shift();
      a.users[u.id] = { handle: u.handle, name: u.name || old.name || '', followers: u.followers, seen: now, snaps };
    }
    for (const p of clean.posts) {
      const old = a.posts[p.id], next = { a: p.authorId, t: p.t, r: p.reply ? 1 : 0, s: now };
      for (const [k, short] of [['views', 'v'], ['likes', 'l'], ['replies', 'c'], ['reposts', 'rt'], ['quotes', 'q']]) next[short] = p[k] ?? old?.[short] ?? null;
      // 计数只会因删除而小幅回落；取较新的观察值。
      // 正文：自己的帖子都存（按数据挑「我的风格」例句）；别人的原创够得上爆文（或是监控账号）才存，进「爆文库」；其余只记数字。
      const mine = !!a.meId && p.authorId === a.meId;
      const viral = !mine && !p.reply && (watched.has(a.users[p.authorId]?.handle) || (next.v ?? 0) >= VIRAL_KEEP.views || (next.l ?? 0) >= VIRAL_KEEP.likes);
      if (mine || viral || old?.x && !mine && !p.reply) { const x = p.text || old?.x; if (x) next.x = x; }
      const m = p.media ? MEDIA[p.media] : old?.m; if (m && next.x) next.m = m;
      a.posts[p.id] = next;
    }
    prune(a);
    a.updatedAt = now; a.truncated ||= clean.truncated; return a;
  }
  function prune(a) {
    const ids = Object.keys(a.posts);
    if (ids.length > LIMITS.posts) {
      const mine = ids.filter(k => a.posts[k].a === a.meId), others = ids.filter(k => a.posts[k].a !== a.meId);
      const drop = (list, keep) => list.sort((x, y) => a.posts[y].t - a.posts[x].t).slice(keep).forEach(k => delete a.posts[k]);
      if (mine.length > LIMITS.mine) drop(mine, LIMITS.mine);
      const room = LIMITS.posts - Math.min(mine.length, LIMITS.mine);
      if (others.length > room) drop(others, room);
    }
    // 爆文库最多保留 LIMITS.viral 条别人的正文：超出时去掉最旧帖子的正文（数字照样保留）。
    const texts = ids.filter(k => a.posts[k] && a.posts[k].x && a.posts[k].a !== a.meId);
    if (texts.length > LIMITS.viral) texts.sort((x, y) => a.posts[y].t - a.posts[x].t).slice(LIMITS.viral).forEach(k => { delete a.posts[k].x; delete a.posts[k].m; });
    const people = Object.keys(a.users);
    if (people.length > LIMITS.people) people.filter(k => k !== a.meId).sort((x, y) => (a.users[y].seen || 0) - (a.users[x].seen || 0)).slice(LIMITS.people - 1).forEach(k => delete a.users[k]);
  }
  const engage = p => (p.l || 0) + (p.c || 0) + (p.rt || 0) + (p.q || 0);
  // 窗口内的粉丝变化：窗口开始前最后一次记录 → 最新值；没有更早记录时用窗口内最早记录（标记为部分）。
  function followerDelta(user, from) {
    const snaps = Array.isArray(user?.snaps) ? user.snaps : []; if (!snaps.length) return { delta: null, partial: true };
    const now = snaps[snaps.length - 1][1];
    let base = null, partial = false;
    for (const [d, n] of snaps) if (d < from) base = n;
    if (base === null) { const first = snaps.find(([d]) => d >= from); if (!first || first === snaps[snaps.length - 1]) return { delta: null, partial: true }; base = first[1]; partial = true; }
    return { delta: now - base, partial };
  }
  const resolveAccount = (state, viewer) => {
    if (!plain(state) || state.version !== 1 || !plain(state.accounts)) throw Error('成长存储结构异常，已保留原数据');
    const list = Object.entries(state.accounts).map(([h, a]) => ({ handle: h, updatedAt: a.updatedAt || 0 })).sort((x, y) => y.updatedAt - x.updatedAt);
    const h = handle(viewer) && state.accounts[handle(viewer)] ? handle(viewer) : list[0]?.handle;
    return { list, handle: h || null, account: h ? state.accounts[h] : null };
  };
  function growth(state, { viewer, days = 7 } = {}, now = Date.now()) {
    if (![1, 7, 30].includes(days)) throw Error('成长看板时间参数异常');
    const { list, handle: h, account: a } = resolveAccount(state, viewer), today = dayOf(now), from = today - days + 1;
    const out = { accounts: list, handle: h, days, me: null, totals: null, previous: null, followers: null, trend: [], top: [], updatedAt: a?.updatedAt ?? null, firstObservedAt: a?.firstObservedAt ?? null, truncated: a?.truncated === true };
    if (!a) return out;
    const me = a.meId ? a.users[a.meId] : null;
    out.me = me ? { id: a.meId, handle: me.handle, name: me.name, followers: me.followers } : { id: null, handle: h, name: '', followers: null };
    const mine = a.meId ? Object.entries(a.posts).filter(([, p]) => p.a === a.meId).map(([pid, p]) => ({ id: pid, ...p, day: dayOf(p.t) })) : [];
    const sum = (list) => ({ posts: list.filter(p => !p.r).length, replies: list.filter(p => p.r).length, views: list.reduce((n, p) => n + (p.v || 0), 0), viewsKnown: list.filter(p => p.v != null).length, engagements: list.reduce((n, p) => n + engage(p), 0), comments: list.reduce((n, p) => n + (p.c || 0), 0), likes: list.reduce((n, p) => n + (p.l || 0), 0) });
    out.totals = sum(mine.filter(p => p.day >= from && p.day <= today));
    out.previous = sum(mine.filter(p => p.day >= from - days && p.day < from));
    out.followers = { current: me?.followers ?? null, ...followerDelta(me, from) };
    const snaps = new Map((me?.snaps || []).map(([d, n]) => [d, n])); let carry = null;
    for (const [d, n] of me?.snaps || []) if (d < today - 29) carry = n;
    for (let d = today - 29; d <= today; d++) {
      if (snaps.has(d)) carry = snaps.get(d);
      const dayPosts = mine.filter(p => p.day === d);
      out.trend.push({ day: d, date: new Date(d * DAY).toISOString().slice(0, 10), followers: carry, posts: dayPosts.filter(p => !p.r).length, replies: dayPosts.filter(p => p.r).length, views: dayPosts.reduce((n, p) => n + (p.v || 0), 0) });
    }
    out.top = mine.filter(p => p.day >= from && p.day <= today).sort((x, y) => (y.v || 0) - (x.v || 0) || engage(y) - engage(x)).slice(0, 5)
      .map(p => ({ id: p.id, t: p.t, reply: !!p.r, views: p.v, likes: p.l, replies: p.c, reposts: p.rt, quotes: p.q, url: `https://x.com/${me?.handle || h}/status/${p.id}` }));
    return out;
  }
  // 「我的风格」例句候选：最近 N 天自己发的帖子里，表现最好的原创（按浏览）和回复（按赞 + 2×回复）。
  // ratio = 这条的数字 ÷ 同类帖子的中位数，即「是你平时的几倍」。
  function styleCandidates(state, { viewer, days = 60, originals = 12, replies = 8 } = {}, now = Date.now()) {
    if (![30, 60, 90].includes(days) || !Number.isSafeInteger(originals) || !Number.isSafeInteger(replies) || originals < 0 || replies < 0 || originals + replies > 60) throw Error('风格候选参数异常');
    const { handle: h, account: a } = resolveAccount(state, viewer), from = dayOf(now) - days + 1;
    const out = { handle: h, days, mine: 0, withText: 0, originals: [], replies: [] };
    if (!a?.meId) return out;
    const me = a.users[a.meId]?.handle || h;
    const mine = Object.entries(a.posts).filter(([, p]) => p.a === a.meId && dayOf(p.t) >= from);
    out.mine = mine.length;
    const usable = mine.filter(([, p]) => meaningful(p.x)); out.withText = usable.length;
    const pick = (list, metric, n) => {
      const scored = list.map(([pid, p]) => [pid, p, metric(p)]).filter(([, , m]) => m !== null && m > 0);
      const sorted = scored.map(([, , m]) => m).sort((x, y) => x - y), median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      const seen = new Set();
      return scored.sort((x, y) => y[2] - x[2] || y[1].t - x[1].t).filter(([, p]) => { const k = p.x.replace(/\s+/g, ''); if (seen.has(k)) return false; seen.add(k); return true; })
        .slice(0, n).map(([pid, p, m]) => ({ id: pid, text: p.x, reply: !!p.r, t: p.t, views: p.v ?? null, likes: p.l ?? null, replies: p.c ?? null, reposts: p.rt ?? null, quotes: p.q ?? null,
          ratio: median > 0 ? Math.round(m / median * 10) / 10 : null, url: `https://x.com/${me}/status/${pid}` }));
    };
    out.originals = pick(usable.filter(([, p]) => !p.r), p => p.v ?? null, originals);
    out.replies = pick(usable.filter(([, p]) => p.r), p => (p.l || 0) + 2 * (p.c || 0), replies);
    return out;
  }
  const TIERS = { all: [0, Infinity], s: [0, 1000], m: [1000, 10000], l: [10000, 100000], xl: [100000, Infinity] };
  const BOARDS = ['posts', 'speed', 'engage', 'growth'];
  function circle(state, { viewer, days = 7, tier = 'all', board = 'posts', limit = 50 } = {}, now = Date.now()) {
    if (![1, 7, 30].includes(days) || !Object.hasOwn(TIERS, tier) || !BOARDS.includes(board) || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw Error('圈内榜筛选参数异常');
    const { list, handle: h, account: a } = resolveAccount(state, viewer), today = dayOf(now), from = today - days + 1;
    const out = { accounts: list, handle: h, days, tier, board, rows: [], me: null, sample: { people: 0, posts: 0 } };
    if (!a) return out;
    const stats = new Map();
    for (const [pid, p] of Object.entries(a.posts)) {
      const d = dayOf(p.t); if (d < from || d > today || !a.users[p.a]) continue;
      const s = stats.get(p.a) || { posts: 0, originals: 0, views: 0, viewsKnown: 0, engagements: 0, speed: 0, best: null };
      s.posts++; if (!p.r) s.originals++;
      if (p.v != null) { s.views += p.v; s.viewsKnown++; }
      s.engagements += engage(p);
      const hours = Math.max(1, ((p.s || now) - p.t) / 3600000), speed = p.v != null ? p.v / hours : 0;
      if (speed > s.speed) { s.speed = speed; s.best = pid; }
      stats.set(p.a, s); out.sample.posts++;
    }
    const [lo, hi] = TIERS[tier], rows = [];
    for (const [uid, u] of Object.entries(a.users)) {
      const s = stats.get(uid), g = followerDelta(u, from);
      if (!s && g.delta === null) continue;
      const row = { id: uid, handle: u.handle, name: u.name, followers: u.followers, posts: s?.posts ?? 0, originals: s?.originals ?? 0, views: s?.views ?? 0, avgViews: s?.viewsKnown ? Math.round(s.views / s.viewsKnown) : null, engagements: s?.engagements ?? 0, speed: s ? Math.round(s.speed) : 0, bestPost: s?.best ? `https://x.com/${u.handle}/status/${s.best}` : null, growth: g.delta, growthPartial: g.partial, isMe: uid === a.meId };
      if (s) out.sample.people++;
      rows.push(row);
    }
    const score = r => board === 'posts' ? r.posts : board === 'speed' ? r.speed : board === 'engage' ? r.engagements : r.growth ?? -Infinity;
    const eligible = rows.filter(r => r.followers >= lo && r.followers < hi && (board === 'growth' ? r.growth !== null : score(r) > 0))
      .sort((x, y) => score(y) - score(x) || y.followers - x.followers || x.handle.localeCompare(y.handle));
    out.rows = eligible.slice(0, limit).map((r, i) => ({ rank: i + 1, ...r }));
    const mineAt = eligible.findIndex(r => r.isMe), mineRow = rows.find(r => r.isMe);
    out.me = mineRow ? { ...mineRow, rank: mineAt >= 0 ? mineAt + 1 : null, of: eligible.length } : null;
    return out;
  }
  // 「爆文」：你刷 X 时看到过、存了正文的别人的原创。scope：all / watch（只看监控账号）。
  const VIRAL_SORTS = ['burst', 'views', 'time'], VIRAL_LEVELS = ['all', 'fast', 'hot'], VIRAL_FORMS = ['all', 'photo', 'text', 'video'];
  function viral(state, { viewer, scope = 'all', days = 3, level = 'all', form = 'all', minViews = 0, minLikes = 0, sort = 'burst', watch = [], limit = 100 } = {}, now = Date.now()) {
    if (!['all', 'watch'].includes(scope) || ![1, 3, 7, 30].includes(days) || !VIRAL_LEVELS.includes(level) || !VIRAL_FORMS.includes(form) || !VIRAL_SORTS.includes(sort) ||
      !Number.isSafeInteger(minViews) || minViews < 0 || !Number.isSafeInteger(minLikes) || minLikes < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 300) throw Error('爆文筛选参数异常');
    const { handle: h, account: a } = resolveAccount(state, viewer), watched = new Set(watchList(watch)), since = now - days * DAY;
    const out = { handle: h, total: 0, rows: [], watch: [...watched] };
    if (!a) return out;
    const rows = [];
    for (const [pid, p] of Object.entries(a.posts)) {
      const u = a.users[p.a];
      if (!p.x || p.r || p.a === a.meId || !u || p.t < since) continue;
      out.total++;
      const hours = Math.max(0.5, ((p.s || now) - p.t) / 3600000), burst = p.v != null ? Math.round(p.v / hours) : 0;
      const tier = burst >= BURST.hot ? 'hot' : burst >= BURST.fast ? 'fast' : 'normal', media = p.m === 'v' ? 'video' : p.m === 'p' ? 'photo' : 'text';
      const isWatched = watched.has(u.handle);
      if (scope === 'watch' && !isWatched) continue;
      if (level === 'fast' && tier === 'normal' || level === 'hot' && tier !== 'hot') continue;
      if (form !== 'all' && form !== media) continue;
      if ((p.v ?? 0) < minViews || (p.l ?? 0) < minLikes) continue;
      rows.push({ id: pid, handle: u.handle, name: u.name, followers: u.followers, t: p.t, seen: p.s || null, text: p.x, media, views: p.v ?? null, likes: p.l ?? null, replies: p.c ?? null, reposts: p.rt ?? null, quotes: p.q ?? null, burst, tier, watched: isWatched, url: `https://x.com/${u.handle}/status/${pid}` });
    }
    const key = sort === 'time' ? r => r.t : sort === 'views' ? r => r.views ?? 0 : r => r.burst;
    out.rows = rows.sort((x, y) => key(y) - key(x) || y.t - x.t).slice(0, limit);
    out.matched = rows.length;
    return out;
  }
  globalThis.XSuiteGrowthCore = Object.freeze({ LIMITS, DAY, dayOf, id, handle, cleanText, extract, validate, emptyState, apply, growth, circle, styleCandidates, viral, watchList, VIRAL_KEEP, BURST, TIERS, BOARDS });
})();
