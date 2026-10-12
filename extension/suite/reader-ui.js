import './reader-core.js';
const C = globalThis.XSuiteReaderCore;
export function mountReader(root, { view = 'library' } = {}) {
  let disposed = false, account = null, state = null, libraryMode = 'all', query = '', insightMode = 'popular', refreshTimer, requestSeq = 0;
  let reviewMonths = 3, reviewResult = null, reviewLoading = false, reviewSeq = 0;
  const focusedId = new URL(location.href).searchParams.get('post');
  const el = (tag, text, className) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; };
  const wrapper = el('section', null, 'reader-view'); root.replaceChildren(wrapper);
  if (!document.querySelector('link[data-reader-css]')) { const link = el('link'); link.rel = 'stylesheet'; link.href = chrome.runtime.getURL('suite/reader.css'); link.dataset.readerCss = 'true'; document.head.append(link); }
  const status = el('div', '', 'reader-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  function notice(message, error = false) { if (disposed) return; status.textContent = String(message); status.classList.toggle('reader-error', error); }
  async function send(type, args = {}) {
    const result = await chrome.runtime.sendMessage({ type, ...(account ? { account } : {}), ...args });
    if (!result?.ok) throw new Error(result?.error || '助手后台暂未响应'); return result;
  }
  function button(label, fn, primary = false) {
    const b = el('button', label, primary ? 'reader-primary' : ''); b.type = 'button';
    b.addEventListener('click', async event => { b.disabled = true; try { await fn(event); } catch (e) { notice(e.message, true); } finally { b.disabled = false; } }); return b;
  }
  function field(label, input) { const l = el('label', label); l.append(input); return l; }
  function date(n) { return n ? new Date(n).toLocaleString('zh-CN') : '未读到'; }
  function card(title, body) { const c = el('article', null, 'reader-card'); c.append(el('h3', title)); if (body) c.append(el('p', body)); return c; }
  function empty(message) { return el('div', message, 'reader-empty'); }
  async function refresh() {
    const seq = ++requestSeq;
    const result = await send('X_SUITE_READER_GET');
    if (disposed || seq !== requestSeq) return;
    state = result; account = result.account;
    render();
    if (view === 'insights' && insightMode === 'review') await loadReview();
  }
  async function loadReview() {
    const owner = account, seq = ++reviewSeq; reviewLoading = true; reviewResult = null; render();
    try { const r = await send('X_SUITE_READER_REVIEW', { account: owner, months: reviewMonths }); if (!disposed && seq === reviewSeq && account === owner) reviewResult = r; }
    catch (e) { if (seq === reviewSeq) notice(e.message, true); }
    finally { if (!disposed && seq === reviewSeq) { reviewLoading = false; render(); } }
  }
  function blockButton(target) {
    const owner = account;
    return button('在 X 打开屏蔽确认', async event => {
      if (!event.isTrusted) throw new Error('请亲自点击屏蔽辅助按钮');
      notice(`正在打开 @${target} 资料并核对登录账号；最终确认由你在 X 操作…`);
      const r = await send('X_SUITE_READER_BLOCK_PREPARE', { account: owner, handle: target });
      notice(r.message, r.status !== 'confirmation-open');
    });
  }
  async function change(type, args) { await send(type, args); await refresh(); }
  function postCard(p, { ai = false } = {}) {
    const c = card(`@${p.handle}${p.bookmarked ? ' · 已收藏' : ''}`);
    const link = el('a', '打开原帖'); link.href = p.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
    const meta = el('div', null, 'reader-meta'); meta.append(el('span', `发帖 ${date(p.time)}`), el('span', `采集 ${date(p.lastSeenAt)}`), link);
    c.append(meta, el('p', p.text || '此样本未读到正文，可能是图片或视频帖'));
    const metrics = el('div', null, 'reader-meta');
    for (const [key, title] of [['likes', '赞'], ['reposts', '转帖'], ['replies', '回复'], ['views', '浏览']]) metrics.append(el('span', `${title} ${p.metrics[key] === null ? '未知' : p.metrics[key].toLocaleString('zh-CN')}`));
    if (p.images.length) metrics.append(el('span', `${p.images.length} 张图片链接`)); c.append(metrics);
    const owner = account, actions = el('div', null, 'reader-actions');
    actions.append(button(p.bookmarked ? '取消收藏' : '收藏', () => change('X_SUITE_READER_BOOKMARK', { account: owner, id: p.id, bookmarked: !p.bookmarked })));
    if (!ai) actions.append(button('移除此样本', async () => { if (window.confirm('从本机素材库移除此样本？X 原帖不会改变。')) await change('X_SUITE_READER_BOOKMARK', { account: owner, id: p.id, remove: true }); }));
    if (ai) actions.append(button('AI 分析此作者', () => analyzeProfile(p.handle, c)));
    actions.append(blockButton(p.handle));
    c.append(actions); return c;
  }
  async function analyzeProfile(target, container) {
    const data = state.data, profile = data.profiles[target], samples = data.posts.filter(p => p.handle === target).slice(0, 15);
    const input = [
      `仅根据以下本机采集的有限样本分析 @${target}。明确未知和证据范围，不推断人格/MBTI、全站排名、完整历史或实际未观察到的活动。`,
      `登录观察账号：@${account}；样本数：${samples.length}；这些是用户手动采集的页面样本。`,
      profile ? `可见资料：${JSON.stringify(profile.current)}；资料观察时间：${date(profile.lastSeenAt)}` : '没有已保存的个人资料。',
      ...samples.map(p => `[${date(p.time)}] ${p.text}\n原帖：${p.url}`),
    ].join('\n\n').slice(0, 18000);
    const output = el('div', '正在请求你配置的 AI…', 'reader-ai-output'); output.setAttribute('role', 'status'); container.append(output);
    const result = await chrome.runtime.sendMessage({ type: 'X_SUITE_AI', task: 'profile', input });
    if (disposed) return;
    output.textContent = result?.ok ? typeof result.result === 'string' ? result.result : JSON.stringify(result.result, null, 2) : `未完成：${result?.error || '请先配置 AI 提供方'}`;
  }
  function backupControls() {
    const row = el('div', null, 'reader-controls');
    row.append(button('导出当前账号 JSON', async () => {
      const result = await send('X_SUITE_READER_EXPORT');
      const blob = new Blob([JSON.stringify(result.backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob), a = el('a'); a.href = url; a.download = `x-reader-${result.backup.account}-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000); notice('备份已导出，包含当前账号私有备注');
    }));
    const file = el('input'); file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
    row.append(button('导入 JSON', () => file.click()), file);
    file.addEventListener('change', async () => {
      try {
        const f = file.files?.[0]; if (!f) return;
        if (f.size > C.LIMITS.bytes) throw new Error('备份文件超过容量限制');
        const raw = await f.text(), validated = C.validateBackup(raw, account || undefined);
        if (!window.confirm(`用备份替换 @${validated.account} 的阅读资料？将保留本次替换前的恢复副本。`)) return;
        const owner = account || validated.account;
        await send('X_SUITE_READER_IMPORT', { account: owner, backup: raw }); account = owner; await refresh(); notice('导入完成；需要时可恢复导入前副本');
      } catch (e) { notice(e.message, true); } finally { file.value = ''; }
    });
    if (state.hasRecovery) row.append(button('恢复导入前副本', async () => { if (window.confirm(`恢复 @${account} 的导入前副本？当前同账号阅读资料将被替换。`)) { await change('X_SUITE_READER_RESTORE'); notice('已恢复导入前副本'); } }));
    return row;
  }
  function notesPanel() {
    const section = card('私有备注与忽略账号', '仅对当前登录观察账号生效。忽略账号不进入本机洞察排序，也不接受关键词过滤。');
    const target = el('input'); target.placeholder = '目标账号 handle'; target.maxLength = 16; target.autocomplete = 'off'; target.setAttribute('aria-label', '备注目标账号');
    const note = el('textarea'); note.maxLength = 4000; note.placeholder = '本机私有备注'; note.setAttribute('aria-label', '本机私有备注');
    const ignore = el('input'); ignore.type = 'checkbox';
    const selector = el('select'); selector.setAttribute('aria-label', '已保存备注'); selector.append(new Option('选择已有备注', ''));
    for (const [h, value] of Object.entries(state.data.notes)) selector.append(new Option(`@${h}${value.ignored ? ' · 忽略' : ''}`, h));
    selector.addEventListener('change', () => { const n = state.data.notes[selector.value]; target.value = selector.value; note.value = n?.text || ''; ignore.checked = n?.ignored || false; });
    const owner = account;
    section.append(selector, field('账号', target), field('备注', note), field(' 忽略此账号', ignore), button('保存备注', () => change('X_SUITE_READER_NOTE', { account: owner, handle: target.value, text: note.value, ignored: ignore.checked })));
    return section;
  }
  function library() {
    const section = el('div');
    const controls = el('div', null, 'reader-controls'), tabs = el('div', null, 'reader-tabs');
    for (const [value, title] of [['all', '全部样本'], ['bookmarks', '我的收藏'], ['profiles', '资料变化']]) { const b = button(title, () => { libraryMode = value; render(); }); b.setAttribute('aria-pressed', String(value === libraryMode)); tabs.append(b); }
    const search = el('input'); search.placeholder = '搜索正文或账号'; search.value = query; search.maxLength = 200; search.setAttribute('aria-label', '搜索本机素材');
    search.addEventListener('input', () => { query = search.value; const old = section.querySelector('.reader-results'); old?.replaceWith(results()); });
    controls.append(tabs, search); section.append(controls, results(), el('div', null, 'reader-section'), notesPanel()); return section;
    function results() {
      const grid = el('div', null, 'reader-grid reader-results'), q = query.toLocaleLowerCase();
      if (libraryMode === 'profiles') {
        const profiles = Object.values(state.data.profiles).filter(p => !q || p.current.handle.includes(q) || (p.current.name || '').toLowerCase().includes(q));
        for (const p of profiles) {
          const c = card(`@${p.current.handle}`, p.current.bio || '未观察到简介');
          c.append(el('div', `首次观察 ${date(p.firstSeenAt)} · 最近观察 ${date(p.lastSeenAt)}`, 'reader-meta'));
          for (const [key, title] of [['name', '名称'], ['location', '地区'], ['followers', '粉丝'], ['following', '关注']]) if (Object.hasOwn(p.current, key)) c.append(el('div', `${title}：${p.current[key]}（观察于 ${date(p.fieldsAt[key])}）`, 'reader-muted'));
          const history = p.history.map(h => `${date(h.at)}\n${Object.entries(h.changes).map(([k, v]) => `${k}: ${v.before} → ${v.after}`).join('\n')}`).join('\n\n');
          c.append(el('p', history || '首次观察仅建立基线；未读到的字段不视为删除。', 'reader-profile-history'), button('AI 分析此作者', () => analyzeProfile(p.current.handle, c)), blockButton(p.current.handle)); grid.append(c);
        }
        if (!profiles.length) grid.append(empty('尚无个人资料。打开 X 个人主页，再点“采集已加载”建立第一份记录。'));
      } else {
        const posts = state.data.posts.filter(p => (libraryMode !== 'bookmarks' || p.bookmarked) && (!q || `${p.handle} ${p.text}`.toLocaleLowerCase().includes(q)));
        for (const p of posts) grid.append(postCard(p));
        if (!posts.length) grid.append(empty('还没有符合条件的样本。可在 X 帖子旁点“收藏”，或手动采集已加载页面。'));
      }
      return grid;
    }
  }
  function insightView() {
    const section = el('div'), data = state.data, info = C.insights(data);
    const kpis = el('div', null, 'reader-kpis');
    for (const [n, title] of [[info.sampleCount, '本机帖子样本'], [info.authorCount, '观察到的作者'], [info.captures, '保留的采集记录']]) { const d = el('div', title); d.prepend(el('strong', String(n))); kpis.append(d); }
    section.append(kpis, el('div', `最近成功采集：${date(info.lastCapturedAt)}。热门按已读到的点赞、转帖、回复小计排序，缺失字段未计入，可能低估。互动机会仅比较近 7 天三项计数都已读到的样本，不代表推荐质量或全站排名。`, 'reader-notice'));
    if (focusedId) { const p = data.posts.find(p => p.id === focusedId); if (p) { section.append(el('h3', '当前选择的帖子'), postCard(p, { ai: true })); } }
    const tabs = el('div', null, 'reader-tabs');
    for (const [value, title] of [['popular', '样本热门'], ['opportunities', '互动机会'], ['activity', '作者观察'], ['review', '低活跃复查']]) { const b = button(title, async () => { insightMode = value; render(); if (value === 'review') await loadReview(); }); b.setAttribute('aria-pressed', String(value === insightMode)); tabs.append(b); }
    section.append(tabs); const grid = el('div', null, 'reader-grid reader-section');
    if (insightMode === 'review') {
      section.append(reviewView());
    } else if (insightMode === 'activity') {
      for (const a of info.activity) {
        const c = card(`@${a.handle}`, `${a.count} 条本机样本\n已观察最后发帖：${date(a.latestPostAt)}\n${a.status === 'insufficient' ? '样本不足，无法判断活跃程度。' : '仅记录样本中最后一次发帖，不判定为幽灵账号。'}`);
        c.append(button('AI 分析此作者', () => analyzeProfile(a.handle, c)), blockButton(a.handle)); grid.append(c);
      }
      if (!info.activity.length) grid.append(empty('尚无可分析样本。'));
    } else { for (const p of info[insightMode]) grid.append(postCard(p, { ai: true })); if (!info[insightMode].length) grid.append(empty('没有足够的已读互动数或符合日期范围的样本；互动机会要求三项计数都已读到。')); }
    section.append(grid, el('p', 'AI 分析会把所选作者的有限样本发送给你配置的提供方；请先在 AI 设置中选择自带 API 或本机服务。twscrape 尚未接入，本页数据全部来自手动页面采集。', 'reader-muted')); return section;
  }
  function reviewView() {
    const section = el('div'), months = el('select'); months.setAttribute('aria-label', '低活跃复查月份阈值');
    for (const m of [1, 2, 3, 6, 12]) months.append(new Option(`${m} 个月`, String(m))); months.value = String(reviewMonths);
    months.addEventListener('change', () => { reviewMonths = Number(months.value); loadReview(); });
    section.append(field('已观察最后发帖早于', months), el('p', '仅用本机保存的最后发帖时间筛选待复查候选，不表示对方实际失活。缺时间、时间异常或没有帖子样本永远是未知；请打开 X 复查。忽略名单已排除。', 'reader-notice'));
    if (reviewLoading) { section.append(empty('正在只读核对当前账号的本机关系列表…')); return section; }
    if (!reviewResult) { section.append(empty('复查数据暂不可用，请刷新本机数据重试。')); return section; }
    const r = reviewResult.review;
    section.append(el('p', `${reviewResult.relationReason}\n${r.source === 'following-observations' ? `本机关系列表观察时间：${date(r.relationObservedAt)}；${r.missingHandles} 个缺少 handle 的关系对象无法关联。` : '这些作者未必是你关注的人，本页不覆盖关注全量。'}\n阈值：${date(r.cutoff)}；范围 ${r.total} 人，候选 ${r.candidates.length} 人，未知 ${r.unknown.length} 人，较新样本 ${r.recentCount} 人。`, 'reader-muted'));
    for (const [title, rows, unknown] of [['待复查候选（仅本机样本）', r.candidates, false], ['未知（无样本或时间不完整）', r.unknown, true]]) {
      section.append(el('h3', title)); const list = el('div', null, 'reader-grid');
      for (const a of rows.slice(0, 200)) {
        const c = card(`@${a.handle}`, `${a.count} 条本机样本${a.relation ? ' · 本机曾观察到关注关系' : ''}\n已观察最后发帖：${date(a.latestPostAt)}\n${unknown ? '无法判断活跃程度，不计入低活跃候选。' : '已观察最后发帖早于阈值，需打开 X 核实更新。'}`);
        const link = el('a', '打开 X 资料复查'); link.href = `https://x.com/${a.handle}`; link.target = '_blank'; link.rel = 'noopener noreferrer';
        const actions = el('div', null, 'reader-actions'); actions.append(link, blockButton(a.handle)); c.append(actions); list.append(c);
      }
      if (!rows.length) list.append(empty(unknown ? '此范围暂没有未知对象。' : '此阈值下没有待复查候选。'));
      section.append(list); if (rows.length > 200) section.append(el('p', `共 ${rows.length} 人，本页显示前 200 人。`, 'reader-muted'));
    }
    section.append(el('p', '屏蔽辅助只打开 X 原生确认，最后一步需要你在 X 确认或取消；不会批量屏蔽或取关。', 'reader-muted'));
    return section;
  }
  function filtersView() {
    const section = el('div'), settings = state.data.settings, c = card('关键词过滤', '默认关闭；只影响当前页面显示，不删除帖子、不屏蔽或取关任何账号。设置按登录观察账号隔离。');
    const enabled = el('input'); enabled.type = 'checkbox'; enabled.checked = settings.enabled;
    const mode = el('select'); for (const [v, title] of [['collapse', '折叠'], ['hide', '隐藏正文（保留恢复按钮）'], ['mark', '标记']]) mode.append(new Option(title, v)); mode.value = settings.mode;
    const keywords = el('textarea'); keywords.maxLength = 8000; keywords.value = settings.keywords.join('\n'); keywords.placeholder = '每行一个关键词，最多 100 个';
    const whitelist = el('textarea'); whitelist.maxLength = 1600; whitelist.value = settings.whitelist.join('\n'); whitelist.placeholder = '每行一个账号，不含 @';
    const owner = account;
    c.append(field(' 开启过滤', enabled), field('显示方式', mode), field('关键词', keywords), field('白名单（优先放行）', whitelist), button('保存过滤设置', async () => {
      await change('X_SUITE_READER_SETTINGS', { account: owner, settings: { enabled: enabled.checked, mode: mode.value, keywords: keywords.value.split('\n').map(s => s.trim()).filter(Boolean), whitelist: whitelist.value.split('\n').map(s => s.trim()).filter(Boolean) } }); notice('已保存；X 页面将自动更新显示');
    }, true), button('关闭并恢复显示', async () => { await change('X_SUITE_READER_SETTINGS', { account: owner, settings: { ...settings, enabled: false } }); notice('已关闭当前账号过滤'); }));
    section.append(c, el('h3', '最近拦截记录'), el('p', '“在 X 打开屏蔽确认”会核对所选观察账号与 X 当前登录账号，并停在原生最终确认；请在 X 自行确认或取消。关键词过滤本身不会屏蔽账号。', 'reader-muted')); const list = el('div', null, 'reader-grid');
    for (const item of state.data.intercepts) { const entry = card(`@${item.handle}`, `命中“${item.keyword}” · ${date(item.at)}`); const a = el('a', '打开原帖'); a.href = item.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; const actions = el('div', null, 'reader-actions'); actions.append(a, blockButton(item.handle)); entry.append(actions); list.append(entry); }
    if (!state.data.intercepts.length) list.append(empty('暂无拦截记录。')); section.append(list); return section;
  }
  function render() {
    if (disposed || !state) return;
    const head = el('header', null, 'reader-head'), title = { library: '本机素材库', insights: '样本洞察', filters: '阅读过滤' }[view] || '本机素材库';
    head.append(el('h2', title));
    const scope = el('select'); scope.setAttribute('aria-label', '登录观察账号');
    if (!state.accounts.length) scope.append(new Option('尚未观察账号', ''));
    for (const owner of state.accounts) scope.append(new Option(`观察账号 @${owner}`, owner)); scope.value = account || '';
    scope.addEventListener('change', () => { account = scope.value || null; query = ''; reviewSeq++; reviewResult = null; reviewLoading = false; refresh().catch(e => notice(e.message, true)); }); head.append(scope);
    const controls = el('div', null, 'reader-controls'); controls.append(button('采集最近 X 页已加载内容', async () => { const r = await send('X_SUITE_READER_SCAN_ACTIVE'); account = r.account; await refresh(); notice(`已保存 ${r.count} 条样本；没有滚动或获取未加载内容`); }, true), button('刷新本机数据', refresh));
    wrapper.replaceChildren(head, el('p', '手动采集你已经打开的页面。数据和私有备注按登录观察账号分开保存；列表样本不用于推断谁取关了你。', 'reader-muted'), controls, status);
    if (!state.data) wrapper.append(empty('先打开并登录 X，点帖子旁“收藏”或“采集已加载”。首次采集后会建立账号资料空间。'), backupControls());
    else { wrapper.append(view === 'insights' ? insightView() : view === 'filters' ? filtersView() : library()); if (view === 'library') wrapper.append(backupControls(), el('p', '容量：每账号最多 300 帖、100 份作者资料、200 个备注；保留最近 60 次采集与 100 条拦截记录。到达帖子上限时优先保留收藏。备份不包含 AI 凭证或关系管理数据。', 'reader-muted')); }
  }
  const storageChanged = (changes, area) => { if (area !== 'local' || !changes['xSuite.reader.v1'] || refreshTimer || disposed) return; refreshTimer = setTimeout(() => { refreshTimer = null; refresh().catch(e => notice(e.message, true)); }, 500); };
  chrome.storage.onChanged.addListener(storageChanged);
  refresh().catch(e => { wrapper.replaceChildren(status); notice(e.message, true); });
  return { dispose() { disposed = true; requestSeq++; reviewSeq++; clearTimeout(refreshTimer); chrome.storage.onChanged.removeListener(storageChanged); wrapper.remove(); } };
}
