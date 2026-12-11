/* MAIN world: passive observation of responses X already requests. No requests of our own. */
(() => {
  'use strict';
  const C = globalThis.XSuiteInteractionsCore, G = globalThis.XSuiteGrowthCore, SOURCE = 'x-suite-interactions-v1';
  if (!C || globalThis.__xSuiteInteractionsHook || location.origin !== 'https://x.com') return;
  globalThis.__xSuiteInteractionsHook = true;
  let viewer = '', route = '', generation = 0, sequence = 0, lastRequestAt = 0, pending = [], growthPending = [], ready = false, flushTimer;
  const session = crypto.randomUUID();
  const readViewer = () => {
    const links = document.querySelectorAll('[data-testid="AppTabBar_Profile_Link"]'); if (links.length !== 1) return null;
    const href = links[0].getAttribute('href'); if (typeof href !== 'string' || !href.trim()) return null;
    try { const u = new URL(href, location.origin); return u.origin === location.origin && !u.username && !u.password && !u.search && !u.hash ? C.handle(u.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/)?.[1]) : null; } catch { return null; }
  };
  function scope() {
    const next = readViewer(), href = location.href;
    if (next !== viewer || href !== route) { viewer = next; route = href; generation++; pending = []; growthPending = []; }
    return { viewer, route, generation, session };
  }
  const same = pin => { const current = scope(); return !!pin.viewer && ['viewer', 'route', 'generation', 'session'].every(k => pin[k] === current[k]); };
  const supported = value => { try { const u = new URL(value, location.origin); return u.origin === location.origin && /\/(HomeTimeline|HomeLatestTimeline|ListLatestTweetsTimeline|ListTweetsTimeline|TweetDetail|TweetResultByRestId|UserTweets|UserTweetsAndReplies|SearchTimeline|UserByScreenName|UserByRestId)(?:[/?]|$)/.test(u.pathname); } catch { return false; } };
  // 关系列表只交给成长记录。关系方向取自登录者的显式字段。
  const relationList = value => { try { const u = new URL(value, location.origin); return u.origin === location.origin && /\/(Following|Followers|BlueVerifiedFollowers|FollowersYouKnow)(?:[/?]|$)/.test(u.pathname); } catch { return false; } };
  function firstProfilePage(url) {
    try {
      const u = new URL(url, location.origin);
      if (u.origin !== location.origin || !u.pathname.endsWith('/UserTweets')) return null;
      const vars = JSON.parse(u.searchParams.get('variables'));
      return vars && !vars.cursor ? G?.id(vars.userId) : null;
    } catch { return null; }
  }
  function flush() { clearTimeout(flushTimer); flushTimer = null; if (!ready) return; const items = pending; pending = []; for (const item of items) if (same(item)) window.postMessage({ source: SOURCE, type: 'observations', ...item }, location.origin);
    const growth = growthPending; growthPending = []; for (const item of growth) if (same(item)) window.postMessage({ source: SOURCE, type: 'growth', ...item }, location.origin); }
  function publish(payload, pin, limited = false, growthOnly = false, url = null) {
    globalThis.XSuiteActivity30Page?.capture(url, payload, 200, pin.route);
    if (!same(pin)) return;
    // 成长看板只读取同一份响应里的公开计数，不另发请求。
    if (G && payload) try { const g = G.extract(payload, firstProfilePage(url), pin.requestedAt); if (g.posts.length || g.users.length) { growthPending.push({ ...pin, observationId: ++sequence, growth: g }); if (growthPending.length > 6) growthPending.shift(); clearTimeout(flushTimer); flushTimer = setTimeout(flush, 150); } } catch {}
    if (growthOnly) return;
    const batch = { ...C.extract(payload), requestedAt: pin.requestedAt }; batch.truncated ||= limited; if (!batch.posts.length && !batch.users.length && !batch.truncated) return;
    pending.push({ ...pin, observationId: ++sequence, batch }); if (pending.length > 4) { pending.shift(); batch.truncated = true; }
    clearTimeout(flushTimer); flushTimer = setTimeout(flush, 150);
  }
  async function response(url, r, pin) {
    const listOnly = !supported(url) && relationList(url);
    if (!supported(url) && !listOnly) return;
    if (!r?.ok) { globalThis.XSuiteActivity30Page?.capture(url,null,r?.status,pin.route); return; }
    if (!same(pin) && !pin.route.includes('/with_replies')) return;
    try {
      const clone = r.clone(), reader = clone.body?.getReader(); let payload;
      if (reader) {
        let size = 0; const chunks = [];
        for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > 4000000) { await reader.cancel(); publish(null, pin, true, listOnly); return; } chunks.push(value); }
        const all = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.byteLength; }
        payload = JSON.parse(new TextDecoder().decode(all));
      } else return;
      publish(payload, pin, false, listOnly, url);
    } catch { /* A rejected, incomplete or non-JSON response supplies no evidence. */ }
  }
  const requestScope = () => ({ ...scope(), requestedAt: lastRequestAt = Math.max(Date.now(), lastRequestAt + 1) });
  const originalFetch = window.fetch;
  window.fetch = function(input, init) { const pin = requestScope(), result = originalFetch.apply(this, arguments); result.then(r => response(typeof input === 'string' ? input : input?.url || r.url, r, pin)).catch(() => {}); return result; };
  const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url, ...args) { this.__xsiUrl = url; return open.call(this, method, url, ...args); };
  XMLHttpRequest.prototype.send = function(...args) {
    const pin = requestScope();
    this.addEventListener('load', () => { const listOnly = !supported(this.__xsiUrl) && relationList(this.__xsiUrl); if (!supported(this.__xsiUrl) && !listOnly) return;
      if (this.status < 200 || this.status >= 300) { globalThis.XSuiteActivity30Page?.capture(this.__xsiUrl,null,this.status,pin.route); return; }
      if (!same(pin) && !pin.route.includes('/with_replies')) return;
      try { const raw = this.responseType === 'json' ? JSON.stringify(this.response) : this.responseText; if (typeof raw === 'string') { if (raw.length <= 4000000) publish(JSON.parse(raw), pin, false, listOnly, this.__xsiUrl); else publish(null, pin, true, listOnly); } } catch {} }, { once: true });
    return send.apply(this, args);
  };
  window.addEventListener('message', e => { if (e.source === window && e.origin === location.origin && e.data?.source === SOURCE && e.data?.type === 'ready') { ready = true; flush(); } });
  new MutationObserver(scope).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
})();
