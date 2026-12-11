const filters = [
  ['review', '待复核'], ['adult', '疑似成人内容'], ['inactive', '疑似长期停更'],
  ['old', '仅见旧帖'], ['unknown', '活跃度未知'], ['all', '全部关注']
];
const date = time => new Date(time).toLocaleDateString('zh-CN');

export function mountFollowing(root, {api = globalThis.chrome} = {}) {
  const doc = root.ownerDocument;
  const el = (tag, text, cls) => {
    const node = doc.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  function link(text, url) {
    const a = el('a', text);
    a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  }
  let viewer, group = 'review', page = 0, ticket = 0, timer, rendered = '';
  const panel = el('section', null, 'panel follow-audit');
  const toolbar = el('div', null, 'audit-controls');
  const owner = el('select'), days = el('select');
  function field(label, input) {
    const wrap = el('label', label);
    wrap.append(input); return wrap;
  }
  for (const n of [30, 90, 180, 365]) days.add(new Option(n + ' 天', String(n)));
  days.value = '90';
  const go = link('去 X 查看关注列表', 'https://x.com/home');
  const refresh = el('button', '刷新', 'secondary');
  toolbar.append(field('观察账号', owner), field('停更时长', days), go, refresh);
  const bar = el('div', null, 'audit-filters');
  bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '体检结果筛选');
  const buttons = new Map(filters.map(([key, label]) => {
    const button = el('button', label, 'secondary');
    button.onclick = () => { group = key; page = 0; void load(); };
    bar.append(button); return [key, button];
  }));
  const status = el('p', '', 'audit-status'); status.setAttribute('role', 'status');
  const list = el('ul', null, 'audit-list'), pager = el('div', null, 'audit-pager');
  const prev = el('button', '上一页', 'secondary'), next = el('button', '下一页', 'secondary');
  const position = el('span');
  prev.onclick = () => { page--; void load(); }; next.onclick = () => { page++; void load(); };
  pager.append(prev, position, next); pager.hidden = true;
  const help = el('details'); help.append(el('summary', '判定依据与取关方式'),
    el('p', '成人内容线索取自公开简介的关键词，或近 90 天帖子里的成人媒体标记。普通敏感提示、单独的「18+」都不会触发。'),
    el('p', '停更候选依据最近 7 天读到的资料：注册已满所选时长且公开帖子为零、主页首屏最新可见帖子早于阈值，或跨越所选时长的帖子数相同。仅见旧帖可打开主页补充证据。点「查近期发言」可在 X 搜索该账号的帖子和回复。搜索结果受可见范围限制。'),
    el('p', '点「核对主页」，确认账号后可在 X 点「正在关注」并确认取关。重新打开主页或刷新 X 后，本机读到新的关注状态就会更新。特别关注和关系库保护中的账号只列在「全部关注」。'));
  panel.append(el('p', '先在 X 翻看自己的关注列表。回到这里查看入选依据，再到对方主页决定是否取关。'), toolbar, bar, status, list, pager, help);
  root.replaceChildren(panel);
  function row(r) {
    const item = el('li', null, 'audit-row'), identity = el('div');
    identity.append(el('strong', r.name), el('small', r.handle ? '@' + r.handle : '账号 ID ' + r.id));
    const evidence = el('div', null, 'audit-evidence');
    if (r.protection) evidence.append(el('b', r.protection));
    for (const reason of r.reasons) evidence.append(el('div', reason));
    if (r.activity === 'unknown') evidence.append(el('div', '发帖证据不足'));
    if (r.activity === 'recent') evidence.append(el('div', '所选时段内见过新帖'));
    const dates = ['关注关系记录于 ' + date(r.followAt)];
    if (r.latest) dates.push('最近可见发帖 ' + date(r.latest));
    if (r.bioAt) dates.push('简介记录于 ' + date(r.bioAt));
    evidence.append(el('small', dates.join(' · ')));
    if (r.handle && ['old', 'inactive', 'unknown'].includes(r.activity)) {
      const cutoff = new Date(Date.now() - Number(days.value) * 86400000).toISOString().slice(0, 10);
      const query = new URLSearchParams({q: 'from:' + r.handle + ' since:' + cutoff, f:'live'});
      evidence.append(link('查近 ' + days.value + ' 天发言', 'https://x.com/search?' + query));
    }
    if (r.adultId) evidence.append(link('查看标记原帖', 'https://x.com/i/status/' + r.adultId));
    const open = link('核对主页', 'https://x.com/i/user/' + r.id);
    open.setAttribute('aria-label', '核对 ' + (r.handle ? '@' + r.handle : r.name) + ' 的主页');
    item.dataset.id = r.id;
    item.append(identity, evidence, open);
    return item;
  }
  async function load(background = false) {
    const current = ++ticket;
    const activeRow = doc.activeElement?.closest('.audit-row')?.dataset.id;
    const activeHref = activeRow ? doc.activeElement.href : null;
    if (!background) {
      rendered = '';
      status.textContent = '正在读取本机记录…';
      pager.hidden = true;
      list.replaceChildren();
    }
    for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(key === group));
    try {
      const response = await api.runtime.sendMessage({type: 'X_SUITE_FOLLOWING_AUDIT', viewer, group, days: Number(days.value), page});
      if (current !== ticket) return;
      if (!response?.ok) throw Error(response?.error || '扩展暂时无响应');
      const a = response.audit;
      const signature = JSON.stringify(a);
      if (background && signature === rendered) return;
      rendered = signature;
      const accountsKey = JSON.stringify([a.accounts, !!a.viewer]);
      if (owner.dataset.accounts !== accountsKey) {
        owner.replaceChildren();
        if (!a.viewer) owner.add(new Option(a.accounts.length ? '请选择观察账号' : '等待识别 X 账号', ''));
        for (const h of a.accounts) owner.add(new Option('@' + h, h));
        owner.dataset.accounts = accountsKey;
      }
      owner.value = a.viewer || '';
      go.href = a.viewer ? 'https://x.com/' + a.viewer + '/following' : 'https://x.com/home';
      go.textContent = a.viewer ? '去 X 查看关注列表' : '打开 X';
      for (const [key, label] of filters) buttons.get(key).textContent = label + ' ' + a.counts[key];
      page = a.page;
      list.replaceChildren(...a.rows.map(row));
      if (activeRow && doc.activeElement === doc.body) {
        const anchor = [...list.querySelectorAll('a')].find(a => a.href === activeHref);
        (anchor || buttons.get(group)).focus({preventScroll:true});
      }
      if (!a.viewer) status.textContent = a.accounts.length ? '选择要体检的 X 账号。' : '请在 X 登录并打开自己的关注列表，然后回来刷新。';
      else if (!a.counts.all) status.textContent = '@' + a.viewer + ' 暂无已确认的关注记录。在 X 打开关注列表向下翻，再回来刷新。';
      else status.textContent = '@' + a.viewer + ' 已记录 ' + a.counts.all + ' 个关注账号。' + (a.rows.length ? '当前筛选共 ' + a.counts[group] + ' 个。' : '当前筛选暂无匹配。');
      pager.hidden = !a.lastPage; prev.disabled = !page; next.disabled = page === a.lastPage;
      position.textContent = (page + 1) + ' / ' + (a.lastPage + 1);
    } catch (err) {
      if (current !== ticket) return;
      rendered = ''; list.replaceChildren(); pager.hidden = true;
      status.textContent = '读取失败，请刷新重试。' + (err.message || '');
    }
  }
  owner.onchange = () => { viewer = owner.value || undefined; page = 0; void load(); };
  days.onchange = () => { page = 0; void load(); }; refresh.onclick = () => void load();
  const visible = () => { if (doc.visibilityState === 'visible') void load(); };
  const onStorage = (changes, area) => {
    if (area !== 'local' || doc.hidden || !changes['xSuite.growth.v1'] && !changes['blue-friends:last-profile']) return;
    clearTimeout(timer); timer = setTimeout(() => void load(true), 350);
  };
  api.storage.onChanged.addListener(onStorage);
  doc.addEventListener('visibilitychange', visible);
  void load();
  return {dispose() { ticket++; clearTimeout(timer); api.storage.onChanged.removeListener(onStorage); doc.removeEventListener('visibilitychange', visible); }};
}
