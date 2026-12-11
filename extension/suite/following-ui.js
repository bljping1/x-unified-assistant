import {activity30Key,scanActivity30} from './activity30-scan.js';
import {changedAccountIds} from '../ui/account-change.js';
const filters = [
  ['review', '待复核'], ['adult', '疑似成人内容'], ['inactive', '疑似长期停更'],
  ['old', '仅见旧帖'], ['unknown', '活跃度未知'], ['all', '全部关注'], ['quiet30','近 30 天未见发帖'], ['uncertain30','本次未能判断']
];
const date = time => new Date(time).toLocaleDateString('zh-CN');

export function mountFollowing(root, {api = globalThis.chrome, initialAccountId = null, onPreview} = {}) {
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
  const selected = new Map();
  let ownerId = null, instance = null, visibleRows = [], observedViewer = null;
  let run=null, disposed=false, lastScan=null, canCheck=false, scanNote='';
  const check30=el('button','检测近 30 天未发帖'), pause30=el('button','暂停检测');
  const progress=el('p','','activity30-status');progress.setAttribute('role','status');
  check30.className='activity30-start';check30.disabled=true;pause30.hidden=true;
  function scanControls(summary) {
    lastScan=summary;check30.disabled=!!run || !canCheck;pause30.hidden=!run;
    owner.disabled=!!run;
    const partial=summary && summary.done<summary.total && Date.now()-summary.startedAt<86400000;
    check30.textContent=run?'正在检测近 30 天发帖':partial?'继续检测近 30 天未发帖':'检测近 30 天未发帖';
    if (summary) progress.textContent='已检测 '+summary.done+'/'+summary.total+' · 未见发帖 '+summary.quiet+' · 有发帖 '+summary.recent+' · 未能判断 '+summary.unknown+'。'+(run?'检测期间请保持本页打开。':'');
    else progress.textContent='';
    if (summary && !run) progress.textContent+=' 开始于 '+new Date(summary.startedAt).toLocaleString('zh-CN')+'。';
    if (scanNote) progress.textContent+=' '+scanNote;
  }
  pause30.onclick=()=>run?.abort();
  check30.onclick=async()=>{
    if (run || !canCheck) return;
    const control=new AbortController();run=control;scanNote='';
    resetSelection();days.value='30';group='quiet30';page=0;
    scanControls(lastScan);progress.textContent='正在准备检测本机已记录的关注账号…';
    let note='';
    try {
      await scanActivity30(api,{viewer:observedViewer,accountId:ownerId,initialAccountId,signal:control.signal,onProgress:s=>{
        if (!disposed) scanControls(s);
      }});
    } catch(e) {note=e.message;}
    finally {
      run=null;
      if (!disposed) {scanNote=note || (control.signal.aborted?'已暂停，可继续检测。':'');await load();}
    }
  };
  const batch = el('div', null, 'audit-batch');
  const mark = el('button','选择本页'), clear = el('button','清空选择'), preview = el('button','预览批量取关');
  const count = el('span'); count.setAttribute('role','status');
  const scan = el('a','检测关注关系'); scan.href='#relations';
  batch.append(mark, clear, count, preview);
  function selection() {
    mark.disabled=!visibleRows.some(r=>r.selectable&&!selected.has(r.id));
    clear.disabled=!selected.size; preview.disabled=!selected.size || !ownerId || !onPreview;
    count.textContent='已选 '+selected.size+' 人';
    for (const input of list.querySelectorAll('input[type=checkbox]')) input.checked=selected.has(input.value);
  }
  function resetSelection() { selected.clear();visibleRows=[];selection(); }
  mark.onclick=()=>{ for(const r of visibleRows) if(r.selectable) selected.set(r.id,r);selection(); };
  clear.onclick=()=>{selected.clear();selection();};
  preview.onclick=()=>{if(selected.size && ownerId && instance) onPreview({accountId:ownerId,instanceId:instance,rows:[...selected.values()]});};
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
  toolbar.append(field('观察账号', owner), check30, pause30, field('停更时长', days), go, scan, refresh);
  const bar = el('div', null, 'audit-filters');
  bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '体检结果筛选');
  const buttons = new Map(filters.map(([key, label]) => {
    const button = el('button', label, 'secondary');
    button.onclick = () => { resetSelection(); if (['quiet30','uncertain30'].includes(key)) days.value='30'; group = key; page = 0; void load(); };
    bar.append(button); return [key, button];
  }));
  const status = el('p', '', 'audit-status'); status.setAttribute('role', 'status');
  const list = el('ul', null, 'audit-list'), pager = el('div', null, 'audit-pager');
  const prev = el('button', '上一页', 'secondary'), next = el('button', '下一页', 'secondary');
  const position = el('span');
  prev.onclick = () => { page--; void load(); }; next.onclick = () => { page++; void load(); };
  pager.append(prev, position, next); pager.hidden = true;
  const help = el('details'); help.append(el('summary', '判定依据与取关方式'),
    el('p', '30 天检测逐个读取已记录关注账号的公开帖子与回复，计入原创、引用和回复。检测结果保留核查时间，24 小时内可用于筛选。私密、加载失败或证据不足的账号列入「本次未能判断」。'),
    el('p', '成人内容线索取自公开简介的关键词，或近 90 天帖子里的成人媒体标记。普通敏感提示、单独的「18+」都不会触发。'),
    el('p', '停更候选依据最近 7 天读到的资料：注册已满所选时长且公开帖子为零、主页首屏最新可见帖子早于阈值，或跨越所选时长的帖子数相同。仅见旧帖可打开主页补充证据。点「查近期发言」可在 X 搜索该账号的帖子和回复。搜索结果受可见范围限制。'),
    el('p', '勾选账号后预览批量取关。预览会标出互关账号，确认后逐人核验。特别关注和保护期内的账号不可选；只在浏览时见过的账号可先检测关注关系。'));
  panel.append(el('p', '查看入选依据，勾选要取关的账号。可跨页选择同一筛选下的账号。'), toolbar, progress, bar, status, batch, list, pager, help);
  root.replaceChildren(panel);
  function row(r) {
    const item = el('li', null, 'audit-row'), identity = el('div');
    identity.className='audit-who';
    const box=el('input'); box.type='checkbox'; box.value=r.id; box.disabled=!r.selectable; box.checked=selected.has(r.id);
    box.setAttribute('aria-label','选择 '+(r.handle?'@'+r.handle:r.name));
    box.onchange=()=>{if(box.checked)selected.set(r.id,r);else selected.delete(r.id);selection();};
    const who=el('div');who.append(el('strong',r.name),el('small',r.handle?'@'+r.handle:'账号 ID '+r.id));
    identity.append(box,who);
    const evidence = el('div', null, 'audit-evidence');
    if(r.mutual)evidence.append(el('b','互关 '));
    if(!r.selectable&&!r.protection)evidence.append(el('small','需检测关注关系后才能勾选'));
    if (r.protection) evidence.append(el('b', r.protection));
    for (const reason of r.reasons) evidence.append(el('div', reason));
    if (r.activity === 'unknown') evidence.append(el('div', '发帖证据不足'));
    if (r.activity === 'recent') evidence.append(el('div', '所选时段内见过新帖'));
    const dates = ['关注关系记录于 ' + date(r.followAt)];
    if (r.latest) dates.push('最近可见发帖 ' + date(r.latest));
    if (r.checkedAt) dates.push('30 天检测于 '+new Date(r.checkedAt).toLocaleString('zh-CN'));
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
      list.replaceChildren(); visibleRows=[]; mark.disabled=true;preview.disabled=true;
    }
    for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(key === group));
    try {
      const response = await api.runtime.sendMessage({type: 'X_SUITE_FOLLOWING_AUDIT', viewer, initialAccountId, group, days: Number(days.value), page});
      if (current !== ticket) return;
      if (!response?.ok) throw Error(response?.error || '扩展暂时无响应');
      const a = response.audit;
      if(ownerId!==a.accountId || instance!==a.instanceId || observedViewer!==a.viewer)selected.clear();
      if (observedViewer!==a.viewer || ownerId!==a.accountId) {run?.abort();scanNote='';}
      ownerId=a.accountId;instance=a.instanceId;observedViewer=a.viewer;
      const signature = JSON.stringify(a);
      if (background && signature === rendered) return;
      rendered = signature;
      canCheck=!!a.viewer && a.counts.all>0;
      scanControls(a.scan30);
      if (!a.scan30 && !run && canCheck && !scanNote) progress.textContent='可检测本机已记录的 '+a.counts.all+' 个关注账号。需要补全名单时，点「检测关注关系」。';
      for (const key of ['quiet30','uncertain30']) buttons.get(key).hidden=!a.scan30 && group!==key;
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
      visibleRows=a.rows;
      for(const r of visibleRows)if(selected.has(r.id)){if(r.selectable)selected.set(r.id,r);else selected.delete(r.id);}
      scan.href=ownerId?'#relations?account='+encodeURIComponent(ownerId):'#relations';
      list.replaceChildren(...a.rows.map(row));selection();
      if (activeRow && doc.activeElement === doc.body) {
        const anchor = [...list.querySelectorAll('a')].find(a => a.href === activeHref);
        (anchor || buttons.get(group)).focus({preventScroll:true});
      }
      if (!a.viewer && !a.accountId) status.textContent = a.accounts.length ? '选择要体检的 X 账号。' : '请在 X 登录并打开自己的关注列表，然后回来刷新。';
      else if (!a.counts.all) status.textContent = (a.viewer?'@'+a.viewer:'账号 '+a.accountId) + ' 暂无已确认的关注记录。在 X 打开关注列表向下翻，再回来刷新。';
      else status.textContent = (a.viewer?'@'+a.viewer:'账号 '+a.accountId) + ' 已记录 ' + a.counts.all + ' 个关注账号。' + (a.rows.length ? '当前筛选共 ' + a.counts[group] + ' 个。' : '当前筛选暂无匹配。');
      pager.hidden = !a.lastPage; prev.disabled = !page; next.disabled = page === a.lastPage;
      position.textContent = (page + 1) + ' / ' + (a.lastPage + 1);
    } catch (err) {
      if (current !== ticket) return;
      canCheck=false;scanControls(lastScan);rendered = ''; resetSelection(); list.replaceChildren(); pager.hidden = true;
      status.textContent = '读取失败，请刷新重试。' + (err.message || '');
    }
  }
  owner.onchange = () => { resetSelection(); initialAccountId=null;viewer = owner.value || undefined; page = 0; void load(); };
  days.onchange = () => { if (['quiet30','uncertain30'].includes(group)) group='inactive';resetSelection();page = 0; void load(); }; refresh.onclick = () => void load();
  const visible = () => { if (doc.visibilityState === 'visible') void load(); };
  const onStorage = (changes, area) => {
    if (area !== 'local' || doc.hidden || !changes['xSuite.growth.v1'] && !changes['blue-friends:last-profile'] && !changes[activity30Key(observedViewer,ownerId)] && !changedAccountIds(changes).has(ownerId)) return;
    clearTimeout(timer); timer = setTimeout(() => void load(true), 350);
  };
  api.storage.onChanged.addListener(onStorage);
  doc.addEventListener('visibilitychange', visible);
  selection();void load();
  return {dispose() { disposed=true;run?.abort();ticket++; clearTimeout(timer); api.storage.onChanged.removeListener(onStorage); doc.removeEventListener('visibilitychange', visible); }};
}
