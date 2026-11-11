// 工具箱：定时发帖（到点打开发帖页并提醒）、图片水印（本机处理）、X 限流自查、海报卡片入口。
// 不替你发帖，不上传图片；限流自查只看本机记下的你自己帖子的浏览量，再教你用小号核对。
import {xLength} from './rewrite-core.js';
import {compact} from './growth.js';
import {SCHEDULE_KEY, WATERMARK_KEY, MAX_SCHEDULE, MAX_POST, cleanSchedule, newId, intentUrl, WATERMARK_SPOTS, watermarkAnchor, cleanWatermark, viewTrend} from './toolbox-core.js';

const pad = n => String(n).padStart(2, '0');
const localInput = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmt = t => { const d = new Date(t), today = new Date(); const same = d.toDateString() === today.toDateString(); return `${same ? '今天' : `${d.getMonth() + 1}月${d.getDate()}日`} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const STATE_LABEL = {pending: '等待中', opened: '已打开发帖页', missed: '错过了', cancelled: '已取消'};
const MAX_SIDE = 4096;

export function mountToolbox(root, {api = globalThis.chrome, initial = 'schedule'} = {}) {
  const doc = root.ownerDocument, make = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  if (!doc.querySelector('style[data-toolbox-css]')) {
    const css = make('style'); css.dataset.toolboxCss = 'true'; css.textContent = `
      .tb{max-width:1100px}.tb [hidden]{display:none!important}.tb h2{margin:0 0 4px;font-size:20px}.tb h3{margin:14px 0 6px}.tb .muted{color:#64748b;font-size:13px}
      .tb-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}.tb-tab{background:#fff;color:#334155;border:1px solid #d6dee8;border-radius:999px;padding:6px 14px;font-weight:650}
      .tb-tab[aria-selected=true]{background:#4338ca;border-color:#4338ca;color:#fff}
      .tb-small{background:#fff;color:#334155;border:1px solid #cbd5e1;border-radius:999px;padding:6px 13px;font-weight:600}.tb-small.primary{background:#4338ca;border-color:#4338ca;color:#fff}
      .tb-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}.tb-row label{display:inline-flex;gap:6px;align-items:center;font-size:13px;color:#475569;white-space:nowrap}
      .tb-row input[type=range]{width:140px}.tb-row input[type=text]{min-width:220px}
      .tb-status{min-height:20px;font-size:13px;color:#475569;margin:6px 0}.tb-status[data-error=true]{color:#dc2626}
      .tb-items{display:flex;flex-direction:column;gap:6px;margin-top:8px}.tb-item{display:flex;flex-wrap:wrap;gap:8px;align-items:center;border:1px solid #e2e8f0;border-radius:10px;padding:8px 12px;background:#fff}
      .tb-item .grow{flex:1;min-width:200px;overflow-wrap:anywhere;white-space:pre-wrap;max-height:4.8em;overflow:hidden}.tb-item button{padding:5px 11px;font-size:13px}
      .tb-tag{font-size:12px;font-weight:650;border-radius:6px;padding:1px 6px;background:#eef2ff;color:#4338ca}.tb-tag[data-state=missed]{background:#fee2e2;color:#b91c1c}.tb-tag[data-state=opened],.tb-tag[data-state=cancelled]{background:#f1f5f9;color:#64748b}
      .tb-drop{border:2px dashed #cbd5e1;border-radius:14px;padding:18px;text-align:center;color:#64748b;background:#f8fafc;cursor:pointer}.tb-drop[data-over=true]{border-color:#4338ca;background:#eef2ff}
      .tb-canvas{max-width:100%;max-height:560px;border-radius:10px;border:1px solid #e2e8f0;margin-top:10px;background:repeating-conic-gradient(#f1f5f9 0 25%,#fff 0 50%) 0 0/16px 16px}
      .tb-trend{border-radius:12px;padding:12px 14px;margin:8px 0;background:#f0fdf4;color:#166534}.tb-trend[data-level=warn]{background:#fff7ed;color:#9a3412}.tb-trend[data-level=bad]{background:#fef2f2;color:#991b1b}.tb-trend[data-level=none]{background:#f8fafc;color:#475569}
      .tb-steps{margin:8px 0;padding-left:20px;line-height:1.9}.tb-steps li{margin-bottom:8px}.tb-steps code{background:#f1f5f9;border-radius:6px;padding:1px 6px}
      .tb-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px;margin-top:10px}.tb-card{border:1px solid #e2e8f0;border-radius:14px;padding:14px;background:#fff;display:flex;flex-direction:column;gap:8px}.tb-card p{margin:0;color:#475569;font-size:13px;flex:1}`;
    doc.head.append(css);
  }
  let disposed = false, schedule = [], handle = '', image = null, imageName = 'image', imageType = 'image/jpeg';
  const send = message => api.runtime.sendMessage(message);
  const btn = (text, cls = 'tb-small') => { const b = make('button', cls, text); b.type = 'button'; return b; };
  const setStatus = (node, text, error = false) => { node.textContent = text; node.dataset.error = String(error); };
  const wrap = make('section', 'panel tb');
  wrap.append(make('h2', '', '工具箱'), make('p', 'muted', '定时发帖、图片水印、X 限流自查和海报卡片。都在本机处理；不会替你发帖。'));
  const tabs = make('div', 'tb-tabs'), views = {};
  tabs.setAttribute('role', 'tablist');
  for (const [key, label] of [['schedule', '⏰ 定时发帖'], ['watermark', '💧 图片水印'], ['shadow', '🩺 限流自查'], ['poster', '🖼 海报卡片']]) {
    const t = btn(label, 'tb-tab'); t.dataset.tab = key; t.setAttribute('role', 'tab'); tabs.append(t);
    views[key] = make('div'); views[key].setAttribute('role', 'tabpanel'); views[key].hidden = true;
  }
  wrap.append(tabs, ...Object.values(views));
  const showTab = key => { for (const t of tabs.children) t.setAttribute('aria-selected', String(t.dataset.tab === key)); for (const [k, v] of Object.entries(views)) v.hidden = k !== key; if (key === 'shadow') void loadTrend(); };
  tabs.addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) showTab(t.dataset.tab); });

  // —— 定时发帖 ——
  const postText = make('textarea'); postText.rows = 5; postText.maxLength = MAX_POST; postText.placeholder = '要定时发的内容（可以从「AI 改写」「发帖助手」复制过来）';
  const when = make('input'); when.type = 'datetime-local';
  const counter = make('span', 'muted'), add = btn('⏰ 加入定时', 'tb-small primary');
  const whenLabel = make('label', '', '到点时间'); whenLabel.append(when);
  const addRow = make('div', 'tb-row'); addRow.append(whenLabel, add, counter);
  const schedStatus = make('p', 'tb-status'), pendingList = make('div', 'tb-items'), doneTitle = make('h3', '', '已处理'), doneList = make('div', 'tb-items');
  views.schedule.append(make('p', 'muted', '到点会自动打开 X 的发帖页、填好文字，并弹一条系统通知；最后一下「发帖」要你自己点（X 不允许插件替你发）。电脑和 Chrome 要开着；电脑睡着时错过了不会自动弹出，只提醒你。图片请在打开的发帖页里自己加。'),
    postText, addRow, schedStatus, make('h3', '', '等待中'), pendingList, doneTitle, doneList);
  const paintCount = () => { const n = xLength(postText.value); counter.textContent = `X 计数 ${n}/280${n > 280 ? '（超出要 Premium 长文）' : ''}`; };
  postText.addEventListener('input', paintCount);
  const saveSchedule = async () => { schedule = cleanSchedule(schedule); await api.storage.local.set({[SCHEDULE_KEY]: schedule}); paintSchedule(); };
  add.onclick = async () => {
    const text = postText.value.trim(), at = new Date(when.value).getTime();
    if (!text) { setStatus(schedStatus, '先写要发的内容。', true); return; }
    if (!Number.isFinite(at) || at < Date.now() + 30000) { setStatus(schedStatus, '时间要选在至少 1 分钟以后。', true); return; }
    if (schedule.filter(x => x.state === 'pending').length >= MAX_SCHEDULE) { setStatus(schedStatus, `最多同时排 ${MAX_SCHEDULE} 条。`, true); return; }
    schedule.push({id: newId(), text, at, state: 'pending', created: Date.now(), done: null});
    await saveSchedule(); postText.value = ''; paintCount(); setStatus(schedStatus, `已安排在 ${fmt(at)}。到点会打开发帖页并提醒你。`);
  };
  function item(x) {
    const row = make('div', 'tb-item'), tag = make('span', 'tb-tag', x.state === 'pending' ? fmt(x.at) : `${STATE_LABEL[x.state]} · ${fmt(x.at)}`); tag.dataset.state = x.state;
    row.append(tag, make('div', 'grow', x.text));
    const open = btn(x.state === 'pending' ? '现在就打开发帖页' : '打开发帖页'); open.onclick = () => { window.open(intentUrl(x.text), '_blank', 'noopener'); };
    const copy = btn('复制'); copy.onclick = async () => { try { await navigator.clipboard.writeText(x.text); copy.textContent = '已复制'; } catch { setStatus(schedStatus, '浏览器不让自动复制。', true); } };
    row.append(open, copy);
    if (x.state === 'pending') {
      const cancel = btn('取消'); cancel.onclick = async () => { x.state = 'cancelled'; x.done = Date.now(); await saveSchedule(); setStatus(schedStatus, '已取消。'); };
      const edit = btn('改时间'); edit.onclick = () => { postText.value = x.text; when.value = localInput(x.at); paintCount(); x.state = 'cancelled'; x.done = Date.now(); void saveSchedule(); setStatus(schedStatus, '已放回上面的编辑框：改好时间后再点「加入定时」。'); postText.focus(); };
      row.append(edit, cancel);
    } else { const del = btn('删除'); del.onclick = async () => { schedule = schedule.filter(y => y.id !== x.id); await saveSchedule(); }; row.append(del); }
    return row;
  }
  function paintSchedule() {
    const pending = schedule.filter(x => x.state === 'pending'), done = schedule.filter(x => x.state !== 'pending');
    pendingList.replaceChildren(...(pending.length ? pending.map(item) : [make('p', 'muted', '没有等待中的定时帖子。')]));
    doneList.replaceChildren(...done.map(item)); doneTitle.hidden = !done.length;
  }
  const onStorage = (changes, area) => { if (area === 'local' && changes[SCHEDULE_KEY] && !disposed) { schedule = cleanSchedule(changes[SCHEDULE_KEY].newValue); paintSchedule(); } };
  api.storage.onChanged?.addListener(onStorage);

  // —— 图片水印 ——
  const drop = make('div', 'tb-drop', '把图片拖到这里、点这里选图，或者直接粘贴（⌘V）'), file = make('input'); file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
  const wmText = make('input'); wmText.type = 'text'; wmText.maxLength = 60; wmText.placeholder = '@你的账号';
  const spot = make('select'); for (const [v, t] of WATERMARK_SPOTS) { const o = make('option', '', t); o.value = v; spot.append(o); }
  const size = make('input'); size.type = 'range'; size.min = '2'; size.max = '12'; size.step = '0.5';
  const opacity = make('input'); opacity.type = 'range'; opacity.min = '10'; opacity.max = '100'; opacity.step = '5';
  const color = make('select'); for (const [v, t] of [['light', '白字黑边'], ['dark', '黑字白边']]) { const o = make('option', '', t); o.value = v; color.append(o); }
  const lab = (text, control) => { const l = make('label', '', text); l.append(control); return l; };
  const wmRow = make('div', 'tb-row'); wmRow.append(lab('水印文字', wmText), lab('位置', spot), lab('大小', size), lab('不透明度', opacity), lab('颜色', color));
  const canvas = make('canvas', 'tb-canvas'); canvas.hidden = true;
  const dlRow = make('div', 'tb-row'), download = btn('⬇ 下载加好水印的图', 'tb-small primary'), copyImg = btn('复制图片'); dlRow.append(download, copyImg); dlRow.hidden = true;
  const wmStatus = make('p', 'tb-status');
  views.watermark.append(make('p', 'muted', '给图片加上你的账号水印，防搬运。图片只在这台电脑上处理，不会上传。'), drop, file, wmRow, wmStatus, canvas, dlRow);
  const wm = () => cleanWatermark({text: wmText.value, spot: spot.value, size: size.value, opacity: opacity.value, color: color.value});
  function draw() {
    if (!image) return;
    const s = wm(), scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
    const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const text = s.text.trim(); canvas.hidden = dlRow.hidden = false;
    if (!text) return;
    const px = Math.max(10, Math.round(Math.min(canvas.width, canvas.height * 1.6) * s.size / 100));
    ctx.save(); ctx.globalAlpha = s.opacity / 100; ctx.font = `700 ${px}px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif`;
    ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, px / 8);
    ctx.fillStyle = s.color === 'light' ? '#fff' : '#111'; ctx.strokeStyle = s.color === 'light' ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.7)';
    const put = (x, y) => { ctx.strokeText(text, x, y); ctx.fillText(text, x, y); };
    if (s.spot === 'tile') {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(-Math.PI / 6);
      const stepX = ctx.measureText(text).width + px * 3, stepY = px * 4, span = Math.hypot(canvas.width, canvas.height);
      for (let y = -span / 2, row = 0; y < span / 2; y += stepY, row++) for (let x = -span / 2 + (row % 2) * stepX / 2; x < span / 2; x += stepX) put(x, y);
    } else {
      const a = watermarkAnchor(s.spot, canvas.width, canvas.height, Math.round(px * .8)); ctx.textAlign = a.align; ctx.textBaseline = a.baseline; put(a.x, a.y);
    }
    ctx.restore();
  }
  async function loadImage(blob, name = 'image') {
    if (!blob || !/^image\//.test(blob.type)) { setStatus(wmStatus, '这不是图片文件。', true); return; }
    try { image?.close?.(); image = await createImageBitmap(blob); } catch { setStatus(wmStatus, '这张图读不出来，换一张试试。', true); return; }
    imageName = String(name).replace(/\.[^.]+$/, '').slice(0, 60) || 'image'; imageType = blob.type === 'image/png' ? 'image/png' : 'image/jpeg';
    draw(); setStatus(wmStatus, `已载入 ${image.width}×${image.height}${image.width > MAX_SIDE || image.height > MAX_SIDE ? `（太大，按比例缩到 ${MAX_SIDE} 以内）` : ''}。调好后点「下载」。`);
  }
  drop.onclick = () => file.click();
  file.onchange = () => { if (file.files[0]) void loadImage(file.files[0], file.files[0].name); file.value = ''; };
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.dataset.over = 'true'; });
  drop.addEventListener('dragleave', () => { drop.dataset.over = 'false'; });
  drop.addEventListener('drop', e => { e.preventDefault(); drop.dataset.over = 'false'; const f = e.dataTransfer?.files?.[0]; if (f) void loadImage(f, f.name); });
  const onPaste = e => { if (views.watermark.hidden) return; const f = [...(e.clipboardData?.files || [])].find(x => /^image\//.test(x.type)); if (f) { e.preventDefault(); void loadImage(f, '粘贴的图片'); } };
  doc.addEventListener('paste', onPaste);
  const saveWm = () => { draw(); void api.storage.local.set({[WATERMARK_KEY]: wm()}).catch(() => {}); };
  for (const n of [wmText, size, opacity]) n.addEventListener('input', saveWm);
  for (const n of [spot, color]) n.addEventListener('change', saveWm);
  download.onclick = async () => {
    if (!image) return;
    const blob = await new Promise(r => canvas.toBlob(r, imageType, .92)); if (!blob) { setStatus(wmStatus, '图片导出失败，再试一次。', true); return; }
    const d = new Date(), a = make('a'), url = URL.createObjectURL(blob);
    a.download = `${imageName}-水印-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.${imageType === 'image/png' ? 'png' : 'jpg'}`; a.href = url; a.hidden = true;
    doc.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  copyImg.onclick = async () => {
    try { const blob = await new Promise(r => canvas.toBlob(r, 'image/png')); await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]); copyImg.textContent = '已复制'; setTimeout(() => { copyImg.textContent = '复制图片'; }, 2000); }
    catch { setStatus(wmStatus, '浏览器不让复制图片，请用「下载」。', true); }
  };

  // —— X 限流自查 ——
  const trendBox = make('div', 'tb-trend'), handleInput = make('input'); handleInput.type = 'text'; handleInput.placeholder = '你的用户名，例如 bljping1'; handleInput.maxLength = 20;
  const hRow = make('div', 'tb-row'); hRow.append(lab('X 用户名', handleInput));
  const steps = make('ol', 'tb-steps');
  views.shadow.append(make('p', 'muted', 'X 没有公开的「限流查询」接口，网上的检测网站也只能做下面这几项检查。这里不联网替你查，也不会用你的账号做任何操作；结果只作参考。'),
    make('h3', '', '① 看数据：你自己帖子的浏览量有没有突然掉'), trendBox, make('h3', '', '② 用小号核对（最准）'), hRow, steps);
  async function loadTrend() {
    let r; try { r = await send({type: 'X_SUITE_GROWTH_GET', days: 7, board: 'posts', tier: 'all'}); } catch { r = null; }
    if (disposed) return;
    const g = r?.ok ? r.growth : null, t = viewTrend(g);
    trendBox.dataset.level = t.level;
    trendBox.replaceChildren(make('b', '', t.text));
    if (t.recent != null && t.previous != null) trendBox.append(make('div', '', `最近 7 天平均每条 ${compact(t.recent)} 浏览，前 7 天 ${compact(t.previous)}${t.change != null ? `（${t.change > 0 ? '+' : ''}${t.change}%）` : ''}。数字来自你在 X 上刷到自己帖子时记下的值。`));
    const h = g?.me?.handle || g?.handle; if (h && !handleInput.value) { handleInput.value = h; handle = h; paintSteps(); }
  }
  function paintSteps() {
    const h = (handleInput.value.trim().replace(/^@/, '').match(/^[A-Za-z0-9_]{1,15}$/) || [''])[0];
    const link = (text, url) => { const a = make('a', '', text); a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a; };
    const copyBtn = (text, value) => { const b = btn(text); b.onclick = async () => { try { await navigator.clipboard.writeText(value); b.textContent = '已复制'; } catch { /* ignore */ } }; return b; };
    const li = (...parts) => { const n = make('li'); n.append(...parts); return n; };
    const name = h ? '@' + h : '@你的用户名', search = h ? 'https://x.com/search?' + new URLSearchParams({q: `from:${h}`, f: 'live', src: 'typed_query'}) : 'https://x.com/search';
    steps.replaceChildren(
      li(make('b', '', '搜索封禁：'), `用另一个账号（小号，或请朋友）搜索 `, make('code', '', h ? `from:${h}` : 'from:你的用户名'), '，切到「最新」。能看到你最近的帖子 = 正常；一条都看不到 = 可能被搜索封禁。 ', copyBtn('复制搜索链接', search)),
      li(make('b', '', '搜索建议封禁：'), `小号在 X 搜索框里输入 ${name}（先别回车），下拉建议里有你 = 正常；没有 = 可能被降权。`),
      li(make('b', '', '回复降权：'), '小号打开你最近回复过的一条别人的帖子，往下翻：你的回复被收进「显示更多回复」或「可能含有冒犯性内容」里 = 回复被降权。'),
      li(make('b', '', '主页是否正常：'), '在无痕窗口（⌘⇧N）里打开你的主页：显示「此账号被暂时限制」之类的提示 = 账号被限制。 ', h ? link('打开主页', `https://x.com/${h}`) : '', ' ', h ? copyBtn('复制主页链接', `https://x.com/${h}`) : ''),
      li(make('b', '', '真的被限流了怎么办：'), '停几天别用自动化工具、别短时间里大量关注 / 点赞 / 发同样的回复；删掉可能违规的帖子；正常发原创内容，一般 1～2 周会恢复。'),
    );
  }
  handleInput.addEventListener('input', paintSteps);

  // —— 海报卡片 ——
  const cards = make('div', 'tb-cards');
  for (const [title, text, hash, label] of [
    ['长文转图片卡片', '把长文排成一张张图片卡片（带你的账号和头像），适合发图文。', '#creator', '打开「创作与卡片」'],
    ['AI 配图', '按帖子内容用本机 ChatGPT 或图片 API 生成配图：赛博朋克、3D 盲盒、极简、数据图等风格。', '#rewrite', '打开「AI 改写 → 配图」'],
    ['关系分享卡', '把你和互关好友的关系做成分享卡片。', '#share', '打开「关系分享卡」'],
  ]) { const c = make('div', 'tb-card'), go = make('a', 'button', label); go.href = hash; c.append(make('b', '', title), make('p', '', text), go); cards.append(c); }
  views.poster.append(make('p', 'muted', '海报和卡片用现成的这几个工具做：'), cards);

  // —— 读取保存的设置 ——
  root.replaceChildren(wrap);
  (async () => {
    const s = await api.storage.local.get([SCHEDULE_KEY, WATERMARK_KEY]).catch(() => ({}));
    if (disposed) return;
    schedule = cleanSchedule(s[SCHEDULE_KEY]); paintSchedule();
    const w = cleanWatermark(s[WATERMARK_KEY]); wmText.value = w.text; spot.value = w.spot; size.value = String(w.size); opacity.value = String(w.opacity); color.value = w.color;
    when.value = localInput(Math.ceil((Date.now() + 3600000) / 900000) * 900000); paintCount(); paintSteps();
    if (!w.text) { try { const r = await send({type: 'X_SUITE_GROWTH_GET', days: 7, board: 'posts', tier: 'all'}); const h = r?.growth?.me?.handle || r?.growth?.handle; if (h && !wmText.value && !disposed) wmText.value = '@' + h; } catch { /* ignore */ } }
    showTab(['schedule', 'watermark', 'shadow', 'poster'].includes(initial) ? initial : 'schedule');
  })();
  return {dispose() { disposed = true; api.storage.onChanged?.removeListener(onStorage); doc.removeEventListener('paste', onPaste); image?.close?.(); }};
}
