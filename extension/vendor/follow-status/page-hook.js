(function installXResponseHook() {
  const MESSAGE_SOURCE = "x-follow-status-extension";
  const parser = window.XFollowStatusParser;
  if (!parser || window.__xFollowStatusHookInstalled) return;
  window.__xFollowStatusHookInstalled = true;
  let viewer = null, generation = 0, ready = false, pending = [], scopeObserver;
  const profileHandle = value => {
    if (typeof value !== "string") return null;
    try { const url = new URL(value, window.location.origin); return url.origin === window.location.origin && !url.username && !url.password && !url.search && !url.hash ? url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/)?.[1]?.toLowerCase() || null : null; } catch { return null; }
  };
  const viewerHandle = () => profileHandle(document.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href'));
  function syncScope(records = []) {
    const next = viewerHandle();
    const switchedBack = next === viewer && records.some(r => r.type === "attributes" && r.target.matches?.('[data-testid="AppTabBar_Profile_Link"]') && profileHandle(r.oldValue) !== next);
    if (next !== viewer || switchedBack) { viewer = next; generation++; pending = []; }
    return { viewer, generation };
  }
  // Consume queued DOM changes before pinning a new request, so a later observer
  // callback cannot incorrectly invalidate a fresh request for the new account.
  const scope = () => syncScope(scopeObserver?.takeRecords?.() || []);
  const same = pin => { const current = scope(); return !!pin.viewer && pin.viewer === current.viewer && pin.generation === current.generation; };
  function isRelationshipResponse(value) {
    try { const url = new URL(value, window.location.origin); return url.origin === window.location.origin && /\/(?:TweetDetail|TweetResultByRestId|Users?ByRestIds?|UserByScreenName|HomeTimeline|HomeLatestTimeline|ListLatestTweetsTimeline|ListTweetsTimeline|UserTweets|UserTweetsAndReplies|SearchTimeline|Followers|Following)(?:[/?]|$)/.test(url.pathname); } catch { return false; }
  }
  function flush() {
    if (!ready) return;
    const entries = pending; pending = [];
    for (const entry of entries) if (same(entry.pin) && Date.now() >= entry.at && Date.now() - entry.at <= 30000) window.postMessage({ source: MESSAGE_SOURCE, type: "relationships", viewer: entry.pin.viewer, relationships: entry.relationships }, window.location.origin);
  }
  function publish(payload, pin) {
    // An unidentified request cannot safely be assigned to an account that appears later.
    if (!same(pin)) return;
    const relationships = parser.extractRelationships(payload).slice(0, 500);
    if (!relationships.length) return;
    pending.push({ pin, at: Date.now(), relationships }); if (pending.length > 8) pending.shift();
    flush();
  }
  function inspectFetchResponse(url, response, pin) {
    if (!isRelationshipResponse(url) || !response?.ok || !same(pin)) return;
    response.clone().json().then(payload => publish(payload, pin)).catch(() => {});
  }
  const originalFetch = window.fetch;
  window.fetch = function xFollowStatusFetch(input, init) {
    const pin = scope(), responsePromise = originalFetch.call(this, input, init);
    const url = typeof input === "string" ? input : input?.url;
    responsePromise.then(response => inspectFetchResponse(url || response.url, response, pin)).catch(() => {});
    return responsePromise;
  };
  const originalOpen = XMLHttpRequest.prototype.open, originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function xFollowStatusOpen(method, url, ...rest) { this.__xFollowStatusUrl = url; return originalOpen.call(this, method, url, ...rest); };
  XMLHttpRequest.prototype.send = function xFollowStatusSend(...args) {
    const pin = scope();
    this.addEventListener("load", () => {
      if (!isRelationshipResponse(this.__xFollowStatusUrl) || this.status < 200 || this.status >= 300 || !same(pin)) return;
      try { publish(this.responseType === "json" ? this.response : JSON.parse(this.responseText), pin); } catch { /* Incomplete responses supply no evidence. */ }
    }, { once: true });
    return originalSend.apply(this, args);
  };
  window.addEventListener("message", event => {
    if (event.source === window && event.origin === window.location.origin && event.data?.source === MESSAGE_SOURCE && event.data.type === "ready") { ready = true; flush(); }
  });
  scopeObserver = new MutationObserver(syncScope);
  scopeObserver.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"], attributeOldValue: true });
  scope();
  window.postMessage({ source: MESSAGE_SOURCE, type: "hook-ready" }, window.location.origin);
})();
