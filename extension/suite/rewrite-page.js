/* X 页面里的「改写」：时间线每条帖子的「改写」按钮、发帖框工具栏里的「改写」，都在当前页面右下角弹出改写面板。
   用你选的 AI（本机 ChatGPT / 本机 Claude / API 直连）按写法和字数重写；结果只会复制或填进发帖框，绝不点击发送。
   写法、字数、拼材料来自 rewrite-shared.js（和扩展里的「AI 改写」页共用）。 */
(() => {
  'use strict';
  if (location.origin !== 'https://x.com' || window.top !== window || globalThis.__xSuiteRewritePage) return;
  if (!globalThis.chrome?.runtime?.id || !globalThis.__xSuiteRewrite) return;
  const R = globalThis.__xSuiteRewrite;
  const MAX_SOURCE = 8000, MAX_EXTRA = 200, MAX_RESULT = 25000;
  const PREFS_KEY = 'x-suite:rewrite-prefs:v1', SOURCE_KEY = 'x-suite:ai-source:v1', DIRECT_KEY = 'x-suite:direct-ai:v1', SETTINGS_KEY = 'x-suite:ai-settings:v1';
  const SOURCES = [['codex', '本机 ChatGPT'], ['claude', '本机 Claude'], ['direct', 'API 直连']];
  const LOCAL = '双击 X统一助手 文件夹里的「连接本机AI.command」';
  const ERRORS = {
    NOT_CONFIGURED: '「API 直连」还没填 Key：在上面换成本机 ChatGPT / Claude，或到「API 设置」填 Key',
    API_KEY_REQUIRED: '「API 直连」还没填 Key', AI_SETTINGS_UNAVAILABLE: '读取 AI 设置失败，刷新页面再试',
    NATIVE_UNAVAILABLE: '本机连接器还没装好：' + LOCAL, NATIVE_NOT_FOUND: 'Chrome 里没找到本机连接器：' + LOCAL,
    NATIVE_FORBIDDEN: '本机连接器没允许这个扩展连接：' + LOCAL + '（扩展 ID ' + chrome.runtime.id + '）', NATIVE_EXITED: '本机连接器一启动就退出了：' + LOCAL, CONFIG_UNSAFE: '本机 AI 设置有问题：' + LOCAL,
    CLI_NOT_FOUND: '这台 Mac 上没找到这个 AI：' + LOCAL, CLI_DISABLED: '本机 AI 还没启用：' + LOCAL,
    CLI_CAPABILITY_UNSUPPORTED: '本机 AI 版本太旧，更新后再' + LOCAL, CLI_FAILED: '本机 AI 运行出错（没登录 / 额度用完 / 网络不通）：' + LOCAL + ' 检查',
    CLI_TOOL_ACTIVITY: 'AI 想调用工具，已拦下，这次作废；再点一次', NATIVE_FAILED: '本机连接器出错，再点一次', NATIVE_PROTOCOL_ERROR: '本机连接器出错，再点一次',
    API_KEY_INVALID: 'API Key 无效：到「API 设置 → API 直连设置」重新粘贴', API_BALANCE: 'AI 账户余额不足，请到服务商后台充值',
    API_RATE_LIMIT: '请求太频繁，稍等再点', API_MODEL_INVALID: '模型名不对：到「API 直连设置」换回默认模型',
    API_NETWORK_ERROR: '连不上 AI 接口：ChatGPT API 需要开代理，DeepSeek 一般可直连', API_HTTP_ERROR: 'AI 接口返回错误，稍后再试',
    API_RESPONSE_INVALID: 'AI 返回内容异常，再改写一次', BUSY: '另一个 AI 任务正在进行（比如 AI回复、审稿），稍后再点', TIMEOUT: '改写超时，再点一次试试',
    INVALID_INPUT: '内容太长或是空的，删短一点再试', CANCELLED: '已取消', UNTRUSTED_SENDER: '扩展刚更新，请刷新页面后再试', EXTENSION_UNAVAILABLE: '扩展刚更新，请刷新页面后再试',
  };
  const say = code => ERRORS[code] || `改写失败（${String(code || '未知错误').slice(0, 60)}）`;
  const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
  const trusted = handler => e => { if (!e.isTrusted) return; handler(e); };

  const css = make('style'); css.textContent = `
    .xrw-tool{appearance:none;display:inline-flex;align-items:center;justify-content:center;height:28px;padding:0 10px;margin:0 4px;border:1px solid rgba(120,86,255,.55);border-radius:999px;background:transparent;color:#7856ff;font:700 13px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;cursor:pointer;white-space:nowrap;flex:0 0 auto;align-self:center}
    .xrw-tool:hover{background:rgba(120,86,255,.1)}
    .xrw-float{position:fixed;right:20px;bottom:20px;z-index:2147483002;box-sizing:border-box;width:min(460px,calc(100vw - 32px));max-height:min(82vh,760px);overflow:auto;padding:12px 14px;border:1px solid rgba(120,86,255,.55);border-radius:16px;background:var(--xrw-bg,#fff);color:var(--xrw-ink,#0f1419);box-shadow:0 10px 40px rgba(0,0,0,.25);font:14px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;text-align:left}
    .xrw-float[data-theme=dark]{--xrw-bg:#15202b;--xrw-ink:#e7e9ea;--xrw-field:#1e2732}
    .xrw-float *{box-sizing:border-box}
    .xrw-head{display:flex;align-items:center;gap:8px}.xrw-title{font-weight:800;color:#7856ff;flex:0 0 auto}
    .xrw-status{flex:1;min-width:0;opacity:.8;font-size:13px}.xrw-status[data-error=true]{color:#f4212e;opacity:1}
    .xrw-src{appearance:auto;flex:0 0 auto;max-width:120px;border:1px solid rgba(120,86,255,.5);border-radius:8px;background:transparent;color:inherit;font:12px/1.2 inherit;padding:3px 4px;cursor:pointer}
    .xrw-float[data-theme=dark] option{background:#15202b;color:#e7e9ea}
    .xrw-x{appearance:none;border:0;background:transparent;color:#7856ff;font:inherit;font-size:18px;line-height:1;cursor:pointer;padding:2px 6px;border-radius:6px;flex:0 0 auto}
    .xrw-body{margin-top:8px;display:flex;flex-direction:column;gap:8px}
    .xrw-origin{border-left:3px solid rgba(120,86,255,.5);padding:2px 0 2px 8px;font-size:13px;opacity:.85;white-space:pre-wrap;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
    .xrw-origin[data-open=true]{display:block;-webkit-line-clamp:unset;max-height:220px;overflow:auto}
    .xrw-chips{display:flex;flex-wrap:wrap;gap:6px}
    .xrw-chip{appearance:none;border:1px solid rgba(128,128,128,.4);border-radius:999px;background:transparent;color:inherit;font:13px/1 inherit;padding:6px 10px;cursor:pointer}
    .xrw-chip[aria-pressed=true]{border-color:#7856ff;background:#7856ff;color:#fff;font-weight:700}
    .xrw-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
    .xrw-row label{display:inline-flex;align-items:center;gap:4px;font-size:13px;cursor:pointer}
    .xrw-sel,.xrw-extra,.xrw-out{border:1px solid rgba(128,128,128,.45);border-radius:10px;background:var(--xrw-field,#fff);color:inherit;font:14px/1.5 inherit;padding:6px 8px}
    .xrw-sel{padding:4px 6px;font-size:13px}.xrw-extra{width:100%}
    .xrw-out{width:100%;min-height:180px;resize:vertical;white-space:pre-wrap}
    .xrw-btn{appearance:none;border:1px solid rgba(120,86,255,.6);border-radius:999px;background:transparent;color:#7856ff;font:700 13px/1 inherit;padding:7px 12px;cursor:pointer}
    .xrw-btn.primary{background:#7856ff;color:#fff;border-color:#7856ff}.xrw-btn:disabled{opacity:.5;cursor:default}
    .xrw-btn[data-warn=true]{border-color:#e08a00;color:#e08a00}
    .xrw-muted{font-size:12px;opacity:.65}.xrw-meta{font-size:12px;opacity:.75}.xrw-meta[data-over=true]{color:#e08a00;opacity:1}`;
  (document.head || document.documentElement).append(css);

  // —— 面板 ——
  const panel = make('div', 'xrw-float'); panel.hidden = true; panel.dataset.xrw = 'panel';
  panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', 'AI 改写');
  const head = make('div', 'xrw-head'), title = make('span', 'xrw-title', 'AI改写'), source = make('select', 'xrw-src'), status = make('span', 'xrw-status'), close = make('button', 'xrw-x', '×');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  source.setAttribute('aria-label', '用哪个 AI 改写'); source.title = '用哪个 AI 改写（和 AI回复、审稿、发帖助手同步）';
  for (const [value, label] of SOURCES) { const o = make('option', '', label); o.value = value; source.append(o); }
  close.type = 'button'; close.setAttribute('aria-label', '关闭改写面板');
  head.append(title, source, status, close);
  const body = make('div', 'xrw-body');
  const origin = make('div', 'xrw-origin'); origin.title = '点一下展开 / 收起原文';
  const chips = make('div', 'xrw-chips');
  for (const s of R.REWRITE_STYLES) { const c = make('button', 'xrw-chip', s.label); c.type = 'button'; c.dataset.id = s.id; c.title = s.rule; c.setAttribute('aria-pressed', 'false'); chips.append(c); }
  const lengthSel = make('select', 'xrw-sel'); lengthSel.setAttribute('aria-label', '改写后的字数');
  for (const [v, label] of R.REWRITE_LENGTHS) { const o = make('option', '', label); o.value = v; lengthSel.append(o); }
  const mineLabel = make('label'), mine = make('input'); mine.type = 'checkbox'; mine.checked = true; mineLabel.append(mine, '按我的风格写');
  mineLabel.title = '用「AI回复 → 我的风格」里的说话习惯来写；不勾就按通用的 X 写法';
  const optRow = make('div', 'xrw-row'); optRow.append(lengthSel, mineLabel);
  const extra = make('input', 'xrw-extra'); extra.type = 'text'; extra.maxLength = MAX_EXTRA; extra.placeholder = '附加要求（可不填），比如：语气轻松一点、结尾抛个问题';
  const go = make('button', 'xrw-btn primary', '✏️ 改写'), more = make('button', 'xrw-btn', '配图 / 角度 →');
  go.type = more.type = 'button'; more.title = '带着原文和改写结果打开扩展里的「AI 改写」页：生成配图、换角度';
  const goRow = make('div', 'xrw-row'); goRow.append(go, more);
  const out = make('textarea', 'xrw-out'); out.maxLength = MAX_RESULT; out.setAttribute('aria-label', '改写结果（可以直接改）'); out.hidden = true;
  const meta = make('div', 'xrw-meta'); meta.hidden = true;
  const fillBtn = make('button', 'xrw-btn primary', '填进发帖框'), copyBtn = make('button', 'xrw-btn', '复制'), boldBtn = make('button', 'xrw-btn', '加粗'), linkBtn = make('button', 'xrw-btn', '附原帖链接'), undoBtn = make('button', 'xrw-btn', '换回原稿');
  for (const b of [fillBtn, copyBtn, boldBtn, linkBtn, undoBtn]) b.type = 'button';
  boldBtn.title = '把选中的英文和数字变成粗体（X 里能显示）；不选就整段。再点一次还原';
  const resRow = make('div', 'xrw-row'); resRow.append(fillBtn, copyBtn, boldBtn, linkBtn, undoBtn); resRow.hidden = true;
  const note = make('div', 'xrw-muted', '改写只生成草稿：复制或填进发帖框后，发不发由你自己点。');
  body.append(origin, chips, optRow, extra, goRow, out, meta, resRow);
  panel.append(head, body, note);
  for (const type of ['keydown', 'keyup', 'keypress']) panel.addEventListener(type, e => e.stopPropagation()); // 别让 X 的快捷键吃掉打字

  // mode: post = 改写别人的帖子；draft = 改写发帖框里自己的草稿
  const state = {busy: false, requestId: null, mode: 'post', src: null, editors: [], original: '', confirm: null, style: 'viral', disposed: false};
  let scanTimer = null;

  function theme() {
    const parse = el => { const v = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number); return v && (v.length < 4 || v[3] > .5) ? v : null; };
    const rgb = parse(document.body) || parse(document.documentElement) || [255, 255, 255];
    panel.dataset.theme = (.2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2]) < 110 ? 'dark' : 'light';
  }
  function show(text, error = false) {
    // 发帖弹窗会把焦点锁在弹窗里：改写弹窗里的草稿时，把面板放进同一个弹窗，输入框才能打字。
    const host = state.mode === 'draft' && state.editors[0]?.closest('[role="dialog"]') || document.body;
    if (panel.parentElement !== host) host.append(panel);
    if (panel.hidden) document.querySelectorAll('.xrv-float,.xra-float').forEach(n => { n.hidden = true; });
    theme(); panel.hidden = false; status.textContent = text; status.dataset.error = String(error);
  }
  function paint() {
    for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.id === state.style));
    go.textContent = state.busy ? '取消' : out.value.trim() ? '✏️ 重新改写' : '✏️ 改写';
    go.classList.toggle('primary', !state.busy);
    const has = !!out.value.trim(); out.hidden = meta.hidden = resRow.hidden = !has;
    const src = state.src?.text || '';
    if (has) {
      const x = R.xLength(out.value);
      meta.textContent = `改写前 ${R.count(src)} 字 → 改写后 ${R.count(out.value)} 字 · X 计数 ${x}/280` + (x > 280 ? '（超过 280 要 Premium 长文，或者拆成串推）' : '');
      meta.dataset.over = String(x > 280);
    }
    const draft = state.mode === 'draft';
    fillBtn.textContent = draft ? '替换进输入框' : state.confirm ? '发帖框里有字，再点一次覆盖' : '填进发帖框';
    fillBtn.dataset.warn = String(!!state.confirm && !draft);
    fillBtn.disabled = draft && state.editors.length !== 1;
    fillBtn.title = fillBtn.disabled ? '这是一串多条的帖子，请复制后自己分段粘贴' : draft ? '用改写结果替换你的草稿（可以「换回原稿」）' : '填进 X 的发帖框（不会自动发送）';
    linkBtn.hidden = draft || !state.src?.url; linkBtn.disabled = !!state.src?.url && out.value.includes(state.src.url);
    undoBtn.hidden = !draft || !state.original;
    more.hidden = state.busy;
  }

  // —— 设置：用哪个 AI（与其他页面同步）、写法和字数（与「AI 改写」页同步）——
  const validDirect = d => !!(d && typeof d === 'object' && ['deepseek', 'openai'].includes(d.provider) && typeof d.apiKey === 'string' && d.apiKey.length >= 8);
  async function syncSource() {
    try {
      const s = await chrome.storage.local.get([SOURCE_KEY, DIRECT_KEY, SETTINGS_KEY]), saved = s[SETTINGS_KEY]?.provider;
      source.value = SOURCES.some(([v]) => v === s[SOURCE_KEY]) ? s[SOURCE_KEY] : validDirect(s[DIRECT_KEY]) ? 'direct' : ['codex', 'claude'].includes(saved) ? saved : saved === 'api' ? 'direct' : 'codex';
    } catch { /* 扩展刚更新时读不到，保持原样 */ }
  }
  async function loadPrefs() {
    try {
      const p = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY] || {};
      if (R.REWRITE_STYLES.some(x => x.id === p.style)) state.style = p.style;
      if (R.REWRITE_LENGTHS.some(([v]) => v === p.length)) lengthSel.value = p.length;
      if (typeof p.mine === 'boolean') mine.checked = p.mine;
    } catch { /* ignore */ }
    paint();
  }
  async function savePrefs() {
    try {
      const old = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY];
      await chrome.storage.local.set({[PREFS_KEY]: {...(old && typeof old === 'object' ? old : {}), style: state.style, length: lengthSel.value, mine: mine.checked}});
    } catch { /* ignore */ }
  }
  source.addEventListener('change', trusted(async () => {
    try { await chrome.storage.local.set({[SOURCE_KEY]: source.value}); } catch { show('扩展刚更新，请刷新页面后再试', true); return; }
    if (!state.busy) show(`已切换到「${source.selectedOptions[0].textContent}」`);
  }));
  const onStorage = (changes, area) => { if (area === 'local' && (changes[SOURCE_KEY] || changes[DIRECT_KEY])) void syncSource(); };
  try { chrome.storage.onChanged.addListener(onStorage); } catch { /* ignore */ }
  void syncSource(); void loadPrefs();
  chips.addEventListener('click', trusted(e => {
    const c = e.target.closest('.xrw-chip'); if (!c || state.busy) return;
    state.style = c.dataset.id; paint(); void savePrefs();
  }));
  lengthSel.addEventListener('change', trusted(() => void savePrefs()));
  mine.addEventListener('change', trusted(() => void savePrefs()));
  origin.addEventListener('click', trusted(() => { origin.dataset.open = String(origin.dataset.open !== 'true'); }));
  out.addEventListener('input', () => { state.confirm = null; paint(); });

  // —— 读写 X 的发帖框 ——
  const EDITOR = '[data-testid^="tweetTextarea_"][contenteditable="true"],[data-testid^="tweetTextarea_"] [contenteditable="true"]';
  const textOf = e => (e?.innerText || e?.textContent || '').replace(/​/g, '').trim();
  const mineNode = n => n.closest('[data-xrw],[data-xrv],[data-xra]');
  function fill(editor, text) {
    if (!editor?.isConnected) return false;
    editor.focus();
    const sel = getSelection(), range = document.createRange(); range.selectNodeContents(editor); sel.removeAllRanges(); sel.addRange(range);
    let ok = false; try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
    const probe = text.slice(0, 8).trim();
    if (!ok || !textOf(editor).includes(probe)) {
      const data = new DataTransfer(); data.setData('text/plain', text);
      editor.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}));
    }
    return textOf(editor).includes(probe);
  }
  // 发新帖用的输入框：没有原帖的发帖弹窗；或者首页顶部的发帖框。帖子详情页底部那个是回复框，不用。
  function postEditor() {
    for (const dialog of document.querySelectorAll('[role="dialog"]')) {
      if (dialog.querySelector('article')) continue;
      const e = [...dialog.querySelectorAll(EDITOR)].find(x => !mineNode(x)); if (e) return e;
    }
    if (location.pathname === '/home') return [...document.querySelectorAll(EDITOR)].find(x => !x.closest('[role="dialog"]') && !mineNode(x)) || null;
    return null;
  }
  const waitFor = (fn, ms) => new Promise(resolve => {
    const t0 = Date.now(); const tick = () => { const v = fn(); if (v || Date.now() - t0 > ms) resolve(v || null); else setTimeout(tick, 100); }; tick();
  });
  async function openComposer() {
    const button = document.querySelector('[data-testid="SideNav_NewTweet_Button"],[data-testid="FloatingActionButtons_Tweet_Button"]');
    if (!button) return null;
    button.click(); // 只打开 X 自己的「发帖」弹窗，不碰发送按钮
    return waitFor(postEditor, 4000);
  }
  const finalText = () => out.value.replace(/\s+$/, '');

  // —— 打开面板 ——
  function reset(mode, src, editors = []) {
    if (state.busy) cancel();
    Object.assign(state, {mode, src, editors, original: '', confirm: null});
    out.value = ''; origin.dataset.open = 'false';
    origin.textContent = mode === 'draft' ? `你的草稿：${src.text}` : `${src.author ? '@' + src.author : '这条帖子'}：${src.text || '（没读到文字，正在读取…）'}`;
    paint();
  }
  async function open(src, button) {
    if (state.disposed) return;
    const s = {text: String(src?.text || '').trim().slice(0, MAX_SOURCE), author: /^[A-Za-z0-9_]{1,15}$/.test(src?.author || '') ? src.author : '', url: /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/\d{5,25}/.test(src?.url || '') ? src.url.split('?')[0] : '', long: !!src?.long};
    if (!s.text && !s.url) { reset('post', s); show('没读到这条帖子的内容', true); return; }
    reset('post', s); show(s.long ? '这是长文，正在读取全文…' : '选好写法和字数，点「改写」');
    if (button?.isConnected) button.blur();
    if ((s.long || !s.text) && s.url) {
      let r; try { r = await chrome.runtime.sendMessage({type: 'X_SUITE_TWEET_TEXT', url: s.url}); } catch { r = null; }
      if (state.src !== s) return;
      if (r?.ok && r.text) { s.text = String(r.text).slice(0, MAX_SOURCE); origin.textContent = `${s.author ? '@' + s.author : '这条帖子'}：${s.text}`; show(s.long ? '已读取全文，选好写法和字数后点「改写」' : '选好写法和字数，点「改写」'); }
      else show(s.text ? '没读到全文，先用时间线上显示的部分改写' : '没读到这条帖子的文字（可能是纯图片或视频）', !s.text);
      paint();
    }
  }
  function openDraft(editors, button) {
    const texts = editors.map(textOf).filter(Boolean);
    reset('draft', {text: (texts.length > 1 ? texts.map((t, i) => `（第 ${i + 1} 条）\n${t}`).join('\n\n') : texts[0] || '').slice(0, MAX_SOURCE), author: '', url: ''}, editors);
    if (!texts.length) { show('发帖框还是空的：先写点内容；想改写别人的帖子，点时间线上那条帖子的「改写」', true); return; }
    show('改写你的草稿：选好写法和字数，点「改写」'); button?.blur();
  }

  // —— 改写 ——
  function cancel() {
    if (state.busy && state.requestId) void chrome.runtime.sendMessage({type: 'X_SUITE_AI_CANCEL', requestId: state.requestId}).catch(() => {});
  }
  async function rewrite() {
    if (state.busy || state.disposed || !state.src) return;
    const text = state.src.text.trim();
    if (!text) { show(state.mode === 'draft' ? '发帖框还是空的：先写点内容' : '没有可改写的文字', true); return; }
    const title = state.mode === 'draft' ? '我的草稿' : state.src.author ? `@${state.src.author} 的 X 帖子` : 'X 帖子';
    const input = R.rewriteInput({style: state.style, length: lengthSel.value, extra: extra.value.slice(0, MAX_EXTRA), sources: [{title, text}]});
    const src = state.src; void savePrefs();
    state.busy = true; state.requestId = 'rw-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24); state.confirm = null; paint();
    show('正在用「' + (source.selectedOptions[0]?.textContent || 'AI') + '」改写…' + (source.value === 'direct' ? '' : '（本机约 10–60 秒）'));
    let result;
    try { result = await chrome.runtime.sendMessage({type: 'X_SUITE_AI', task: mine.checked ? 'x_rewrite' : 'x_rewrite_free', input, requestId: state.requestId}); }
    catch { result = {ok: false, error: 'EXTENSION_UNAVAILABLE'}; }
    state.busy = false; state.requestId = null;
    if (state.src !== src) { paint(); return; } // 中途换了一条帖子
    if (!result?.ok) { paint(); show(say(result?.error), result?.error !== 'CANCELLED'); return; }
    const value = R.cleanRewrite(result.result).slice(0, MAX_RESULT);
    if (!value) { paint(); show('AI 没给出内容，再点一次', true); return; }
    out.value = value; paint();
    show(state.mode === 'draft' ? '改写好了：可以直接改，满意就「替换进输入框」' : '改写好了：可以直接改，满意就「填进发帖框」或「复制」');
  }
  go.addEventListener('click', trusted(e => { e.preventDefault(); state.busy ? cancel() : void rewrite(); }));

  // —— 结果操作 ——
  fillBtn.addEventListener('mousedown', e => e.preventDefault());
  fillBtn.addEventListener('click', trusted(async e => {
    e.preventDefault(); e.stopPropagation();
    const text = finalText(); if (!text) return;
    if (state.mode === 'draft') {
      const editor = state.editors[0];
      if (!editor?.isConnected) { show('发帖框已经关了，没能替换；可以先复制', true); return; }
      const before = textOf(editor);
      if (fill(editor, text)) { if (!state.original) state.original = before; paint(); show('已替换进输入框，可以接着改；发不发由你决定'); }
      else show('没能替换，可以先复制', true);
      return;
    }
    let editor = state.confirm?.isConnected ? state.confirm : postEditor();
    if (!editor) { show('正在打开发帖框…'); editor = await openComposer(); }
    if (!editor) { show('没找到发帖框：点左边的「发帖」打开后再点一次，或者先复制', true); return; }
    if (textOf(editor) && state.confirm !== editor) { state.confirm = editor; paint(); show('发帖框里已经有字了：再点一次会覆盖，或者先复制', true); return; }
    state.confirm = null; paint();
    if (fill(editor, text)) show('已填进发帖框（没有发送）：检查一下，发不发由你决定');
    else show('没能填进去，可以先复制再粘贴', true);
  }));
  copyBtn.addEventListener('click', trusted(async () => {
    const text = finalText(); if (!text) return;
    try { await navigator.clipboard.writeText(text); copyBtn.textContent = '已复制'; setTimeout(() => { copyBtn.textContent = '复制'; }, 2000); }
    catch { out.focus(); out.select(); show('浏览器不让自动复制：已选中全文，按 ⌘C 复制', true); }
  }));
  boldBtn.addEventListener('click', trusted(() => {
    const {selectionStart: a, selectionEnd: b} = out;
    if (a !== b) out.setRangeText(R.toggleBold(out.value.slice(a, b)), a, b, 'select'); else out.value = R.toggleBold(out.value);
    out.focus(); paint();
  }));
  linkBtn.addEventListener('click', trusted(() => {
    const url = state.src?.url; if (!url || out.value.includes(url)) return;
    out.value = `${out.value.replace(/\s+$/, '')}\n\n${url}`; paint();
  }));
  undoBtn.addEventListener('mousedown', e => e.preventDefault());
  undoBtn.addEventListener('click', trusted(() => {
    const editor = state.editors[0];
    if (!state.original || !editor?.isConnected) { show('发帖框已经关了', true); return; }
    if (fill(editor, state.original)) { state.original = ''; paint(); show('已换回原稿'); } else show('没能换回，原稿在面板最上面，可以手动复制', true);
  }));
  more.addEventListener('click', trusted(async () => {
    const s = state.src; if (!s) return;
    let r; try { r = await chrome.runtime.sendMessage({type: 'X_SUITE_OPEN_REWRITE', text: s.text, author: s.author, url: s.url, result: out.value.trim().slice(0, 8000)}); } catch { r = null; }
    show(r?.ok ? '已在新标签页打开「AI 改写」页' : '打不开改写页：扩展刚更新，请刷新页面后再试', !r?.ok);
  }));
  close.addEventListener('click', trusted(() => { panel.hidden = true; }));

  // —— 发帖框工具栏里放「改写」（改写自己的草稿）——
  function composerOf(bar) {
    for (let n = bar.parentElement, i = 0; n && i < 14; n = n.parentElement, i++) if (n.querySelector(EDITOR)) return n;
    return null;
  }
  function addButtons() {
    for (const bar of document.querySelectorAll('[data-testid="toolBar"]')) {
      if (bar.querySelector('.xrw-tool') || mineNode(bar)) continue;
      const root = composerOf(bar); if (!root) continue;
      const tool = make('button', 'xrw-tool', '改写'); tool.type = 'button'; tool.title = 'AI 改写这条草稿：换写法、改字数（不会自动发送）';
      tool.addEventListener('mousedown', e => e.preventDefault());
      tool.addEventListener('click', trusted(e => {
        e.preventDefault(); e.stopPropagation();
        const editors = [...root.querySelectorAll(EDITOR)].filter(x => !mineNode(x));
        if (!editors.length) { show('没找到发帖框', true); return; }
        openDraft(editors, tool);
      }));
      const review = bar.querySelector('.xrv-tool');
      if (review) review.after(tool); else (bar.querySelector('[role="tablist"],[data-testid="ScrollSnap-List"]') || bar.firstElementChild || bar).append(tool);
    }
  }
  function scan() {
    scanTimer = null; if (state.disposed) return;
    if (!chrome.runtime?.id) { dispose(); return; }
    addButtons();
  }
  function schedule(delay = 250) { if (!scanTimer && !state.disposed) scanTimer = setTimeout(scan, delay); }
  const observer = new MutationObserver(records => { if (records.some(r => !panel.contains(r.target))) schedule(); });
  observer.observe(document.documentElement, {childList: true, subtree: true});
  function dispose() {
    state.disposed = true; try { chrome.storage.onChanged.removeListener(onStorage); } catch { /* ignore */ }
    observer.disconnect(); clearTimeout(scanTimer); css.remove(); panel.remove(); document.querySelectorAll('.xrw-tool').forEach(n => n.remove());
  }
  // reply-ai.js 的时间线「改写」按钮调用 open()（同一个扩展的内容脚本共用这个全局对象，X 网页本身看不到）。
  globalThis.__xSuiteRewritePage = Object.freeze({open, dispose});
  schedule(0);
})();
