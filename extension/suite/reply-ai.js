/* 「AI回复」：读取原帖 → 后台（一键直连或本机连接器）生成三条草稿 → 只填进回复框。
   提示与草稿放在屏幕底部的悬浮框，不依赖 X 回复框内部结构。绝不点击发送。 */
(() => {
  'use strict';
  if (location.origin !== 'https://x.com' || window.top !== window || globalThis.__xSuiteReplyAI) return;
  if (!globalThis.chrome?.runtime?.id) return;
  const MAX_INPUT = 4000, MAX_DRAFT = 280, WAIT_MS = 8000;
  const LOCAL = '双击 X统一助手 文件夹里的「连接本机AI.command」';
  const SETUP = '「API 直连」还没填 Key：在右上角换成本机 ChatGPT / Claude，或到「API 设置」填 Key';
  // 用哪个 AI：和设置页、发帖助手共用同一个选择（x-suite:ai-source:v1）。
  const SOURCE_KEY = 'x-suite:ai-source:v1', DIRECT_KEY = 'x-suite:direct-ai:v1', SETTINGS_KEY = 'x-suite:ai-settings:v1';
  const SOURCES = [['codex', '本机 ChatGPT'], ['claude', '本机 Claude'], ['direct', 'API 直连']];
  const ERRORS = {
    NOT_CONFIGURED: SETUP, API_KEY_REQUIRED: SETUP, AI_SETTINGS_UNAVAILABLE: '读取 AI 设置失败，刷新页面再试',
    NATIVE_UNAVAILABLE: '本机连接器还没装好：' + LOCAL, NATIVE_NOT_FOUND: 'Chrome 里没找到本机连接器：' + LOCAL,
    NATIVE_FORBIDDEN: '本机连接器没允许这个扩展连接：' + LOCAL + '（扩展 ID ' + chrome.runtime.id + '）', NATIVE_EXITED: '本机连接器一启动就退出了：' + LOCAL, CONFIG_UNSAFE: '本机 AI 设置有问题：' + LOCAL,
    CLI_NOT_FOUND: '这台 Mac 上没找到这个 AI：' + LOCAL + '，按提示安装或登录', CLI_DISABLED: '本机 AI 还没启用：' + LOCAL,
    CLI_CAPABILITY_UNSUPPORTED: '本机 AI 版本太旧，更新后再' + LOCAL, CLI_FAILED: '本机 AI 运行出错（没登录 / 额度用完 / 网络不通）：' + LOCAL + ' 检查',
    CLI_TOOL_ACTIVITY: 'AI 想调用工具，已拦下，这次作废；再点一次', NATIVE_FAILED: '本机连接器出错，再点一次', NATIVE_PROTOCOL_ERROR: '本机连接器出错，再点一次',
    API_KEY_INVALID: 'API Key 无效：到「API 设置 → API 直连设置」重新粘贴', API_BALANCE: 'AI 账户余额不足，请到服务商后台充值',
    API_RATE_LIMIT: '请求太频繁，稍等再点', API_MODEL_INVALID: '模型名不对：到「一键直连」换回默认模型',
    API_NETWORK_ERROR: '连不上 AI 接口：ChatGPT API 需要开代理，DeepSeek 一般可直连', API_HTTP_ERROR: 'AI 接口返回错误，稍后再试',
    API_RESPONSE_INVALID: 'AI 返回内容异常，再试一次', BUSY: '另一个 AI 任务正在进行，稍后再点', TIMEOUT: '生成超时，再点一次试试（本机 AI 第一次会慢一些）',
    CANCELLED: '已取消', UNTRUSTED_SENDER: '扩展刚更新，请刷新页面后再试', EXTENSION_UNAVAILABLE: '扩展刚更新，请刷新页面后再试',
  };
  const say = code => ERRORS[code] || `生成失败（${String(code || '未知错误').slice(0, 60)}）`;
  const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
  const css = make('style'); css.textContent = `
    .xra-tl,.xra-tool{appearance:none;display:inline-flex;align-items:center;justify-content:center;height:28px;padding:0 10px;margin:0 4px;border:1px solid rgba(29,155,240,.45);border-radius:999px;background:transparent;color:#1d9bf0;font:700 13px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;cursor:pointer;white-space:nowrap;flex:0 0 auto;align-self:center}
    .xra-tl:hover,.xra-tool:hover{background:rgba(29,155,240,.1)}
    .xra-tl[aria-busy=true],.xra-tool[aria-busy=true]{opacity:.6;cursor:wait}
    .xra-float{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483000;box-sizing:border-box;width:min(560px,calc(100vw - 32px));max-height:min(60vh,520px);overflow:auto;padding:12px 14px;border:1px solid rgba(29,155,240,.5);border-radius:16px;background:var(--xra-bg,#fff);color:var(--xra-ink,#0f1419);box-shadow:0 10px 40px rgba(0,0,0,.25);font:14px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
    .xra-float[data-theme=dark]{--xra-bg:#15202b;--xra-ink:#e7e9ea}
    .xra-head{display:flex;align-items:center;gap:8px}.xra-title{font-weight:800;color:#1d9bf0;flex:0 0 auto}
    .xra-status{flex:1;min-width:0;color:inherit;opacity:.8}.xra-status[data-error=true]{color:#f4212e;opacity:1}
    .xra-link{appearance:none;border:0;background:transparent;color:#1d9bf0;font:inherit;cursor:pointer;padding:2px 6px;border-radius:6px;flex:0 0 auto}
    .xra-link:hover{background:rgba(29,155,240,.12)}
    .xra-drafts{display:flex;flex-direction:column;gap:6px;margin-top:8px}
    .xra-draft{appearance:none;text-align:left;border:1px solid rgba(128,128,128,.4);border-radius:10px;background:transparent;color:inherit;padding:7px 10px;cursor:pointer;font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}
    .xra-draft:hover{border-color:#1d9bf0}.xra-draft[aria-pressed=true]{border-color:#1d9bf0;background:rgba(29,155,240,.14)}
    .xra-note{margin-top:6px;font-size:12px;opacity:.65}
    .xra-src{appearance:auto;flex:0 0 auto;max-width:120px;border:1px solid rgba(29,155,240,.45);border-radius:8px;background:transparent;color:inherit;font:12px/1.2 inherit;padding:3px 4px;cursor:pointer}
    .xra-float[data-theme=dark] .xra-src option{background:#15202b;color:#e7e9ea}`;
  (document.head || document.documentElement).append(css);

  // —— 悬浮面板（唯一一个）——
  const panel = make('div', 'xra-float'); panel.hidden = true; panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', 'AI 回复草稿');
  panel.dataset.xra = 'panel';
  const head = make('div', 'xra-head'), title = make('span', 'xra-title', 'AI回复'), status = make('span', 'xra-status'), action = make('button', 'xra-link'), close = make('button', 'xra-link', '×');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); action.type = close.type = 'button'; close.setAttribute('aria-label', '关闭 AI 回复面板');
  const source = make('select', 'xra-src'); source.setAttribute('aria-label', '用哪个 AI 生成'); source.title = '用哪个 AI 生成（和设置页、发帖助手同步）';
  for (const [value, label] of SOURCES) { const o = make('option', '', label); o.value = value; source.append(o); }
  head.append(title, source, status, action, close);
  const drafts = make('div', 'xra-drafts'), note = make('div', 'xra-note', '点哪条就换成哪条，填进去后可以直接改；AI 不会替你点回复。');
  panel.append(head, drafts, note);
  const state = { editor: null, ctx: null, busy: false, requestId: null, list: [], chosen: -1, origin: null };
  let pending = null, scanTimer = null, disposed = false;

  function theme() {
    const parse = el => { const v = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number); return v && (v.length < 4 || v[3] > .5) ? v : null; };
    const rgb = parse(document.body) || parse(document.documentElement) || [255, 255, 255];
    panel.dataset.theme = (.2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2]) < 110 ? 'dark' : 'light';
  }
  function show(text, error = false) {
    if (!panel.isConnected) document.body.append(panel);
    if (panel.hidden) document.querySelectorAll('.xrw-float').forEach(n => { n.hidden = true; });
    theme(); panel.hidden = false; status.textContent = text; status.dataset.error = String(error);
    action.textContent = state.busy ? '取消' : state.ctx ? '重新生成' : ''; action.hidden = !action.textContent;
    note.hidden = !state.list.length;
  }
  function hide() { panel.hidden = true; }

  function articleContext(root) {
    if (!root) return null;
    const outside = n => !n.closest('[data-testid="quoteTweet"]') && !n.closest('[contenteditable="true"]') && !n.closest('[data-xra]');
    const textNode = [...root.querySelectorAll('[data-testid="tweetText"]')].find(outside) || [...root.querySelectorAll('div[lang]')].find(outside);
    const handles = [...root.querySelectorAll('[data-testid="User-Name"] a[href^="/"], a[href^="/"][role="link"]')].map(a => a.getAttribute('href'))
      .filter(h => /^\/[A-Za-z0-9_]{1,15}$/.test(h || '') && !/^\/(home|explore|notifications|messages|compose|i|settings|search)$/i.test(h));
    const mention = (root.innerText || '').match(/@([A-Za-z0-9_]{1,15})/);
    const author = handles[0]?.slice(1) || mention?.[1] || '', text = (textNode?.innerText || '').trim();
    return text || author ? { author, text } : null;
  }
  const buildInput = ctx => (`原帖作者：${ctx.author ? '@' + ctx.author : '未知'}\n原帖内容：\n${ctx.text || '（原帖没有文字，可能只有图片或视频；写一条得体的简短回复）'}`).slice(0, MAX_INPUT);
  function parseDrafts(value) {
    const raw = String(value || '').replace(/\r/g, '').trim(); if (!raw) return [];
    const strip = s => s.trim().replace(/^[「“"'『]+|[」”"'』]+$/g, '').trim();
    const numbered = raw.split('\n').map(l => l.match(/^\s*(?:[1-9][.)．、:：]|[-•*])\s*(.+)$/)).filter(Boolean).map(m => strip(m[1]));
    return [...new Set((numbered.length ? numbered : [strip(raw)]).filter(Boolean).map(s => s.slice(0, MAX_DRAFT)))].slice(0, 3);
  }
  const EDITOR = '[data-testid^="tweetTextarea_"][contenteditable="true"],[data-testid^="tweetTextarea_"] [contenteditable="true"]';
  const isEditor = n => n instanceof HTMLElement && n.isContentEditable && !n.closest('[data-xra]') && (n.matches('[contenteditable="true"]') || n.closest('[contenteditable="true"]') === n);
  function rootEditable(n) { let e = n; while (e?.parentElement?.isContentEditable) e = e.parentElement; return e; }
  function findReplyEditor(exclude) {
    const active = document.activeElement && rootEditable(document.activeElement);
    if (isEditor(active) && active.closest('[role="dialog"]') && active !== exclude) return active;
    const list = [...document.querySelectorAll(`[role="dialog"] :is(${EDITOR}),[role="dialog"] [contenteditable="true"][role="textbox"]`)].filter(e => e !== exclude && !e.closest('[data-xra]'));
    return list[0] || null;
  }
  const editorEmpty = e => !(e.innerText || e.textContent || '').replace(/​/g, '').trim();
  function fill(editor, text) {
    if (!editor?.isConnected) return false;
    editor.focus();
    const sel = getSelection(), range = document.createRange(); range.selectNodeContents(editor); sel.removeAllRanges(); sel.addRange(range);
    let ok = false; try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
    if (!ok || !(editor.innerText || '').includes(text.slice(0, 8))) {
      const data = new DataTransfer(); data.setData('text/plain', text);
      editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }
    return (editor.innerText || '').includes(text.slice(0, 8));
  }
  function flash(button, text, ms = 0) {
    if (!button?.isConnected) return;
    clearTimeout(button._xraTimer); button.textContent = text;
    if (ms) { button.removeAttribute('aria-busy'); button._xraTimer = setTimeout(() => { button.textContent = 'AI回复'; }, ms); } else button.setAttribute('aria-busy', 'true');
  }
  function renderDrafts() {
    drafts.replaceChildren(...state.list.map((text, i) => {
      const b = make('button', 'xra-draft', text); b.type = 'button'; b.setAttribute('aria-pressed', String(i === state.chosen));
      b.addEventListener('mousedown', e => e.preventDefault()); // 保持输入框焦点
      b.addEventListener('click', e => {
        if (!e.isTrusted) return; e.preventDefault(); e.stopPropagation();
        const editor = state.editor?.isConnected ? state.editor : findReplyEditor();
        if (editor && fill(editor, text)) { state.editor = editor; state.chosen = i; renderDrafts(); show(`已填入第 ${i + 1} 条，可以直接改`); }
        else show('回复框已关闭，没能填入', true);
      });
      return b;
    }));
  }
  async function generate(ctx, editor, origin) {
    if (state.busy || disposed) return;
    Object.assign(state, { ctx, editor, origin, busy: true, list: [], chosen: -1, requestId: 'xr-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24) });
    renderDrafts(); show('正在用「' + (source.selectedOptions[0]?.textContent || 'AI') + '」生成回复…' + (source.value === 'direct' ? '' : '（本机约 10–60 秒）')); flash(origin, '生成中…');
    let result;
    try { result = await chrome.runtime.sendMessage({ type: 'X_SUITE_AI', task: 'x_reply', input: buildInput(ctx), requestId: state.requestId }); }
    catch { result = { ok: false, error: 'EXTENSION_UNAVAILABLE' }; }
    state.busy = false; state.requestId = null;
    if (!result?.ok) { console.warn('[X统一助手] AI回复失败：', result?.error ?? result); flash(origin, '失败', 3000); show(say(result?.error), result?.error !== 'CANCELLED'); return; }
    const list = parseDrafts(result.result);
    if (!list.length) { flash(origin, '失败', 3000); show(say('API_RESPONSE_INVALID'), true); return; }
    state.list = list; renderDrafts(); flash(origin, '已生成', 3000);
    const target = state.editor?.isConnected ? state.editor : findReplyEditor();
    if (target && editorEmpty(target) && fill(target, list[0])) { state.editor = target; state.chosen = 0; renderDrafts(); show(`已填入第 1 条（共 ${list.length} 条），可以直接改`); }
    else if (target && !editorEmpty(target)) show('输入框里已有内容，没覆盖；点下面的草稿替换');
    else show('没找到回复输入框：点一下回复框，再点下面的草稿', true);
  }
  action.addEventListener('click', e => {
    if (!e.isTrusted) return; e.preventDefault();
    if (state.busy && state.requestId) void chrome.runtime.sendMessage({ type: 'X_SUITE_AI_CANCEL', requestId: state.requestId }).catch(() => {});
    else if (state.ctx) generate(state.ctx, state.editor?.isConnected ? state.editor : findReplyEditor(), null);
  });
  close.addEventListener('click', e => { if (e.isTrusted) hide(); });
  const validDirect = d => !!(d && typeof d === 'object' && ['deepseek', 'openai'].includes(d.provider) && typeof d.apiKey === 'string' && d.apiKey.length >= 8);
  async function syncSource() {
    try {
      const s = await chrome.storage.local.get([SOURCE_KEY, DIRECT_KEY, SETTINGS_KEY]);
      const saved = s[SETTINGS_KEY]?.provider;
      source.value = SOURCES.some(([v]) => v === s[SOURCE_KEY]) ? s[SOURCE_KEY] : validDirect(s[DIRECT_KEY]) ? 'direct' : ['codex', 'claude'].includes(saved) ? saved : saved === 'api' ? 'direct' : 'codex';
    } catch { /* 扩展刚更新时读不到，保持原样 */ }
  }
  source.addEventListener('change', async e => {
    if (!e.isTrusted) return;
    try { await chrome.storage.local.set({ [SOURCE_KEY]: source.value }); } catch { show('扩展刚更新，请刷新页面后再试', true); return; }
    if (!state.busy) show(`已切换到「${source.selectedOptions[0].textContent}」` + (state.ctx ? '，点「重新生成」试试' : ''));
  });
  const onStorage = (changes, area) => { if (area === 'local' && (changes[SOURCE_KEY] || changes[DIRECT_KEY])) void syncSource(); };
  try { chrome.storage.onChanged.addListener(onStorage); } catch { /* ignore */ }
  void syncSource();

  function replyContextFor(editor) {
    const dialog = editor.closest('[role="dialog"]');
    if (dialog) return articleContext(dialog.querySelector('article') || dialog);
    if (!/^\/[A-Za-z0-9_]{1,15}\/status\/\d+/.test(location.pathname)) return null;
    return articleContext(document.querySelector('article[data-testid="tweet"][tabindex="-1"]') || document.querySelector('article[data-testid="tweet"]'));
  }
  function composerButtons() {
    for (const bar of document.querySelectorAll('[role="dialog"] [data-testid="toolBar"], [data-testid="toolBar"]')) {
      if (bar.querySelector('.xra-tool')) continue;
      let editor = null;
      for (let n = bar.parentElement, i = 0; n && i < 14 && !editor; n = n.parentElement, i++) editor = n.querySelector(EDITOR);
      if (!editor || !replyContextFor(editor)) continue;
      const tool = make('button', 'xra-tool', 'AI'); tool.type = 'button'; tool.title = 'AI 生成回复（只填进输入框，不会自动发送）';
      tool.addEventListener('click', e => {
        if (!e.isTrusted) return; e.preventDefault(); e.stopPropagation();
        const ctx = replyContextFor(editor); ctx ? generate(ctx, editor, null) : show('没找到要回复的原帖', true);
      });
      (bar.querySelector('[role="tablist"],[data-testid="ScrollSnap-List"]') || bar.firstElementChild || bar).prepend(tool);
    }
  }
  function timelineButtons() {
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      if (article.closest('[role="dialog"]')) continue;
      for (const group of article.querySelectorAll('[role="group"]')) {
        if (group.closest('article[data-testid="tweet"]') !== article || group.closest('[data-testid="quoteTweet"]')) continue;
        const reply = group.querySelector('[data-testid="reply"]'); if (!reply || group.querySelector(':scope > .xra-tl')) continue;
        let slot = reply; while (slot.parentElement && slot.parentElement !== group) slot = slot.parentElement;
        if (slot.parentElement !== group) continue;
        const button = make('button', 'xra-tl', 'AI回复'); button.type = 'button'; button.title = '打开回复框并用 AI 生成草稿（不会自动发送）';
        button.addEventListener('click', event => {
          if (!event.isTrusted) return; event.preventDefault(); event.stopPropagation();
          const ctx = articleContext(article), target = group.querySelector('[data-testid="reply"]');
          if (!ctx || !target) { show('没读到这条帖子的内容', true); return; }
          const existing = findReplyEditor();
          pending = { ctx, at: Date.now(), before: existing, button };
          flash(button, '打开中…'); show('正在打开回复框…'); target.click(); schedule(60);
        });
        // 「改写」：就在当前页面弹出改写面板（rewrite-page.js），按你的写法和字数重写；不会自动发送。
        const rewrite = make('button', 'xra-tl', '改写'); rewrite.type = 'button'; rewrite.title = '就在这里用 AI 改写这条帖子：选写法和字数，改完复制或填进发帖框（不会自动发送）';
        rewrite.addEventListener('click', async event => {
          if (!event.isTrusted) return; event.preventDefault(); event.stopPropagation();
          const ctx = articleContext(article), link = article.querySelector('a[href*="/status/"] time')?.closest('a')?.href || '';
          if (!ctx?.text && !link) { show('没读到这条帖子的内容', true); return; }
          const page = globalThis.__xSuiteRewritePage;
          if (page) { page.open({ text: ctx?.text || '', author: ctx?.author || '', url: link, long: !!article.querySelector('[data-testid="tweet-text-show-more-link"]') }, rewrite); return; }
          let r; try { r = await chrome.runtime.sendMessage({ type: 'X_SUITE_OPEN_REWRITE', text: ctx?.text || '', author: ctx?.author || '', url: link }); } catch { r = null; }
          if (!r?.ok) show('打不开改写页：扩展刚更新，请刷新页面后再试', true);
        });
        slot.after(button, rewrite);
      }
    }
  }
  function scan() {
    scanTimer = null; if (disposed) return;
    if (!chrome.runtime?.id) { dispose(); return; }
    timelineButtons(); composerButtons();
    if (pending) {
      const editor = findReplyEditor(pending.before);
      if (editor) { const { ctx, button } = pending; pending = null; generate(ctx, editor, button); }
      else if (Date.now() - pending.at > WAIT_MS) {
        const { ctx, button } = pending; pending = null;
        console.warn('[X统一助手] AI回复：没找到回复输入框，仍然生成草稿');
        generate(ctx, null, button); // 没认出输入框也照样生成，草稿可点选填入
      } else schedule(150);
    }
    if (!panel.hidden && !state.busy && state.editor && !state.editor.isConnected && !findReplyEditor()) hide();
  }
  function schedule(delay = 250) { if (!scanTimer && !disposed) scanTimer = setTimeout(scan, delay); }
  const observer = new MutationObserver(records => { if (records.some(r => !panel.contains(r.target))) schedule(); });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  function dispose() { disposed = true; try { chrome.storage.onChanged.removeListener(onStorage); } catch { /* ignore */ } observer.disconnect(); clearTimeout(scanTimer); css.remove(); panel.remove(); document.querySelectorAll('.xra-tl,.xra-tool').forEach(n => n.remove()); }
  globalThis.__xSuiteReplyAI = Object.freeze({ parseDrafts, dispose });
  schedule(0);
})();
