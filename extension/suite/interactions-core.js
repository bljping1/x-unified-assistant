/* Passive page observations, never relationship or action authorization evidence. */
(() => {
  'use strict';
  const LIMITS = Object.freeze({ batch: 200, nodes: 12000, depth: 24, events: 12000, users: 2400, accounts: 8, bytes: 1200000 });
  const kinds = ['like', 'reply', 'repost', 'quote'];
  const id = x => typeof x === 'string' && /^\d{1,25}$/.test(x) ? x : null;
  const handle = x => typeof x === 'string' && /^[a-zA-Z0-9_]{1,15}$/.test(x) ? x.toLowerCase() : null;
  const plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const unwrap = x => x?.tweet || x;
  function user(tweet) {
    const u = tweet?.core?.user_results?.result;
    return { id: id(u?.rest_id || tweet?.legacy?.user_id_str), handle: handle(u?.core?.screen_name || u?.legacy?.screen_name) };
  }
  function extract(payload) {
    const posts = [], users = [], seen = new WeakSet(), postIds = new Set(); let nodes = 0, truncated = false;
    function visit(value, depth) {
      if (!plain(value) && !Array.isArray(value) || seen.has(value)) return;
      if (++nodes > LIMITS.nodes || depth > LIMITS.depth) { truncated = true; return; }
      seen.add(value);
      const uid = id(value.rest_id), uh = handle(value.core?.screen_name || value.legacy?.screen_name);
      if (uid && uh && users.length < LIMITS.users) users.push({ id: uid, handle: uh });
      const legacy = value.legacy, author = user(value), pid = id(value.rest_id || legacy?.id_str);
      if (pid && author.id && legacy && !postIds.has(pid)) {
        if (posts.length >= LIMITS.batch) { truncated = true; return; }
        postIds.add(pid);
        const p = { id: pid, authorId: author.id, authorHandle: author.handle };
        for (const k of ['favorited', 'retweeted']) if (typeof legacy[k] === 'boolean') p[k] = legacy[k];
        if (id(legacy.in_reply_to_user_id_str)) { p.replyToId = legacy.in_reply_to_user_id_str; p.replyToHandle = handle(legacy.in_reply_to_screen_name); }
        for (const [key, field] of [['quote', 'quoted_status_result'], ['repost', 'retweeted_status_result']]) {
          const nested = unwrap(value[field]?.result || legacy[field]?.result), target = user(nested), nestedId = id(nested?.rest_id || nested?.legacy?.id_str);
          if (target.id && nestedId) { p[key + 'ToId'] = target.id; p[key + 'ToHandle'] = target.handle; p[key + 'PostId'] = nestedId; }
        }
        // A retweet wrapper belongs to the reposter, but inherited engagement fields belong to its nested original.
        // Only the wrapper's explicit repost edge is evidence about that outer author.
        if (value.retweeted_status_result || legacy.retweeted_status_result) {
          delete p.favorited; delete p.retweeted;
          for (const key of ['reply', 'quote']) for (const suffix of ['ToId', 'ToHandle', 'PostId']) delete p[key + suffix];
        }
        posts.push(p);
      }
      for (const child of Object.values(value)) { if (nodes >= LIMITS.nodes) { truncated = true; break; } visit(child, depth + 1); }
    }
    visit(payload, 0); return { posts, users, truncated };
  }
  function validateBatch(batch) {
    if (!plain(batch) || !Array.isArray(batch.posts) || batch.posts.length > LIMITS.batch || !Array.isArray(batch.users) || batch.users.length > LIMITS.users || JSON.stringify(batch).length > LIMITS.bytes) throw Error('互动观察批次过大或格式异常');
    const users = batch.users.map(u => { if (!id(u?.id) || !handle(u?.handle)) throw Error('互动账号字段异常'); return { id: u.id, handle: handle(u.handle) }; });
    const posts = batch.posts.map(p => {
      if (!id(p?.id) || !id(p.authorId)) throw Error('互动帖子字段异常');
      const out = { id: p.id, authorId: p.authorId, authorHandle: handle(p.authorHandle) };
      for (const key of ['favorited', 'retweeted']) if (Object.hasOwn(p, key)) { if (typeof p[key] !== 'boolean') throw Error('互动状态字段异常'); out[key] = p[key]; }
      for (const key of ['reply', 'quote', 'repost']) if (p[key + 'ToId'] != null) {
        if (!id(p[key + 'ToId']) || key !== 'reply' && !id(p[key + 'PostId'])) throw Error('互动目标字段异常');
        out[key + 'ToId'] = p[key + 'ToId']; out[key + 'ToHandle'] = handle(p[key + 'ToHandle']);
        if (key !== 'reply') out[key + 'PostId'] = p[key + 'PostId'];
      }
      return out;
    });
    if (batch.requestedAt !== undefined && (!Number.isSafeInteger(batch.requestedAt) || batch.requestedAt < 0 || batch.requestedAt > Date.now() + 60000)) throw Error('互动观察顺序异常');
    return { posts, users, truncated: batch.truncated === true, requestedAt: batch.requestedAt };
  }
  const emptyState = () => ({ version: 1, accounts: {} });
  function apply(state, owner, batch, now = Date.now()) {
    if (!id(owner?.accountId) || !handle(owner?.handle)) throw Error('等待识别稳定账号 ID');
    const clean = validateBatch(batch), accountId = owner.accountId;
    if (!Object.hasOwn(state.accounts, accountId)) {
      if (Object.keys(state.accounts).length >= LIMITS.accounts) throw Error('互动记录账号容量已满，已有记录保留');
      state.accounts[accountId] = { users: {}, events: {}, firstObservedAt: now, updatedAt: now, capacityReached: false, truncated: false };
    }
    const a = state.accounts[accountId]; let count = Object.keys(a.events).length, usersCount = Object.keys(a.users).length;
    const remember = (uid, h) => { if (!id(uid) || !handle(h)) return; if (!Object.hasOwn(a.users, uid) && usersCount >= LIMITS.users) { a.capacityReached = true; return; } if (!Object.hasOwn(a.users, uid)) usersCount++; a.users[uid] = { handle: handle(h) }; };
    remember(accountId, owner.handle);
    for (const u of clean.users) remember(u.id, u.handle);
    function event(actor, target, kind, postId, active, perspective = false) {
      if (!id(actor) || !id(target) || actor === target || actor !== accountId && target !== accountId) return;
      const key = `${actor}:${target}:${kind}:${postId}`, old = a.events[key];
      const requestedAt = clean.requestedAt ?? now;
      if (old?.perspective && (!perspective || requestedAt < old.requestedAt)) return;
      // Explicit false is a tombstone against late stale true, never positive evidence of historical zero.
      if (!old && count >= LIMITS.events) { a.capacityReached = true; return; }
      if (!old) count++;
      a.events[key] = { actor, target, kind, postId, active, seenPositive: old?.seenPositive === true || active, perspective, requestedAt, firstObservedAt: old?.firstObservedAt ?? now, lastObservedAt: now };
    }
    for (const p of clean.posts) {
      remember(p.authorId, p.authorHandle);
      for (const kind of ['reply', 'quote', 'repost']) if (p[kind + 'ToId']) {
        remember(p[kind + 'ToId'], p[kind + 'ToHandle']);
        event(p.authorId, p[kind + 'ToId'], kind, kind === 'repost' ? p.repostPostId : p.id, true);
      }
    }
    // Current explicit perspective wins over a historical repost wrapper in the same response.
    for (const p of clean.posts) {
      if (typeof p.favorited === 'boolean') event(accountId, p.authorId, 'like', p.id, p.favorited, true);
      if (typeof p.retweeted === 'boolean') event(accountId, p.authorId, 'repost', p.id, p.retweeted, true);
    }
    remember(accountId, owner.handle);
    a.updatedAt = now; a.truncated ||= clean.truncated; return a;
  }
  function summary(state, owner, handles) {
    const a = state.accounts[owner.accountId], byHandle = {}, aliases = new Map();
    for (const [uid, u] of Object.entries(a?.users || {})) { const ids = aliases.get(u.handle) || []; ids.push(uid); aliases.set(u.handle, ids); }
    for (const h of handles.map(handle).filter(Boolean)) {
      const ids = aliases.get(h) || []; if (ids.length !== 1) { byHandle[h] = { unknown: true, conflict: ids.length > 1 }; continue; }
      const targetId = ids[0], directions = { outgoing: Object.fromEntries(kinds.map(k => [k, null])), incoming: Object.fromEntries(kinds.map(k => [k, null])) };
      for (const e of Object.values(a?.events || {})) {
        const direction = e.actor === owner.accountId && e.target === targetId ? 'outgoing' : e.actor === targetId && e.target === owner.accountId ? 'incoming' : null;
        if (direction && e.seenPositive !== false && kinds.includes(e.kind)) directions[direction][e.kind] = (directions[direction][e.kind] ?? 0) + Number(e.active);
      }
      const total = d => Object.values(d).every(v => v === null) ? null : Object.values(d).reduce((n, v) => n + (v || 0), 0);
      byHandle[h] = { targetId, ...directions, outgoingTotal: total(directions.outgoing), incomingTotal: total(directions.incoming) };
    }
    return { owner: { accountId: owner.accountId, handle: owner.handle }, byHandle, firstObservedAt: a?.firstObservedAt ?? null, updatedAt: a?.updatedAt ?? null, capacityReached: a?.capacityReached === true, truncated: a?.truncated === true };
  }
  // Windows use the first local record, not a claimed time of the X action.
  // Re-reading a post (or canceling/re-liking it) never creates a new window entry.
  function ranking(state, { accountId, windowDays = 'all', sort = 'both', page = 0 } = {}, now = Date.now()) {
    if (![7, 30, 90, 'all'].includes(windowDays) || !['both', 'outgoing', 'incoming'].includes(sort) || !Number.isSafeInteger(page) || page < 0 || page > LIMITS.events || !Number.isSafeInteger(now) || now < 0) throw Error('互动排名筛选参数异常');
    if (accountId !== undefined && !id(accountId)) throw Error('互动排名账号参数异常');
    if (!plain(state) || state.version !== 1 || !plain(state.accounts) || Object.keys(state.accounts).length > LIMITS.accounts) throw Error('互动存储结构异常，已保留原数据');
    const localTime = value => Number.isSafeInteger(value) && value >= 0 && value <= now ? value : null;
    const accounts = Object.entries(state.accounts).map(([uid, a]) => {
      if (!id(uid) || !plain(a) || !plain(a.users) || !plain(a.events)) throw Error('互动存储结构异常，已保留原数据');
      return { accountId: uid, handle: handle(a.users[uid]?.handle), firstObservedAt: localTime(a.firstObservedAt), updatedAt: localTime(a.updatedAt) };
    }).sort((a, b) => (b.updatedAt ?? -1) - (a.updatedAt ?? -1) || a.accountId.localeCompare(b.accountId));
    if (accountId !== undefined && !Object.hasOwn(state.accounts, accountId)) throw Error('该账号没有本机互动记录');
    const account = accountId === undefined ? accounts[0] ?? null : accounts.find(a => a.accountId === accountId);
    const coverage = { complete: false, basis: 'first-local-record', capacityReached: false, truncated: false, unknownTimeEvents: 0, outsideWindowEvents: 0, invalidEvents: 0 };
    const result = { accounts, account, windowDays, sort, page: 0, pageSize: 50, total: 0, rows: [], coverage };
    if (!account) return result;
    const a = state.accounts[account.accountId];
    if (Object.keys(a.users).length > LIMITS.users || Object.keys(a.events).length > LIMITS.events) throw Error('互动记录超出容量限制，已保留原数据');
    coverage.capacityReached = a.capacityReached === true; coverage.truncated = a.truncated === true;
    const aliases = new Map(), unique = new Map(), people = new Map();
    for (const [uid, u] of Object.entries(a.users)) {
      const h = handle(u?.handle); if (!id(uid) || !h) continue;
      const ids = aliases.get(h) || new Set(); ids.add(uid); aliases.set(h, ids);
    }
    for (const e of Object.values(a.events)) {
      if (!plain(e) || !id(e.actor) || !id(e.target) || !id(e.postId) || e.actor === e.target || !kinds.includes(e.kind) || typeof e.active !== 'boolean' || (e.actor !== account.accountId && e.target !== account.accountId)) { coverage.invalidEvents++; continue; }
      const key = `${e.actor}:${e.target}:${e.kind}:${e.postId}`, old = unique.get(key);
      // Canonical persisted keys are already unique. Handle duplicate imported/corrupt
      // keys conservatively as well: a latest cancellation must not add a count.
      if (!old || (localTime(e.lastObservedAt) ?? -1) > (localTime(old.lastObservedAt) ?? -1) || (e.lastObservedAt === old.lastObservedAt && e.active === false)) unique.set(key, e);
    }
    const from = windowDays === 'all' ? null : Math.max(0, now - windowDays * 86400000);
    for (const e of unique.values()) {
      if (e.seenPositive === false) continue;
      const first = localTime(e.firstObservedAt), last = localTime(e.lastObservedAt);
      if (first === null) { coverage.unknownTimeEvents++; if (from !== null) continue; }
      if (from !== null && first < from) { coverage.outsideWindowEvents++; continue; }
      const outgoing = e.actor === account.accountId, targetId = outgoing ? e.target : e.actor;
      if (!people.has(targetId)) {
        const h = handle(a.users[targetId]?.handle);
        people.set(targetId, { targetId, handle: h, handleConflict: !!h && aliases.get(h)?.size > 1,
          outgoing: Object.fromEntries(kinds.map(k => [k, null])), incoming: Object.fromEntries(kinds.map(k => [k, null])), firstObservedAt: first, lastObservedAt: last });
      }
      const row = people.get(targetId), direction = outgoing ? row.outgoing : row.incoming;
      direction[e.kind] = (direction[e.kind] ?? 0) + Number(e.active);
      if (first !== null) row.firstObservedAt = row.firstObservedAt === null ? first : Math.min(first, row.firstObservedAt);
      if (last !== null) row.lastObservedAt = row.lastObservedAt === null ? last : Math.max(last, row.lastObservedAt);
    }
    const total = direction => Object.values(direction).every(v => v === null) ? null : Object.values(direction).reduce((n, v) => n + (v ?? 0), 0);
    const rows = [...people.values()].map(row => {
      const outgoingTotal = total(row.outgoing), incomingTotal = total(row.incoming);
      return { ...row, outgoingTotal, incomingTotal, total: (outgoingTotal ?? 0) + (incomingTotal ?? 0), difference: outgoingTotal === null || incomingTotal === null ? null : outgoingTotal - incomingTotal };
    });
    const score = row => sort === 'both' ? row.total : row[sort + 'Total'] ?? -1;
    rows.sort((a, b) => score(b) - score(a) || b.total - a.total || (b.lastObservedAt ?? -1) - (a.lastObservedAt ?? -1) || a.targetId.localeCompare(b.targetId));
    result.total = rows.length;
    result.page = Math.min(page, Math.max(0, Math.ceil(rows.length / result.pageSize) - 1));
    result.rows = rows.slice(result.page * result.pageSize, (result.page + 1) * result.pageSize).map((row, i) => ({ rank: result.page * result.pageSize + i + 1, ...row }));
    return result;
  }
  globalThis.XSuiteInteractionsCore = Object.freeze({ LIMITS, kinds, id, handle, extract, validateBatch, emptyState, apply, summary, ranking });
})();
