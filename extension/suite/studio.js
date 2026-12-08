import {mountSourcePicker, explainAI} from './ai-source.js';
import {X_CHINESE_SEARCH_URL} from './x-hotspots-ui.js';
import './composer-translation.js';
// 发帖助手：从国内热点（微博/知乎/百度/抖音）和 X 中文榜挑选题，按「写法」用 AI 写成帖子，
// 并始终带上「我的风格」。只生成草稿：复制、去 X 发帖页或转卡片都由用户自己完成，绝不自动发布。
export const STUDIO_STYLES = Object.freeze([
  { id: 'mine', label: '我的风格', hint: '按你平时的说话方式，像随手发的', rule: '完全按【我的风格】的语气写，像用户随手发的一条，短句、口语、可以自嘲和反转。' },
  { id: 'flash', label: '快讯速递派', hint: '简洁快速，第一时间播报消息', rule: '第一句话就说清发生了什么，再补一两句最关键的信息，干净利落，不发散。' },
  { id: 'data', label: '数据派', hint: '用数据和榜单说话，信息密度高', rule: '优先使用材料里已有的数字、排名、热度来组织观点；材料里没有的数字一律不写，不估算。' },
  { id: 'emotion', label: '情绪派', hint: '口语化、强情绪，把读者情绪带起来', rule: '口语化、有情绪张力，说出普通人的真实感受；不煽动对立，不攻击具体的人。' },
  { id: 'chat', label: '唠嗑派', hint: '第一人称聊天口吻，像朋友分享', rule: '用第一人称、像跟朋友唠嗑一样聊这件事，可以说说自己的看法和感受，但不编造具体经历。' },
  { id: 'joke', label: '段子手', hint: '幽默玩梗，把热点写成段子，轻松好转发', rule: '把热点写成段子：前面正常铺垫，最后一句反转或玩梗；轻松好转发，不低俗，不拿灾难和个人不幸开玩笑。' },
  { id: 'tech', label: '技术分析派', hint: '冷静专业，讲结构、原理、关键点', rule: '冷静专业地拆解：这件事的结构、原理或关键点是什么，为什么值得关注；不夸大，不下没有依据的结论。' },
  { id: 'ask', label: '互动提问派', hint: '抛个观点再反问，引导评论', rule: '先给一个鲜明但不极端的观点，最后用一个具体的问题把话题抛给读者，引导大家评论。' },
]);
export const STUDIO_SOURCES = Object.freeze([
  { id: 'weibo', label: '微博' }, { id: 'zhihu', label: '知乎' }, { id: 'baidu', label: '百度' }, { id: 'douyin', label: '抖音' }, { id: 'x', label: 'X热帖' }, { id: 'aihot', label: 'AI热点' },
]);
const DRAFTS_KEY = 'xSuite.studio.drafts.v1', CREATOR_KEY = 'xSuiteCreatorDraftV1', MAX_DRAFTS = 30;
const ERRORS = {
  NOT_CONFIGURED: '还没设置 AI：到「AI / API 设置 → 一键直连」填好 DeepSeek 或 ChatGPT 的 Key。', NATIVE_UNAVAILABLE: '还没设置 AI：到「AI / API 设置 → 一键直连」填好 Key。',
  API_KEY_INVALID: 'API Key 无效，请到「AI / API 设置」重新粘贴。', API_BALANCE: 'AI 账户余额不足。', API_RATE_LIMIT: '请求太频繁，稍等再试。',
  API_MODEL_INVALID: '模型名不对，换回默认模型试试。', API_NETWORK_ERROR: '连不上 AI 接口（ChatGPT 需要代理）。', TIMEOUT: '生成超时，再试一次。',
  BUSY: '另一个 AI 请求正在进行，稍后再试。', API_RESPONSE_INVALID: 'AI 返回内容异常，再试一次。', CANCELLED: '已取消。',
};
// X 计数：中日韩字符算 2，链接算 23，其余算 1。
export function xLength(text) {
  let n = 0; const s = String(text || '').replace(/https?:\/\/\S+/g, () => { n += 23; return ''; });
  for (const ch of s) n += /[ᄀ-ᇿ⺀-꓏가-힯豈-﫿︰-﹏＀-￯　-〿]/.test(ch) || ch.codePointAt(0) > 0xffff ? 2 : 1;
  return n;
}
export function studioInput({ style, length, topic, notes }) {
  const s = STUDIO_STYLES.find(x => x.id === style) || STUDIO_STYLES[0];
  const lines = [`【写法】${s.label}：${s.rule}`, `【长度】${length === 'long' ? '长帖（300～800 字，分段清晰）' : '短帖（不超过 140 个汉字）'}`];
  if (topic) lines.push(`【热点】（来源：${topic.source}${topic.rank ? ' 第 ' + topic.rank + ' 名' : ''}）\n${topic.title}${topic.extra ? '\n' + topic.extra : ''}`);
  if (notes?.trim()) lines.push(`【补充要点】\n${notes.trim()}`);
  return lines.join('\n\n').slice(0, 6000);
}
// 在帖子末尾附上原文链接（X 帖子链接会被 X 显示成引用卡片）；已存在则不重复。
export function withLink(text, url, on = true) {
  const body = String(text || '').split('\n').filter(line => !url || line.trim() !== url).join('\n').replace(/\s+$/, '');
  return on && url && /^https:\/\//.test(url) ? (body ? body + '\n\n' : '') + url : body;
}
export function cleanPost(value) {
  return String(value || '').replace(/\r/g, '').replace(/^\s*(?:正文|帖子|输出)[:：]\s*/, '').replace(/^["“「]+|["”」]+$/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

export function mountStudio(root, { api = globalThis.chrome } = {}) {
  const doc = root.ownerDocument, make = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  if (!doc.querySelector('style[data-studio-css]')) {
    const css = make('style'); css.dataset.studioCss = 'true'; css.textContent = `
      .studio{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(300px,.9fr);gap:18px;align-items:start}
      @media(max-width:980px){.studio{grid-template-columns:1fr}}
      .studio [hidden]{display:none!important}.studio .panel{margin:0}.studio h2{margin:0 0 4px;font-size:20px}.studio .muted{color:#64748b;font-size:13px}
      .studio-styles{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}
      .studio-chip{appearance:none;border:1px solid #d6dee8;border-radius:999px;background:#fff;color:#334155;padding:6px 12px;font:600 13px/1.2 system-ui,"PingFang SC",sans-serif;cursor:pointer}
      .studio-chip[aria-pressed=true]{background:#1d6f6a;border-color:#1d6f6a;color:#fff}
      .studio-chip:focus-visible,.studio-item button:focus-visible{outline:2px solid #1d9bf0;outline-offset:2px}
      .studio-hint{min-height:18px;margin:0 0 10px;color:#64748b;font-size:13px}
      .studio-topic{margin:8px 0;padding:8px 10px;border-radius:10px;background:#f1f5f9;font-size:13px;color:#334155;overflow-wrap:anywhere}
      .studio textarea{width:100%;box-sizing:border-box;border:1px solid #d6dee8;border-radius:12px;padding:12px;font:15px/1.7 system-ui,"PingFang SC",sans-serif;resize:vertical}
      .studio-output{min-height:220px;font-size:16px!important}
      .studio-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}
      .studio-count{margin-left:auto;font-size:13px;color:#64748b}.studio-count[data-over=true]{color:#dc2626;font-weight:700}
      .studio-status{min-height:20px;font-size:13px;color:#475569}.studio-status[data-error=true]{color:#dc2626}
      .studio-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
      .studio-source-links[hidden]{display:none}
      .studio-feed{display:flex;flex-direction:column;gap:10px;max-height:calc(100vh - 260px);overflow:auto;padding-right:4px}
      .studio-item{border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;background:#fff}
      .studio-meta{display:flex;gap:6px;align-items:center;font-size:12px;color:#64748b;flex-wrap:wrap}
      .studio-meta b{color:#1d6f6a}.studio-meta a{margin-left:auto;color:#1d9bf0;text-decoration:none}
      .studio-title{margin:6px 0 8px;font-weight:700;line-height:1.55;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
      .studio-item .studio-row{margin:0}
      .studio-small{appearance:none;border:1px solid #cbd5e1;border-radius:999px;background:#fff;color:#334155;padding:5px 12px;font:600 13px system-ui,"PingFang SC",sans-serif;cursor:pointer}
      .studio-small.primary{background:#1d6f6a;border-color:#1d6f6a;color:#fff}
      .studio-drafts{display:flex;flex-direction:column;gap:6px;margin-top:6px}
      .studio-draft{appearance:none;text-align:left;border:1px solid #e2e8f0;border-radius:10px;background:#fff;padding:8px 10px;cursor:pointer;font:13px/1.5 system-ui,"PingFang SC",sans-serif;color:#334155;overflow-wrap:anywhere}`;
    doc.head.append(css);
  }
  let disposed = false, style = 'mine', length = 'short', topic = null, tab = 'all', busy = false, requestId = null;
  const feeds = { weibo: [], zhihu: [], baidu: [], douyin: [], x: [], aihot: [] };
  let xUnavailable = false, aiUnavailable = false;
  const wrap = make('div', 'studio');
  // —— 左：写作区 ——
  const left = make('section', 'panel');
  left.append(make('h2', '', '发帖助手'), make('p', 'muted', '右边挑一条热点「用这条写」，选个写法，AI 按你的风格写成帖子。只生成草稿，发不发由你决定。'));
  const styles = make('div', 'studio-styles'), hint = make('p', 'studio-hint');
  for (const s of STUDIO_STYLES) {
    const b = make('button', 'studio-chip', s.label); b.type = 'button'; b.dataset.style = s.id; b.title = s.hint;
    b.onclick = () => { style = s.id; paint(); };
    styles.append(b);
  }
  const lengths = make('div', 'studio-row');
  const lenButtons = [['short', '短帖'], ['long', '长帖']].map(([id, label]) => { const b = make('button', 'studio-chip', label); b.type = 'button'; b.dataset.length = id; b.onclick = () => { length = id; paint(); }; return b; });
  lengths.append(make('span', 'muted', '长度'), ...lenButtons);
  const topicBox = make('div', 'studio-topic');
  const notes = make('textarea'); notes.rows = 3; notes.placeholder = '补充要点（可选）：你想表达的观点、想加的信息。右边「插入要点」会追加到这里。'; notes.maxLength = 3000;
  const genRow = make('div', 'studio-row'), generate = make('button', 'btn', '生成'), cancel = make('button', 'studio-small', '取消');
  generate.type = cancel.type = 'button'; cancel.hidden = true; genRow.append(generate, cancel);
  const status = make('p', 'studio-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const output = make('textarea', 'studio-output'); output.placeholder = '生成的帖子会出现在这里，可以直接改。'; output.maxLength = 25000;
  const linkLabel = make('label', 'muted'), linkBox = make('input'); linkBox.type = 'checkbox'; linkBox.checked = true; linkLabel.style.display = 'inline-flex'; linkLabel.style.gap = '4px'; linkLabel.style.alignItems = 'center';
  linkLabel.append(linkBox, doc.createTextNode('附上原文链接')); genRow.append(linkLabel);
  const picker = mountSourcePicker(genRow, { api, onChange: id => say(`已切换，下次生成用「${picker.select.selectedOptions[0]?.textContent || id}」。`) });
  const actions = make('div', 'studio-row'), copy = make('button', 'studio-small', '复制'), post = make('button', 'studio-small primary', '去 X 发布'), save = make('button', 'studio-small', '存草稿'), card = make('button', 'studio-small', '做成卡片'), count = make('span', 'studio-count');
  for (const b of [copy, post, save, card]) b.type = 'button';
  post.title = '打开 X 发帖页并带上这段文字，由你自己点发布';
  actions.append(copy, post, save, card, count);
  const draftsHead = make('details'); draftsHead.append(make('summary', '', '我的草稿'));
  const drafts = make('div', 'studio-drafts'); draftsHead.append(drafts);
  left.append(styles, hint, lengths, topicBox, notes, genRow, status, output, actions, draftsHead);
  const translation = globalThis.XSuiteComposerTranslation.mount(output);
  // —— 右：热点流 ——
  const right = make('section', 'panel');
  const head = make('div', 'studio-row'); head.style.margin = '0';
  head.append(make('h2', '', '热点选题'));
  const refresh = make('button', 'studio-small', '刷新'); refresh.type = 'button'; refresh.style.marginLeft = 'auto'; head.append(refresh);
  const tabs = make('div', 'studio-tabs');
  for (const [id, label] of [['all', '全部'], ...STUDIO_SOURCES.map(s => [s.id, s.label])]) {
    const b = make('button', 'studio-chip', label); b.type = 'button'; b.dataset.tab = id; b.onclick = () => { tab = id; paintFeed(); }; tabs.append(b);
  }
  const feedStatus = make('p', 'muted studio-feed-status', '正在读取热点…'), feed = make('div', 'studio-feed');
  feedStatus.setAttribute('role', 'status');
  const sourceLinks = make('div', 'studio-row studio-source-links');
  const searchLink = make('a', 'studio-search-link', '在 X 看中文热门');
  searchLink.href = X_CHINESE_SEARCH_URL; searchLink.target = '_blank'; searchLink.rel = 'noopener noreferrer'; searchLink.hidden = true;
  const aihotLink = make('a', '', '在 AIHOT 看精选');
  aihotLink.href = 'https://aihot.news/'; aihotLink.target = '_blank'; aihotLink.rel = 'noopener noreferrer'; aihotLink.hidden = true;
  sourceLinks.append(searchLink, aihotLink); sourceLinks.hidden = true;
  right.append(head, make('p', 'muted', '微博、知乎、百度、抖音来自 NewsNow 公开榜单；X热帖来自 X 中文榜；AI热点来自 aihot.news 公开接口（多源热点 + 精选，个人使用）。'), tabs, feedStatus, sourceLinks, feed);
  wrap.append(left, right); root.replaceChildren(wrap);

  const say = (text, error = false) => { status.textContent = text; status.dataset.error = String(error); };
  function paint() {
    for (const b of styles.children) b.setAttribute('aria-pressed', String(b.dataset.style === style));
    for (const b of lenButtons) b.setAttribute('aria-pressed', String(b.dataset.length === length));
    hint.textContent = STUDIO_STYLES.find(s => s.id === style).hint;
    topicBox.textContent = topic ? `当前热点 · ${topic.source}${topic.rank ? ' #' + topic.rank : ''}：${topic.title}` : '还没选热点：可以在右边挑一条，也可以只写补充要点直接生成。';
    generate.textContent = busy ? '生成中…' : output.value.trim() ? '重新生成' : '生成'; generate.disabled = busy; cancel.hidden = !busy;
    const n = xLength(output.value); count.textContent = `${n} / 280`; count.dataset.over = String(length === 'short' && n > 280);
    count.title = length === 'long' ? '长帖超过 280 需要 X Premium' : 'X 按中文 2、英文 1 计数';
    for (const b of [copy, post, save, card]) b.disabled = !output.value.trim();
    translation.refresh();
  }
  output.addEventListener('input', paint);
  linkBox.addEventListener('change', () => { if (topic?.url && output.value.trim()) { output.value = withLink(output.value, topic.url, linkBox.checked); paint(); } });
  const toTopic = item => item.kind === 'x'
    ? { source: item.sourceLabel, rank: item.rank, title: item.text, extra: `作者：${item.name}（@${item.handle}）${item.views ? `，浏览 ${item.views}` : ''}`, url: item.url }
    : item.kind === 'aihot' ? { source: item.sourceLabel, rank: item.rank, title: item.title, extra: [item.summary, item.sourceCount ? `${item.sourceCount} 个来源在讨论` : '', item.origin ? `原始来源：${item.origin}` : ''].filter(Boolean).join('\n'), url: item.url }
    : { source: item.sourceLabel, rank: item.rank, title: item.title, extra: '', url: item.url };
  function itemsFor(id) {
    if (id !== 'all') return feeds[id];
    const out = [], lists = STUDIO_SOURCES.map(s => feeds[s.id]);
    for (let i = 0; i < 15; i++) for (const list of lists) if (list[i]) out.push(list[i]);
    return out;
  }
  function paintFeed() {
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    searchLink.hidden = tab !== 'x' && (tab !== 'all' || !xUnavailable);
    aihotLink.hidden = tab !== 'aihot' && (tab !== 'all' || !aiUnavailable);
    sourceLinks.hidden = searchLink.hidden && aihotLink.hidden;
    const list = itemsFor(tab).slice(0, 80);
    feed.replaceChildren(...list.map(item => {
      const box = make('article', 'studio-item'), meta = make('div', 'studio-meta');
      meta.append(make('b', '', item.sourceLabel), make('span', '', `#${item.rank}`));
      if (item.kind === 'x') meta.append(make('span', '', `@${item.handle}${item.viewsPerHour ? ` · ${Math.round(item.viewsPerHour)}/时` : ''}`));
      if (item.kind === 'aihot') meta.append(make('span', '', [item.category, item.sourceCount ? `${item.sourceCount} 源` : '', item.score != null ? `${item.score} 分` : ''].filter(Boolean).join(' · ')));
      if (item.url) { const a = make('a', '', '打开原文 ↗'); a.href = item.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; meta.append(a); }
      const title = make('div', 'studio-title', item.kind === 'x' ? item.text : item.title);
      if (item.kind === 'aihot' && item.summary) title.title = item.summary;
      const row = make('div', 'studio-row'), use = make('button', 'studio-small primary', '用这条写'), add = make('button', 'studio-small', '插入要点');
      use.type = add.type = 'button';
      use.onclick = () => { topic = toTopic(item); paint(); void run(); };
      add.onclick = () => { const t = toTopic(item); notes.value = (notes.value.trim() ? notes.value.trim() + '\n' : '') + `· ${t.title.replace(/\s+/g, ' ').slice(0, 200)}（${t.source}）`; say('已插入要点。'); };
      row.append(use, add); box.append(meta, title, row); return box;
    }));
    if (!list.length) feed.append(make('p', 'muted', tab === 'all' ? '暂时没有热点，点右上「刷新」。' : '这个平台暂时没有数据，点右上「刷新」。'));
  }
  const send = message => api.runtime.sendMessage(message);
  function accept(domestic, x, ai) {
    // AIHOT：先多源热点事件，再补精选条目（去掉重复标题）。
    if (ai?.ok) { const d = ai.data || {}, seen = new Set(), list = [];
      for (const t of d.topics || []) { seen.add(t.title); list.push({ ...t, kind: 'aihot', sourceLabel: 'AI热点', origin: (t.sources || []).slice(0, 3).join('、') }); }
      for (const t of d.items || []) if (!seen.has(t.title)) list.push({ ...t, kind: 'aihot', sourceLabel: 'AI精选', origin: t.source });
      feeds.aihot = list.slice(0, 50).map((t, i) => ({ ...t, rank: i + 1 })); }
    if (domestic?.ok) for (const s of domestic.sources || []) if (feeds[s.id]) feeds[s.id] = (s.items || []).slice(0, 50).map(i => ({ ...i, kind: 'cn', sourceLabel: { weibo: '微博热搜', zhihu: '知乎热榜', baidu: '百度热搜', douyin: '抖音热榜' }[s.id] }));
    xUnavailable = x?.ok !== true || Boolean(x.data?.error);
    aiUnavailable = ai?.ok !== true || Boolean(ai.warning);
    if (x?.ok) {
      const boards = x.data?.boards;
      const posts = boards?.rate?.length ? boards.rate : boards?.views || [];
      if (posts.length || !xUnavailable) feeds.x = posts.slice(0, 50).map(i => ({ ...i, kind: 'x', sourceLabel: x.data.source === 'lanbuzhu' ? 'X热帖 · 蓝不住' : 'X热帖 · X榜单' }));
    }
    const issues = [];
    if (!domestic?.ok) issues.push('国内热点暂时不可用');
    for (const source of domestic?.sources || []) {
      if (source.error) issues.push(`${source.label}${source.items?.length ? '获取失败，显示上次缓存' : '暂时不可用'}`);
    }
    if (xUnavailable) issues.push(feeds.x.length ? 'X 热帖获取失败，显示上次缓存' : 'X 热帖暂时不可用');
    if (aiUnavailable) {
      const reason = ai?.warning || ai?.error;
      const retry = ai?.retryAt && new Date(ai.retryAt).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });
      issues.push([
        feeds.aihot.length ? 'AI热点获取失败，显示上次缓存' : 'AI热点暂时不可用',
        reason, retry && `暂停刷新至 ${retry}`,
      ].filter(Boolean).join(' · '));
    }
    feedStatus.textContent = issues.length ? issues.join('。') + '。' :
      Object.values(feeds).some(list => list.length) ? '已检查热点来源。' : '暂无热点数据，可点刷新。';
    paintFeed();
  }
  async function load(force = false) {
    refresh.disabled = true; feedStatus.textContent = force ? '正在刷新…' : '正在读取热点…';
    const selected = tab;
    const settle = p => p.then(v => v, e => ({ ok: false, error: e?.message }));
    try {
      const domesticSource = ['weibo', 'zhihu', 'baidu', 'douyin'].includes(selected);
      const [domestic, x, ai] = await Promise.all([
        settle(send(force && (selected === 'all' || domesticSource) ?
          { type: 'X_SUITE_HOTSPOTS_REFRESH', ...(domesticSource ? { source: selected } : {}), force: true } :
          { type: 'X_SUITE_HOTSPOTS_GET' })),
        settle(send(force && (selected === 'all' || selected === 'x') ?
          { type: 'X_SUITE_X_HOTSPOTS_REFRESH', force: true } : { type: 'X_SUITE_X_HOTSPOTS_GET' })),
        settle(send({ type: force && (selected === 'all' || selected === 'aihot') ? 'X_SUITE_AIHOT_REFRESH' : 'X_SUITE_AIHOT_GET' })),
      ]);
      if (!disposed) accept(domestic, x, ai);
    } finally { refresh.disabled = false; }
  }
  refresh.onclick = () => void load(true);
  async function run() {
    if (busy) return;
    if (!topic && !notes.value.trim()) { say('先在右边选一条热点，或者写几句补充要点。', true); return; }
    busy = true; requestId = 'st-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24); say('正在生成…' + (picker.select.value === 'direct' ? '' : '（本机 AI 每次要启动一下，约 10–60 秒）')); paint();
    let r;
    try { r = await send({ type: 'X_SUITE_AI', task: 'x_post', input: studioInput({ style, length, topic, notes: notes.value }), requestId }); }
    catch { r = { ok: false, error: '扩展后台没响应，请刷新页面' }; }
    busy = false; requestId = null; if (disposed) return;
    if (r?.ok) { output.value = withLink(cleanPost(r.result), topic?.url, linkBox.checked); say('生成好了，可以直接改；满意就「去 X 发布」或「复制」。'); }
    else say(ERRORS[r?.error] && !['NOT_CONFIGURED', 'NATIVE_UNAVAILABLE'].includes(r?.error) ? ERRORS[r.error] : explainAI(r?.error), r?.error !== 'CANCELLED');
    paint();
  }
  generate.onclick = () => void run();
  cancel.onclick = () => { if (requestId) void send({ type: 'X_SUITE_AI_CANCEL', requestId }).catch(() => {}); };
  copy.onclick = async () => { try { await navigator.clipboard.writeText(output.value); say('已复制。'); } catch { output.select(); say('浏览器不允许自动复制，已选中全文，按 ⌘C 复制。', true); } };
  post.onclick = () => { const text = output.value.trim(); if (!text) return; void api.tabs.create({ url: 'https://x.com/intent/post?text=' + encodeURIComponent(text.slice(0, 4000)) }); say('已打开 X 发帖页，检查后由你自己点「发布」。'); };
  async function readDrafts() { const v = (await api.storage.local.get(DRAFTS_KEY))[DRAFTS_KEY]; return Array.isArray(v) ? v.filter(d => typeof d?.text === 'string') : []; }
  async function paintDrafts() {
    const list = await readDrafts(); if (disposed) return;
    drafts.replaceChildren(...list.map(d => { const b = make('button', 'studio-draft', `${new Date(d.at).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${d.text.slice(0, 80)}`); b.type = 'button'; b.onclick = () => { output.value = d.text; paint(); say('已载入草稿。'); }; return b; }));
    if (!list.length) drafts.append(make('p', 'muted', '还没有草稿。'));
  }
  save.onclick = async () => { const list = await readDrafts(); list.unshift({ at: Date.now(), text: output.value.trim(), topic: topic?.title || '', style }); await api.storage.local.set({ [DRAFTS_KEY]: list.slice(0, MAX_DRAFTS) }); say('已存草稿（本机，最多保留 30 条）。'); void paintDrafts(); };
  card.onclick = async () => {
    const prev = (await api.storage.local.get(CREATOR_KEY))[CREATOR_KEY] || {};
    await api.storage.local.set({ [CREATOR_KEY]: { ...prev, title: (topic?.title || '').slice(0, 60), content: output.value.trim(), source: topic?.url || '' } });
    location.hash = 'creator';
  };
  paint(); void load(); void paintDrafts();
  return { dispose() { disposed = true; picker.dispose(); translation.dispose(); if (requestId) void send({ type: 'X_SUITE_AI_CANCEL', requestId }).catch(() => {}); } };
}
