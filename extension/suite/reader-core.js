/* Shared pure helpers. Classic content scripts and module imports use the same code. */
(() => {
  'use strict';
  const LIMITS = Object.freeze({ posts: 300, profiles: 100, notes: 200, intercepts: 100, captures: 60, accounts: 8, text: 12000, bytes: 2500000 });
  const plain = x => !!x && typeof x === 'object' && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
  function fail(message) { throw new Error(message); }
  function text(value, max = 500, optional = false) {
    if (value == null && optional) return '';
    if (typeof value !== 'string' || value.length > max) fail('文本格式或长度不合法');
    return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  }
  function handle(value) {
    const h = typeof value === 'string' ? value.replace(/^@/, '').toLowerCase() : '';
    if (!/^[a-z0-9_]{1,15}$/.test(h) || ['__proto__', 'constructor', 'prototype'].includes(h)) fail('账号格式不合法');
    return h;
  }
  function xUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) fail('X 链接不合法');
    let u; try { u = new URL(value, 'https://x.com'); } catch { fail('X 链接不合法'); }
    if (u.protocol !== 'https:' || u.hostname !== 'x.com' || u.port || u.username || u.password) fail('仅接受 https://x.com 链接');
    u.hash = ''; u.search = ''; return u.href;
  }
  function stamp(value, fallback = null) {
    const n = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
    return Number.isFinite(n) && n >= 0 && n <= Date.now() + 86400000 ? n : fallback;
  }
  function count(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0 && value <= 1e12 ? Math.round(value) : null;
    if (typeof value !== 'string' || value.length > 100) return null;
    const m = value.trim().replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*([kKmMbB万亿])?(?:\s|$)/);
    if (!m) return null;
    const units = { k: 1e3, m: 1e6, b: 1e9, '万': 1e4, '亿': 1e8 };
    return count(Number(m[1]) * (units[(m[2] || '').toLowerCase()] || 1));
  }
  function imageUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return null;
    try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'pbs.twimg.com' && !u.port && !u.username && !u.password ? u.href : null; } catch { return null; }
  }
  function post(input, now = Date.now()) {
    if (!plain(input)) fail('帖子数据不合法');
    const url = xUrl(input.url);
    const m = new URL(url).pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})\/?$/);
    if (!m) fail('需要帖子永久链接');
    const author = handle(m[1]);
    if (input.handle != null && handle(input.handle) !== author) fail('帖子作者与链接不匹配');
    if (input.id != null && String(input.id) !== m[2]) fail('帖子 ID 与链接不匹配');
    const metrics = {};
    for (const key of ['replies', 'reposts', 'likes', 'views']) metrics[key] = count(plain(input.metrics) ? input.metrics[key] : null);
    const images = Array.isArray(input.images) ? [...new Set(input.images.slice(0, 8).map(imageUrl).filter(Boolean))] : [];
    return { id: m[2], url: `https://x.com/${author}/status/${m[2]}`, handle: author,
      text: text(input.text || '', LIMITS.text), time: stamp(input.time), images, metrics,
      bookmarked: input.bookmarked === true, firstSeenAt: stamp(input.firstSeenAt, now), lastSeenAt: now };
  }
  function profile(input) {
    if (!plain(input)) fail('个人资料不合法');
    const out = { handle: handle(input.handle) };
    for (const [key, max] of [['name', 200], ['bio', 2000], ['location', 200]]) {
      if (typeof input[key] === 'string' && input[key].trim()) out[key] = text(input[key], max);
    }
    for (const key of ['followers', 'following']) { const n = count(input[key]); if (n !== null) out[key] = n; }
    return out;
  }
  function settings(input = {}) {
    if (!plain(input)) fail('过滤设置不合法');
    const list = (value, max, mapper) => {
      if (value === undefined) return [];
      if (!Array.isArray(value) || value.length > max) fail('过滤条目过多');
      return [...new Set(value.map(mapper).filter(Boolean))];
    };
    const mode = input.mode || 'collapse';
    if (!['collapse', 'hide', 'mark'].includes(mode)) fail('过滤模式不合法');
    return { enabled: input.enabled === true, mode,
      keywords: list(input.keywords, 100, x => text(x, 80)),
      whitelist: list(input.whitelist, 100, handle) };
  }
  function emptyAccount() { return { posts: [], profiles: {}, notes: {}, settings: settings(), intercepts: [], captures: [] }; }
  function emptyState() { return { version: 1, activeAccount: null, accounts: {}, updatedAt: 0 }; }
  function ensureAccount(state, owner) {
    const key = handle(owner);
    if (!Object.hasOwn(state.accounts, key)) {
      if (Object.keys(state.accounts).length >= LIMITS.accounts) fail('账号容量已满，请先导出资料');
      state.accounts[key] = emptyAccount();
    }
    return state.accounts[key];
  }
  function mergeProfile(data, input, now) {
    const p = profile(input), key = p.handle, old = data.profiles[key];
    if (!old && Object.keys(data.profiles).length >= LIMITS.profiles) fail('资料容量已满，请先导出');
    const fieldsAt = { ...(old?.fieldsAt || {}) }, changes = {};
    for (const field of Object.keys(p).filter(k => k !== 'handle')) {
      fieldsAt[field] = now;
      if (old && Object.hasOwn(old.current, field) && old.current[field] !== p[field]) changes[field] = { before: old.current[field], after: p[field] };
    }
    data.profiles[key] = { current: { ...(old?.current || {}), ...p }, fieldsAt,
      firstSeenAt: old?.firstSeenAt || now, lastSeenAt: now,
      history: Object.keys(changes).length ? [{ at: now, changes }, ...(old?.history || [])].slice(0, 30) : old?.history || [] };
  }
  function capture(state, owner, input, now = Date.now()) {
    if (!plain(input) || !Array.isArray(input.posts) || input.posts.length > 150) fail('每次最多采集 150 条已加载帖子');
    const clean = input.posts.map(p => post(p, now));
    const data = ensureAccount(state, owner), map = new Map(data.posts.map(p => [p.id, p]));
    for (const item of clean) {
      const old = map.get(item.id);
      map.set(item.id, { ...item, firstSeenAt: old?.firstSeenAt || now, bookmarked: item.bookmarked || old?.bookmarked || false });
    }
    if ([...map.values()].filter(p => p.bookmarked).length > LIMITS.posts) fail('收藏已满，请先导出或移除部分收藏');
    // Prefer preserving bookmarks, then the most recently observed samples.
    data.posts = [...map.values()].sort((a, b) => Number(b.bookmarked) - Number(a.bookmarked) || b.lastSeenAt - a.lastSeenAt).slice(0, LIMITS.posts);
    if (input.profile != null) mergeProfile(data, input.profile, now);
    const pageUrl = xUrl(input.pageUrl || 'https://x.com/home');
    data.captures = [{ at: now, count: clean.length, pageUrl, complete: false, source: 'visible-page' }, ...data.captures].slice(0, LIMITS.captures);
    state.activeAccount = handle(owner); state.updatedAt = now;
    // Deliberately no relationship inference: a DOM sample is never a follower snapshot.
    const retainedIds = new Set(data.posts.map(p => p.id));
    const retained = new Set(clean.filter(p => retainedIds.has(p.id)).map(p => p.id)).size;
    return { count: retained, observedCount: clean.length, droppedCount: clean.length - retained, total: data.posts.length, complete: false };
  }
  function filterMatch(p, config, ignored = {}) {
    const cfg = settings(config);
    if (!cfg.enabled) return null;
    let h; try { h = handle(p.handle); } catch { return null; }
    if (cfg.whitelist.includes(h) || ignored[h]?.ignored) return null;
    const body = String(p.text || '').toLocaleLowerCase();
    const keyword = cfg.keywords.find(x => body.includes(x.toLocaleLowerCase()));
    return keyword ? { mode: cfg.mode, keyword } : null;
  }
  function insights(data, now = Date.now()) {
    const posts = data?.posts || [], pool = posts.filter(p => !data.notes[p.handle]?.ignored);
    const score = p => ['replies', 'reposts', 'likes'].reduce((s, key) => s + (p.metrics[key] || 0), 0);
    const ranked = pool.filter(p => ['likes', 'reposts', 'replies'].some(k => p.metrics[k] !== null));
    const authors = new Map();
    for (const p of pool) { const a = authors.get(p.handle) || { handle: p.handle, count: 0, latestPostAt: null }; a.count++; if (p.time && (!a.latestPostAt || p.time > a.latestPostAt)) a.latestPostAt = p.time; authors.set(p.handle, a); }
    const activity = [...authors.values()].map(a => ({ ...a, status: a.count < 3 || !a.latestPostAt ? 'insufficient' : 'observed' }));
    return { sampleCount: posts.length, authorCount: authors.size, captures: data?.captures.length || 0,
      firstCapturedAt: posts.length ? Math.min(...posts.map(p => p.firstSeenAt)) : null,
      lastCapturedAt: data?.captures[0]?.at || null, complete: false,
      popular: [...ranked].sort((a, b) => score(b) - score(a)).slice(0, 20),
      opportunities: ranked.filter(p => p.time && now - p.time < 7 * 86400000 && now >= p.time && ['likes', 'reposts', 'replies'].every(k => p.metrics[k] !== null)).sort((a, b) => (b.metrics.likes + b.metrics.reposts) / (b.metrics.replies + 1) - (a.metrics.likes + a.metrics.reposts) / (a.metrics.replies + 1)).slice(0, 20), activity };
  }
  // Only an exact cached observer identity may join the separate relation database.
  function joinFollowing(observer, cache, relationAccount) {
    const owner = handle(observer), p = cache?.profile;
    if (!plain(p) || !plain(relationAccount) || !/^\d{1,25}$/.test(p.accountId || '') || p.accountId !== relationAccount.accountId || handle(p.handle) !== owner || !plain(relationAccount.people)) fail('关系库账号与阅读观察账号不匹配');
    const people = [], seen = new Set(); let missingHandles = 0;
    for (const person of Object.values(relationAccount.people)) {
      if (!plain(person) || !['following', 'mutual', 'outgoing'].includes(person.relation)) continue;
      let h; try { h = handle(person.handle); } catch { missingHandles++; continue; }
      if (seen.has(h)) continue; seen.add(h);
      people.push({ handle: h, relation: person.relation, relationObservedAt: stamp(person.relationObservedAt, null) });
    }
    return { source: 'following-observations', observer: owner, accountId: p.accountId, people, missingHandles, observedAt: stamp(relationAccount.lastObservationAt, null), complete: false };
  }
  function activityReview(data, months = 3, following = null, now = Date.now()) {
    if (![1, 2, 3, 6, 12].includes(months)) fail('请选择 1、2、3、6 或 12 个月');
    // Calendar months, clamped to the destination month's last day.
    const cutoffDate = new Date(now), day = cutoffDate.getUTCDate(); cutoffDate.setUTCDate(1); cutoffDate.setUTCMonth(cutoffDate.getUTCMonth() - months);
    const lastDay = new Date(Date.UTC(cutoffDate.getUTCFullYear(), cutoffDate.getUTCMonth() + 1, 0)).getUTCDate(); cutoffDate.setUTCDate(Math.min(day, lastDay));
    const cutoff = cutoffDate.getTime(), authors = new Map(), ignored = data?.notes || {};
    const add = (h, relation = null) => { if (!ignored[h]?.ignored && !authors.has(h)) authors.set(h, { handle: h, relation, count: 0, datedCount: 0, latestPostAt: null }); };
    if (following) for (const p of following.people) add(p.handle, p.relation);
    else { for (const p of data?.posts || []) add(p.handle); for (const h of Object.keys(data?.profiles || {})) add(h); }
    for (const p of data?.posts || []) {
      const a = authors.get(p.handle); if (!a) continue; a.count++;
      if (Number.isSafeInteger(p.time) && p.time > 0 && p.time <= now) { a.datedCount++; a.latestPostAt = Math.max(a.latestPostAt || 0, p.time); }
    }
    const rows = [...authors.values()].map(a => ({ ...a, status: !a.count || a.datedCount !== a.count ? 'unknown' : a.latestPostAt < cutoff ? 'candidate' : 'recent-sample' }));
    return { months, cutoff, source: following ? 'following-observations' : 'author-samples', complete: false, relationObservedAt: following?.observedAt || null, missingHandles: following?.missingHandles || 0,
      total: rows.length, ignoredCount: Object.values(ignored).filter(n => n.ignored).length,
      candidates: rows.filter(a => a.status === 'candidate').sort((a, b) => a.latestPostAt - b.latestPostAt),
      unknown: rows.filter(a => a.status === 'unknown'), recentCount: rows.filter(a => a.status === 'recent-sample').length };
  }
  function assertSafeTree(value, depth = 0) {
    if (depth > 14) fail('JSON 嵌套过深');
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return;
    if (!Array.isArray(value) && !plain(value)) fail('JSON 结构不合法');
    for (const key of Object.keys(value)) { if (['__proto__', 'prototype', 'constructor'].includes(key)) fail('JSON 含不安全字段'); assertSafeTree(value[key], depth + 1); }
  }
  function validateBackup(input, expectedAccount) {
    if (typeof input === 'string') { if (new TextEncoder().encode(input).length > LIMITS.bytes) fail('备份超过容量限制'); try { input = JSON.parse(input); } catch { fail('备份不是有效 JSON'); } }
    assertSafeTree(input);
    if (!plain(input) || input.format !== 'x-suite-reader' || input.version !== 1 || !plain(input.data)) fail('不是支持的阅读资料备份');
    const owner = handle(input.account);
    if (expectedAccount && owner !== handle(expectedAccount)) fail('备份所属账号与当前选择不一致');
    if (new TextEncoder().encode(JSON.stringify(input)).length > LIMITS.bytes) fail('备份超过容量限制');
    const source = input.data, data = emptyAccount();
    if (!Array.isArray(source.posts) || source.posts.length > LIMITS.posts) fail('帖子列表不合法');
    data.posts = source.posts.map(p => { const clean = post(p); clean.lastSeenAt = stamp(p.lastSeenAt, clean.lastSeenAt); return clean; });
    if (new Set(data.posts.map(p => p.id)).size !== data.posts.length) fail('备份帖子 ID 重复');
    data.settings = settings(source.settings);
    if (!plain(source.notes) || Object.keys(source.notes).length > LIMITS.notes) fail('备注列表不合法');
    for (const [key, n] of Object.entries(source.notes)) { if (!plain(n)) fail('备注不合法'); data.notes[handle(key)] = { text: text(n.text || '', 4000), ignored: n.ignored === true, updatedAt: stamp(n.updatedAt, Date.now()) }; }
    if (!plain(source.profiles) || Object.keys(source.profiles).length > LIMITS.profiles) fail('资料列表不合法');
    for (const [key, p] of Object.entries(source.profiles)) {
      if (!plain(p) || !plain(p.current) || handle(key) !== handle(p.current.handle) || !Array.isArray(p.history) || p.history.length > 30) fail('资料历史不合法');
      const current = profile(p.current), fieldsAt = {};
      for (const field of Object.keys(current)) if (field !== 'handle') fieldsAt[field] = stamp(p.fieldsAt?.[field], stamp(p.lastSeenAt, Date.now()));
      const history = p.history.map(item => {
        if (!plain(item) || !plain(item.changes)) fail('资料变化记录不合法');
        const changes = {};
        for (const [field, change] of Object.entries(item.changes)) {
          if (!['name', 'bio', 'location', 'followers', 'following'].includes(field) || !plain(change)) fail('资料变化字段不合法');
          const clean = v => ['followers', 'following'].includes(field) ? count(v) ?? fail('资料计数不合法') : text(v, field === 'bio' ? 2000 : 200);
          changes[field] = { before: clean(change.before), after: clean(change.after) };
        }
        return { at: stamp(item.at, Date.now()), changes };
      });
      data.profiles[handle(key)] = { current, fieldsAt, history, firstSeenAt: stamp(p.firstSeenAt, Date.now()), lastSeenAt: stamp(p.lastSeenAt, Date.now()) };
    }
    if (!Array.isArray(source.captures) || source.captures.length > LIMITS.captures || !Array.isArray(source.intercepts) || source.intercepts.length > LIMITS.intercepts) fail('采集或拦截记录不合法');
    data.captures = source.captures.map(c => ({ at: stamp(c.at, Date.now()), count: Math.min(count(c.count) || 0, 150), pageUrl: xUrl(c.pageUrl), complete: false, source: 'imported-visible-page' }));
    data.intercepts = source.intercepts.map(i => ({ id: text(i.id, 25), handle: handle(i.handle), url: xUrl(i.url), keyword: text(i.keyword, 80), at: stamp(i.at, Date.now()) }));
    return { account: owner, data };
  }
  function extractArticle(article) {
    const timeNode = article.querySelector('time[datetime]');
    const link = timeNode?.closest('a[href]');
    const url = link?.getAttribute('href');
    if (!url || !/\/status\/\d+/.test(url)) return null;
    const read = test => { const el = article.querySelector(`[data-testid="${test}"]`); return count(el?.textContent || null); };
    try {
      return post({ url, text: article.querySelector('[data-testid="tweetText"]')?.textContent || '', time: timeNode.getAttribute('datetime'),
        images: [...article.querySelectorAll('[data-testid="tweetPhoto"] img')].map(i => i.getAttribute('src')),
        metrics: { replies: read('reply'), reposts: read('retweet') ?? read('unretweet'), likes: read('like') ?? read('unlike'), views: count(article.querySelector('a[href$="/analytics"]')?.textContent || null) } });
    } catch { return null; }
  }
  const api = { LIMITS, plain, text, handle, xUrl, stamp, count, post, profile, settings, emptyAccount, emptyState, ensureAccount, capture, filterMatch, insights, joinFollowing, activityReview, validateBackup, assertSafeTree, extractArticle };
  globalThis.XSuiteReaderCore = Object.freeze(api);
})();
