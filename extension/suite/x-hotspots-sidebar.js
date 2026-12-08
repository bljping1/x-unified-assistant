/* Public ranking only: no account probes, page messages or X write actions. */
(() => {
  'use strict';
  if (!['https://x.com', 'https://twitter.com'].includes(location.origin) || window.top !== window || globalThis.__xSuiteHotspotsSidebar) return;
  if (!globalThis.chrome?.runtime?.id) return;
  const PERIOD = 180000, MIN_WIDTH = 1000;
  const CATEGORIES = { all: '全部', ai_coding: 'AI', finance: '财经', growth: '自媒体' };
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const stamp = value => finite(value) && Number.isFinite(new Date(value).getTime()) ? value : null;
  const number = value => finite(value) == null ? '未知' : value >= 10000 ? `${(value / 10000).toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万` : value.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
  const time = value => value ? new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '未知';
  function postUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && ['x.com', 'twitter.com', 'www.x.com', 'www.twitter.com'].includes(url.hostname) && !url.username && !url.password && /^\/(?:[A-Za-z0-9_]{1,15}|i\/web)\/status\/\d{1,25}\/?$/.test(url.pathname) ? url.href : null;
    } catch { return null; }
  }
  let disposed = false, suspended = false, collapsed = false, active = false, loaded = false, busy = false;
  let board = 'rate', category = 'all', hours = 24, timer = null, scanTimer = null, localAttempt = 0, sidebar = null;
  const emptyData = () => ({ boards: { rate: [], views: [] }, fetchedAt: null, sourceUpdatedAt: null, lastAttemptAt: null, error: null, source: 'xbangdan', local: false });
  let data = emptyData(), viewer = null;
  let deferredList = false;
  const abort = new AbortController(), rows = new Map();
  const host = make('div'); host.id = 'x-suite-x-hotspots-sidebar'; host.dataset.xSuiteHotspots = 'true';
  for (const [property, value] of Object.entries({ all: 'initial', display: 'block', position: 'static', width: '100%', 'max-width': '100%', 'min-width': '0', 'box-sizing': 'border-box', margin: '12px 0', flex: '0 0 auto', 'align-self': 'stretch', font: '13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif' })) host.style.setProperty(property, value, 'important');
  const shadow = host.attachShadow({ mode: 'open' });
  const style = make('style'); style.textContent = `
    :host{--bg:#fff;--ink:#0f1419;--muted:#536471;--line:#eff3f4;--hover:#f7f9f9;--selected:#e8f5fd;--blue:#1d9bf0;color:var(--ink);font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;color-scheme:light}
    :host([data-theme="dark"]){--bg:#000;--ink:#e7e9ea;--muted:#8b9095;--line:#2f3336;--hover:#16181c;--selected:#122d3d;color-scheme:dark}
    :host([data-theme="dim"]){--bg:#15202b;--ink:#f7f9f9;--muted:#9aa7b5;--line:#38444d;--hover:#1e2732;--selected:#173950;color-scheme:dark}
    *{box-sizing:border-box}button,a{font:inherit}button{appearance:none;border:0;cursor:pointer;background:transparent;color:var(--muted);padding:6px 8px;border-radius:999px;line-height:1.35;white-space:nowrap}button:hover,a:hover{background:var(--hover)}button[aria-pressed="true"]{background:var(--selected);color:var(--blue);font-weight:700}button[aria-disabled="true"]{opacity:.6;cursor:wait}button:focus-visible,a:focus-visible,.xhs-list:focus-visible{outline:2px solid var(--blue);outline-offset:2px}a{color:var(--blue);text-decoration:none;border-radius:3px}p,h2{margin:0}[hidden]{display:none!important}
    .xhs-card{border:1px solid var(--line);border-radius:16px;overflow:hidden;background:var(--bg);color:var(--ink);min-width:0}.xhs-header{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 15px 8px}.xhs-header h2{font-size:22px;font-weight:800;letter-spacing:-.5px;line-height:1.3}.xhs-toggle{font-size:12px}.xhs-filters{padding:0 10px 8px;display:flex;flex-wrap:wrap;align-items:center;gap:3px}.xhs-times{padding:0 10px 8px;display:flex;gap:4px}.xhs-times button{font-size:12px;flex:1;padding:5px 3px}.xhs-count{padding:0 15px 7px;font-size:11px;color:var(--muted)}.xhs-list{list-style:none;margin:0;padding:0;overflow-y:auto;overflow-x:hidden;max-height:min(440px,52vh);overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--line) transparent;position:relative;overflow-anchor:none}.xhs-item{display:flex;align-items:flex-start;gap:9px;padding:11px 13px;border-top:1px solid var(--line);min-width:0}.xhs-rank{flex:0 0 20px;color:var(--blue);font-size:18px;line-height:1.4;font-weight:750;font-variant-numeric:tabular-nums;text-align:center}.xhs-post{flex:1;min-width:0;display:block;color:var(--ink);border-radius:3px}.xhs-text{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;line-height:1.5;font-size:14px}.xhs-author{display:block;color:var(--muted);font-size:11px;line-height:1.6;margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.xhs-metric{flex:0 0 65px;max-width:75px;text-align:right;color:var(--blue);font-weight:750;line-height:1.4;padding-top:1px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}.xhs-metric small{display:block;font-size:10px;color:var(--muted);font-weight:400;margin-top:4px}.xhs-empty{padding:22px 15px;color:var(--muted);font-size:12px;text-align:center;line-height:1.7}.xhs-boards{display:flex;border-top:1px solid var(--line);padding:7px 10px;gap:7px}.xhs-boards button{flex:1;border-radius:8px;padding:8px 4px;font-weight:700}.xhs-footer{border-top:1px solid var(--line);padding:10px 14px 12px;color:var(--muted);font-size:10px;line-height:1.7}.xhs-footer-row{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap}.xhs-refresh{padding:3px 6px;color:var(--blue);font-size:11px}.xhs-status{font-size:11px;overflow-wrap:anywhere;margin:3px 0}.xhs-status[data-error="true"]{color:#dc626b}.xhs-foot-links{display:flex;gap:12px;margin-top:5px;font-size:11px}.xhs-note{margin-top:5px;line-height:1.65}.xhs-collapsed-note{padding:0 15px 13px;color:var(--muted);font-size:11px}
    .xhs-footer{font-size:11px}.xhs-refresh{font-size:12px}.xhs-metric small{font-size:11px}.xhs-details{margin-top:5px}.xhs-details summary{font-size:11px;cursor:pointer;width:max-content;max-width:100%;padding:2px 0}.xhs-details summary:focus-visible{outline:2px solid var(--blue);outline-offset:2px}.xhs-details[open] summary{margin-bottom:5px}.xhs-details p{margin-top:4px}
    @media(max-width:999px){:host{display:none!important}}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
  `;
  shadow.append(style);
  const card = make('section', 'xhs-card'); card.setAttribute('aria-label', 'X 中文榜，第三方 X榜单');
  const header = make('header', 'xhs-header'), toggle = make('button', 'xhs-toggle', '收起'); toggle.type = 'button'; toggle.setAttribute('aria-expanded', 'true'); toggle.setAttribute('aria-controls', 'xhs-body');
  header.append(make('h2', '', 'X 中文榜'), toggle);
  const body = make('div'); body.id = 'xhs-body';
  const filters = make('div', 'xhs-filters'); filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', 'X榜单赛道');
  const times = make('div', 'xhs-times'); times.setAttribute('role', 'group'); times.setAttribute('aria-label', '来源快照时龄');
  const count = make('p', 'xhs-count');
  const list = make('ol', 'xhs-list'); list.tabIndex = 0; list.setAttribute('aria-label', 'X 中文榜排名列表');
  const boards = make('div', 'xhs-boards'); boards.setAttribute('role', 'group'); boards.setAttribute('aria-label', 'X榜单类型');
  const footer = make('footer', 'xhs-footer');
  const footerRow = make('div', 'xhs-footer-row'), auto = make('span', 'xhs-auto', '等待侧栏显示'), refreshButton = make('button', 'xhs-refresh', '刷新'); refreshButton.type = 'button'; refreshButton.setAttribute('aria-label', '刷新X中文榜');
  footerRow.append(auto, refreshButton);
  const status = make('p', 'xhs-status'); status.hidden = true; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const sourceTime = make('p', 'xhs-source-time'), checkTime = make('p', 'xhs-check-time'), fetchedTime = make('p', 'xhs-fetched-time');
  const links = make('div', 'xhs-foot-links');
  const external = (text, href) => { const link = make('a', '', text); link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; return link; };
  const searchLink = external('在 X 看中文热门 ↗', 'https://x.com/search?q=lang%3Azh%20min_faves%3A20%20-filter%3Areplies&src=typed_query&f=top');
  searchLink.hidden = true;
  const boardLink = external('完整榜单 ↗', 'https://xbangdan.com/posts/'), topicsLink = external('话题原站 ↗', 'https://xbangdan.com/words/');
  links.append(boardLink, topicsLink);
  const recovery = make('p', 'xhs-note'); recovery.append(searchLink);
  const details = make('details', 'xhs-details');
  const scopeNote = make('p'), ageNote = make('p', 'xhs-note');
  details.append(make('summary', '', '数据说明'), scopeNote, fetchedTime, ageNote);
  footer.append(footerRow, status, sourceTime, checkTime, recovery, links, details);
  body.append(filters, times, count, list, boards, footer);
  const collapsedNote = make('p', 'xhs-collapsed-note', '榜单已收起，自动更新暂停'); collapsedNote.hidden = true;
  card.append(header, collapsedNote, body); shadow.append(card);
  const domestic = globalThis.XSuiteDomesticHotspots?.create({ mount: shadow });
  const hiddenLive = new Map();
  const liveHeading = node => /^(?:Live on X|X 上直播|在 X 上直播|X直播|正在直播)$/i.test(node.textContent.trim());
  function restoreLive(node, previous) {
    if (node.style.getPropertyValue('display') === 'none' && node.style.getPropertyPriority('display') === 'important') {
      if (previous.value) node.style.setProperty('display', previous.value, previous.priority);
      else node.style.removeProperty('display');
    }
  }
  function hideLiveModules(column) {
    const keep = new Set();
    if (column) for (const heading of column.querySelectorAll('h2,h3,[role="heading"]')) {
      if (!liveHeading(heading)) continue;
      let target = null;
      for (let node = heading.parentElement; node && node !== column; node = node.parentElement) {
        if (node.contains(host) || node.querySelector('form[role="search"],[data-testid="SearchBox_Search_Input"]')) break;
        const headings = [...node.querySelectorAll('h2,h3,[role="heading"]')];
        if (headings.some(n => !liveHeading(n))) break;
        const css = getComputedStyle(node);
        if (node.matches('section,aside,[role="region"]') || (parseFloat(css.borderRadius) > 0 && (parseFloat(css.borderTopWidth) > 0 || node.querySelector('a[href*="/i/spaces/"],a[href*="/i/broadcasts/"]')))) { target = node; break; }
      }
      if (!target) continue;
      keep.add(target);
      if (!hiddenLive.has(target)) hiddenLive.set(target, { value: target.style.getPropertyValue('display'), priority: target.style.getPropertyPriority('display') });
      if (target.style.getPropertyValue('display') !== 'none' || target.style.getPropertyPriority('display') !== 'important') target.style.setProperty('display', 'none', 'important');
    }
    for (const [node, previous] of hiddenLive) if (!keep.has(node)) { restoreLive(node, previous); hiddenLive.delete(node); }
  }
  const listen = (node, type, fn) => node.addEventListener(type, fn, { signal: abort.signal });
  const safeClick = fn => event => { if (!event.isTrusted || disposed) return; event.preventDefault(); event.stopPropagation(); fn(event); };
  function option(group, label, value, update) {
    const button = make('button', '', label); button.type = 'button'; button.dataset.value = String(value);
    listen(button, 'click', safeClick(() => { update(value); render(false); })); group.append(button);
  }
  for (const [value, label] of Object.entries(CATEGORIES)) option(filters, label, value, value => { category = value; });
  for (const value of [3, 6, 12, 24]) option(times, `${value}小时`, value, value => { hours = value; });
  for (const [value, label] of [['rate', '增速榜'], ['views', '热帖榜']]) option(boards, label, value, value => { board = value; });
  function setStatus(text, error = false) { if (!disposed) { if (status.textContent !== text) status.textContent = text; status.hidden = !text; status.dataset.error = String(error); } }
  function showStatus(skipped = '') {
    if (data.local) return setStatus('第三方 X 榜单暂不可用，正在显示本机已看到的帖子。');
    if (!data.error) return setStatus(skipped);
    const hasCache = data.boards.rate.length || data.boards.views.length;
    setStatus(`获取失败${hasCache ? '，保留旧榜单' : ''}：${data.error}`, true);
  }
  function currentViewer() {
    if (location.origin !== 'https://x.com') return null;
    const links = document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"]');
    if (links.length !== 1) return null;
    try {
      const url = new URL(links[0].getAttribute('href') || '', location.origin);
      return url.origin === location.origin ? url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/)?.[1]?.toLowerCase() ?? null : null;
    } catch { return null; }
  }
  function syncViewer() {
    const next = currentViewer();
    if (next === viewer) return;
    viewer = next;
    loaded = false;
    if (data.local) { data = emptyData(); showStatus(); render(false); }
  }
  function age(item) {
    if (finite(item.ageHours) == null) return null;
    if (data.error && !data.local) return item.ageHours;
    const at = data.source === 'lanbuzhu' ? data.fetchedAt : data.sourceUpdatedAt;
    return at ? item.ageHours + Math.max(0, Date.now() - at) / 3600000 : null;
  }
  function selectedItems() {
    return data.boards[board].filter(item => {
      if (!data.local && category !== 'all' && item.category !== category) return false;
      const elapsed = age(item);
      return elapsed == null ? hours === 24 && (item.ageHours == null || item.ageHours <= 24) : elapsed <= hours;
    });
  }
  function newRow(item) {
    const li = make('li', 'xhs-item'); li.dataset.id = item.id;
    const rank = make('span', 'xhs-rank'), link = make('a', 'xhs-post'), text = make('span', 'xhs-text'), author = make('span', 'xhs-author'), metric = make('div', 'xhs-metric'), value = make('span'), label = make('small');
    link.append(text, author); metric.append(value, label); li.append(rank, link, metric);
    return { li, rank, link, text, author, value, label };
  }
  function render(preserve = true) {
    if (disposed) return;
    for (const [group, value] of [[filters, category], [times, hours], [boards, board]]) for (const button of group.children) button.setAttribute('aria-pressed', String(button.dataset.value === String(value)));
    const backup = data.source === 'lanbuzhu';
    const sourceName = data.local ? '本机观察' : backup ? '蓝不住' : 'X榜单';
    card.setAttribute('aria-label', `X 中文榜，${sourceName}`);
    boards.querySelector('[data-value="rate"]').textContent = backup ? '热度榜' : '增速榜';
    boardLink.href = backup ? 'https://lanbuzhu.org/data/posts' : 'https://xbangdan.com/posts/';
    links.hidden = data.local;
    topicsLink.hidden = backup;
    filters.hidden = data.local;
    searchLink.hidden = !data.error;
    sourceTime.textContent = data.local ? `来源：本机观察 · 最近看到 ${time(data.sourceUpdatedAt)}` : backup ? `来源：蓝不住（备用） · 取得 ${time(data.fetchedAt)}` : `来源：X榜单 · 更新 ${time(data.sourceUpdatedAt)}`;
    checkTime.textContent = `最近检查：${time(data.lastAttemptAt)}`;
    fetchedTime.hidden = data.local;
    fetchedTime.textContent = `助手取得：${time(data.fetchedAt)}`;
    scopeNote.textContent = data.local ? '样本来自当前账号近期在 X 上看到的帖子。' : backup ? '蓝不住收录账号的近 24 小时热帖，每榜最多 30 条，分别按来源热度和总曝光排序。' : '第三方中文榜单，非 X 官方、非全站。';
    ageNote.textContent = data.local ? '每小时平均曝光按最后一次观察到的曝光量和当时时龄估算（最短按半小时计）。' :
      '按来源快照时龄加已过时间筛选，并非精确发帖时间；时龄未知仅在 24 小时保留。Web3 关键词排除可能遗漏，源排名可不连续。';
    const items = selectedItems(), focused = shadow.activeElement?.closest('.xhs-item');
    if (preserve && focused) {
      deferredList = true; setStatus('正在阅读条目，列表将在焦点移开后更新。'); return false;
    }
    deferredList = false;
    const scroll = list.scrollTop, top = list.getBoundingClientRect().top;
    const anchor = preserve ? [...list.querySelectorAll('.xhs-item')].find(row => row.getBoundingClientRect().bottom > top + 1) : null;
    const anchorOffset = anchor ? anchor.getBoundingClientRect().top - top : 0;
    const keep = new Set(); let cursor = list.firstElementChild;
    for (const item of items) {
      const row = rows.get(item.id) || newRow(item); rows.set(item.id, row); keep.add(row.li);
      if (row.li !== cursor) list.insertBefore(row.li, cursor);
      cursor = row.li.nextElementSibling;
      row.rank.textContent = String(item.rank); row.li.value = item.rank;
      row.link.href = item.url; row.link.target = '_blank'; row.link.rel = 'noopener noreferrer';
      row.text.textContent = Array.from(item.text).slice(0, 200).join('');
      row.author.textContent = `${item.name || '@' + item.handle} · 赞 ${number(item.likes)}`;
      row.link.setAttribute('aria-label', `${data.local ? '本机样本排名' : '源排名'} ${item.rank}，${item.name || item.handle}：${item.text.slice(0, 200)}`);
      row.link.title = `@${item.handle} · 来源快照时龄 ${item.ageHours == null ? '未知' : number(item.ageHours) + ' 小时'}`;
      row.value.textContent = number(board === 'rate' ? item.viewsPerHour : item.views);
      row.label.textContent = board === 'rate' ? (data.local ? '平均曝光/小时' : '曝光/小时') : '总曝光';
    }
    for (const child of [...list.children]) if (!keep.has(child)) child.remove();
    for (const [id, row] of rows) if (!keep.has(row.li)) rows.delete(id);
    if (!items.length) {
      let text = '正在读取榜单快照…';
      if (data.local) text = '这个时段的本机样本不足，可切换到更长的时间窗口。';
      else if (data.error) text = '第三方榜单暂不可用，当前时段暂无可显示的帖子。';
      else if (loaded) text = '此赛道或时龄范围暂无可显示条目。';
      list.append(make('li', 'xhs-empty', text));
    }
    const unknown = items.filter(item => age(item) == null).length;
    const boardLabel = board === 'views' ? '总曝光榜' : data.local ? '平均曝光速度榜' : backup ? '热度榜' : '曝光增速榜';
    count.textContent = `${boardLabel} · ${items.length} 条 · ${data.error && !data.local && data.fetchedAt ? '旧快照的' : ''}${hours}小时窗口${unknown ? ` · 含${unknown}条时龄未知` : ''}`;
    if (!preserve) list.scrollTop = 0;
    else if (anchor?.isConnected) list.scrollTop += anchor.getBoundingClientRect().top - top - anchorOffset;
    else list.scrollTop = scroll;
    return true;
  }
  function accept(response, manual = false) {
    const incoming = response?.data;
    if (response?.ok !== true || !Array.isArray(incoming?.boards?.rate) || !Array.isArray(incoming?.boards?.views)) throw new Error(typeof response?.error === 'string' ? response.error : '榜单返回格式异常');
    const nextBoards = {};
    for (const key of ['rate', 'views']) {
      const seen = new Set();
      nextBoards[key] = incoming.boards[key].slice(0, 200).filter(item => item && typeof item.id === 'string' && typeof item.text === 'string' && Number.isInteger(item.rank) && item.rank > 0 && postUrl(item.url) && !seen.has(item.id) && seen.add(item.id)).map(item => ({ ...item, url: postUrl(item.url), name: typeof item.name === 'string' ? item.name : '', handle: typeof item.handle === 'string' ? item.handle : '', ageHours: finite(item.ageHours) }));
    }
    const error = typeof incoming.error === 'string' ? incoming.error : null;
    const local = incoming.local === true;
    const incomingSource = local ? 'local' : incoming.source === 'lanbuzhu' ? 'lanbuzhu' : 'xbangdan';
    const preserveOld = !data.local && error && !nextBoards.rate.length && !nextBoards.views.length && (data.boards.rate.length || data.boards.views.length);
    const source = preserveOld ? data.source : incomingSource;
    const sourceChanged = data.source !== source;
    data = { source, boards: preserveOld ? data.boards : nextBoards, fetchedAt: preserveOld ? data.fetchedAt : stamp(incoming.fetchedAt), sourceUpdatedAt: preserveOld ? data.sourceUpdatedAt : stamp(incoming.sourceUpdatedAt), lastAttemptAt: stamp(incoming.lastAttemptAt), error, local };
    loaded = true; const rendered = render(!sourceChanged);
    if (rendered || error) showStatus(manual && typeof incoming.skippedReason === 'string' ? incoming.skippedReason : '');
  }
  async function send(message) {
    try {
      if (!chrome.runtime?.id) throw new Error('Extension context invalidated');
      return await chrome.runtime.sendMessage(message);
    } catch (error) {
      if (!chrome.runtime?.id || /Extension context invalidated/i.test(error?.message || '')) dispose();
      throw error;
    }
  }
  async function refresh(manual = false) {
    if (disposed || busy || !actuallyVisible() || collapsed) return;
    syncViewer();
    const requestedViewer = viewer;
    busy = true; localAttempt = Date.now(); refreshButton.setAttribute('aria-disabled', 'true'); refreshButton.textContent = '刷新中';
    if (timer) { clearInterval(timer); timer = setInterval(check, PERIOD); }
    try {
      const response = await send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', force: true, ...(requestedViewer && { viewer: requestedViewer }) });
      if (!disposed && requestedViewer === currentViewer()) accept(response, manual);
    }
    catch (error) { setStatus(`获取失败，旧榜单保持不变：${error?.message || '后台暂不可用'}`, true); }
    finally {
      if (!disposed) {
        busy = false; refreshButton.setAttribute('aria-disabled', 'false'); refreshButton.textContent = '刷新';
        if (requestedViewer !== currentViewer() || !loaded) check();
      }
    }
  }
  async function load() {
    if (disposed || loaded || busy) return;
    const requestedViewer = viewer;
    busy = true;
    try {
      const response = await send({ type: 'X_SUITE_X_HOTSPOTS_GET', ...(requestedViewer && { viewer: requestedViewer }) });
      if (!disposed && requestedViewer === currentViewer()) accept(response);
    }
    catch (error) {
      if (requestedViewer === currentViewer()) {
        loaded = true; setStatus(`缓存暂不可用：${error?.message || '后台暂不可用'}`, true);
      }
    }
    finally { if (!disposed) { busy = false; check(); } }
  }
  function check() {
    syncViewer();
    if (!active || !actuallyVisible() || collapsed || busy || disposed) return;
    if (!chrome.runtime?.id) { dispose(); return; }
    if (!loaded) { void load(); return; }
    render();
    const now = Date.now();
    const attempts = [localAttempt, data.lastAttemptAt, data.fetchedAt].filter(value => value > 0 && value <= now);
    if (now - Math.max(0, ...attempts) >= PERIOD) void refresh();
  }
  function actuallyVisible() {
    if (suspended || document.visibilityState !== 'visible' || innerWidth < MIN_WIDTH || !host.isConnected || !host.getClientRects().length) return false;
    const rect = card.getBoundingClientRect(), style = getComputedStyle(host);
    return style.visibility !== 'hidden' && style.display !== 'none' && rect.width >= 220 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
  }
  function syncAuto() {
    if (disposed) return;
    active = !collapsed && actuallyVisible();
    auto.textContent = collapsed ? '已收起 · 自动暂停' : active ? '自动检查 · 每 3 分钟' : '自动暂停 · 等待可见';
    if (!active) { if (timer) clearInterval(timer); timer = null; return; }
    const starting = !timer;
    if (starting) timer = setInterval(check, PERIOD);
    if (starting || !loaded) check();
  }
  function theme() {
    let color = null;
    for (let node = sidebar; node; node = node.parentElement) {
      const value = getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.map(Number);
      if (value?.length >= 3 && (value.length < 4 || value[3] > .8)) { color = value; break; }
    }
    const dark = color ? (.2126 * color[0] + .7152 * color[1] + .0722 * color[2]) < 110 : matchMedia('(prefers-color-scheme: dark)').matches;
    const value = dark ? color && color[2] > color[0] + 8 ? 'dim' : 'dark' : 'light';
    if (host.dataset.theme !== value) host.dataset.theme = value;
  }
  const searchOnly = (node, search) => [...node.children].every(child => child === host || child === search || child.contains(search) || !child.getClientRects().length);
  function columnFlow(node) {
    const css = getComputedStyle(node);
    return ((css.display === 'flex' || css.display === 'inline-flex') && css.flexDirection === 'column') || ['block', 'flow-root'].includes(css.display);
  }
  function legacyPlacement(column, search, form) {
    const native = search.closest('[data-plasmo-shadow-container-usesiblings="true"]');
    if (!native || !column.contains(native)) return null;
    let fixed = null;
    for (let node = form; node && node !== native; node = node.parentElement) {
      if (node !== form && !searchOnly(node, search)) break;
      if (getComputedStyle(node).position === 'fixed') fixed = node;
    }
    if (!fixed) return null;
    const parent = native.parentElement;
    if (!parent || !column.contains(parent) || !columnFlow(parent)) return null;
    const legacy = [...parent.children].find(node => node.matches('[data-refreshing-xbd-root="true"]') && node.getClientRects().length && (node.compareDocumentPosition(native) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (!legacy) return null;
    const fixedRect = fixed.getBoundingClientRect(), fixedCss = getComputedStyle(fixed);
    if (fixedRect.width < 220 || fixedRect.height <= 0 || fixedCss.visibility === 'hidden') return null;
    // This known coexistence layout moves the native branch below other cards,
    // while its search stays fixed at the top. Move only our card before them.
    // Use fixed CSS coordinates (not scroll-dependent parent/host rectangles),
    // and always assign the gap from scratch so repeated reconciles cannot grow it.
    const top = Number.parseFloat(fixedCss.top), offset = Number.parseFloat(getComputedStyle(legacy).getPropertyValue('--xbd-top-offset'));
    const topGap = Math.ceil(Math.max(12, (Number.isFinite(top) ? Math.max(0, top) : 0) + fixedRect.height + 12, Number.isFinite(offset) && offset >= 0 && offset < innerHeight ? offset : 0));
    return { column, parent, before: legacy, topGap };
  }
  function placement() {
    if (innerWidth < MIN_WIDTH) return null;
    for (const column of document.querySelectorAll('[data-testid="sidebarColumn"]')) {
      const rect = column.getBoundingClientRect(); if (rect.width < 240 || rect.height < 40 || !column.getClientRects().length || getComputedStyle(column).visibility === 'hidden') continue;
      const search = column.querySelector('[data-testid="SearchBox_Search_Input"],form[role="search"] input,[role="search"] input'); if (!search) continue;
      let anchor = search.closest('form,[role="search"]'); if (!anchor || !column.contains(anchor)) continue;
      const legacy = legacyPlacement(column, search, anchor); if (legacy) return legacy;
      // Fixed search takes no space in normal flow. Reserve its height even
      // when other sidebar cards are absent.
      let topGap = 12;
      if (getComputedStyle(anchor).position === 'fixed') {
        const rect = anchor.getBoundingClientRect(), top = Number.parseFloat(getComputedStyle(anchor).top);
        if (rect.width >= 220 && rect.height > 0) topGap = Math.max(topGap, Math.ceil((Number.isFinite(top) ? Math.max(0, top) : 0) + rect.height + 12));
      }
      // Keep the card outside a sticky search-only wrapper, so it remains in flow.
      for (let node = anchor.parentElement; node && node !== column; node = node.parentElement) {
        if (!searchOnly(node, search)) break;
        const css = getComputedStyle(node);
        if (['sticky', 'fixed'].includes(css.position)) anchor = node;
        if (css.position === 'fixed') {
          const rect = node.getBoundingClientRect(), top = Number.parseFloat(css.top);
          if (rect.width >= 220 && rect.height > 0) topGap = Math.max(topGap, Math.ceil((Number.isFinite(top) ? Math.max(0, top) : 0) + rect.height + 12));
        }
      }
      for (let parent = anchor.parentElement; parent && (parent === column || column.contains(parent)); parent = anchor.parentElement) {
        if (columnFlow(parent) && !parent.closest('form,[role="search"]')) return { column, parent, anchor, topGap };
        if (parent === column || !searchOnly(parent, search)) break;
        anchor = parent;
      }
    }
    return null;
  }
  let mountedAnchor = null;
  function reconcile() {
    scanTimer = null;
    if (disposed || suspended) return;
    if (!chrome.runtime?.id) { dispose(); return; }
    syncViewer();
    const point = placement();
    if (point) {
      sidebar = point.column;
      const margin = `${point.topGap ?? 12}px`;
      if (host.style.marginTop !== margin) host.style.setProperty('margin-top', margin, 'important');
      const anchor = point.before ?? point.anchor;
      // Another sidebar may keep its card next to this same anchor. Only mount
      // when X replaces the anchor or parent, or our card was detached.
      if (host.parentElement !== point.parent || anchor !== mountedAnchor) {
        if (point.before) point.parent.insertBefore(host, anchor);
        else anchor.after(host);
        mountedAnchor = anchor;
      }
      theme();
    } else { host.remove(); mountedAnchor = null; sidebar = null; }
    hideLiveModules(sidebar);
    domestic?.reconcile();
    syncAuto();
  }
  function schedule() { if (!disposed && !suspended && !scanTimer) scanTimer = setTimeout(reconcile, 160); }
  const observer = new MutationObserver(records => {
    if (records.some(record => record.target !== host && !host.contains(record.target) &&
        (record.attributeName !== 'href' || record.target.matches('a[data-testid="AppTabBar_Profile_Link"]')))) schedule();
  });
  const observe = () => observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'data-theme', 'href'] });
  const intersection = new IntersectionObserver(() => syncAuto(), { threshold: 0 }); intersection.observe(host); intersection.observe(card);
  listen(toggle, 'click', safeClick(() => { collapsed = !collapsed; body.hidden = collapsed; collapsedNote.hidden = !collapsed; toggle.textContent = collapsed ? '展开' : '收起'; toggle.setAttribute('aria-expanded', String(!collapsed)); syncAuto(); }));
  listen(refreshButton, 'click', safeClick(() => { void refresh(true); }));
  listen(list, 'focusout', () => { if (deferredList) queueMicrotask(() => { if (!shadow.activeElement?.closest('.xhs-item') && render()) showStatus(); }); });
  listen(document, 'visibilitychange', () => { if (document.visibilityState !== 'visible') syncAuto(); else reconcile(); });
  listen(window, 'resize', schedule);
  listen(window, 'popstate', schedule);
  listen(window, 'pagehide', event => {
    if (!event.persisted) { dispose(); return; }
    suspended = true; domestic?.suspend(); observer.disconnect(); intersection.disconnect(); clearInterval(timer); clearTimeout(scanTimer); timer = scanTimer = null;
  });
  listen(window, 'pageshow', event => { if (event.persisted && !disposed) { suspended = false; observe(); intersection.observe(host); intersection.observe(card); reconcile(); } });
  function dispose() {
    if (disposed) return;
    disposed = true; clearInterval(timer); clearTimeout(scanTimer); observer.disconnect(); intersection.disconnect(); abort.abort(); domestic?.dispose(); host.remove();
    for (const [node, previous] of hiddenLive) restoreLive(node, previous); hiddenLive.clear();
    if (globalThis.__xSuiteHotspotsSidebar === instance) delete globalThis.__xSuiteHotspotsSidebar;
  }
  const instance = { dispose }; globalThis.__xSuiteHotspotsSidebar = instance;
  render(); observe(); reconcile();
})();
