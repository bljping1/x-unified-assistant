/* Public NewsNow sidebar; hosted inside the X-ranking shadow root. */
(() => {
  'use strict';
  if (globalThis.XSuiteDomesticHotspots) return;
  const PERIOD = 180000;
  const SOURCES = [
    { id: 'weibo', label: '微博', domains: ['weibo.com', 'weibo.cn'] },
    { id: 'zhihu', label: '知乎', domains: ['zhihu.com'] },
    { id: 'baidu', label: '百度', domains: ['baidu.com'] },
    { id: 'douyin', label: '抖音', domains: ['douyin.com'] },
  ];
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const stamp = value => typeof value === 'number' && value > 0 && Number.isFinite(new Date(value).getTime()) ? value : null;
  const time = value => value ? new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '未知';
  function safeLink(value, source) {
    if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) return null;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && !url.port && source.domains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain)) ? url.href : null;
    } catch { return null; }
  }
  function create({ mount }) {
    if (!(mount instanceof ShadowRoot)) throw new TypeError('国内热点需要侧栏 ShadowRoot');
    const api = globalThis.chrome;
    const abort = new AbortController(), snapshots = new Map(), attempts = new Map(), notices = new Map();
    let disposed = false, suspended = false, collapsed = false, current = 'weibo', loaded = false, busy = false, timer = null, pendingRender = false;
    const style = make('style'); style.textContent = `
      .xds-card{display:block;margin-top:12px;border:1px solid var(--line,#eff3f4);border-radius:16px;background:var(--bg,#fff);color:var(--ink,#0f1419);overflow:hidden;min-width:0;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif}
      .xds-card *{box-sizing:border-box}.xds-header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:13px 14px 8px}.xds-header h2{font-size:20px;font-weight:800;line-height:1.3;margin:0}.xds-card button{appearance:none;cursor:pointer;border:0;border-radius:999px;background:transparent;color:var(--muted,#536471);font:inherit;font-size:12px;line-height:1.4;padding:5px 8px;white-space:nowrap}.xds-card button:hover,.xds-link:hover{background:var(--hover,#f7f9f9)}.xds-card button:focus-visible,.xds-link:focus-visible,.xds-list:focus-visible{outline:2px solid var(--blue,#1d9bf0);outline-offset:2px}.xds-card button[aria-pressed=true]{background:var(--selected,#e8f5fd);color:var(--blue,#1d9bf0);font-weight:700}.xds-card [hidden]{display:none!important}.xds-tabs{display:flex;gap:3px;padding:0 9px 9px}.xds-tabs button{flex:1;min-width:0}.xds-list{list-style:none;margin:0;padding:0;max-height:260px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--line,#eff3f4) transparent;overflow-anchor:none}.xds-item{display:flex;gap:8px;align-items:flex-start;padding:10px 13px;border-top:1px solid var(--line,#eff3f4);min-width:0}.xds-rank{flex:0 0 22px;color:var(--blue,#1d9bf0);font-size:15px;font-weight:700;text-align:center}.xds-link{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;flex:1;min-width:0;font-size:13px;line-height:1.5;color:var(--ink,#0f1419);text-decoration:none}.xds-empty{padding:20px 14px;color:var(--muted,#536471);font-size:12px;line-height:1.5}.xds-footer{padding:9px 13px 12px;border-top:1px solid var(--line,#eff3f4);color:var(--muted,#536471);font-size:11px;line-height:1.6}.xds-footer p{margin:2px 0}.xds-controls{display:flex;justify-content:space-between;align-items:center;gap:8px}.xds-card .xds-refresh{color:var(--blue,#1d9bf0);font-size:12px}.xds-refresh[aria-disabled=true]{opacity:.6;cursor:wait}.xds-status{overflow-wrap:anywhere}.xds-status[data-error=true]{color:#dc626b}.xds-collapsed{margin:0;padding:0 14px 12px;font-size:12px;color:var(--muted,#536471)}
    `;
    const section = make('section', 'xds-card'); section.setAttribute('aria-label', '国内热点，第三方 NewsNow');
    const header = make('header', 'xds-header'), toggle = make('button', 'xds-toggle', '收起'); toggle.type = 'button'; toggle.setAttribute('aria-expanded', 'true');
    header.append(make('h2', '', '国内热点'), toggle);
    const body = make('div', 'xds-body'), tabs = make('div', 'xds-tabs'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', '国内热点平台');
    const list = make('ol', 'xds-list'); list.tabIndex = 0; list.setAttribute('aria-label', '国内热点排名列表');
    const footer = make('footer', 'xds-footer'), controls = make('div', 'xds-controls'), auto = make('span', 'xds-auto'), refreshButton = make('button', 'xds-refresh', '刷新'); refreshButton.type = 'button'; refreshButton.setAttribute('aria-label', '刷新国内热点');
    controls.append(auto, refreshButton);
    const sourceTime = make('p', 'xds-source-time'), fetchedTime = make('p', 'xds-fetched-time'), status = make('p', 'xds-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.hidden = true;
    footer.append(controls, sourceTime, fetchedTime, status); body.append(tabs, list, footer);
    const collapsedNote = make('p', 'xds-collapsed', '已收起 · 自动刷新暂停'); collapsedNote.hidden = true;
    section.append(header, body, collapsedNote); mount.append(style, section);
    const listen = (node, type, fn) => node.addEventListener(type, fn, { signal: abort.signal });
    const trusted = fn => event => { if (!event.isTrusted || disposed) return; event.preventDefault(); event.stopPropagation(); fn(); };
    const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    function visible() {
      if (disposed || suspended || collapsed || document.visibilityState !== 'visible' || !section.isConnected || !section.getClientRects().length) return false;
      const rect = section.getBoundingClientRect();
      return getComputedStyle(section).visibility !== 'hidden' && rect.width >= 200 && rect.height > 0 && rect.top < innerHeight && rect.bottom > 0 && rect.left < innerWidth && rect.right > 0;
    }
    function render(reset = false) {
      if (disposed) return;
      const source = snapshots.get(current), rows = source?.items || [];
      section.dataset.source = current;
      for (const button of tabs.children) button.setAttribute('aria-pressed', String(button.dataset.source === current));
      refreshButton.setAttribute('aria-disabled', String(busy));
      setText(sourceTime, `NewsNow · 来源报告更新 ${time(source?.providerReportedUpdatedAt)}`);
      setText(fetchedTime, `助手取得 ${time(source?.fetchedAt)}${source?.providerStatus === 'cache' ? ' · 来源缓存' : ''}`);
      const focused = mount.activeElement && list.contains(mount.activeElement);
      if (focused && !reset) pendingRender = true;
      else {
        pendingRender = false;
        const oldScroll = reset ? 0 : list.scrollTop;
        const fragment = document.createDocumentFragment();
        for (const item of rows) {
          const row = make('li', 'xds-item'), link = make('a', 'xds-link', item.title);
          link.href = item.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
          row.append(make('span', 'xds-rank', item.rank), link); fragment.append(row);
        }
        if (!rows.length) fragment.append(make('li', 'xds-empty', loaded ? '暂无已获取的榜单' : '正在读取本机缓存…'));
        list.replaceChildren(fragment); list.scrollTop = oldScroll;
      }
      const error = source?.error || notices.get(current)?.error;
      const text = error ? `获取失败${rows.length ? '，保留旧榜单' : ''}：${error}` : pendingRender ? '新榜单已取得，移开条目焦点后更新' : notices.get(current)?.text || (busy ? '正在刷新榜单…' : '');
      setText(status, text); status.hidden = !text; status.dataset.error = String(!!error);
    }
    function accept(response) {
      if (!response?.ok || !Array.isArray(response.sources)) throw new Error(response?.error || '热点返回格式异常');
      for (const definition of SOURCES) {
        const value = response.sources.find(source => source?.id === definition.id); if (!value) continue;
        const items = Array.isArray(value.items) ? value.items.slice(0, 100).flatMap(item => {
          const url = safeLink(item?.url, definition);
          return url && typeof item.title === 'string' && Number.isInteger(item.rank) && item.rank > 0 && item.rank <= 100 ? [{ rank: item.rank, title: item.title.slice(0, 500), url }] : [];
        }) : [];
        const error = typeof value.error === 'string' ? value.error.slice(0, 300) : null, previous = snapshots.get(definition.id);
        if (error && !items.length && previous?.items?.length) {
          snapshots.set(definition.id, { ...previous, error, lastAttemptAt: stamp(value.lastAttemptAt) ?? previous.lastAttemptAt });
        } else snapshots.set(definition.id, { ...value, items, fetchedAt: stamp(value.fetchedAt), providerReportedUpdatedAt: stamp(value.providerReportedUpdatedAt), lastAttemptAt: stamp(value.lastAttemptAt), error });
      }
    }
    function stopTimer() { if (timer) clearInterval(timer); timer = null; }
    function check() {
      if (!visible() || !loaded || busy) return;
      const now = Date.now(), source = snapshots.get(current);
      const latest = Math.max(0, ...[attempts.get(current), source?.lastAttemptAt, source?.fetchedAt].filter(value => value > 0 && value <= now));
      if (now - latest >= PERIOD) void refresh(false);
    }
    function sync() {
      if (disposed) return;
      const active = visible();
      setText(auto, collapsed ? '已收起 · 自动暂停' : active ? '当前平台 · 每 3 分钟检查' : '自动暂停 · 等待可见');
      if (!active) stopTimer();
      else if (!timer) { timer = setInterval(check, PERIOD); check(); }
    }
    async function refresh(manual) {
      if (disposed || busy || (!manual && !visible())) return;
      const id = current; busy = true; attempts.set(id, Date.now()); notices.delete(id); render();
      if (timer) { stopTimer(); timer = setInterval(check, PERIOD); }
      try {
        // Both automatic and manual requests refresh only this platform. The
        // background's shared 1-minute limit still applies to force=true.
        const response = await api.runtime.sendMessage({ type: 'X_SUITE_HOTSPOTS_REFRESH', source: id, force: true });
        if (disposed) return; accept(response);
        const source = response.sources.find(source => source?.id === id);
        if (manual && source?.skippedReason) notices.set(id, { text: String(source.skippedReason).slice(0, 300) });
      } catch (error) {
        if (/Extension context invalidated/i.test(String(error?.message))) { dispose(); return; }
        notices.set(id, { error: String(error?.message || '无法读取热点').slice(0, 300) });
      } finally {
        if (!disposed) { busy = false; render(); sync(); if (current !== id) check(); }
      }
    }
    for (const source of SOURCES) {
      const button = make('button', '', source.label); button.type = 'button'; button.dataset.source = source.id;
      listen(button, 'click', trusted(() => { if (current === source.id) return; current = source.id; notices.delete(current); render(true); sync(); check(); })); tabs.append(button);
    }
    listen(toggle, 'click', trusted(() => { collapsed = !collapsed; body.hidden = collapsed; collapsedNote.hidden = !collapsed; toggle.textContent = collapsed ? '展开' : '收起'; toggle.setAttribute('aria-expanded', String(!collapsed)); sync(); }));
    listen(refreshButton, 'click', trusted(() => { if (!busy) void refresh(true); }));
    listen(list, 'focusout', () => { if (pendingRender) queueMicrotask(() => { if (!disposed && !list.contains(mount.activeElement)) render(); }); });
    listen(document, 'visibilitychange', sync);
    const intersection = new IntersectionObserver(sync, { threshold: 0 }); intersection.observe(section);
    function reconcile() { if (!disposed) { suspended = false; sync(); } }
    function suspend() { suspended = true; stopTimer(); sync(); }
    function dispose() { if (disposed) return; disposed = true; stopTimer(); intersection.disconnect(); abort.abort(); section.remove(); style.remove(); }
    render(); sync();
    void (async () => {
      try { const response = await api.runtime.sendMessage({ type: 'X_SUITE_HOTSPOTS_GET' }); if (!disposed) accept(response); }
      catch (error) { if (/Extension context invalidated/i.test(String(error?.message))) { dispose(); return; } notices.set(current, { error: String(error?.message || '本机缓存读取失败').slice(0, 300) }); }
      finally { if (!disposed) { loaded = true; render(); sync(); check(); } }
    })();
    return { reconcile, suspend, dispose };
  }
  globalThis.XSuiteDomesticHotspots = Object.freeze({ create });
})();
