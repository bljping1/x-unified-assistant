const SOURCES = Object.freeze([
  { id: 'weibo', label: '微博' },
  { id: 'zhihu', label: '知乎' },
  { id: 'baidu', label: '百度' },
  { id: 'douyin', label: '抖音' }
]);

function timestamp(value) {
  return typeof value === 'number' && value > 0 && Number.isFinite(new Date(value).getTime()) ? value : null;
}

function timeText(value) {
  return timestamp(value) ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '未提供';
}

function safeLink(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function mountHotspots(root, { api = globalThis.chrome } = {}) {
  const doc = root.ownerDocument || globalThis.document;
  const make = (tag, className, text) => {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  };
  if (!doc.querySelector('[data-hotspots-css]')) {
    const css = make('link');
    css.rel = 'stylesheet'; css.href = new URL('./hotspots.css', import.meta.url).href;
    css.dataset.hotspotsCss = 'true'; doc.head.append(css);
  }

  let disposed = false;
  let busy = false;
  const listeners = [];
  const sources = new Map(SOURCES.map(source => [source.id, {
    ...source, items: [], fetchedAt: null, providerReportedUpdatedAt: null,
    providerStatus: null, lastAttemptAt: null, error: null, skippedReason: null
  }]));
  const listen = (element, type, callback) => {
    element.addEventListener(type, callback);
    listeners.push(() => element.removeEventListener(type, callback));
  };

  const shell = make('section', 'hotspots-view');
  const heading = make('header', 'hotspots-heading');
  heading.append(make('p', 'eyebrow', 'NEWSNOW · 国内热点'), make('h2', '', '国内热点榜单'),
    make('p', 'hotspots-intro', '查看微博、知乎、百度和抖音榜单，点击标题前往原链接。无需 X 账号。'));
  const controls = make('div', 'hotspots-controls');
  const platformLabel = make('label', 'hotspots-platform-label', '平台');
  const platform = make('select'); platform.setAttribute('aria-label', '热点平台');
  for (const source of [{ id: 'all', label: '全部平台' }, ...SOURCES]) {
    const option = make('option', '', source.label); option.value = source.id; platform.append(option);
  }
  platform.value = 'all'; platformLabel.append(platform);
  const keywordLabel = make('label', 'hotspots-keyword-label', '关键词');
  const keyword = make('input'); keyword.type = 'search'; keyword.placeholder = '筛选榜单中的标题';
  keyword.setAttribute('aria-label', '筛选热点关键词'); keywordLabel.append(keyword);
  const refreshButton = make('button', 'hotspots-refresh', '刷新榜单'); refreshButton.type = 'button';
  controls.append(platformLabel, keywordLabel, refreshButton);
  const note = make('p', 'hotspots-note', '榜单由 NewsNow 提供。自动复用 15 分钟缓存，手动刷新每个来源至少间隔 60 秒。助手取得时间不是热点发布或上榜时间；NewsNow 返回成功也不代表实时。');
  const unavailable = make('p', 'hotspots-unavailable', '小红书榜单暂未接入。 ');
  const rednote = make('a', 'hotspots-external', '打开小红书');
  rednote.href = 'https://www.xiaohongshu.com/explore'; rednote.target = '_blank'; rednote.rel = 'noopener noreferrer';
  unavailable.append(rednote);
  const status = make('p', 'hotspots-status');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  const summary = make('p', 'hotspots-summary'); summary.setAttribute('aria-live', 'polite');
  const results = make('div', 'hotspots-sources');
  shell.append(heading, controls, note, unavailable, status, summary, results);
  root.replaceChildren(shell);

  function setStatus(text, error = false) {
    if (disposed) return;
    status.textContent = text;
    status.classList.toggle('is-error', error);
  }

  function setBusy(value) {
    if (disposed) return;
    busy = value; refreshButton.disabled = value;
    refreshButton.textContent = value ? '正在检查榜单…' : '刷新榜单';
    results.setAttribute('aria-busy', String(value));
  }

  function render() {
    if (disposed) return;
    const selected = platform.value;
    const term = keyword.value.trim().toLocaleLowerCase();
    let displayed = 0, total = 0;
    const cards = [];
    for (const source of sources.values()) {
      if (selected !== 'all' && source.id !== selected) continue;
      const items = source.items.filter(item => !term || item.title.toLocaleLowerCase().includes(term));
      displayed += items.length; total += source.items.length;
      const card = make('section', 'hotspot-source'); card.dataset.hotspotSource = source.id;
      const header = make('header', 'hotspot-source-heading');
      header.append(make('h3', '', source.label), make('span', 'hotspot-count', `${items.length} / ${source.items.length} 条`));
      const metadata = make('div', 'hotspot-metadata');
      metadata.append(make('p', '', `助手取得：${timeText(source.fetchedAt)}`),
        make('p', '', `NewsNow 报告更新：${timeText(source.providerReportedUpdatedAt)}`));
      if (source.lastAttemptAt) metadata.append(make('p', '', `上次尝试获取：${timeText(source.lastAttemptAt)}`));
      const provider = source.providerStatus === 'cache' ? 'NewsNow 返回缓存' :
        source.providerStatus === 'success' ? 'NewsNow 返回成功（不代表实时）' : 'NewsNow 状态未提供';
      metadata.append(make('p', 'hotspot-cache', `${source.fetchedAt ? '显示助手已保存榜单 · ' : ''}${provider}`));
      card.append(header, metadata);
      if (source.skippedReason) card.append(make('p', 'hotspot-refresh-note', `刷新提示：${source.skippedReason}`));
      if (source.error) card.append(make('p', 'hotspot-error',
        `${source.items.length ? '获取失败，保留旧榜单' : '获取失败，暂无可用榜单'}：${source.error}`));
      if (!items.length) {
        card.append(make('p', 'hotspot-empty', source.items.length ? '没有符合关键词的热点。' :
          source.error ? '可以稍后点击“刷新榜单”重试。' : source.fetchedAt ? '此来源暂未返回热点。' : '暂无保存的榜单，等待获取。'));
      } else {
        const list = make('ol', 'hotspot-list');
        list.setAttribute('tabindex', '0'); list.setAttribute('aria-label', `${source.label}条目`);
        for (const item of items) {
          const row = make('li', 'hotspot-item'); row.value = item.rank;
          const rank = make('span', 'hotspot-rank', String(item.rank)); rank.setAttribute('aria-label', `源内第 ${item.rank} 名`);
          const href = safeLink(item.url);
          const title = make(href ? 'a' : 'span', href ? 'hotspot-link' : 'hotspot-title', item.title);
          if (href) { title.href = href; title.target = '_blank'; title.rel = 'noopener noreferrer'; }
          row.append(rank, title); list.append(row);
        }
        card.append(list);
      }
      cards.push(card);
    }
    summary.textContent = `当前显示 ${displayed} 条，共 ${total} 条已获取热点${term ? '（已按关键词筛选）' : ''}。排名保留各来源顺序。`;
    results.replaceChildren(...cards);
  }

  function accept(response) {
    if (!response || response.ok !== true || !Array.isArray(response.sources)) {
      throw new Error(typeof response?.error === 'string' ? response.error : '热点后台未返回有效榜单');
    }
    for (const incoming of response.sources) {
      if (!incoming || !sources.has(incoming.id)) continue;
      const previous = sources.get(incoming.id);
      const error = typeof incoming.error === 'string' ? incoming.error : null;
      let items = Array.isArray(incoming.items) ? incoming.items.filter(item => typeof item?.title === 'string' && item.title.trim())
        .map((item, index) => ({ rank: Number.isInteger(item.rank) && item.rank > 0 ? item.rank : index + 1, title: item.title, url: item.url })) : [];
      // A failed refresh must not erase a previously displayed successful snapshot.
      const retainPrevious = error && !items.length && previous.items.length;
      if (retainPrevious) items = previous.items;
      sources.set(incoming.id, {
        id: incoming.id, label: typeof incoming.label === 'string' && incoming.label ? incoming.label : previous.label,
        items, error, fetchedAt: retainPrevious ? previous.fetchedAt : timestamp(incoming.fetchedAt),
        providerReportedUpdatedAt: retainPrevious ? previous.providerReportedUpdatedAt : timestamp(incoming.providerReportedUpdatedAt),
        providerStatus: retainPrevious ? previous.providerStatus : ['cache', 'success'].includes(incoming.providerStatus) ? incoming.providerStatus : null,
        lastAttemptAt: timestamp(incoming.lastAttemptAt),
        skippedReason: typeof incoming.skippedReason === 'string' ? incoming.skippedReason : null
      });
    }
    render();
  }

  async function send(message) {
    if (!api?.runtime?.sendMessage) throw new Error('扩展后台不可用，请从 X 统一助手打开此页');
    return await api.runtime.sendMessage(message);
  }

  async function refresh(source, force, initial = false) {
    if (disposed || (busy && !initial)) return;
    setBusy(true);
    setStatus(force ? '正在刷新所选榜单，已有内容保持显示…' : '正在检查各来源缓存，按需获取过期榜单…');
    try {
      const response = await send({ type: 'X_SUITE_HOTSPOTS_REFRESH', source, force });
      if (disposed) return;
      accept(response);
      const failed = [...sources.values()].filter(item => (source === 'all' || item.id === source) && item.error);
      setStatus(failed.length ? '部分来源获取失败，已有榜单继续保留；详细原因见来源卡片。' :
        '榜单已检查；当前显示本次取得或复用的缓存，获取时间与刷新提示见各来源。', !!failed.length);
    } catch (error) {
      setStatus(`获取失败，已显示的榜单保持不变：${error?.message || String(error)}`, true);
    } finally { setBusy(false); }
  }

  listen(platform, 'change', render);
  listen(keyword, 'input', render);
  listen(refreshButton, 'click', () => { void refresh(platform.value, true); });
  render(); setBusy(true); setStatus('正在读取本地保存的榜单…');
  void (async () => {
    try {
      const response = await send({ type: 'X_SUITE_HOTSPOTS_GET' });
      if (disposed) return;
      accept(response);
    } catch (error) {
      setStatus(`读取缓存失败，将尝试获取榜单：${error?.message || String(error)}`, true);
    }
    if (!disposed) await refresh('all', false, true);
  })();

  return { dispose() { disposed = true; for (const remove of listeners) remove(); listeners.length = 0; } };
}
