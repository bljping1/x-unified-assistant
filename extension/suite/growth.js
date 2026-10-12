// 我的成长看板 + 圈内榜：只读本机记录，不发请求。
const MESSAGE = 'X_SUITE_GROWTH_GET', KEY = 'xSuite.growth.v1';
export const BOARD_LABELS = { posts: '发帖最多', speed: '流速最快', engage: '互动最多', growth: '涨粉最快' };
export const TIER_LABELS = { all: '全部粉丝量', s: '1千以下', m: '1千–1万', l: '1万–10万', xl: '10万以上' };
const WINDOWS = [[1, '今日'], [7, '近 7 天'], [30, '近 30 天']];
export function compact(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n), sign = n < 0 ? '-' : '';
  if (a >= 1e8) return sign + (a / 1e8).toFixed(a >= 1e9 ? 0 : 1).replace(/\.0$/, '') + '亿';
  if (a >= 1e4) return sign + (a / 1e4).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, '') + '万';
  return sign + Math.round(a).toLocaleString('zh-CN');
}
export function change(now, before) {
  if (!Number.isFinite(now) || !Number.isFinite(before) || before <= 0) return null;
  return Math.round((now - before) / before * 100);
}
const CSS = `
.growth{display:grid;gap:16px}.growth-tabs{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.growth-tabs button{background:#fff;color:var(--ink);border:1px solid var(--line)}.growth-tabs button[aria-pressed=true]{background:var(--ink);color:#fff;border-color:var(--ink)}
.growth-tabs .spacer{flex:1}.growth-tabs select{min-width:120px}.growth-note{margin:0;font-size:12px;color:var(--muted)}
.growth-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}.growth-card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 16px}.growth-card span{font-size:12px;color:var(--muted)}.growth-card b{display:block;font-size:24px;margin:6px 0 2px;font-variant-numeric:tabular-nums}.growth-card small{font-size:12px;color:var(--muted)}.growth-card .up{color:#14866d}.growth-card .down{color:#c0392b}
.growth-panel{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px}.growth-panel h3{margin:0 0 10px}.growth-chart svg{width:100%;height:auto;display:block}.growth-legend{display:flex;gap:14px;font-size:12px;color:var(--muted);margin-top:6px}.growth-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.growth-top{list-style:none;margin:0;padding:0}.growth-top li{display:flex;gap:12px;justify-content:space-between;padding:9px 0;border-bottom:1px solid #edf1f5;font-size:13px}.growth-top li:last-child{border:0}.growth-top a{overflow-wrap:anywhere}
.growth-table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}.growth-table th,.growth-table td{padding:10px 8px;border-bottom:1px solid #edf1f5;text-align:left;font-size:13px}.growth-table th{color:var(--muted);font-weight:600;font-size:12px}.growth-table tr.me{background:#eef4ff}.growth-table td.num{text-align:right}.growth-table th.num{text-align:right}.growth-table small{color:var(--muted);display:block}
.growth-me{display:flex;gap:10px;align-items:center;background:#eef4ff;border-radius:10px;padding:10px 14px;font-size:13px}.growth-empty{padding:26px;text-align:center;color:var(--muted);line-height:1.9}
.growth-wrap{overflow:auto}
@media(max-width:720px){.growth-table{min-width:560px}}`;

export function trendSvg(trend, doc = document) {
  const W = 960, H = 200, P = 28, ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '近 30 天粉丝与浏览趋势');
  const node = (tag, attrs) => { const n = doc.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); svg.append(n); return n; };
  const n = trend.length, step = (W - P * 2) / Math.max(1, n - 1), maxV = Math.max(1, ...trend.map(d => d.views));
  node('line', { x1: P, x2: W - P, y1: H - P, y2: H - P, stroke: '#dce5ec' });
  trend.forEach((d, i) => {
    if (!d.views) return; const h = (H - P * 2) * d.views / maxV;
    const r = node('rect', { x: P + i * step - 5, y: H - P - h, width: 10, height: h, rx: 2, fill: '#c9dafc' });
    const t = doc.createElementNS(ns, 'title'); t.textContent = `${d.date} 发帖浏览 ${compact(d.views)}`; r.append(t);
  });
  const known = trend.map((d, i) => [i, d.followers]).filter(([, f]) => f != null);
  if (known.length) {
    const lo = Math.min(...known.map(k => k[1])), hi = Math.max(...known.map(k => k[1])), span = Math.max(1, hi - lo);
    const pts = known.map(([i, f]) => `${(P + i * step).toFixed(1)},${(H - P - (H - P * 2) * (hi === lo ? .5 : (f - lo) / span)).toFixed(1)}`);
    node('polyline', { points: pts.join(' '), fill: 'none', stroke: '#2361ec', 'stroke-width': 2.5, 'stroke-linejoin': 'round' });
    const [lx, ly] = pts[pts.length - 1].split(','); node('circle', { cx: lx, cy: ly, r: 3.5, fill: '#2361ec' });
    const label = node('text', { x: W - P, y: 14, 'text-anchor': 'end', 'font-size': 11, fill: '#627386' }); label.textContent = `粉丝 ${compact(lo)} – ${compact(hi)}`;
  }
  const first = node('text', { x: P, y: H - 8, 'font-size': 11, fill: '#8495a5' }); first.textContent = trend[0]?.date.slice(5) || '';
  const last = node('text', { x: W - P, y: H - 8, 'font-size': 11, fill: '#8495a5', 'text-anchor': 'end' }); last.textContent = trend[n - 1]?.date.slice(5) || '';
  return svg;
}

export function mountGrowth(root, { api = globalThis.chrome, initial = 'mine' } = {}) {
  const doc = root.ownerDocument || document;
  if (!doc.querySelector('style[data-growth-css]')) { const s = doc.createElement('style'); s.dataset.growthCss = 'true'; s.textContent = CSS; doc.head.append(s); }
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  let tab = initial === 'circle' ? 'circle' : 'mine', days = 7, board = 'posts', tier = 'all', viewer, ticket = 0, disposed = false, refreshTimer;
  const shell = el('section', 'growth'), bar = el('div', 'growth-tabs'), body = el('div', 'growth'), status = el('p', 'growth-note');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const tabButtons = [['mine', '我的成长'], ['circle', '圈内榜']].map(([k, t]) => { const b = el('button', '', t); b.type = 'button'; b.dataset.tab = k; b.onclick = () => { const view = doc.defaultView, hash = '#' + (k === 'mine' ? 'growth' : 'circle'); if (view && /^#(growth|circle)$/.test(view.location.hash) && view.location.hash !== hash) view.location.hash = hash; else { tab = k; load(); } }; return b; });
  const windowSelect = el('select'); windowSelect.setAttribute('aria-label', '时间范围');
  for (const [v, t] of WINDOWS) { const o = el('option', '', t); o.value = String(v); windowSelect.append(o); }
  windowSelect.value = '7'; windowSelect.onchange = () => { days = Number(windowSelect.value); load(); };
  const accountSelect = el('select'); accountSelect.setAttribute('aria-label', '账号'); accountSelect.hidden = true; accountSelect.onchange = () => { viewer = accountSelect.value; load(); };
  bar.append(...tabButtons, el('span', 'spacer'), accountSelect, windowSelect);
  shell.append(bar, status, body); root.replaceChildren(shell);
  function card(title, value, detail, delta) {
    const c = el('div', 'growth-card'); c.append(el('span', '', title), el('b', '', value));
    const small = el('small', '', detail || ''); if (delta != null) { const d = el('span', delta >= 0 ? 'up' : 'down', `${delta >= 0 ? '↑' : '↓'}${Math.abs(delta)}% `); small.prepend(d); }
    c.append(small); return c;
  }
  function empty(text) { const e = el('div', 'growth-empty'); for (const line of text.split('\n')) e.append(el('div', '', line)); return e; }
  function accounts(list, current) {
    accountSelect.replaceChildren(); accountSelect.hidden = list.length < 2;
    for (const a of list) { const o = el('option', '', '@' + a.handle); o.value = a.handle; accountSelect.append(o); }
    if (current) accountSelect.value = current;
  }
  function renderMine(g) {
    const wlabel = WINDOWS.find(w => w[0] === days)[1];
    if (!g.handle) return body.replaceChildren(empty('还没有本机成长记录。\n打开 X，刷一下首页并进入你自己的主页，数据会自动开始积累。'));
    const t = g.totals, p = g.previous, f = g.followers;
    const cards = el('div', 'growth-cards');
    cards.append(
      card('粉丝', compact(f?.current), f?.delta == null ? '变化：需要至少两天的记录' : `${wlabel} ${f.delta >= 0 ? '+' : ''}${compact(f.delta)}${f.partial ? '（从首次记录起）' : ''}`),
      card('发帖浏览', compact(t.views), `${wlabel}发布的 ${t.posts + t.replies} 条帖子累计`, change(t.views, p.views)),
      card('收到互动', compact(t.engagements), `赞 ${compact(t.likes)} · 评论 ${compact(t.comments)}`, change(t.engagements, p.engagements)),
      card('发帖', compact(t.posts), `另有回复 ${compact(t.replies)} 条`, change(t.posts, p.posts)),
      card('平均浏览', t.viewsKnown ? compact(t.views / t.viewsKnown) : '—', '每条帖子'));
    const chart = el('div', 'growth-panel growth-chart'); chart.append(el('h3', '', '近 30 天趋势'), trendSvg(g.trend, doc));
    const legend = el('div', 'growth-legend'); const l1 = el('span', '', '粉丝'), l2 = el('span', '', '当天发帖的浏览'); const i1 = el('i'), i2 = el('i'); i1.style.background = '#2361ec'; i2.style.background = '#c9dafc'; l1.prepend(i1); l2.prepend(i2); legend.append(l1, l2); chart.append(legend);
    const top = el('div', 'growth-panel'); top.append(el('h3', '', `${wlabel}表现最好的帖子`));
    if (!g.top.length) top.append(el('p', 'growth-note', '这个时间段里还没看到你的帖子。打开你的主页刷新一下即可补上。'));
    else { const ol = el('ol', 'growth-top'); for (const post of g.top) { const li = el('li'), a = el('a', '', `${post.reply ? '回复' : '帖子'} · ${new Date(post.t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}`); a.href = post.url; a.target = '_blank'; a.rel = 'noopener'; li.append(a, el('span', '', `浏览 ${compact(post.views)} · 赞 ${compact(post.likes)} · 评论 ${compact(post.replies)} · 转 ${compact(post.reposts)}`)); ol.append(li); } top.append(ol); }
    const who = g.me?.handle ? `@${g.me.handle}${g.me.name ? '（' + g.me.name + '）' : ''}` : '';
    body.replaceChildren(cards, chart, top, el('p', 'growth-note', `${who} · 数据来自你在 X 上浏览时页面已加载的公开计数，在本机统计；浏览量是帖子累计值，不是当天新增。最近更新 ${g.updatedAt ? new Date(g.updatedAt).toLocaleString('zh-CN', { hour12: false }) : '—'}。`));
  }
  function renderCircle(c) {
    if (!c.handle) return body.replaceChildren(empty('还没有本机样本。\n在 X 上刷首页、列表或搜索，看到的账号会自动进入圈内榜。'));
    const boards = el('div', 'growth-tabs');
    for (const [k, t] of Object.entries(BOARD_LABELS)) { const b = el('button', '', t); b.type = 'button'; b.setAttribute('aria-pressed', String(board === k)); b.onclick = () => { board = k; load(); }; boards.append(b); }
    const tiers = el('select'); tiers.setAttribute('aria-label', '粉丝量分层');
    for (const [k, t] of Object.entries(TIER_LABELS)) { const o = el('option', '', t); o.value = k; tiers.append(o); }
    tiers.value = tier; tiers.onchange = () => { tier = tiers.value; load(); }; boards.append(el('span', 'spacer'), tiers);
    const mine = el('div', 'growth-me');
    mine.textContent = c.me ? (c.me.rank ? `你在「${BOARD_LABELS[board]}」排第 ${c.me.rank} / ${c.me.of}` : `你暂未进入「${BOARD_LABELS[board]}」${tier === 'all' ? '' : '（当前粉丝分层）'}`) + ` · 发帖 ${c.me.posts} · 互动 ${compact(c.me.engagements)} · 最高流速 ${compact(c.me.speed)}/小时` : '还没识别到你自己的账号数据，打开一次你的主页即可。';
    const wrap = el('div', 'growth-panel growth-wrap');
    if (!c.rows.length) wrap.append(empty(board === 'growth' ? '涨粉榜需要同一账号在不同日期至少被看到两次。\n多刷几天就会出现。' : '这个范围里还没有样本。'));
    else {
      const table = el('table', 'growth-table'), head = el('tr');
      for (const [t, num] of [['#'], ['账号'], ['粉丝', 1], ['发帖', 1], ['互动', 1], ['流速/小时', 1], ['涨粉', 1]]) head.append(el('th', num ? 'num' : '', t));
      const thead = el('thead'); thead.append(head); const tbody = el('tbody');
      for (const r of c.rows) {
        const tr = el('tr', r.isMe ? 'me' : ''), who = el('td'), a = el('a', '', r.name || '@' + r.handle);
        a.href = `https://x.com/${r.handle}`; a.target = '_blank'; a.rel = 'noopener'; who.append(a, el('small', '', '@' + r.handle + (r.isMe ? ' · 我' : '')));
        const speed = el('td', 'num'); if (r.bestPost) { const s = el('a', '', compact(r.speed)); s.href = r.bestPost; s.target = '_blank'; s.rel = 'noopener'; s.title = '打开流速最高的那条'; speed.append(s); } else speed.textContent = '—';
        tr.append(el('td', '', String(r.rank)), who, el('td', 'num', compact(r.followers)), el('td', 'num', `${r.posts}${r.posts !== r.originals ? `（原创 ${r.originals}）` : ''}`), el('td', 'num', compact(r.engagements)), speed, el('td', 'num', r.growth == null ? '—' : `${r.growth >= 0 ? '+' : ''}${compact(r.growth)}`));
        tbody.append(tr);
      }
      table.append(thead, tbody); wrap.append(table);
    }
    body.replaceChildren(boards, mine, wrap, el('p', 'growth-note', `样本：${c.sample.people} 个账号、${c.sample.posts} 条帖子，来自你浏览时加载到的内容，不代表全站。流速 = 帖子浏览量 ÷ 发出后到被看到的小时数。`));
  }
  async function load() {
    const current = ++ticket;
    for (const b of tabButtons) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    status.textContent = '正在读取本机记录…';
    try {
      if (viewer === undefined) { try { viewer = (await api.storage.local.get('blue-friends:last-profile'))['blue-friends:last-profile']?.profile?.handle || ''; } catch { viewer = ''; } }
      const r = await api.runtime.sendMessage({ type: MESSAGE, viewer: viewer || undefined, days, tier, board });
      if (disposed || current !== ticket) return;
      if (!r?.ok) throw Error(r?.error || '读取失败');
      accounts(r.growth.accounts, r.growth.handle);
      status.textContent = '';
      if (tab === 'mine') renderMine(r.growth); else renderCircle(r.circle);
    } catch (e) { if (!disposed && current === ticket) { status.textContent = '读取失败：' + e.message; } }
  }
  const onChange = (changes, area) => { if (area === 'local' && changes[KEY]) { clearTimeout(refreshTimer); refreshTimer = setTimeout(load, 1500); } };
  api.storage?.onChanged?.addListener(onChange);
  load();
  return { dispose() { disposed = true; clearTimeout(refreshTimer); api.storage?.onChanged?.removeListener(onChange); }, reload: load };
}
