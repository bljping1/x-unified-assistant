import { paginateCardText, isSafeXUrl, isSafeMediaUrl, normalizePublishData } from './creator-guard.js';

const DRAFT_KEY = 'xSuiteCreatorDraftV1';
const THEMES = { paper: ['#f7f3e9', '#18232e', '#315f59'], blue: ['#102641', '#f3f7fc', '#84c7ff'], green: ['#edf3ed', '#203b32', '#49785f'] };
const $ = (root, selector) => root.querySelector(selector);
const value = (root, name) => $(root, `[name="${name}"]`).value;

export function renderTextCards({ title = '', content = '', theme = 'paper', ratio = '3:4', fontSize = 40, footer = 'X 统一助手' }, documentRef = document) {
  if (!content.trim()) throw new Error('请先输入正文');
  const width = 1080, height = ratio === '1:1' ? 1080 : ratio === '16:9' ? 608 : 1440;
  const font = Math.max(28, Math.min(60, Number(fontSize) || 40));
  const measureCanvas = documentRef.createElement('canvas');
  const measure = measureCanvas.getContext('2d');
  if (!measure) throw new Error('当前浏览器无法使用 Canvas');
  measure.font = 'bold 52px system-ui, "PingFang SC", sans-serif';
  const titleLines = title.trim() ? paginateCardText(title.trim(), { rows: 100, maxWidth: width - 144, measure: text => measure.measureText(text).width }).flat() : [];
  const top = titleLines.length ? 110 + titleLines.length * 65 + 30 : 130;
  const lineHeight = Math.round(font * 1.65);
  const rows = Math.floor((height - top - 115) / lineHeight);
  if (rows < 1) throw new Error('标题在当前比例下过长，请缩短标题或选择竖图');
  measure.font = `${font}px system-ui, "PingFang SC", sans-serif`;
  const pages = paginateCardText(content, { rows, maxWidth: width - 144, measure: text => measure.measureText(text).width });
  if (pages.length > 40) throw new Error('正文将生成超过 40 张卡片，请缩短正文或减小字号');
  const [background, foreground, accent] = THEMES[theme] || THEMES.paper;
  return pages.map((lines, index) => {
    const canvas = documentRef.createElement('canvas'); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = background; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = accent; ctx.fillRect(72, 60, 76, 8);
    ctx.textBaseline = 'top'; ctx.fillStyle = foreground;
    if (title.trim()) {
      ctx.font = 'bold 52px system-ui, "PingFang SC", sans-serif';
      titleLines.forEach((line, row) => ctx.fillText(line, 72, 102 + row * 65));
    }
    ctx.font = `${font}px system-ui, "PingFang SC", sans-serif`;
    lines.forEach((line, row) => ctx.fillText(line, 72, top + row * lineHeight));
    ctx.fillStyle = accent; ctx.font = '24px system-ui, "PingFang SC", sans-serif';
    ctx.fillText(footer.slice(0, 32), 72, height - 65);
    ctx.textAlign = 'right'; ctx.fillText(`${index + 1} / ${pages.length}`, width - 72, height - 65);
    return { url: canvas.toDataURL('image/png'), name: `文字卡片-${String(index + 1).padStart(2, '0')}.png`, type: 'image/png' };
  });
}

export function mountCreator(root, { view = 'creator' } = {}) {
  if (!document.querySelector('[data-creator-css]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = new URL('./creator.css', import.meta.url).href; link.dataset.creatorCss = 'true'; document.head.append(link);
  }
  let disposed = false, cards = [], uploads = [], library = null, libraryAccount = null, draftTimer = null;
  const objectUrls = new Set();
  const abort = new AbortController();
  root.innerHTML = `<section class="creator-shell">
    <header class="creator-heading"><div><p class="creator-eyebrow">内容工作台</p><h2></h2><p>从素材到卡片、再到平台确认页，保留每一步编辑。</p></div><button type="button" data-action="advanced">打开 X 高级卡片编辑</button></header>
    <p class="creator-status" role="status" aria-live="polite"></p>
    <div class="creator-grid"><div class="creator-editor">
      <section class="creator-box"><h3>素材与正文</h3><div class="creator-row"><button type="button" data-action="paste">粘贴到正文</button><button type="button" data-action="library">从素材库选择</button></div>
      <div class="creator-library" hidden><label>素材账户<select name="account"></select></label><p class="creator-library-note"></p><div class="creator-library-list"></div></div>
      <label>来源链接（可选）<input name="source" type="url" placeholder="https://x.com/用户名/status/帖子编号"></label>
      <label>标题<input name="title" maxlength="180" placeholder="给这次内容起一个标题"></label>
      <label>正文<textarea name="content" rows="14" maxlength="50000" placeholder="粘贴素材，或从右侧素材库导入后编辑"></textarea></label>
      <div class="creator-row"><button type="button" data-action="save">保存草稿</button><button type="button" data-action="rewrite">AI 改写</button><button type="button" data-action="review">AI 审稿</button><span class="creator-count"></span></div>
      <div class="creator-ai" hidden><h4>AI 结果</h4><pre></pre><button type="button" data-action="apply-ai" hidden>使用这版正文</button></div></section>
      <section class="creator-box"><h3>本地图片与视频</h3><p>可添加图片，或选择一个视频。文件仅用于你确认的分发任务。</p>
      <label class="creator-file">选择图片 / 视频<input name="media" type="file" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime" multiple></label>
      <div class="creator-media-list"></div><small>图片单个最多 8 MB，视频最多 100 MB；本地附件只在当前工作台打开期间有效。</small></section>
    </div><div class="creator-tools">
      <section class="creator-box"><h3>文字卡片</h3><div class="creator-options">
      <label>配色<select name="theme"><option value="paper">暖纸</option><option value="blue">深蓝</option><option value="green">浅绿</option></select></label>
      <label>比例<select name="ratio"><option value="3:4">3:4 竖图</option><option value="1:1">1:1 方图</option><option value="16:9">16:9 横图</option></select></label>
      <label>字号<input name="fontSize" type="number" min="28" max="60" value="40"></label><label>页脚<input name="footer" maxlength="32" value="X 统一助手"></label></div>
      <div class="creator-row"><button type="button" data-action="generate">生成 / 更新卡片</button><button type="button" data-action="download" disabled>逐张下载 PNG</button></div>
      <div class="creator-card-previews"></div><p>完整的头像、数据、背景、自定义模板及原图/视频选择，请打开 X 帖子操作栏的纸飞机分发按钮。</p></section>
      <section class="creator-box creator-distribution"><h3>分发任务</h3><label>内容形式<select name="kind"><option value="DYNAMIC">图文</option><option value="VIDEO">视频</option></select></label>
      <fieldset><legend>选择目标平台</legend><label><input type="checkbox" name="platform" value="DOUYIN"> 抖音</label><label><input type="checkbox" name="platform" value="REDNOTE"> 小红书</label><label><input type="checkbox" name="platform" value="OKJIKE"> 即刻</label></fieldset>
      <label class="creator-check"><input type="checkbox" name="includeCards" checked> 图文包含当前生成的卡片</label>
      <button type="button" class="creator-primary" data-action="publish">检查内容并打开分发确认页</button>
      <p>默认仅打开平台并填入内容。自动发送须在确认页单独启用，并逐次核对平台、正文及素材。平台填充和发送仍待真实平台验收。</p></section>
    </div></div></section>`;
  const shell = $(root, '.creator-shell');
  $(shell, 'h2').textContent = view === 'publish' ? '多平台分发' : '创作与卡片';
  const status = (text, isError = false) => { if (!disposed) { $(shell, '.creator-status').textContent = text; $(shell, '.creator-status').classList.toggle('is-error', isError); } };
  const readDraft = () => ({ title: value(shell, 'title'), content: value(shell, 'content'), source: value(shell, 'source'), theme: value(shell, 'theme'), ratio: value(shell, 'ratio'), fontSize: value(shell, 'fontSize'), footer: value(shell, 'footer'), savedAt: Date.now() });
  const count = () => { $(shell, '.creator-count').textContent = `${Array.from(value(shell, 'content')).length} 字`; };
  const save = async () => { await chrome.storage.local.set({ [DRAFT_KEY]: readDraft() }); };
  const changed = () => { count(); clearTimeout(draftTimer); draftTimer = setTimeout(() => save().catch(e => status(String(e), true)), 500); };
  const send = async message => { const response = await chrome.runtime.sendMessage(message); if (!response || response.ok === false || response.error) throw new Error(response?.error || '扩展后台未返回结果'); return response; };
  const listen = (element, event, callback) => element.addEventListener(event, callback, { signal: abort.signal });
  const drawMedia = () => {
    const list = $(shell, '.creator-media-list'); list.replaceChildren();
    uploads.forEach((item, index) => { const row = document.createElement('div'); row.className = 'creator-media-row'; const name = document.createElement('span'); name.textContent = item.name; const button = document.createElement('button'); button.type = 'button'; button.textContent = '移除'; button.addEventListener('click', () => { uploads.splice(index, 1); if (objectUrls.delete(item.url)) URL.revokeObjectURL(item.url); drawMedia(); }); row.append(name, button); list.append(row); });
  };
  const drawCards = () => {
    const list = $(shell, '.creator-card-previews'); list.replaceChildren();
    cards.forEach((card, index) => { const a = document.createElement('a'); a.href = card.url; a.download = card.name; a.title = `下载第 ${index + 1} 张`; const image = document.createElement('img'); image.src = card.url; image.alt = `文字卡片第 ${index + 1} 张，共 ${cards.length} 张`; a.append(image); list.append(a); });
    $(shell, '[data-action="download"]').disabled = cards.length === 0;
  };
  let cardDraftSignature = '', aiText = '';
  const generate = () => { const draft = readDraft(); cards = renderTextCards(draft); cardDraftSignature = JSON.stringify(draftFields(draft)); drawCards(); status(`已生成 ${cards.length} 张卡片。点击预览可下载单张。`); };
  const draftFields = draft => [draft.title, draft.content, draft.theme, draft.ratio, draft.fontSize, draft.footer];
  async function loadLibrary(account) {
    const result = await send({ type: 'X_SUITE_READER_GET', ...(account ? { account } : {}) });
    library = result.data; libraryAccount = result.account;
    const select = $(shell, '[name="account"]'); select.replaceChildren();
    for (const name of result.accounts || []) { const option = document.createElement('option'); option.value = name; option.textContent = `@${name}`; option.selected = name === result.account; select.append(option); }
    $(shell, '.creator-library').hidden = false;
    $(shell, '.creator-library-note').textContent = result.account ? `仅显示 @${result.account} 的本地素材；来自已浏览页面，覆盖不等于完整账号历史。` : '暂无已采集素材。请先到 X 使用阅读收集功能。';
    const list = $(shell, '.creator-library-list'); list.replaceChildren();
    const posts = Array.isArray(library?.posts) ? library.posts : Object.values(library?.posts || {});
    for (const post of posts.slice().sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0)).slice(0, 100)) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'creator-library-item';
      button.textContent = `${post.bookmarked ? '★ ' : ''}@${post.handle || '未知'} · ${String(post.text || '').slice(0, 95)}`;
      button.addEventListener('click', () => { if (value(shell, 'content').trim() && !window.confirm('将用这条素材替换当前正文。已保存的草稿也会更新，是否继续？')) return;
        $(shell, '[name="content"]').value = post.text || ''; $(shell, '[name="source"]').value = isSafeXUrl(post.url) ? post.url : '';
        uploads = (post.images || []).filter(url => isSafeMediaUrl(url, chrome.runtime.id)).map((url, i) => ({ url, name: `素材图片-${i + 1}.jpg`, type: /(?:format=|\.)png/.test(url) ? 'image/png' : 'image/jpeg' }));
        cards = []; drawCards(); drawMedia(); changed(); status(`已导入 @${libraryAccount} 素材库中的一条内容。`);
      }); list.append(button);
    }
  }
  listen($(shell, '[name="account"]'), 'change', event => loadLibrary(event.target.value).catch(e => status(e.message, true)));
  listen(shell, 'input', event => { if (event.target.matches('[name="title"],[name="content"],[name="source"],[name="theme"],[name="ratio"],[name="fontSize"],[name="footer"]')) changed(); });
  listen($(shell, '[name="media"]'), 'change', async event => {
    try {
      for (const file of event.target.files || []) {
        if (uploads.length >= 20) throw new Error('本次最多添加 20 个素材');
        if (!/^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm|quicktime))$/.test(file.type)) throw new Error(`不支持的格式：${file.name}`);
        const maximum = file.type.startsWith('video/') ? 100 : 8;
        if (file.size > maximum * 1024 * 1024) throw new Error(`${file.name} 超过 ${maximum} MB`);
        const url = URL.createObjectURL(file); objectUrls.add(url); uploads.push({ url, name: file.name, type: file.type });
      }
      drawMedia(); status('已添加本地素材。');
    } catch (e) { drawMedia(); status(e.message, true); }
    event.target.value = '';
  });
  listen(shell, 'click', async event => {
    const button = event.target.closest('button[data-action]'); if (!button) return;
    const action = button.dataset.action; button.disabled = true;
    try {
      if (action === 'save') { await save(); status('草稿已保存在本机。'); }
      if (action === 'paste') { $(shell, '[name="content"]').focus(); status('正文输入框已聚焦。请按 ⌘V（Mac）或 Ctrl+V（Windows / Linux）粘贴素材。'); }
      if (action === 'library') await loadLibrary(libraryAccount);
      if (action === 'advanced') { const url = value(shell, 'source').trim() || 'https://x.com/home'; if (!isSafeXUrl(url)) throw new Error('请填写有效的 https://x.com/ 或 twitter.com 链接'); await chrome.tabs.create({ url }); status('在 X 帖子操作栏点击纸飞机按钮，即可使用原高级卡片、图片、视频与分发面板。'); }
      if (action === 'generate') generate();
      if (action === 'download') { if (JSON.stringify(draftFields(readDraft())) !== cardDraftSignature) throw new Error('正文或样式已修改，请先更新卡片'); for (const card of cards) { const a = document.createElement('a'); a.href = card.url; a.download = card.name; a.click(); await new Promise(resolve => setTimeout(resolve, 180)); } status('已请求下载全部 PNG；浏览器可能提示允许多文件下载。'); }
      if (action === 'rewrite' || action === 'review') {
        const text = value(shell, 'content').trim(); if (!text) throw new Error('请先输入正文'); status(action === 'rewrite' ? '正在改写…' : '正在审稿…');
        const answer = await send({ type: 'X_SUITE_AI', task: action, input: text });
        if (disposed) return;
        aiText = typeof answer.result === 'string' ? answer.result : answer.result?.text || JSON.stringify(answer.result, null, 2);
        if (!aiText) throw new Error('AI 没有返回正文');
        $(shell, '.creator-ai').hidden = false; $(shell, '.creator-ai pre').textContent = aiText; $(shell, '[data-action="apply-ai"]').hidden = action !== 'rewrite'; status('AI 结果已返回，请核对后使用。');
      }
      if (action === 'apply-ai') { $(shell, '[name="content"]').value = aiText.slice(0, 50000); changed(); status('已替换正文，请更新卡片后再分发。'); }
      if (action === 'publish') {
        const names = Array.from(shell.querySelectorAll('[name="platform"]:checked'), el => `${value(shell, 'kind')}_${el.value}`);
        const includeCards = $(shell, '[name="includeCards"]').checked && value(shell, 'kind') === 'DYNAMIC';
        if (includeCards && cards.length && JSON.stringify(draftFields(readDraft())) !== cardDraftSignature) throw new Error('正文或样式已改变，请更新卡片后再分发');
        const video = uploads.filter(item => item.type.startsWith('video/'));
        if (value(shell, 'kind') === 'VIDEO' && video.length !== 1) throw new Error('视频模式请只选择一个视频素材');
        const task = normalizePublishData({ platforms: names.map(name => ({ name })), isAutoPublish: false,
          data: { title: value(shell, 'title'), content: value(shell, 'content'), tags: [], ...(value(shell, 'kind') === 'VIDEO' ? { video: video[0] } : { images: [...(includeCards ? cards : []), ...uploads.filter(item => item.type.startsWith('image/'))] }) } }, chrome.runtime.id);
        await save(); await send({ action: 'X_DIST_OPEN_PUBLISH', data: task }); status('分发确认页已打开。请保持此页打开，直到素材准备完成。');
      }
    } catch (e) { status(e?.message || String(e), true); }
    finally { if (!disposed) button.disabled = action === 'download' && !cards.length; }
  });
  chrome.storage.local.get(DRAFT_KEY).then(result => { const saved = result[DRAFT_KEY]; if (saved && !disposed) for (const name of ['title', 'content', 'source', 'theme', 'ratio', 'fontSize', 'footer']) if (typeof saved[name] === 'string') $(shell, `[name="${name}"]`).value = saved[name]; if (!disposed) count(); }).catch(e => status(`读取草稿失败：${e.message}`, true));
  count();
  return { dispose() { if (draftTimer) save().catch(() => {}); disposed = true; abort.abort(); clearTimeout(draftTimer); for (const url of objectUrls) URL.revokeObjectURL(url); } };
}
