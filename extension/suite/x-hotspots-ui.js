export const X_CHINESE_SEARCH_URL = 'https://x.com/search?q=lang%3Azh%20min_faves%3A20%20-filter%3Areplies&src=typed_query&f=top';

const BOARDS = Object.freeze({ rate: '曝光增速榜', views: '总曝光榜' });
const CATEGORIES = Object.freeze({ ai_coding: 'AI', finance: '财经', growth: '自媒体', none: '未分类' });
const finiteMetric = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const timestamp = value => typeof value === 'number' && value > 0 && Number.isFinite(new Date(value).getTime()) ? value : null;
const timeText = value => timestamp(value) ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '未知';
const metricText = value => finiteMetric(value) == null ? '未知' : value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

function postLink(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'].includes(url.hostname) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function normalizeItem(item) {
  if (!item || typeof item.text !== 'string') return null;
  return {
    id: typeof item.id === 'string' ? item.id : '',
    handle: typeof item.handle === 'string' ? item.handle : '',
    name: typeof item.name === 'string' ? item.name : '',
    text: item.text, url: postLink(item.url),
    rank: Number.isInteger(item.rank) && item.rank > 0 ? item.rank : null,
    views: finiteMetric(item.views), viewsPerHour: finiteMetric(item.viewsPerHour),
    likes: finiteMetric(item.likes), ageHours: finiteMetric(item.ageHours),
    category: Object.hasOwn(CATEGORIES, item.category) ? item.category : 'none'
  };
}

export function mountXHotspots(root, { api = globalThis.chrome, timers = globalThis } = {}) {
  const doc = root.ownerDocument || globalThis.document;
  const make = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  if (!doc.querySelector('[data-x-hotspots-css]')) {
    const css = make('link'); css.rel = 'stylesheet';
    css.href = new URL('./x-hotspots.css', import.meta.url).href;
    css.dataset.xHotspotsCss = 'true'; doc.head.append(css);
  }
  let disposed = false, busy = false, refreshTimer;
  let data = { boards: { rate: [], views: [] }, fetchedAt: null, sourceUpdatedAt: null, lastAttemptAt: null, error: null, skippedReason: null, excluded: { rate: null, views: null } };
  const listeners = [];
  const listen = (node, type, callback) => {
    node.addEventListener(type, callback);
    listeners.push(() => node.removeEventListener(type, callback));
  };
  const shell = make('section', 'x-hotspots-view');
  const header = make('header', 'x-hotspots-heading');
  const sourceLabel = make('p', 'eyebrow');
  header.append(sourceLabel, make('h2', '', 'X 中文榜'),
    make('p', 'x-hotspots-intro', '榜单展示第三方收录的 X 中文帖子，可点开查看原帖。'));
  const sourceLink = make('a', 'x-hotspots-source-link', '查看来源 X榜单');
  sourceLink.href = 'https://xbangdan.com/posts/'; sourceLink.target = '_blank'; sourceLink.rel = 'noopener noreferrer';
  const searchLink = make('a', 'x-hotspots-source-link', '在 X 看中文热门');
  searchLink.href = X_CHINESE_SEARCH_URL; searchLink.target = '_blank'; searchLink.rel = 'noopener noreferrer';
  header.append(sourceLink, make('span', 'x-hotspots-source-link', ' · '), searchLink);
  const controls = make('div', 'x-hotspots-controls');
  const select = (label, aria, options) => {
    const field = make('label', '', label), input = make('select'); input.setAttribute('aria-label', aria);
    for (const [value, text] of Object.entries(options)) {
      const option = make('option', '', text); option.value = value; input.append(option);
    }
    input.value = Object.keys(options)[0]; field.append(input); controls.append(field);
    return input;
  };
  const board = select('榜单类型', 'X榜单类型', BOARDS);
  const category = select('赛道', 'X榜单赛道', { all: '全部赛道', ...CATEGORIES });
  const keywordLabel = make('label', 'x-hotspots-keyword-label', '关键词');
  const keyword = make('input'); keyword.type = 'search'; keyword.placeholder = '筛选正文、作者或用户名';
  keyword.setAttribute('aria-label', '筛选X热点关键词'); keywordLabel.append(keyword); controls.append(keywordLabel);
  const refreshButton = make('button', 'x-hotspots-refresh', '刷新X榜单'); refreshButton.type = 'button'; controls.append(refreshButton);
  const note = make('p', 'x-hotspots-note', '按来源说明展示 24 小时榜单，这是第三方统计口径，不据此推算准确发布时间。本页可见时每 3 分钟自动检查，切到后台暂停；与 X 右侧榜单共享缓存及请求间隔。来源更新后下次检查同步，不保证秒级实时。Web3 相关内容已按关键词排除，可能仍有遗漏，源排名可能不连续。');
  const status = make('p', 'x-hotspots-status');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  const metadata = make('div', 'x-hotspots-metadata');
  const summary = make('p', 'x-hotspots-summary'); summary.setAttribute('aria-live', 'polite');
  const results = make('div', 'x-hotspots-results');
  shell.append(header, controls, note, status, metadata, summary, results); root.replaceChildren(shell);

  function setStatus(text, error = false) {
    if (disposed) return;
    status.textContent = text; status.classList.toggle('is-error', error);
  }
  function setBusy(value) {
    if (disposed) return;
    busy = value; refreshButton.disabled = value;
    refreshButton.textContent = value ? '正在检查X榜单…' : '刷新X榜单';
    results.setAttribute('aria-busy', String(value));
  }
  function render() {
    if (disposed) return;
    const selected = Object.hasOwn(BOARDS, board.value) ? board.value : 'rate';
    const backup = data.source === 'lanbuzhu', name = backup ? '蓝不住' : 'X榜单';
    sourceLabel.textContent = backup ? '备用来源 · 蓝不住' : '第三方来源 · X榜单';
    sourceLink.href = backup ? 'https://lanbuzhu.org/data/posts' : 'https://xbangdan.com/posts/';
    sourceLink.textContent = `查看来源 ${name}`;
    board.children[0].textContent = backup ? '热度榜' : BOARDS.rate;
    const items = data.boards[selected];
    const term = keyword.value.trim().toLocaleLowerCase();
    const filtered = items.filter(item => (category.value === 'all' || item.category === category.value) &&
      (!term || `${item.text}\n${item.name}\n${item.handle}`.toLocaleLowerCase().includes(term)));
    const meta = [make('p', '', `助手取得：${timeText(data.fetchedAt)}`), make('p', '', backup ? '蓝不住收录账号的近 24 小时热帖，每榜最多 30 条。' : `来源报告更新：${timeText(data.sourceUpdatedAt)}`)];
    if (data.lastAttemptAt) meta.push(make('p', '', `上次尝试获取：${timeText(data.lastAttemptAt)}`));
    meta.push(make('p', 'x-hotspots-cache', data.fetchedAt ? '当前展示助手保存的榜单快照，取得时间不是帖子发布时间。' : '暂无已保存快照，等待取得榜单。'));
    if (data.skippedReason) meta.push(make('p', 'x-hotspots-refresh-note', `刷新提示：${data.skippedReason}`));
    if (data.error) meta.push(make('p', 'x-hotspots-error', `${data.boards.rate.length || data.boards.views.length ? '获取失败，保留旧榜单' : '获取失败，暂无可用榜单'}：${data.error}`));
    metadata.replaceChildren(...meta);
    const excluded = finiteMetric(data.excluded[selected]);
    summary.textContent = `${backup && selected === 'rate' ? '热度榜' : BOARDS[selected]}：显示 ${filtered.length} / ${items.length} 条。${excluded == null ? '' : `本榜按 Web3 关键词排除 ${metricText(excluded)} 条。`}保留来源顺序与源排名。`;
    if (!filtered.length) {
      results.replaceChildren(make('p', 'x-hotspots-empty', items.length ? '没有符合当前赛道或关键词的帖子。' :
        data.error ? '暂时无法取得此榜单，可以稍后刷新重试。' : data.fetchedAt ? '当前榜单暂无可显示的帖子。' : '正在等待榜单快照。'));
      return;
    }
    const list = make('ol', 'x-hotspots-list');
    for (const item of filtered) {
      const row = make('li', 'x-hotspot-item');
      if (item.rank != null) row.value = item.rank;
      const heading = make('div', 'x-hotspot-heading');
      const rank = make('span', 'x-hotspot-rank', item.rank == null ? '—' : String(item.rank));
      rank.setAttribute('aria-label', item.rank == null ? '源排名未知' : `源排名第 ${item.rank} 名`);
      const author = make('div', 'x-hotspot-author');
      author.append(make('strong', 'x-hotspot-name', item.name || item.handle || '未知作者'));
      if (item.handle) author.append(make('span', 'x-hotspot-handle', `@${item.handle.replace(/^@/, '')}`));
      heading.append(rank, author, make('span', 'x-hotspot-category', CATEGORIES[item.category]));
      const characters = Array.from(item.text);
      const text = make('p', 'x-hotspot-text', characters.slice(0, 200).join('') + (characters.length > 200 ? '…' : ''));
      const metrics = make('dl', 'x-hotspot-metrics');
      for (const [label, value] of [['总曝光', item.views], ['曝光/小时（来源）', item.viewsPerHour], ['点赞', item.likes]]) {
        const group = make('div'); group.append(make('dt', '', label), make('dd', '', metricText(value))); metrics.append(group);
      }
      const age = make('p', 'x-hotspot-age', item.ageHours == null ? '来源报告发出时间：未知（快照）' : `来源报告发出约 ${metricText(item.ageHours)} 小时（快照）`);
      const footer = make('div', 'x-hotspot-footer'); footer.append(age);
      if (item.url) {
        const link = make('a', 'x-hotspot-link', '查看原帖'); link.href = item.url;
        link.target = '_blank'; link.rel = 'noopener noreferrer';
        link.setAttribute('aria-label', `查看 ${item.name || item.handle || '该作者'} 的原帖（新标签页）`); footer.append(link);
      } else footer.append(make('span', 'x-hotspot-link-unavailable', '原帖链接不可用'));
      row.append(heading, text, metrics, footer); list.append(row);
    }
    results.replaceChildren(list);
  }

  function accept(response) {
    const incoming = response?.data;
    if (response?.ok !== true || !incoming || !Array.isArray(incoming.boards?.rate) || !Array.isArray(incoming.boards?.views)) {
      throw new Error(typeof response?.error === 'string' ? response.error : 'X 榜单后台未返回有效数据');
    }
    const boards = { rate: incoming.boards.rate.map(normalizeItem).filter(Boolean), views: incoming.boards.views.map(normalizeItem).filter(Boolean) };
    const error = typeof incoming.error === 'string' && incoming.error ? incoming.error : null;
    const keepOld = error && !boards.rate.length && !boards.views.length && (data.boards.rate.length || data.boards.views.length);
    data = {
      source: keepOld ? data.source : incoming.source === 'lanbuzhu' ? 'lanbuzhu' : 'xbangdan',
      boards: keepOld ? data.boards : boards,
      fetchedAt: keepOld ? data.fetchedAt : timestamp(incoming.fetchedAt),
      sourceUpdatedAt: keepOld ? data.sourceUpdatedAt : timestamp(incoming.sourceUpdatedAt),
      lastAttemptAt: timestamp(incoming.lastAttemptAt), error,
      skippedReason: typeof incoming.skippedReason === 'string' ? incoming.skippedReason : null,
      excluded: keepOld ? data.excluded : { rate: finiteMetric(incoming.excluded?.rate), views: finiteMetric(incoming.excluded?.views) }
    };
    render();
  }
  async function send(message) {
    if (!api?.runtime?.sendMessage) throw new Error('扩展后台不可用，请从 X 统一助手打开此页');
    return await api.runtime.sendMessage(message);
  }
  function cancelRefresh() {
    if (refreshTimer != null) timers.clearTimeout(refreshTimer);
    refreshTimer = undefined;
  }
  function scheduleRefresh() {
    cancelRefresh();
    if (disposed || doc.hidden === true) return;
    refreshTimer = timers.setTimeout(() => {
      refreshTimer = undefined;
      if (!disposed && doc.hidden !== true) void refresh(false);
    }, 3 * 60 * 1000);
    refreshTimer?.unref?.();
  }
  async function refresh(force, initial = false) {
    if (disposed || (busy && !initial)) return;
    if (!force && doc.hidden === true) { setBusy(false); return; }
    cancelRefresh();
    setBusy(true); setStatus(force ? '正在刷新 X 榜单，已有快照保持显示…' : '正在检查本机缓存，按需获取 X 榜单…');
    try {
      const response = await send({ type: 'X_SUITE_X_HOTSPOTS_REFRESH', force });
      if (disposed) return;
      accept(response);
      setStatus(data.error ? '榜单获取失败，已有快照继续保留；详细原因见下方。' :
        '榜单已检查，显示本次取得或复用的快照；来源更新与刷新提示见下方。', !!data.error);
    } catch (error) {
      setStatus(`获取失败，已显示的榜单保持不变：${error?.message || String(error)}`, true);
    } finally { setBusy(false); scheduleRefresh(); }
  }
  listen(board, 'change', render); listen(category, 'change', render); listen(keyword, 'input', render);
  listen(refreshButton, 'click', () => { void refresh(true); });
  if (doc.addEventListener) listen(doc, 'visibilitychange', () => {
    cancelRefresh();
    if (doc.hidden !== true && !busy) void refresh(false);
  });
  render(); setBusy(true); setStatus('正在读取本机保存的 X 榜单…');
  void (async () => {
    try {
      const response = await send({ type: 'X_SUITE_X_HOTSPOTS_GET' });
      if (disposed) return;
      accept(response);
    } catch (error) { setStatus(`读取缓存失败，将尝试取得榜单：${error?.message || String(error)}`, true); }
    if (!disposed) await refresh(false, true);
  })();
  return { dispose() { disposed = true; cancelRefresh(); for (const remove of listeners) remove(); listeners.length = 0; } };
}
