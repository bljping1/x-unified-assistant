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
  // 粉丝列表（含认证粉丝）只交给成长记录，用来做「粉丝体检」；互动排名不读它。
  const fansList = value => { try { const u = new URL(value, location.origin); return u.origin === location.origin && /\/(Followers|BlueVerifiedFollowers|FollowersYouKnow)(?:[/?]|$)/.test(u.pathname); } catch { return false; } };
  function flush() { clearTimeout(flushTimer); flushTimer = null; if (!ready) return; const items = pending; pending = []; for (const item of items) if (same(item)) window.postMessage({ source: SOURCE, type: 'observations', ...item }, location.origin);
    const growth = growthPending; growthPending = []; for (const item of growth) if (same(item)) window.postMessage({ source: SOURCE, type: 'growth', ...item }, location.origin); }
  function publish(payload, pin, limited = false, growthOnly = false) {
    if (!same(pin)) return;
    // 成长看板只读取同一份响应里的公开计数，不另发请求。
    if (G && payload) try { const g = G.extract(payload); if (g.posts.length || g.users.length) { growthPending.push({ ...pin, observationId: ++sequence, growth: g }); if (growthPending.length > 6) growthPending.shift(); clearTimeout(flushTimer); flushTimer = setTimeout(flush, 150); } } catch {}
    if (growthOnly) return;
    const batch = { ...C.extract(payload), requestedAt: pin.requestedAt }; batch.truncated ||= limited; if (!batch.posts.length && !batch.users.length && !batch.truncated) return;
    pending.push({ ...pin, observationId: ++sequence, batch }); if (pending.length > 4) { pending.shift(); batch.truncated = true; }
    clearTimeout(flushTimer); flushTimer = setTimeout(flush, 150);
  }
  async function response(url, r, pin) {
    const fans = !supported(url) && fansList(url);
    if (!supported(url) && !fans || !r?.ok || !same(pin)) return;
    try {
      const clone = r.clone(), reader = clone.body?.getReader(); let payload;
      if (reader) {
        let size = 0; const chunks = [];
        for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > 4000000) { await reader.cancel(); publish(null, pin, true, fans); return; } chunks.push(value); }
        const all = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.byteLength; }
        payload = JSON.parse(new TextDecoder().decode(all));
      } else return;
      publish(payload, pin, false, fans);
    } catch { /* A rejected, incomplete or non-JSON response supplies no evidence. */ }
  }
  const requestScope = () => ({ ...scope(), requestedAt: lastRequestAt = Math.max(Date.now(), lastRequestAt + 1) });
  const originalFetch = window.fetch;
  window.fetch = function(input, init) { const pin = requestScope(), result = originalFetch.apply(this, arguments); result.then(r => response(typeof input === 'string' ? input : input?.url || r.url, r, pin)).catch(() => {}); return result; };
  const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url, ...args) { this.__xsiUrl = url; return open.call(this, method, url, ...args); };
  XMLHttpRequest.prototype.send = function(...args) {
    const pin = requestScope();
    this.addEventListener('load', () => { const fans = !supported(this.__xsiUrl) && fansList(this.__xsiUrl); if (!supported(this.__xsiUrl) && !fans || this.status < 200 || this.status >= 300 || !same(pin)) return;
      try { const raw = this.responseType === 'json' ? JSON.stringify(this.response) : this.responseText; if (typeof raw === 'string') { if (raw.length <= 4000000) publish(JSON.parse(raw), pin, false, fans); else publish(null, pin, true, fans); } } catch {} }, { once: true });
    return send.apply(this, args);
  };
  window.addEventListener('message', e => { if (e.source === window && e.origin === location.origin && e.data?.source === SOURCE && e.data?.type === 'ready') { ready = true; flush(); } });
  new MutationObserver(scope).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
})();
