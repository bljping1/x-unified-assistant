const MESSAGE = 'X_SUITE_INTERACTIONS_RANKING_GET';
const STORAGE_KEY = 'xSuite.interactions.v1';
const TYPE_LABELS = { like: '赞', reply: '回复', repost: '转帖', quote: '引用' };
const countText = value => Number.isSafeInteger(value) && value >= 0 ? value.toLocaleString('zh-CN') : '未知';
const dateText = value => Number.isSafeInteger(value) && value >= 0 ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '未知';

export function mountInteractionRanking(root, { api = globalThis.chrome } = {}) {
  const doc = root.ownerDocument || globalThis.document;
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  if (!doc.querySelector('[data-interaction-ranking-css]')) {
    const link = el('link'); link.rel = 'stylesheet'; link.href = new URL('./interaction-ranking.css', import.meta.url).href;
    link.dataset.interactionRankingCss = 'true'; doc.head.append(link);
  }
  let disposed = false, ticket = 0, accountId, page = 0, current = null;
  const listeners = [];
  const listen = (node, type, callback) => { node.addEventListener(type, callback); listeners.push(() => node.removeEventListener(type, callback)); };
  const shell = el('section', 'interaction-ranking-view');
  const heading = el('header', 'ir-heading');
  heading.append(el('p', 'eyebrow', '本机样本'), el('h2', '', '互动排名'),
    el('p', '', '本机已观察记录，不是完整 X 历史；未知不等于 0。'));
  const controls = el('div', 'ir-controls');
  function select(label, name, options) {
    const field = el('label', '', label), input = el('select'); input.setAttribute('aria-label', name);
    for (const [value, text] of options) { const option = el('option', '', text); option.value = value; input.append(option); }
    input.value = options[0]?.[0] || ''; field.append(input); controls.append(field); return input;
  }
  const accounts = select('观察账号（本机记录）', '互动排名观察账号', []);
  const direction = select('排序', '互动排名排序', [['both', '双向合计'], ['outgoing', '我给他'], ['incoming', '他给我']]);
  const window = select('首次记录窗口', '互动排名首次记录窗口', [['all', '全部记录'], ['7', '近 7 天'], ['30', '近 30 天'], ['90', '近 90 天']]);
  const refresh = el('button', 'ir-refresh', '刷新本机记录'); refresh.type = 'button'; controls.append(refresh);
  const observer = el('p', 'ir-observer');
  const note = el('details', 'ir-boundary');
  note.append(el('summary', '', '统计口径'), el('p', '', '每个“行为账号 → 对方账号 + 类型 + 帖子”只计一次，重复浏览不累加；明确观察到取消点赞或转帖后，不再计入有效次数。回复与引用仅按已观察到的帖子记录，删除后若没有明确新证据可能仍保留。'),
    el('p', '', '时间窗口按本机首次记录时间筛选，不是互动实际发生时间。取消后重新点赞同一帖仍是同一记录；“最近互动观察”是最近核对时间。'),
    el('p', '', '赞、回复、转帖、引用均为本机样本。未观察到某方向或类型显示“未知”，不代表全 X 为 0；差值仅在双向都有记录时计算。这里只读取本机记录，不抓取历史或执行账号操作。'));
  const status = el('p', 'ir-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const coverage = el('p', 'ir-coverage');
  const results = el('div', 'ir-results');
  const pager = el('div', 'ir-pager'), previous = el('button', '', '上一页'), next = el('button', '', '下一页'), pageLabel = el('span');
  previous.type = next.type = 'button'; pager.append(previous, pageLabel, next);
  shell.append(heading, controls, observer, note, status, coverage, results, pager); root.replaceChildren(shell);
  function message(text, error = false) { if (!disposed) { status.textContent = text; status.classList.toggle('is-error', error); } }
  function setBusy(busy) { refresh.disabled = busy; results.setAttribute('aria-busy', String(busy)); previous.disabled = busy || !current || current.page <= 0; next.disabled = busy || !current || (current.page + 1) * current.pageSize >= current.total; }
  function countsCell(values, total) {
    const cell = el('td', 'ir-count'); cell.append(el('strong', '', countText(total)));
    cell.append(el('small', '', Object.entries(TYPE_LABELS).map(([kind, name]) => `${name} ${countText(values?.[kind])}`).join(' · ')));
    return cell;
  }
  function render(data) {
    current = data; accountId = data.account?.accountId; page = data.page;
    const accountLabel = account => {
      const conflict = account.handle && data.accounts.filter(a => a.handle === account.handle).length > 1;
      return account.handle ? '@' + account.handle + (conflict ? ` · ID ${account.accountId}` : '') : 'ID ' + account.accountId;
    };
    accounts.replaceChildren();
    for (const a of data.accounts) { const option = el('option', '', accountLabel(a)); option.value = a.accountId; accounts.append(option); }
    if (!data.accounts.length) { const option = el('option', '', '暂无本机观察账号'); option.value = ''; accounts.append(option); }
    accounts.value = accountId || ''; accounts.disabled = !data.accounts.length;
    observer.textContent = data.account ? `观察账号：${accountLabel(data.account)}（本机记录，不代表当前 X 登录身份）` : '尚无互动观察记录。';
    const c = data.coverage;
    coverage.textContent = `${data.total} 个有互动记录的对象 · 记录起点：${dateText(data.account?.firstObservedAt)} · 最近采集：${dateText(data.account?.updatedAt)}。仅覆盖已加载页面提供的证据。` +
      (c.unknownTimeEvents ? ` ${c.unknownTimeEvents} 条记录缺少有效起点，仅可在“全部记录”查看。` : '') +
      (c.capacityReached || c.truncated ? ' 曾达到采集容量或截断范围，覆盖不完整。' : '') +
      (c.invalidEvents ? ` ${c.invalidEvents} 条异常记录已跳过。` : '');
    if (!data.rows.length) {
      results.replaceChildren(el('p', 'ir-empty', data.accounts.length ?
        '所选账号和窗口内暂无互动排名。可切换“全部记录”查看较早样本；浏览 X 并加载含明确互动状态的帖子后，本机才会有观察记录。普通浏览不保证产生互动证据。' :
        '先在 X 正常浏览并加载帖子。页面出现明确的赞、回复、转帖或引用证据后，这里会形成排名；不会自动补抓历史，也不会自动互动。'));
    } else {
      const table = el('table', 'ir-table'), caption = el('caption', '', '本机已观察、当前仍有效的互动排名（未知不等于零）');
      const head = el('thead'), labels = el('tr');
      for (const label of ['排名', '作者', '我 → 他', '他 → 我', '双向合计', '差值（我 − 他）', '最近互动观察']) { const th = el('th', '', label); th.scope = 'col'; labels.append(th); }
      head.append(labels); const body = el('tbody');
      for (const row of data.rows) {
        const tr = el('tr'); tr.dataset.targetId = row.targetId;
        const author = el('td', 'ir-author');
        if (/^[A-Za-z0-9_]{1,15}$/.test(row.handle || '') && !row.handleConflict) {
          const link = el('a', '', '@' + row.handle); link.href = 'https://x.com/' + row.handle; link.target = '_blank'; link.rel = 'noopener noreferrer'; author.append(link);
        } else author.append(el('strong', '', row.handle ? '@' + row.handle + '（用户名有冲突）' : '用户名未知'));
        if (!row.handle || row.handleConflict) author.append(el('small', '', 'ID ' + row.targetId));
        const difference = Number.isSafeInteger(row.difference) ? (row.difference > 0 ? '+' : '') + row.difference : '未知';
        tr.append(el('td', 'ir-rank', String(row.rank)), author, countsCell(row.outgoing, row.outgoingTotal), countsCell(row.incoming, row.incomingTotal), el('td', 'ir-total', countText(row.total)), el('td', 'ir-difference', difference), el('td', 'ir-last', dateText(row.lastObservedAt)));
        body.append(tr);
      }
      table.append(caption, head, body); results.replaceChildren(table);
    }
    pager.hidden = data.total <= data.pageSize;
    pageLabel.textContent = `第 ${data.page + 1} / ${Math.max(1, Math.ceil(data.total / data.pageSize))} 页`;
  }
  async function load() {
    if (disposed) return;
    const request = ++ticket; setBusy(true); message('正在读取本机互动记录…');
    try {
      if (!api?.runtime?.sendMessage) throw Error('扩展后台不可用，请从 X 统一助手打开此页');
      const response = await api.runtime.sendMessage({ type: MESSAGE, ...(accountId ? { accountId } : {}), windowDays: window.value === 'all' ? 'all' : Number(window.value), sort: direction.value, page });
      if (disposed || request !== ticket) return;
      const data = response?.data;
      if (response?.ok !== true || !data || !Array.isArray(data.accounts) || !Array.isArray(data.rows) || !data.coverage || !Number.isSafeInteger(data.total) || !Number.isSafeInteger(data.page) || data.pageSize !== 50) throw Error(response?.error || '互动排名数据暂不可用');
      render(data); message('本机记录已更新；没有发起历史抓取或账号操作。');
    } catch (error) { if (!disposed && request === ticket) message(`读取失败，已有结果保留：${error.message}`, true); }
    finally { if (!disposed && request === ticket) setBusy(false); }
  }
  listen(accounts, 'change', () => { accountId = accounts.value || undefined; page = 0; void load(); });
  listen(direction, 'change', () => { page = 0; void load(); });
  listen(window, 'change', () => { page = 0; void load(); });
  listen(refresh, 'click', () => { void load(); });
  listen(previous, 'click', () => { if (page > 0) { page--; void load(); } });
  listen(next, 'click', () => { if (current && (page + 1) * current.pageSize < current.total) { page++; void load(); } });
  const changed = (changes, area) => { if (!disposed && area === 'local' && changes?.[STORAGE_KEY]) void load(); };
  api?.storage?.onChanged?.addListener(changed);
  void load();
  return { dispose() { disposed = true; ticket++; for (const remove of listeners) remove(); api?.storage?.onChanged?.removeListener(changed); } };
}
