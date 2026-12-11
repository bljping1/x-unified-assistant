// 粉丝体检：给关注你的账号打「僵尸分」，列出疑似僵尸号和低质量号及理由。
// 数据来自你在 X 上翻「粉丝」列表时页面本来就加载的资料（本机统计）；只检查和列名单，不替你移除粉丝。
import {compact} from './growth.js';
import {timeAgo} from './viral-core.js';

const LEVELS = [['zombie', '疑似僵尸'], ['low', '低质量'], ['all', '全部粉丝']];
const LEVEL_LABEL = {zombie: '疑似僵尸', low: '低质量', ok: '正常'};
const age = t => { if (!t) return '—'; const d = Math.floor((Date.now() - t) / 86400000); return d < 60 ? `${d} 天` : d < 730 ? `${Math.floor(d / 30)} 个月` : `${Math.floor(d / 365)} 年`; };

export function mountFans(root, {api = globalThis.chrome, initialAccountId = null} = {}) {
  const doc = root.ownerDocument, make = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  if (!doc.querySelector('style[data-fans-css]')) {
    const css = make('style'); css.dataset.fansCss = 'true'; css.textContent = `
      .fs{max-width:1100px}.fs [hidden]{display:none!important}.fs h2{margin:0 0 4px;font-size:20px}.fs .muted{color:#64748b;font-size:13px}
      .fs-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:12px;margin:14px 0}
      .fs-card{border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;background:#fff}.fs-card b{display:block;font-size:24px;margin:4px 0}.fs-card span{font-size:12px;color:#64748b}
      .fs-card[data-kind=zombie] b{color:#b91c1c}.fs-card[data-kind=low] b{color:#c2410c}.fs-card[data-kind=ok] b{color:#15803d}
      .fs-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}
      .fs-small{background:#fff;color:#334155;border:1px solid #cbd5e1;border-radius:999px;padding:6px 13px;font-weight:600}.fs-small.primary{background:#7c3aed;border-color:#7c3aed;color:#fff}
      .fs-small[aria-pressed=true]{background:#7c3aed;border-color:#7c3aed;color:#fff}
      .fs-status{min-height:20px;font-size:13px;color:#475569;margin:6px 0}.fs-status[data-error=true]{color:#dc2626}
      .fs-list{display:flex;flex-direction:column;gap:8px;margin-top:8px}
      .fs-row{display:grid;grid-template-columns:minmax(0,220px) 64px minmax(0,1fr) auto;gap:12px;align-items:center;border:1px solid #e2e8f0;border-radius:12px;padding:10px 14px;background:#fff}
      .fs-who{min-width:0}.fs-who b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.fs-who a{font-size:13px}
      .fs-score{font-size:20px;font-weight:800;text-align:center;border-radius:10px;padding:4px 0;background:#f1f5f9;color:#475569}
      .fs-score[data-level=zombie]{background:#fee2e2;color:#b91c1c}.fs-score[data-level=low]{background:#ffedd5;color:#c2410c}.fs-score[data-level=ok]{background:#dcfce7;color:#15803d}
      .fs-why{display:flex;flex-wrap:wrap;gap:4px;min-width:0}.fs-why span{font-size:12px;border-radius:6px;padding:2px 6px;background:#f1f5f9;color:#334155}
      .fs-stats{font-size:12px;color:#64748b;white-space:nowrap;text-align:right;line-height:1.6}
      .fs-steps{margin:8px 0;padding-left:20px;line-height:1.9;font-size:13px;color:#334155}
      @media(max-width:760px){.fs-row{grid-template-columns:1fr 56px}.fs-why,.fs-stats{grid-column:1/-1;text-align:left}}`;
    doc.head.append(css);
  }
  let disposed = false, level = 'zombie', sort = 'score', ticket = 0, lastRows = [], handle = '', viewer;
  const send = message => api.runtime.sendMessage(message);
  const btn = (text, cls = 'fs-small') => { const b = make('button', cls, text); b.type = 'button'; return b; };
  const setStatus = (text, error = false) => { status.textContent = text; status.dataset.error = String(error); };
  const wrap = make('section', 'panel fs');
  wrap.append(make('h2', '', '粉丝体检'), make('p', 'muted', '给关注你的账号打一个「僵尸分」（0–100，越高越像僵尸号 / 机器号），并写明理由：默认头像、没简介、几乎不发帖、刚注册、关注很多但粉丝极少、用户名带一长串数字、被 X 标记受限等。只看公开资料、在本机统计，结果仅供参考。'));
  const cards = make('div', 'fs-cards');
  const bar = make('div', 'fs-bar'), levelBtns = LEVELS.map(([v, t]) => { const b = btn(t); b.dataset.level = v; b.onclick = () => { level = v; void load(); }; return b; });
  const sortSel = make('select'); for (const [v, t] of [['score', '按僵尸分'], ['seen', '按最近看到']]) { const o = make('option', '', t); o.value = v; sortSel.append(o); }
  sortSel.setAttribute('aria-label', '排序'); sortSel.onchange = () => { sort = sortSel.value; void load(); };
  const goX = btn('去 X 翻粉丝列表', 'fs-small primary'), refresh = btn('刷新'), copy = btn('复制名单');
  const owner = make('select'), ownerLabel = make('label', '', '观察账号 ');
  ownerLabel.append(owner);
  owner.onchange = () => { viewer = owner.value || undefined; initialAccountId = null; void load(); };
  bar.append(ownerLabel, ...levelBtns, sortSel, goX, refresh, copy);
  const status = make('p', 'fs-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const list = make('div', 'fs-list');
  const how = make('details'), steps = make('ol', 'fs-steps');
  how.append(make('summary', '', '数据怎么来、怎么清掉僵尸粉'), steps);
  for (const t of ['点「去 X 翻粉丝列表」，在打开的粉丝页一直往下滚到底（「已认证」那一栏也可以翻一下），翻到的粉丝资料会自动记下来，回到这里点「刷新」。',
    '在「关系管理」里扫描粉丝时加载的资料也会算进来。', '想清掉某个僵尸粉：在 X 的粉丝列表里点 TA 右边的「…」→「移除此粉丝」。插件不会替你移除（X 对批量移除粉丝查得很严，容易被限流）。',
    '僵尸粉多不一定是坏事，但会拉低互动率；也可以只看「疑似僵尸」那一档，挑明显的清。'])
    steps.append(make('li', '', t));
  wrap.append(cards, bar, status, list, how);
  goX.onclick = () => window.open(handle ? `https://x.com/${handle}/followers` : 'https://x.com/home', '_blank', 'noopener');
  refresh.onclick = () => void load();
  copy.onclick = async () => {
    if (!lastRows.length) { setStatus('当前列表是空的。', true); return; }
    const text = lastRows.map(r => `@${r.handle}\t僵尸分 ${r.score}\t${r.reasons.join('、')}`).join('\n');
    try { await navigator.clipboard.writeText(text); setStatus(`已复制 ${lastRows.length} 个账号。`); } catch { setStatus('浏览器不让自动复制。', true); }
  };

  function card(kind, value, label) { const c = make('div', 'fs-card'); if (kind) c.dataset.kind = kind; c.append(make('span', '', label), make('b', '', value)); return c; }
  function row(r) {
    const n = make('div', 'fs-row'), who = make('div', 'fs-who'), link = make('a', '', '@' + r.handle);
    link.href = r.url; link.target = '_blank'; link.rel = 'noopener';
    who.append(make('b', '', r.name || r.handle), link);
    const score = make('div', 'fs-score', String(r.score)); score.dataset.level = r.level; score.title = LEVEL_LABEL[r.level];
    const why = make('div', 'fs-why');
    for (const t of r.reasons.length ? r.reasons : ['资料正常']) why.append(make('span', '', t));
    const stats = make('div', 'fs-stats');
    stats.append(make('div', '', `粉丝 ${compact(r.followers)} · 关注 ${r.following == null ? '—' : compact(r.following)}`), make('div', '', `帖子 ${r.posts == null ? '—' : compact(r.posts)} · 注册 ${age(r.created)}`),
      make('div', '', r.seen ? `${timeAgo(r.seen)}看到` : ''));
    n.append(who, score, why, stats); return n;
  }
  async function load() {
    const current = ++ticket;
    for (const b of levelBtns) b.setAttribute('aria-pressed', String(b.dataset.level === level));
    let r; try { r = await send({type: 'X_SUITE_GROWTH_FANS', viewer, initialAccountId, level, sort}); } catch { r = {ok: false, error: '扩展刚更新，请刷新这个页面'}; }
    if (disposed || current !== ticket) return;
    if (!r?.ok) { setStatus('读取失败：' + (r?.error || '未知错误'), true); return; }
    const f = r.fans; handle = f.handle || '';
    if (f.accounts) {
      owner.replaceChildren();
      if (!handle) owner.add(new Option(f.accounts.length ? '请选择观察账号' : '等待识别 X 账号', ''));
      for (const h of f.accounts) owner.add(new Option('@' + h, h));
      owner.value = handle;
    }
    ownerLabel.hidden = !f.accounts;
    const pct = n => f.total ? Math.round(n / f.total * 100) + '%' : '—';
    cards.replaceChildren(card('', compact(f.total), f.myFollowers ? `已记录的粉丝（你共有 ${compact(f.myFollowers)} 粉丝）` : '已记录的粉丝'),
      card('zombie', `${f.counts.zombie}（${pct(f.counts.zombie)}）`, '疑似僵尸（60 分以上）'), card('low', `${f.counts.low}（${pct(f.counts.low)}）`, '低质量（35–59 分）'),
      card('ok', `${f.counts.ok}（${pct(f.counts.ok)}）`, '正常'));
    lastRows = f.rows;
    list.replaceChildren(...f.rows.map(row));
    if (!f.total) { setStatus(!handle && f.accounts?.length ? '请选择要查看的观察账号。' : '还没有粉丝资料：点「去 X 翻粉丝列表」，在粉丝页往下滚一会儿，再回来点「刷新」。'); how.open = true; return; }
    const cover = f.myFollowers ? `，覆盖你粉丝的 ${Math.min(100, Math.round(f.total / f.myFollowers * 100))}%` : '';
    setStatus(`已记录 ${f.total} 个关注你的账号${cover}。${f.matched ? `这一档有 ${f.matched} 个${f.matched > f.rows.length ? `（显示前 ${f.rows.length} 个）` : ''}。` : '这一档没有账号。'}`);
  }
  const onVisible = () => { if (doc.visibilityState === 'visible') void load(); };
  doc.addEventListener('visibilitychange', onVisible);
  root.replaceChildren(wrap);
  void load();
  return {dispose() { disposed = true; doc.removeEventListener('visibilitychange', onVisible); }};
}
