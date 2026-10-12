// 特别关注 lives directly on the .x-follow-status relation badge: click to
// toggle, red once saved. Replaces the retired Blue Friends inline brand
// button; its message protocol and MAIN-world marker verification are reused
// so every toggle still passes the background account/target checks.
(() => {
  if (globalThis.__xFavoriteBadge) return;
  if (location.origin !== 'https://x.com') return;
  globalThis.__xFavoriteBadge = true;
  const BADGE = '.x-follow-status';
  const ROOT = '[data-testid="User-Name"],[data-testid="UserName"],[data-testid="UserCell"]';
  const errors = {
    ACCOUNT_NAVIGATION_UNAVAILABLE: '当前 X 页面未显示账号入口，暂时无法核验登录身份。请稍后重试。',
    ACCOUNT_NOT_READY: '暂时无法确认登录账号，请稍后重试。',
    ACCOUNT_CHANGED: '账号或目标已变化，请重试。',
    PAGE_CHANGED: '页面已变化，请重试。',
    TARGET_UNVERIFIED: '暂时无法核实此用户，请稍后重试。',
    PERMISSION_REQUIRED: '请先在 X 统一助手中连接 X（授予 x.com 权限）后再使用特别关注。',
    EXTENSION_UNAVAILABLE: '扩展刚已更新，请刷新页面后重试。'
  };
  const favorites = new Set();
  const busy = new WeakSet();
  let fetching = false, lastFetch = 0, lastUrl = location.href, paintTimer = null;
  const send = request => {
    try { return chrome.runtime.sendMessage({ ...request, pageUrl: location.href }).catch(() => null) } catch { return Promise.resolve(null) }
  };
  function markerOf(root) {
    let marker = root.getAttribute('data-bf-person');
    if (!/^[a-f0-9-]{36}$/.test(marker || '')) {
      marker = crypto.randomUUID();
      root.setAttribute('data-bf-person', marker);
    }
    return marker;
  }
  async function fetchState() {
    if (fetching) return;
    fetching = true; lastFetch = Date.now();
    try {
      const result = await send({ type: 'blue-friends:inline-state', targets: [] });
      if (result?.status === 'ok') {
        favorites.clear();
        for (const person of result.favorites ?? []) if (person?.handle) favorites.add(person.handle.toLowerCase());
        paint();
      }
    } finally { fetching = false }
  }
  function ensureState(present) {
    if (!present || fetching || Date.now() - lastFetch < 30000) return;
    void fetchState();
  }
  function paint() {
    if (lastUrl !== location.href) { lastUrl = location.href; lastFetch = 0 }
    const badges = document.querySelectorAll(BADGE);
    for (const badge of badges) {
      const handle = (badge.dataset.handle || '').toLowerCase();
      if (!handle || !badge.closest(ROOT)) continue;
      const favorite = favorites.has(handle);
      if (badge.dataset.favorite !== String(favorite)) badge.dataset.favorite = String(favorite);
      badge.setAttribute('aria-pressed', String(favorite));
      if (badge.getAttribute('role') === 'note') { badge.setAttribute('role', 'button'); badge.tabIndex = 0 }
    }
    ensureState(badges.length > 0);
  }
  function queuePaint() {
    if (paintTimer) return;
    paintTimer = setTimeout(() => { paintTimer = null; paint() }, 150);
  }
  async function toggle(badge) {
    const handle = (badge.dataset.handle || '').toLowerCase();
    const root = badge.closest(ROOT);
    if (!handle || !root || busy.has(badge)) return;
    busy.add(badge); badge.dataset.busy = 'true';
    try {
      const marker = markerOf(root);
      const person = await send({ type: 'blue-friends:inline-person', marker, handle });
      if (person?.status !== 'ok') throw Error(person?.reason || 'EXTENSION_UNAVAILABLE');
      const result = await send({ type: 'blue-friends:inline-favorite', marker, handle, accountId: person.accountId, personId: person.personId, enabled: !person.favorite });
      if (result?.status !== 'ok') throw Error(result?.reason || 'EXTENSION_UNAVAILABLE');
      if (result.favorite) favorites.add(handle); else favorites.delete(handle);
      paint();
    } catch (error) {
      // The vendor script rewrites the title on its next relation refresh, so
      // this notice clears itself as the timeline keeps updating.
      badge.title = errors[error.message] || '保存未完成，请重试。';
    } finally {
      busy.delete(badge); delete badge.dataset.busy;
    }
  }
  document.addEventListener('click', event => {
    if (!event.isTrusted) return;
    const badge = event.target instanceof Element ? event.target.closest(BADGE) : null;
    if (!badge) return;
    event.preventDefault(); event.stopPropagation();
    void toggle(badge);
  }, true);
  document.addEventListener('keydown', event => {
    if (!event.isTrusted || (event.key !== 'Enter' && event.key !== ' ')) return;
    const badge = event.target instanceof Element ? event.target.closest(BADGE) : null;
    if (!badge) return;
    event.preventDefault(); event.stopPropagation();
    void toggle(badge);
  }, true);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes['blue-friends:favorites-changed'] || Object.keys(changes).some(key => key.startsWith('blue-friends:account-changed:'))) {
      lastFetch = 0;
      queuePaint();
    }
  });
  new MutationObserver(queuePaint).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'data-testid', 'class', 'hidden', 'style'] });
  window.addEventListener('popstate', queuePaint);
  queuePaint();
})();
