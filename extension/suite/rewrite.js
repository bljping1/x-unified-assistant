// AI 改写：单篇改写，或读取多个链接，融合不同来源的观点后重新创作；角度生成；按改写结果配图。
// 文字走所选 AI（本机 ChatGPT / 本机 Claude / API 直连）；配图走本机 ChatGPT 生图或「图片 API」。只生成草稿，发不发由你决定。
import {mountSourcePicker, explainAI} from './ai-source.js';
import {REWRITE_STYLES, REWRITE_LENGTHS, IMAGE_STYLES, IMAGE_RATIOS, count, splitSources, rewriteInput, anglesInput, imageInput, parseAngles, toggleBold, cleanRewrite} from './rewrite-core.js';
import {statusId, webUrl, HANDOFF_KEY, IMAGE_API_KEY, validImageApi} from './rewrite-background.js';

export const REWRITE_PREFS_KEY = 'x-suite:rewrite-prefs:v1';
export const IMAGE_SOURCE_KEY = 'x-suite:image-source:v1';
const DRAFTS_KEY = 'xSuite.studio.drafts.v1', MAX_DRAFTS = 30;
const MORE_ERRORS = {
  IMAGE_PROVIDER_UNSUPPORTED: '只有本机 ChatGPT 能生图（Claude 不出图）。', IMAGE_NOT_FOUND: '本机 ChatGPT 没有生成出图片：可能是 ChatGPT 套餐不含生图、额度用完，或这次被拒绝了。换个说法再试，或改用「图片 API」。',
  IMAGE_FAILED: '图片处理失败，再试一次。', IMAGE_API_NOT_CONFIGURED: '「图片 API」还没设置：在下面「图片 API 设置」里填接口地址、Key 和模型。',
  IMAGE_API_REJECTED: '图片接口拒绝了这次请求（模型名、尺寸或内容不被接受），换个模型或改写一下内容再试。', IMAGE_API_URL_INVALID: '接口地址要以 https:// 开头。',
  IMAGE_API_NO_MODELS: '这个接口读不到模型列表，请手动填写模型名。', LINK_PERMISSION: '没有允许读取这个网站。', LINK_NETWORK_ERROR: '连不上这个链接（可能要开代理）。',
  LINK_NOT_FOUND: '链接打不开（404）。', LINK_READ_FAILED: '链接读取失败。', LINK_EMPTY: '链接里没读到正文。', LINK_INVALID: '链接格式不对（只支持 https）。', LINK_NOT_TEXT: '这个链接不是网页。',
};
const say = code => MORE_ERRORS[code] || explainAI(code);
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };

export function mountRewrite(root, {api = globalThis.chrome} = {}) {
  const doc = root.ownerDocument, make = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  if (!doc.querySelector('style[data-rewrite-css]')) {
    const css = make('style'); css.dataset.rewriteCss = 'true'; css.textContent = `
      .rw{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;max-width:1100px}.rw [hidden]{display:none!important}.rw .panel{margin:0}
      .rw h2{margin:0 0 4px;font-size:20px}.rw .muted{color:#64748b;font-size:13px}
      .rw-tabs{display:flex;gap:6px;margin:12px 0}.rw-tab{background:#fff;color:#334155;border:1px solid #d6dee8;border-radius:999px;padding:6px 14px;font-weight:650}
      .rw-tab[aria-selected=true]{background:#1d6f6a;border-color:#1d6f6a;color:#fff}
      .rw-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:10px;margin:8px 0}
      .rw-grid label{font-size:13px;color:#475569}.rw-grid select,.rw-grid input[type=text]{width:100%;margin-top:4px}
      .rw textarea{width:100%;box-sizing:border-box;border:1px solid #d6dee8;border-radius:12px;padding:12px;font:15px/1.7 system-ui,"PingFang SC",sans-serif;resize:vertical}
      .rw-output{min-height:240px;font-size:16px!important}
      .rw-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}
      .rw-small{background:#fff;color:#334155;border:1px solid #cbd5e1;border-radius:999px;padding:6px 13px;font-weight:600}
      .rw-small.primary,.rw-go{background:#1d6f6a;border-color:#1d6f6a;color:#fff}
      .rw-status{min-height:20px;font-size:13px;color:#475569;margin:4px 0}.rw-status[data-error=true]{color:#dc2626}
      .rw-count{font-size:13px;color:#64748b}
      .rw-sources{display:flex;flex-direction:column;gap:6px;margin:6px 0}.rw-source{border:1px solid #e2e8f0;border-radius:10px;padding:6px 10px;font-size:13px;color:#334155;background:#f8fafc;overflow-wrap:anywhere}
      .rw-source b{color:#1d6f6a}.rw-source[data-error=true]{border-color:#fecaca;background:#fef2f2}
      .rw-angles{display:flex;flex-direction:column;gap:8px;margin-top:8px}.rw-angle{border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;background:#fff;display:flex;gap:10px;align-items:center}
      .rw-angle div{flex:1;min-width:0}.rw-angle b{display:block}.rw-angle span{color:#475569;font-size:13px}
      .rw-image{display:flex;flex-direction:column;gap:8px;align-items:flex-start}.rw-image img{max-width:100%;max-height:560px;border-radius:12px;border:1px solid #e2e8f0}
      .rw details{border:1px dashed #cbd5e1;border-radius:10px;padding:8px 12px}.rw summary{cursor:pointer;font-weight:650}
      .rw-tips{margin:6px 0 0;padding-left:18px;font-size:13px;color:#475569;line-height:1.8}`;
    doc.head.append(css);
  }
  let disposed = false, busy = null, requestId = null, sourceUrl = '', lastSources = [];
  const send = message => api.runtime.sendMessage(message);
  const wrap = make('div', 'rw');

  // —— 改写 / 角度 ——
  const panel = make('section', 'panel');
  panel.append(make('h2', '', 'AI 改写'), make('p', 'muted', '支持单篇改写，也可以粘贴多篇链接，融合不同来源的观点后重新创作。只生成草稿，发不发由你决定。'));
  const tabs = make('div', 'rw-tabs'), tabRewrite = make('button', 'rw-tab', 'AI 改写'), tabAngles = make('button', 'rw-tab', '角度生成');
  for (const t of [tabRewrite, tabAngles]) { t.type = 'button'; t.setAttribute('role', 'tab'); }
  tabs.setAttribute('role', 'tablist'); tabs.append(tabRewrite, tabAngles);
  const rewriteView = make('div'), anglesView = make('div');

  const grid = make('div', 'rw-grid');
  const field = (label, control) => { const l = make('label', '', label); l.append(control); return l; };
  const styleSel = make('select'); for (const s of REWRITE_STYLES) { const o = make('option', '', s.label); o.value = s.id; o.title = s.rule; styleSel.append(o); }
  const lengthSel = make('select'); for (const [v, t] of REWRITE_LENGTHS) { const o = make('option', '', t); o.value = v; lengthSel.append(o); }
  const extra = make('input'); extra.type = 'text'; extra.maxLength = 300; extra.placeholder = '例如：语气更直接，保留关键数据';
  grid.append(field('写作风格', styleSel), field('目标字数', lengthSel), field('本次附加要求（可选）', extra));
  const content = make('textarea'); content.rows = 7; content.maxLength = 30000;
  content.placeholder = '粘贴正文或链接；正文和链接可以混合输入，多个链接建议一行一个（最多 5 个）。X 帖子链接和普通网页都会自动读取正文作为素材。';
  const optRow = make('div', 'rw-row');
  const mineLabel = make('label'); Object.assign(mineLabel.style, {display: 'inline-flex', gap: '6px', alignItems: 'center'});
  const mine = make('input'); mine.type = 'checkbox'; mine.checked = true; mineLabel.append(mine, doc.createTextNode('按「我的风格」写'));
  optRow.append(mineLabel);
  const picker = mountSourcePicker(optRow, {api, label: '用'});
  const tips = make('details'); tips.append(make('summary', '', '你可以这样使用'));
  const tipList = make('ul', 'rw-tips');
  for (const t of ['在 X 上点帖子下面的「改写」，会直接在 X 页面里改写；面板里点「配图 / 角度 →」会带着原帖和改写结果来到这里。', '贴 2～5 个讲同一件事的链接，AI 会融合不同来源的观点重写，并点出分歧。',
    '先用「角度生成」挑一个切入点，再点「用这个角度改写」。', '改完可以直接编辑；选中英文或数字点「B」能变成 X 上的粗体。', '下面的「配图」会优先用改写结果生图，结果为空时用原始素材。'])
    tipList.append(make('li', '', t));
  tips.append(tipList);
  const sources = make('div', 'rw-sources');
  const goRow = make('div', 'rw-row'), go = make('button', 'rw-go', '✏️ 改写'), cancel = make('button', 'rw-small', '取消'), counts = make('span', 'rw-count', '改写前 0 字 → 改写后 0 字');
  go.type = cancel.type = 'button'; cancel.hidden = true; goRow.append(go, cancel, counts);
  const status = make('p', 'rw-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const output = make('textarea', 'rw-output'); output.placeholder = '点击「改写」生成新内容，结果可直接编辑。'; output.maxLength = 25000;
  const actions = make('div', 'rw-row');
  const bold = make('button', 'rw-small', 'B'), copy = make('button', 'rw-small', '📋 复制'), post = make('button', 'rw-small primary', '去 X 发布'), save = make('button', 'rw-small', '存草稿');
  bold.title = '选中英文或数字后点一下，变成 X 上的粗体；再点一次还原（中文没有粗体字符）'; post.title = '打开 X 发帖页并带上这段文字，由你自己点发布';
  const linkLabel = make('label'); Object.assign(linkLabel.style, {display: 'inline-flex', gap: '6px', alignItems: 'center', fontSize: '13px'});
  const withLink = make('input'); withLink.type = 'checkbox'; linkLabel.append(withLink, doc.createTextNode('附上原文链接')); linkLabel.hidden = true;
  for (const b of [bold, copy, post, save]) b.type = 'button';
  actions.append(bold, copy, post, save, linkLabel);
  rewriteView.append(grid, make('label', '', '基于内容'), content, optRow, tips, sources, goRow, status, output, actions);

  const topic = make('input'); topic.type = 'text'; topic.maxLength = 2000; topic.placeholder = '输入文章标题、事件，或粘贴一个链接';
  topic.style.width = '100%';
  const angleRow = make('div', 'rw-row'), angleGo = make('button', 'rw-go', '生成角度'); angleGo.type = 'button'; angleRow.append(angleGo);
  const angleStatus = make('p', 'rw-status'); angleStatus.setAttribute('role', 'status');
  const angleList = make('div', 'rw-angles');
  anglesView.append(make('p', 'muted', '还没想好从哪个角度写？给一个标题、事件或链接，AI 给出 6 个不同的切入角度，挑一个再改写。'), topic, angleRow, angleStatus, angleList);
  panel.append(tabs, rewriteView, anglesView);

  // —— 配图 ——
  const imgPanel = make('section', 'panel');
  imgPanel.append(make('h2', '', '配图'), make('p', 'muted', '优先使用改写结果生成配图；结果为空时使用上方原始素材。改写与生图互不影响。'));
  const imgGrid = make('div', 'rw-grid');
  const imgStyle = make('select'); for (const s of IMAGE_STYLES) { const o = make('option', '', s.label); o.value = s.id; o.title = s.zh; imgStyle.append(o); }
  const imgRatio = make('select'); for (const [v, t] of IMAGE_RATIOS) { const o = make('option', '', t); o.value = v; imgRatio.append(o); }
  const imgSource = make('select');
  for (const [v, t] of [['codex', '本机 ChatGPT（不用 Key）'], ['api', '图片 API']]) { const o = make('option', '', t); o.value = v; imgSource.append(o); }
  imgGrid.append(field('配图风格', imgStyle), field('配图比例', imgRatio), field('用哪个生图', imgSource));
  const imgRow = make('div', 'rw-row'), imgGo = make('button', 'rw-go', '🎨 生图'); imgGo.type = 'button'; imgRow.append(imgGo);
  const imgStatus = make('p', 'rw-status'); imgStatus.setAttribute('role', 'status'); imgStatus.setAttribute('aria-live', 'polite');
  const imgBox = make('div', 'rw-image');
  const apiBox = make('details'); apiBox.append(make('summary', '', '图片 API 设置（选「图片 API」时用）'));
  const apiGrid = make('div', 'rw-grid');
  const preset = make('select');
  for (const [v, t] of [['openai', 'OpenAI 官方'], ['cometapi', 'CometAPI 中转'], ['custom', '其他 OpenAI 兼容接口']]) { const o = make('option', '', t); o.value = v; preset.append(o); }
  const baseURL = make('input'); baseURL.type = 'text'; baseURL.placeholder = 'https://api.openai.com/v1'; baseURL.spellcheck = false;
  const apiKey = make('input'); apiKey.type = 'password'; apiKey.autocomplete = 'new-password'; apiKey.placeholder = '粘贴 API Key';
  const model = make('input'); model.type = 'text'; model.placeholder = '例如 gpt-image-1'; model.spellcheck = false; model.setAttribute('list', 'rw-image-models');
  const modelList = make('datalist'); modelList.id = 'rw-image-models';
  apiGrid.append(field('服务商', preset), field('接口地址', baseURL), field('API Key', apiKey), field('模型', model), modelList);
  const apiRow = make('div', 'rw-row'), detect = make('button', 'rw-small', '检测模型'), apiSave = make('button', 'rw-small primary', '保存'), apiClear = make('button', 'rw-small', '删除');
  for (const b of [detect, apiSave, apiClear]) b.type = 'button';
  apiRow.append(detect, apiSave, apiClear);
  const apiStatus = make('p', 'rw-status');
  apiBox.append(make('p', 'muted', '支持 OpenAI 兼容的 /images/generations 接口（OpenAI、CometAPI、豆包、硅基流动等平台大多兼容）。Key 只存在本机这个扩展里，只发往你填的接口地址。'), apiGrid, apiRow, apiStatus);
  imgPanel.append(imgGrid, imgRow, imgStatus, imgBox, apiBox);
  wrap.append(panel, imgPanel); root.append(wrap);

  // —— 状态 ——
  const setStatus = (node, text, error = false) => { node.textContent = text; node.dataset.error = String(error); };
  function selectTab(which) {
    tabRewrite.setAttribute('aria-selected', String(which === 'rewrite')); tabAngles.setAttribute('aria-selected', String(which === 'angles'));
    rewriteView.hidden = which !== 'rewrite'; anglesView.hidden = which !== 'angles';
  }
  tabRewrite.onclick = () => selectTab('rewrite'); tabAngles.onclick = () => selectTab('angles'); selectTab('rewrite');
  function paint() {
    go.disabled = !!busy; cancel.hidden = busy !== 'rewrite'; angleGo.disabled = !!busy; imgGo.disabled = !!busy;
    counts.textContent = `改写前 ${count(lastSources.map(s => s.text).join('') || splitSources(content.value).text)} 字 → 改写后 ${count(output.value)} 字`;
    linkLabel.hidden = !sourceUrl;
  }
  output.addEventListener('input', paint); content.addEventListener('input', () => { lastSources = []; paint(); });
  const prefs = () => ({style: styleSel.value, length: lengthSel.value, mine: mine.checked, imageStyle: imgStyle.value, imageRatio: imgRatio.value});
  const savePrefs = () => { void api.storage.local.set({[REWRITE_PREFS_KEY]: prefs()}).catch(() => {}); };
  for (const c of [styleSel, lengthSel, mine, imgStyle, imgRatio]) c.addEventListener('change', savePrefs);
  imgSource.addEventListener('change', () => { void api.storage.local.set({[IMAGE_SOURCE_KEY]: imgSource.value}); if (imgSource.value === 'api') apiBox.open = true; });

  // —— 读链接 ——
  async function permit(links) {
    const origins = [...new Set(links.filter(u => !statusId(u)).map(u => webUrl(u)?.origin).filter(Boolean))].map(o => o + '/*');
    if (!origins.length || !api.permissions?.request) return true;
    try { return await api.permissions.request({origins}); } catch { return false; }
  }
  function sourceRow(s) {
    const row = make('div', 'rw-source'); row.dataset.error = String(!s.ok);
    row.append(make('b', '', s.ok ? ({x: 'X 帖子 ', web: '网页 ', text: '正文 '}[s.kind] || '素材 ') : '读取失败 '), doc.createTextNode(s.ok ? `${s.title} · ${count(s.text)} 字` : `${s.url} · ${say(s.error)}`));
    return row;
  }
  async function collect() {
    const {links, text} = splitSources(content.value), out = [];
    if (text) out.push({ok: true, kind: 'text', title: links.length ? '粘贴的正文' : '', text});
    for (const url of links) {
      let r; try { r = await send({type: 'X_SUITE_LINK_READ', url}); } catch { r = {ok: false, error: 'LINK_READ_FAILED'}; }
      out.push(r?.ok ? r : {ok: false, url, error: r?.error || 'LINK_READ_FAILED'});
      if (r?.ok && r.kind === 'x' && !sourceUrl) sourceUrl = r.url;
    }
    sources.replaceChildren(...out.filter(s => s.kind !== 'text' || links.length).map(sourceRow));
    return out.filter(s => s.ok);
  }

  // —— 改写 ——
  async function run() {
    if (busy) return;
    const {links} = splitSources(content.value);
    if (!content.value.trim()) { setStatus(status, '先在「基于内容」里粘贴正文或链接。', true); return; }
    const allowed = await permit(links); // 需要在点击里请求网站读取权限
    busy = 'rewrite'; paint();
    try {
      if (links.length) setStatus(status, `正在读取 ${links.length} 个链接…`);
      if (!allowed) setStatus(status, '没有允许读取部分网站，这些链接会跳过。');
      const got = await collect(); if (disposed) return;
      if (!got.length) { setStatus(status, '没有可用的素材：链接都没读到正文，请直接粘贴正文。', true); return; }
      lastSources = got; paint();
      requestId = 'rw-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
      setStatus(status, `正在用「${picker.select.selectedOptions[0]?.textContent || 'AI'}」改写…` + (picker.select.value === 'direct' ? '' : '（本机 AI 约 10–60 秒）'));
      let r;
      try { r = await send({type: 'X_SUITE_AI', task: mine.checked ? 'x_rewrite' : 'x_rewrite_free', input: rewriteInput({style: styleSel.value, length: lengthSel.value, extra: extra.value, sources: got}), requestId}); }
      catch { r = {ok: false, error: 'EXTENSION_UNAVAILABLE'}; }
      if (disposed) return;
      if (r?.ok) { output.value = cleanRewrite(r.result); setStatus(status, '改写好了，可以直接改；满意就「去 X 发布」或「复制」。'); }
      else setStatus(status, say(r?.error), r?.error !== 'CANCELLED');
    } finally { busy = null; requestId = null; if (!disposed) paint(); }
  }
  go.onclick = () => void run();
  cancel.onclick = () => { if (requestId) void send({type: 'X_SUITE_AI_CANCEL', requestId}).catch(() => {}); };
  bold.onclick = () => {
    const {selectionStart: a, selectionEnd: b} = output; if (a === b) { setStatus(status, '先在结果里选中要加粗的英文或数字。'); return; }
    output.setRangeText(toggleBold(output.value.slice(a, b)), a, b, 'select'); output.focus(); paint();
  };
  const finalText = () => { const t = output.value.trim(); return withLink.checked && sourceUrl && !t.includes(sourceUrl) ? `${t}\n\n${sourceUrl}` : t; };
  copy.onclick = async () => { const t = finalText(); if (!t) return; try { await navigator.clipboard.writeText(t); setStatus(status, '已复制。'); } catch { output.select(); setStatus(status, '浏览器不允许自动复制，已选中全文，按 ⌘C 复制。', true); } };
  post.onclick = () => { const t = finalText(); if (!t) return; void api.tabs.create({url: 'https://x.com/intent/post?text=' + encodeURIComponent(t.slice(0, 4000))}); setStatus(status, '已打开 X 发帖页，检查后由你自己点「发布」。配图要在发帖页里手动添加。'); };
  save.onclick = async () => {
    const t = output.value.trim(); if (!t) return;
    const list = (await api.storage.local.get(DRAFTS_KEY))[DRAFTS_KEY], drafts = Array.isArray(list) ? list.filter(d => typeof d?.text === 'string') : [];
    drafts.unshift({at: Date.now(), text: t, topic: lastSources[0]?.title || 'AI 改写', style: 'rewrite-' + styleSel.value});
    await api.storage.local.set({[DRAFTS_KEY]: drafts.slice(0, MAX_DRAFTS)}); setStatus(status, '已存草稿（在「发帖助手 → 我的草稿」里）。');
  };

  // —— 角度 ——
  angleGo.onclick = async () => {
    if (busy) return;
    const value = topic.value.trim(); if (!value) { setStatus(angleStatus, '先输入标题、事件或链接。', true); return; }
    const {links, text} = splitSources(value), allowed = await permit(links);
    busy = 'angles'; paint(); angleList.replaceChildren();
    try {
      let material = text;
      for (const url of allowed ? links.slice(0, 2) : []) {
        setStatus(angleStatus, '正在读取链接…');
        const r = await send({type: 'X_SUITE_LINK_READ', url}).catch(() => null);
        if (r?.ok) material += `\n\n（${r.title}）\n${r.text.slice(0, 4000)}`;
      }
      if (!material.trim()) { setStatus(angleStatus, '链接没读到正文，请直接输入标题或事件。', true); return; }
      setStatus(angleStatus, '正在生成角度…');
      let r; try { r = await send({type: 'X_SUITE_AI', task: 'x_angles', input: anglesInput(material)}); } catch { r = {ok: false, error: 'EXTENSION_UNAVAILABLE'}; }
      if (disposed) return;
      const list = r?.ok ? parseAngles(r.result) : [];
      if (!r?.ok) { setStatus(angleStatus, say(r?.error), true); return; }
      if (!list.length) { setStatus(angleStatus, say('API_RESPONSE_INVALID'), true); return; }
      setStatus(angleStatus, `给你 ${list.length} 个角度，挑一个点「用这个角度改写」。`);
      angleList.replaceChildren(...list.map(a => {
        const row = make('div', 'rw-angle'), info = make('div'), use = make('button', 'rw-small primary', '用这个角度改写');
        info.append(make('b', '', a.name), make('span', '', a.how)); use.type = 'button';
        use.onclick = () => { extra.value = `从「${a.name}」这个角度写：${a.how}`.slice(0, 300); if (!content.value.trim()) content.value = value; lastSources = []; selectTab('rewrite'); paint(); setStatus(status, '已带上角度，点「改写」。'); };
        row.append(info, use); return row;
      }));
    } finally { busy = null; if (!disposed) paint(); }
  };

  // —— 配图 ——
  function showImage(src, remote) {
    imgBox.replaceChildren();
    const img = make('img'); img.src = src; img.alt = 'AI 生成的配图';
    const row = make('div', 'rw-row'), download = make('a', 'rw-small', '⬇ 下载'), copyImg = make('button', 'rw-small', '复制图片');
    download.href = src; download.download = `X统一助手配图-${stamp()}.${src.startsWith('data:image/png') ? 'png' : 'jpg'}`; download.target = '_blank'; download.rel = 'noopener';
    copyImg.type = 'button';
    copyImg.onclick = async () => {
      try {
        const blob = await (await fetch(src)).blob(), bitmap = await createImageBitmap(blob), canvas = doc.createElement('canvas');
        canvas.width = bitmap.width; canvas.height = bitmap.height; canvas.getContext('2d').drawImage(bitmap, 0, 0);
        const png = await new Promise(res => canvas.toBlob(res, 'image/png'));
        await navigator.clipboard.write([new ClipboardItem({'image/png': png})]);
        setStatus(imgStatus, '已复制图片，到 X 发帖框里按 ⌘V 粘贴。');
      } catch { setStatus(imgStatus, remote ? '这张图在对方服务器上，浏览器不让直接复制：请点「下载」或右键图片复制。' : '复制失败，请点「下载」。', true); }
    };
    row.append(download, copyImg); imgBox.append(img, row);
  }
  imgGo.onclick = async () => {
    if (busy) return;
    const text = output.value.trim() || splitSources(content.value).text || lastSources.map(s => s.text).join('\n\n');
    if (!text) { setStatus(imgStatus, '先改写一条，或在上面粘贴素材。', true); return; }
    busy = 'image'; paint(); imgBox.replaceChildren();
    try {
      if (imgSource.value === 'codex') {
        setStatus(imgStatus, '正在用本机 ChatGPT 生图，大约 1～3 分钟…');
        let r; try { r = await send({type: 'X_SUITE_AI', task: 'x_image', input: imageInput({text, style: imgStyle.value, ratio: imgRatio.value})}); } catch { r = {ok: false, error: 'EXTENSION_UNAVAILABLE'}; }
        if (disposed) return;
        if (r?.ok) { showImage(r.result, false); setStatus(imgStatus, '生成好了。原图也保存在你电脑的 ~/.codex/generated_images 里。'); }
        else setStatus(imgStatus, say(r?.error), true);
        return;
      }
      setStatus(imgStatus, '先写一段英文画面描述…');
      let p; try { p = await send({type: 'X_SUITE_AI', task: 'x_image_prompt', input: imageInput({text, style: imgStyle.value, ratio: imgRatio.value, english: true})}); } catch { p = {ok: false, error: 'EXTENSION_UNAVAILABLE'}; }
      if (disposed) return;
      if (!p?.ok) { setStatus(imgStatus, '写画面描述失败：' + say(p?.error), true); return; }
      const promptText = String(p.result).replace(/^["'“]|["'”]$/g, '').trim().slice(0, 3800);
      setStatus(imgStatus, '正在调用图片 API 生图…');
      let r; try { r = await send({type: 'X_SUITE_IMAGE_API', prompt: promptText, ratio: imgRatio.value}); } catch { r = {ok: false, error: 'EXTENSION_UNAVAILABLE'}; }
      if (disposed) return;
      if (r?.ok) { showImage(r.image, !!r.remote); setStatus(imgStatus, '生成好了。'); imgBox.append(make('p', 'muted', '画面描述：' + promptText)); }
      else setStatus(imgStatus, say(r?.error), true);
    } finally { busy = null; if (!disposed) paint(); }
  };
  const PRESETS = {openai: 'https://api.openai.com/v1', cometapi: 'https://api.cometapi.com/v1', custom: ''};
  preset.onchange = () => { if (PRESETS[preset.value] || !baseURL.value) baseURL.value = PRESETS[preset.value]; };
  async function originAllowed(url) {
    const u = webUrl(url); if (!u) return false;
    if (!api.permissions?.request) return true;
    try { return await api.permissions.request({origins: [u.origin + '/*']}); } catch { return false; }
  }
  detect.onclick = async () => {
    const url = baseURL.value.trim(); if (!webUrl(url)) { setStatus(apiStatus, say('IMAGE_API_URL_INVALID'), true); return; }
    if (!(await originAllowed(url))) { setStatus(apiStatus, '没有允许访问这个接口地址。', true); return; }
    setStatus(apiStatus, '正在读取模型列表…');
    const r = await send({type: 'X_SUITE_IMAGE_MODELS', baseURL: url, apiKey: apiKey.value.trim()}).catch(() => null);
    if (!r?.ok) { setStatus(apiStatus, say(r?.error || 'API_HTTP_ERROR'), true); return; }
    modelList.replaceChildren(...r.models.map(id => { const o = make('option'); o.value = id; return o; }));
    if (r.models.length && !model.value) model.value = r.models[0];
    setStatus(apiStatus, r.models.length ? `读到 ${r.models.length} 个${r.filtered ? '图片' : ''}模型，在「模型」里选一个再保存。` : say('IMAGE_API_NO_MODELS'));
  };
  apiSave.onclick = async () => {
    const saved = (await api.storage.local.get(IMAGE_API_KEY))[IMAGE_API_KEY];
    const next = {preset: preset.value, baseURL: baseURL.value.trim().replace(/\/+$/, ''), apiKey: apiKey.value.trim() || saved?.apiKey || '', model: model.value.trim()};
    if (!validImageApi(next)) { setStatus(apiStatus, next.apiKey ? '接口地址或模型格式不对。' : '请先粘贴 API Key。', true); return; }
    if (!(await originAllowed(next.baseURL))) { setStatus(apiStatus, '没有允许访问这个接口地址，没有保存。', true); return; }
    await api.storage.local.set({[IMAGE_API_KEY]: next, [IMAGE_SOURCE_KEY]: 'api'}); imgSource.value = 'api'; apiKey.value = '';
    apiKey.placeholder = '已保存；留空表示不更换'; setStatus(apiStatus, `已保存：${next.model}。配图已切到「图片 API」。`);
  };
  apiClear.onclick = async () => { await api.storage.local.remove(IMAGE_API_KEY); apiKey.value = ''; apiKey.placeholder = '粘贴 API Key'; setStatus(apiStatus, '已删除图片 API 设置。'); };

  // —— 读取保存的设置、从 X 带过来的原帖 ——
  (async () => {
    const s = await api.storage.local.get([REWRITE_PREFS_KEY, IMAGE_SOURCE_KEY, IMAGE_API_KEY, HANDOFF_KEY]).catch(() => ({}));
    if (disposed) return;
    const p = s[REWRITE_PREFS_KEY] || {};
    if (REWRITE_STYLES.some(x => x.id === p.style)) styleSel.value = p.style; else styleSel.value = 'viral';
    if (REWRITE_LENGTHS.some(([v]) => v === p.length)) lengthSel.value = p.length;
    if (typeof p.mine === 'boolean') mine.checked = p.mine;
    if (IMAGE_STYLES.some(x => x.id === p.imageStyle)) imgStyle.value = p.imageStyle;
    if (IMAGE_RATIOS.some(([v]) => v === p.imageRatio)) imgRatio.value = p.imageRatio;
    imgSource.value = s[IMAGE_SOURCE_KEY] === 'api' ? 'api' : 'codex';
    const a = s[IMAGE_API_KEY];
    if (a) { preset.value = ['openai', 'cometapi', 'custom'].includes(a.preset) ? a.preset : 'custom'; baseURL.value = a.baseURL || ''; model.value = a.model || ''; apiKey.placeholder = a.apiKey ? '已保存；留空表示不更换' : '粘贴 API Key'; }
    else baseURL.value = PRESETS.openai;
    const h = s[HANDOFF_KEY];
    if (h && Date.now() - (h.at || 0) < 10 * 60000) {
      content.value = h.text || h.url || ''; sourceUrl = h.url || ''; withLink.checked = false;
      if (typeof h.result === 'string' && h.result.trim()) output.value = h.result.slice(0, 25000);
      lastSources = h.text ? [{ok: true, kind: 'x', title: h.author ? `@${h.author}` : 'X 帖子', text: h.text}] : [];
      sources.replaceChildren(...lastSources.map(sourceRow));
      setStatus(status, h.result?.trim() ? `已带上${h.author ? ` @${h.author} 的` : ''}帖子和在 X 上改好的结果，可以往下生成配图。` : `已带上${h.author ? ` @${h.author} 的` : ''}帖子，选好写法和字数后点「改写」。`);
      void api.storage.local.remove(HANDOFF_KEY);
    }
    paint();
  })();
  paint();
  return {dispose() { disposed = true; picker.dispose(); if (requestId) void send({type: 'X_SUITE_AI_CANCEL', requestId}).catch(() => {}); }};
}
