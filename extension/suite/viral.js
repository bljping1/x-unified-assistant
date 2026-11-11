// 爆文：你刷 X 时看到过的爆款帖子（本机统计，不是全站数据）、账号监控、关键词搜索（保存 X 高级搜索条件，一键打开）。
// 只读本机数据、只打开 X 页面；不替你点赞、关注或发帖。
import {compact} from './growth.js';
import {HANDOFF_KEY} from './rewrite-background.js';
import {WATCH_KEY, SEARCHES_KEY, VIRAL_PREFS_KEY, MAX_WATCH, MAX_SEARCHES, parseHandle, cleanWatch, cleanSearch, cleanSearches, searchQuery, searchUrl, watchSearchUrls, timeAgo, SEARCH_LANGS, SEARCH_DAYS} from './viral-core.js';

const FILTERS = [
  ['scope', [['all', '全部账号'], ['watch', '只看监控']]],
  ['days', [[1, '24 小时内'], [3, '3 天内'], [7, '7 天内'], [30, '30 天内']]],
  ['level', [['all', '全部级别'], ['fast', '⚡ 高速以上'], ['hot', '🔥 仅爆发']]],
  ['form', [['all', '全部形式'], ['photo', '图文'], ['text', '纯文本'], ['video', '视频']]],
  ['minViews', [[0, '展示量不限'], [10000, '展示 1 万+'], [20000, '展示 2 万+'], [50000, '展示 5 万+'], [100000, '展示 10 万+']]],
  ['minLikes', [[0, '赞数不限'], [50, '赞 50+'], [100, '赞 100+'], [200, '赞 200+'], [300, '赞 300+'], [600, '赞 600+']]],
  ['sort', [['burst', '按爆发指数'], ['views', '按展示量'], ['time', '按时间']]],
];
const DEFAULTS = {scope: 'all', days: 3, level: 'all', form: 'all', minViews: 0, minLikes: 0, sort: 'burst'};
const TIER = {hot: '🔥 爆发', fast: '⚡ 高速'}, FORM = {photo: '图文', video: '视频', text: '纯文本'};

export function mountViral(root, {api = globalThis.chrome, initial = 'feed'} = {}) {
  const doc = root.ownerDocument, make = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  if (!doc.querySelector('style[data-viral-css]')) {
    const css = make('style'); css.dataset.viralCss = 'true'; css.textContent = `
      .vr{max-width:1100px}.vr [hidden]{display:none!important}.vr h2{margin:0 0 4px;font-size:20px}.vr .muted{color:#64748b;font-size:13px}
      .vr-tabs{display:flex;gap:6px;margin:12px 0}.vr-tab{background:#fff;color:#334155;border:1px solid #d6dee8;border-radius:999px;padding:6px 14px;font-weight:650}
      .vr-tab[aria-selected=true]{background:#c2410c;border-color:#c2410c;color:#fff}
      .vr-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}.vr-filters select{padding:7px 9px}
      .vr-small{background:#fff;color:#334155;border:1px solid #cbd5e1;border-radius:999px;padding:6px 13px;font-weight:600}
      .vr-small.primary{background:#c2410c;border-color:#c2410c;color:#fff}
      .vr-status{min-height:20px;font-size:13px;color:#475569;margin:6px 0}.vr-status[data-error=true]{color:#dc2626}
      .vr-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:12px;margin-top:10px}
      .vr-card{border:1px solid #e2e8f0;border-radius:14px;background:#fff;padding:12px 14px;display:flex;flex-direction:column;gap:8px;min-width:0}
      .vr-card header{display:flex;flex-wrap:wrap;gap:6px;align-items:baseline;font-size:13px;color:#64748b}.vr-card header b{color:#0f172a;font-size:14px}
      .vr-badge{display:inline-block;border-radius:6px;padding:1px 6px;font-size:12px;font-weight:650;background:#f1f5f9;color:#475569}
      .vr-badge[data-tier=hot]{background:#fee2e2;color:#b91c1c}.vr-badge[data-tier=fast]{background:#ffedd5;color:#c2410c}.vr-badge[data-watch]{background:#e0f2fe;color:#0369a1}
      .vr-text{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;display:-webkit-box;-webkit-line-clamp:7;-webkit-box-orient:vertical;overflow:hidden;cursor:pointer}
      .vr-text[data-open=true]{display:block}
      .vr-stats{font-size:12px;color:#475569;display:flex;flex-wrap:wrap;gap:10px}.vr-stats b{color:#c2410c}
      .vr-actions{display:flex;flex-wrap:wrap;gap:6px}.vr-actions button{padding:5px 11px;font-size:13px}
      .vr-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:10px;margin:10px 0}.vr-form label{font-size:13px;color:#475569}
      .vr-query{font-family:ui-monospace,Menlo,monospace;font-size:13px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;overflow-wrap:anywhere;min-height:20px}
      .vr-rows{display:flex;flex-direction:column;gap:6px;margin-top:10px}.vr-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;border:1px solid #e2e8f0;border-radius:10px;padding:8px 12px;background:#fff}
      .vr-row .grow{flex:1;min-width:0;overflow-wrap:anywhere}.vr-row button{padding:5px 11px;font-size:13px}
      .vr-inline{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}.vr-inline input[type=text]{flex:1;min-width:200px}`;
    doc.head.append(css);
  }
  let disposed = false, prefs = {...DEFAULTS}, watch = [], searches = [], ticket = 0;
  const send = message => api.runtime.sendMessage(message);
  const setStatus = (node, text, error = false) => { node.textContent = text; node.dataset.error = String(error); };
  const btn = (text, cls = 'vr-small') => { const b = make('button', cls, text); b.type = 'button'; return b; };
  const openX = url => { if (/^https:\/\/x\.com\//.test(url)) window.open(url, '_blank', 'noopener'); };
  const wrap = make('section', 'panel vr');
  wrap.append(make('h2', '', '爆文'), make('p', 'muted', '这里是你刷 X 时看到过的爆款帖子，在本机统计（不是全站数据）：别人的原创有 5000 以上展示或 50 以上赞、或者是你监控的账号，就会自动收进来。看到好的可以直接 AI 改写。'));
  const tabs = make('div', 'vr-tabs'), views = {};
  tabs.setAttribute('role', 'tablist');
  for (const [key, label] of [['feed', '🔥 爆文'], ['watch', '👀 账号监控'], ['search', '🔍 关键词搜索']]) {
    const t = btn(label, 'vr-tab'); t.dataset.tab = key; t.setAttribute('role', 'tab'); tabs.append(t);
    views[key] = make('div'); views[key].setAttribute('role', 'tabpanel');
  }
  for (const v of Object.values(views)) v.hidden = true;
  wrap.append(tabs, views.feed, views.watch, views.search);
  const showTab = key => {
    for (const t of tabs.children) t.setAttribute('aria-selected', String(t.dataset.tab === key));
    for (const [k, v] of Object.entries(views)) v.hidden = k !== key;
    if (key === 'feed') void loadFeed();
  };
  tabs.addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) showTab(t.dataset.tab); });

  // —— 爆文 ——
  const filters = make('div', 'vr-filters'), selects = {};
  for (const [key, options] of FILTERS) {
    const s = make('select'); s.setAttribute('aria-label', options[0][1]); s.dataset.key = key;
    for (const [v, label] of options) { const o = make('option', '', label); o.value = String(v); s.append(o); }
    s.addEventListener('change', () => { prefs[key] = typeof DEFAULTS[key] === 'number' ? Number(s.value) : s.value; void api.storage.local.set({[VIRAL_PREFS_KEY]: prefs}).catch(() => {}); void loadFeed(); });
    selects[key] = s; filters.append(s);
  }
  const refresh = btn('刷新'); refresh.onclick = () => void loadFeed(); filters.append(refresh);
  const feedStatus = make('p', 'vr-status'); feedStatus.setAttribute('role', 'status');
  const list = make('div', 'vr-list');
  views.feed.append(filters, feedStatus, list);
  async function loadFeed() {
    const current = ++ticket;
    let r; try { r = await send({type: 'X_SUITE_GROWTH_VIRAL', filters: prefs}); } catch { r = {ok: false, error: '扩展刚更新，请刷新这个页面'}; }
    if (disposed || current !== ticket) return;
    list.replaceChildren();
    if (!r?.ok) { setStatus(feedStatus, '读取失败：' + (r?.error || '未知错误'), true); return; }
    const v = r.viral;
    if (!v.total) { setStatus(feedStatus, '还没有数据：打开 x.com 刷一会儿首页、搜索结果或监控账号的主页，看到的爆款帖子会自动收进来。'); return; }
    setStatus(feedStatus, `近 ${prefs.days === 1 ? '24 小时' : prefs.days + ' 天'}收进来 ${v.total} 条，符合筛选 ${v.matched} 条${v.matched > v.rows.length ? `（显示前 ${v.rows.length} 条）` : ''}。数字是你最后一次刷到它时的值。`);
    list.append(...v.rows.map(card));
    if (!v.rows.length) list.append(make('p', 'muted', '没有符合筛选的帖子，放宽一下条件试试。'));
  }
  function card(p) {
    const c = make('article', 'vr-card'), head = make('header');
    const name = make('b', '', p.name || p.handle), handle = make('a', '', '@' + p.handle); handle.href = `https://x.com/${p.handle}`; handle.target = '_blank'; handle.rel = 'noopener';
    head.append(name, handle, make('span', '', `· ${compact(p.followers)} 粉 · ${timeAgo(p.t)}`));
    if (TIER[p.tier]) { const b = make('span', 'vr-badge', TIER[p.tier]); b.dataset.tier = p.tier; head.append(b); }
    head.append(make('span', 'vr-badge', FORM[p.media]));
    if (p.watched) { const b = make('span', 'vr-badge', '监控'); b.dataset.watch = ''; head.append(b); }
    const text = make('p', 'vr-text', p.text); text.title = '点一下展开 / 收起';
    text.onclick = () => { text.dataset.open = String(text.dataset.open !== 'true'); };
    const stats = make('div', 'vr-stats');
    stats.append(make('span', '', `👁 ${p.views == null ? '—' : compact(p.views)}`), make('span', '', `❤ ${compact(p.likes ?? 0)}`), make('span', '', `💬 ${compact(p.replies ?? 0)}`), make('span', '', `🔁 ${compact(p.reposts ?? 0)}`));
    const burst = make('span'); burst.append('爆发 ', make('b', '', compact(p.burst)), ' /小时'); stats.append(burst);
    const actions = make('div', 'vr-actions');
    const rewrite = btn('✏️ AI 改写', 'vr-small primary'), copy = btn('复制原文'), open = btn('打开原帖'), follow = btn(p.watched ? '已监控' : '+ 监控');
    rewrite.onclick = async () => { await api.storage.local.set({[HANDOFF_KEY]: {text: p.text, url: p.url, author: p.handle, result: '', at: Date.now()}}); location.hash = '#rewrite'; };
    copy.onclick = async () => { try { await navigator.clipboard.writeText(p.text); copy.textContent = '已复制'; } catch { setStatus(feedStatus, '浏览器不让自动复制，请手动选中正文复制。', true); } };
    open.onclick = () => openX(p.url);
    follow.disabled = p.watched;
    follow.onclick = async () => { if (await addWatch(p.handle)) { follow.textContent = '已监控'; follow.disabled = true; } };
    actions.append(rewrite, copy, open, follow);
    c.append(head, text, stats, actions);
    return c;
  }

  // —— 账号监控 ——
  const watchInput = make('input'); watchInput.type = 'text'; watchInput.placeholder = '@账号 或 主页链接，例如 @elonmusk'; watchInput.maxLength = 120;
  const watchAdd = btn('添加监控', 'vr-small primary'), watchCount = make('span', 'muted');
  const watchRow = make('div', 'vr-inline'); watchRow.append(watchInput, watchAdd, watchCount);
  const watchStatus = make('p', 'vr-status'), watchLinks = make('div', 'vr-inline'), watchList = make('div', 'vr-rows');
  views.watch.append(make('p', 'muted', `监控账号的原创不管数据多少都会收进爆文（最多 ${MAX_WATCH} 个）。前提是你在 X 上刷到过：点下面「看监控账号的最新原创」就会打开 X 搜索，刷一下就收进来了。`), watchRow, watchStatus, watchLinks, watchList);
  async function addWatch(value) {
    const h = parseHandle(value);
    if (!h) { setStatus(watchStatus, '没认出账号：填 @用户名 或 x.com/用户名。', true); return false; }
    if (watch.includes(h)) { setStatus(watchStatus, `@${h} 已经在监控里了。`); return true; }
    if (watch.length >= MAX_WATCH) { setStatus(watchStatus, `最多监控 ${MAX_WATCH} 个账号，先移除几个。`, true); return false; }
    watch = [...watch, h]; await api.storage.local.set({[WATCH_KEY]: watch}); paintWatch(); setStatus(watchStatus, `已开始监控 @${h}。`); return true;
  }
  watchAdd.onclick = async () => { if (await addWatch(watchInput.value)) watchInput.value = ''; };
  watchInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) watchAdd.click(); });
  function paintWatch() {
    watchCount.textContent = `${watch.length}/${MAX_WATCH}`;
    watchLinks.replaceChildren(...watchSearchUrls(watch).map((url, i, all) => { const b = btn(all.length > 1 ? `看监控账号的最新原创（第 ${i + 1} 组）` : '看监控账号的最新原创'); b.onclick = () => openX(url); return b; }));
    watchList.replaceChildren(...watch.map(h => {
      const row = make('div', 'vr-row'), name = make('a', 'grow', '@' + h); name.href = `https://x.com/${h}`; name.target = '_blank'; name.rel = 'noopener';
      const remove = btn('移除'); remove.onclick = async () => { watch = watch.filter(x => x !== h); await api.storage.local.set({[WATCH_KEY]: watch}); paintWatch(); setStatus(watchStatus, `已移除 @${h}（之前收进来的帖子保留）。`); };
      row.append(name, remove); return row;
    }));
    if (!watch.length) watchList.append(make('p', 'muted', '还没有监控账号。也可以在「爆文」卡片上点「+ 监控」。'));
  }

  // —— 关键词搜索 ——
  const form = make('div', 'vr-form'), fields = {};
  const field = (key, label, control) => { const l = make('label', '', label); l.append(control); fields[key] = control; form.append(l); return control; };
  const text = (key, label, placeholder, max = 200) => { const i = make('input'); i.type = 'text'; i.placeholder = placeholder; i.maxLength = max; return field(key, label, i); };
  const select = (key, label, options) => { const s = make('select'); for (const [v, t] of options) { const o = make('option', '', t); o.value = String(v); s.append(o); } return field(key, label, s); };
  const number = (key, label) => { const i = make('input'); i.type = 'number'; i.min = '0'; i.step = '10'; i.placeholder = '不限'; return field(key, label, i); };
  text('name', '名称（可选）', '例如：AI 爆款', 30); text('words', '关键词（全部包含）', '例如：AI 工具'); text('any', '任一词（空格分开）', '例如：ChatGPT Claude Gemini'); text('exclude', '排除词（空格分开）', '例如：抽奖 广告');
  select('lang', '语言', SEARCH_LANGS); select('days', '时间', SEARCH_DAYS); number('minLikes', '最少赞'); number('minReposts', '最少转发'); number('minReplies', '最少回复');
  select('sort', '排序', [['top', '热门'], ['live', '最新']]);
  const originals = make('input'); originals.type = 'checkbox'; const origLabel = make('label'); origLabel.append(originals, ' 只看原创（不看回复）'); fields.originals = originals; form.append(origLabel);
  const preview = make('div', 'vr-query'), searchStatus = make('p', 'vr-status');
  const go = btn('🔍 去 X 搜索', 'vr-small primary'), save = btn('保存这个搜索'), savedList = make('div', 'vr-rows');
  const goRow = make('div', 'vr-inline'); goRow.append(go, save);
  views.search.append(make('p', 'muted', `保存常用的 X 高级搜索条件（最多 ${MAX_SEARCHES} 个），一键打开搜索结果；在搜索结果里刷到的爆款也会收进「爆文」。`), form, make('div', 'muted', '搜索语句：'), preview, goRow, searchStatus, savedList);
  const current = () => ({name: fields.name.value, words: fields.words.value, any: fields.any.value, exclude: fields.exclude.value, lang: fields.lang.value, days: Number(fields.days.value),
    minLikes: Number(fields.minLikes.value) || 0, minReposts: Number(fields.minReposts.value) || 0, minReplies: Number(fields.minReplies.value) || 0, originals: originals.checked, sort: fields.sort.value});
  const paintQuery = () => { preview.textContent = searchQuery(current()) || '（先填关键词或任一词）'; };
  form.addEventListener('input', paintQuery); form.addEventListener('change', paintQuery);
  go.onclick = () => { const url = searchUrl(current()); if (url) openX(url); else setStatus(searchStatus, '先填关键词或任一词。', true); };
  let editing = null;
  save.onclick = async () => {
    const s = cleanSearch({...current(), id: editing || undefined}); if (!s) { setStatus(searchStatus, '先填关键词或任一词。', true); return; }
    const at = searches.findIndex(x => x.id === s.id);
    if (at < 0 && searches.length >= MAX_SEARCHES) { setStatus(searchStatus, `最多保存 ${MAX_SEARCHES} 个搜索，先删掉几个。`, true); return; }
    searches = at >= 0 ? searches.map(x => x.id === s.id ? s : x) : [...searches, s];
    await api.storage.local.set({[SEARCHES_KEY]: searches}); editing = null; save.textContent = '保存这个搜索'; paintSearches();
    setStatus(searchStatus, at >= 0 ? '已更新。' : '已保存。');
  };
  function load(s) {
    for (const k of ['name', 'words', 'any', 'exclude', 'lang', 'sort']) fields[k].value = s[k] || (k === 'sort' ? 'top' : '');
    fields.days.value = String(s.days || 0); for (const k of ['minLikes', 'minReposts', 'minReplies']) fields[k].value = s[k] ? String(s[k]) : '';
    originals.checked = !!s.originals; editing = s.id; save.textContent = '保存修改'; paintQuery();
  }
  function paintSearches() {
    savedList.replaceChildren(...searches.map(s => {
      const row = make('div', 'vr-row'), info = make('div', 'grow');
      info.append(make('b', '', s.name || s.words || s.any), make('div', 'muted', searchQuery(s)));
      const open = btn('搜索', 'vr-small primary'), edit = btn('编辑'), del = btn('删除');
      open.onclick = () => openX(searchUrl(s)); edit.onclick = () => load(s);
      del.onclick = async () => { searches = searches.filter(x => x.id !== s.id); await api.storage.local.set({[SEARCHES_KEY]: searches}); if (editing === s.id) { editing = null; save.textContent = '保存这个搜索'; } paintSearches(); };
      row.append(info, open, edit, del); return row;
    }));
    if (!searches.length) savedList.append(make('p', 'muted', '还没有保存的搜索。'));
  }

  // —— 读取保存的设置 ——
  const onVisible = () => { if (doc.visibilityState === 'visible' && !views.feed.hidden) void loadFeed(); };
  doc.addEventListener('visibilitychange', onVisible);
  root.replaceChildren(wrap);
  (async () => {
    const s = await api.storage.local.get([VIRAL_PREFS_KEY, WATCH_KEY, SEARCHES_KEY]).catch(() => ({}));
    if (disposed) return;
    const p = s[VIRAL_PREFS_KEY] || {};
    for (const [key, options] of FILTERS) if (options.some(([v]) => v === p[key])) prefs[key] = p[key];
    for (const [key, node] of Object.entries(selects)) node.value = String(prefs[key]);
    watch = cleanWatch(s[WATCH_KEY]); searches = cleanSearches(s[SEARCHES_KEY]);
    paintWatch(); paintSearches(); paintQuery();
    showTab(['feed', 'watch', 'search'].includes(initial) ? initial : 'feed');
  })();
  return {dispose() { disposed = true; doc.removeEventListener('visibilitychange', onVisible); }};
}
