/* 发帖框「审稿」：读取 X 发帖框（含回复框）里你写的字 → 后台用你选的 AI（本机 ChatGPT / 本机 Claude / API 直连）审一遍 →
   在屏幕右下角给出结论、打分、问题和改好的一版。只有你点「替换进输入框」才会改字；绝不点击发送。 */
(() => {
  'use strict';
  if (location.origin !== 'https://x.com' || window.top !== window || globalThis.__xSuiteReviewAI) return;
  if (!globalThis.chrome?.runtime?.id) return;
  const MAX_INPUT = 5000, MAX_REVISED = 4000;
  const LOCAL = '双击 X统一助手 文件夹里的「连接本机AI.command」';
  const SOURCE_KEY = 'x-suite:ai-source:v1', DIRECT_KEY = 'x-suite:direct-ai:v1', SETTINGS_KEY = 'x-suite:ai-settings:v1';
  const SOURCES = [['codex', '本机 ChatGPT'], ['claude', '本机 Claude'], ['direct', 'API 直连']];
  const ERRORS = {
    NOT_CONFIGURED: '「API 直连」还没填 Key：在右上角换成本机 ChatGPT / Claude，或到「API 设置」填 Key',
    API_KEY_REQUIRED: '「API 直连」还没填 Key', AI_SETTINGS_UNAVAILABLE: '读取 AI 设置失败，刷新页面再试',
    NATIVE_UNAVAILABLE: '本机连接器还没装好：' + LOCAL, NATIVE_NOT_FOUND: 'Chrome 里没找到本机连接器：' + LOCAL,
    NATIVE_FORBIDDEN: '本机连接器没允许这个扩展连接：' + LOCAL + '（扩展 ID ' + chrome.runtime.id + '）', NATIVE_EXITED: '本机连接器一启动就退出了：' + LOCAL, CONFIG_UNSAFE: '本机 AI 设置有问题：' + LOCAL,
    CLI_NOT_FOUND: '这台 Mac 上没找到这个 AI：' + LOCAL, CLI_DISABLED: '本机 AI 还没启用：' + LOCAL,
    CLI_CAPABILITY_UNSUPPORTED: '本机 AI 版本太旧，更新后再' + LOCAL, CLI_FAILED: '本机 AI 运行出错（没登录 / 额度用完 / 网络不通）：' + LOCAL + ' 检查',
    CLI_TOOL_ACTIVITY: 'AI 想调用工具，已拦下，这次作废；再点一次', NATIVE_FAILED: '本机连接器出错，再点一次', NATIVE_PROTOCOL_ERROR: '本机连接器出错，再点一次',
    API_KEY_INVALID: 'API Key 无效：到「API 设置 → API 直连设置」重新粘贴', API_BALANCE: 'AI 账户余额不足，请到服务商后台充值',
    API_RATE_LIMIT: '请求太频繁，稍等再点', API_MODEL_INVALID: '模型名不对：到「API 直连设置」换回默认模型',
    API_NETWORK_ERROR: '连不上 AI 接口：ChatGPT API 需要开代理，DeepSeek 一般可直连', API_HTTP_ERROR: 'AI 接口返回错误，稍后再试',
    API_RESPONSE_INVALID: 'AI 返回内容异常，再审一次', BUSY: '另一个 AI 任务正在进行（比如 AI回复），稍后再点', TIMEOUT: '审稿超时，再点一次试试',
    CANCELLED: '已取消', UNTRUSTED_SENDER: '扩展刚更新，请刷新页面后再试', EXTENSION_UNAVAILABLE: '扩展刚更新，请刷新页面后再试',
  };
  const say = code => ERRORS[code] || `审稿失败（${String(code || '未知错误').slice(0, 60)}）`;
  const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };

  // —— 纯函数（测试也用）——
  const clip = (v, n) => String(v ?? '').replace(/\s+$/g, '').slice(0, n);
  function parseReview(raw) {
    const text = String(raw || '').trim();
    const start = text.indexOf('{'), end = text.lastIndexOf('}');
    let v = null;
    if (start >= 0 && end > start) { try { v = JSON.parse(text.slice(start, end + 1)); } catch { v = null; } }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { raw: clip(text, 3000) };
    const score = x => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x))) ? null : Math.max(0, Math.min(10, Math.round(Number(x))));
    const s = v.scores && typeof v.scores === 'object' ? v.scores : {};
    const issues = (Array.isArray(v.issues) ? v.issues : []).slice(0, 5)
      .map(i => typeof i === 'string' ? { level: '中', text: clip(i, 160) } : { level: ['高', '中', '低'].includes(i?.level) ? i.level : '中', text: clip(i?.text, 160) })
      .filter(i => i.text.trim());
    return {
      verdict: ['能发', '改改再发', '别发'].includes(v.verdict) ? v.verdict : '',
      summary: clip(v.summary, 120),
      scores: { style: score(s.style), hook: score(s.hook), engagement: score(s.engagement), risk: score(s.risk) },
      issues, revised: clip(typeof v.revised === 'string' ? v.revised.trim() : '', MAX_REVISED),
    };
  }
  // X 计数：中日韩字符算 2，链接算 23，其余算 1。
  function xLength(text) {
    let n = 0; const s = String(text || '').replace(/https?:\/\/\S+/g, () => { n += 23; return ''; });
    for (const ch of s) n += /[ᄀ-ᇿ⺀-꓏가-힯豈-﫿︰-﹏＀-￯　-〿]/.test(ch) || ch.codePointAt(0) > 0xffff ? 2 : 1;
    return n;
  }

  const css = make('style'); css.textContent = `
    .xrv-tool{appearance:none;display:inline-flex;align-items:center;justify-content:center;height:28px;padding:0 10px;margin:0 4px;border:1px solid rgba(0,186,124,.55);border-radius:999px;background:transparent;color:#00a36c;font:700 13px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;cursor:pointer;white-space:nowrap;flex:0 0 auto;align-self:center}
    .xrv-tool:hover{background:rgba(0,186,124,.1)}.xrv-tool[aria-busy=true]{opacity:.6;cursor:wait}
    .xrv-float{position:fixed;right:20px;bottom:20px;z-index:2147483001;box-sizing:border-box;width:min(440px,calc(100vw - 32px));max-height:min(72vh,660px);overflow:auto;padding:12px 14px;border:1px solid rgba(0,186,124,.55);border-radius:16px;background:var(--xrv-bg,#fff);color:var(--xrv-ink,#0f1419);box-shadow:0 10px 40px rgba(0,0,0,.25);font:14px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
    .xrv-float[data-theme=dark]{--xrv-bg:#15202b;--xrv-ink:#e7e9ea}
    .xrv-head{display:flex;align-items:center;gap:8px}.xrv-title{font-weight:800;color:#00a36c;flex:0 0 auto}
    .xrv-status{flex:1;min-width:0;opacity:.8}.xrv-status[data-error=true]{color:#f4212e;opacity:1}
    .xrv-src{appearance:auto;flex:0 0 auto;max-width:120px;border:1px solid rgba(0,186,124,.5);border-radius:8px;background:transparent;color:inherit;font:12px/1.2 inherit;padding:3px 4px;cursor:pointer}
    .xrv-float[data-theme=dark] .xrv-src option{background:#15202b;color:#e7e9ea}
    .xrv-link{appearance:none;border:0;background:transparent;color:#00a36c;font:inherit;cursor:pointer;padding:2px 6px;border-radius:6px;flex:0 0 auto}
    .xrv-link:hover{background:rgba(0,186,124,.12)}
    .xrv-body{margin-top:8px;display:flex;flex-direction:column;gap:8px}
    .xrv-verdict{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
    .xrv-badge{display:inline-block;padding:2px 10px;border-radius:999px;font-weight:800;color:#fff;background:#536471}
    .xrv-badge[data-v=能发]{background:#00a36c}.xrv-badge[data-v=改改再发]{background:#e08a00}.xrv-badge[data-v=别发]{background:#f4212e}
    .xrv-scores{display:flex;flex-wrap:wrap;gap:6px}
    .xrv-score{border:1px solid rgba(128,128,128,.35);border-radius:8px;padding:2px 8px;font-size:13px}
    .xrv-score[data-bad=true]{border-color:#f4212e;color:#f4212e}
    .xrv-issues{margin:0;padding-left:0;list-style:none;display:flex;flex-direction:column;gap:4px}
    .xrv-issue{display:flex;gap:6px}.xrv-level{flex:0 0 auto;font-weight:700}
    .xrv-level[data-l=高]{color:#f4212e}.xrv-level[data-l=中]{color:#e08a00}.xrv-level[data-l=低]{opacity:.7}
    .xrv-revised{border:1px solid rgba(128,128,128,.4);border-radius:10px;padding:8px 10px;white-space:pre-wrap;overflow-wrap:anywhere}
    .xrv-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
    .xrv-btn{appearance:none;border:1px solid rgba(0,186,124,.6);border-radius:999px;background:transparent;color:#00a36c;font:700 13px/1 inherit;padding:6px 12px;cursor:pointer}
    .xrv-btn.primary{background:#00a36c;color:#fff;border-color:#00a36c}.xrv-btn:disabled{opacity:.5;cursor:default}
    .xrv-muted{font-size:12px;opacity:.65}`;
  (document.head || document.documentElement).append(css);

  // —— 悬浮面板 ——
  const panel = make('div', 'xrv-float'); panel.hidden = true; panel.dataset.xrv = 'panel';
  panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', 'AI 审稿结果');
  const head = make('div', 'xrv-head'), title = make('span', 'xrv-title', 'AI审稿'), status = make('span', 'xrv-status');
  const source = make('select', 'xrv-src'), action = make('button', 'xrv-link'), close = make('button', 'xrv-link', '×');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  source.setAttribute('aria-label', '用哪个 AI 审稿'); source.title = '用哪个 AI 审稿（和 AI回复、发帖助手、设置页同步）';
  for (const [value, label] of SOURCES) { const o = make('option', '', label); o.value = value; source.append(o); }
  action.type = close.type = 'button'; close.setAttribute('aria-label', '关闭审稿面板');
  head.append(title, source, status, action, close);
  const body = make('div', 'xrv-body'), note = make('div', 'xrv-muted', '审稿只给建议；点「替换进输入框」才会改字，发不发由你自己点。');
  panel.append(head, body, note);
  const state = { busy: false, requestId: null, editors: [], root: null, button: null, result: null };
  let scanTimer = null, disposed = false;

  function theme() {
    const parse = el => { const v = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number); return v && (v.length < 4 || v[3] > .5) ? v : null; };
    const rgb = parse(document.body) || parse(document.documentElement) || [255, 255, 255];
    panel.dataset.theme = (.2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2]) < 110 ? 'dark' : 'light';
  }
  function show(text, error = false) {
    if (!panel.isConnected) document.body.append(panel);
    if (panel.hidden) document.querySelectorAll('.xrw-float').forEach(n => { n.hidden = true; });
    theme(); panel.hidden = false; status.textContent = text; status.dataset.error = String(error);
    action.textContent = state.busy ? '取消' : state.editors.length ? '重新审' : ''; action.hidden = !action.textContent;
  }
  function flash(button, text, ms = 0) {
    if (!button?.isConnected) return;
    clearTimeout(button._xrvTimer); button.textContent = text;
    if (ms) { button.removeAttribute('aria-busy'); button._xrvTimer = setTimeout(() => { button.textContent = '审稿'; }, ms); } else button.setAttribute('aria-busy', 'true');
  }

  // —— 用哪个 AI（与其他页面同步）——
  const validDirect = d => !!(d && typeof d === 'object' && ['deepseek', 'openai'].includes(d.provider) && typeof d.apiKey === 'string' && d.apiKey.length >= 8);
  async function syncSource() {
    try {
      const s = await chrome.storage.local.get([SOURCE_KEY, DIRECT_KEY, SETTINGS_KEY]), saved = s[SETTINGS_KEY]?.provider;
      source.value = SOURCES.some(([v]) => v === s[SOURCE_KEY]) ? s[SOURCE_KEY] : validDirect(s[DIRECT_KEY]) ? 'direct' : ['codex', 'claude'].includes(saved) ? saved : saved === 'api' ? 'direct' : 'codex';
    } catch { /* 扩展刚更新时读不到，保持原样 */ }
  }
  source.addEventListener('change', async e => {
    if (!e.isTrusted) return;
    try { await chrome.storage.local.set({ [SOURCE_KEY]: source.value }); } catch { show('扩展刚更新，请刷新页面后再试', true); return; }
    if (!state.busy) show(`已切换到「${source.selectedOptions[0].textContent}」` + (state.editors.length ? '，点「重新审」试试' : ''));
  });
  const onStorage = (changes, area) => { if (area === 'local' && (changes[SOURCE_KEY] || changes[DIRECT_KEY])) void syncSource(); };
  try { chrome.storage.onChanged.addListener(onStorage); } catch { /* ignore */ }
  void syncSource();

  // —— 读发帖框 ——
  const EDITOR = '[data-testid^="tweetTextarea_"][contenteditable="true"],[data-testid^="tweetTextarea_"] [contenteditable="true"]';
  const textOf = e => (e?.innerText || e?.textContent || '').replace(/​/g, '').trim();
  function articleContext(root) {
    if (!root) return null;
    const outside = n => !n.closest('[data-testid="quoteTweet"]') && !n.closest('[contenteditable="true"]') && !n.closest('[data-xrv]') && !n.closest('[data-xra]') && !n.closest('[data-xrw]');
    const textNode = [...root.querySelectorAll('[data-testid="tweetText"]')].find(outside);
    const handles = [...root.querySelectorAll('[data-testid="User-Name"] a[href^="/"]')].map(a => a.getAttribute('href')).filter(h => /^\/[A-Za-z0-9_]{1,15}$/.test(h || ''));
    const text = (textNode?.innerText || '').trim();
    return text ? { author: handles[0]?.slice(1) || '', text } : null;
  }
  function replyContext(root, editor) {
    const dialog = editor.closest('[role="dialog"]');
    if (dialog) return articleContext(dialog.querySelector('article'));
    if (!/^\/[A-Za-z0-9_]{1,15}\/status\/\d+/.test(location.pathname)) return null;
    return articleContext(document.querySelector('article[data-testid="tweet"][tabindex="-1"]') || document.querySelector('article[data-testid="tweet"]'));
  }
  function buildInput(texts, ctx) {
    const draft = texts.length > 1 ? texts.map((t, i) => `（第 ${i + 1} 条）\n${t}`).join('\n\n') : texts[0];
    return ('【待审稿子】\n' + draft + (ctx ? `\n\n【回复的原帖】\n原帖作者：${ctx.author ? '@' + ctx.author : '未知'}\n原帖内容：\n${ctx.text}` : '')).slice(0, MAX_INPUT);
  }
  function fill(editor, text) {
    if (!editor?.isConnected) return false;
    editor.focus();
    const sel = getSelection(), range = document.createRange(); range.selectNodeContents(editor); sel.removeAllRanges(); sel.addRange(range);
    let ok = false; try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
    if (!ok || !textOf(editor).includes(text.slice(0, 8).trim())) {
      const data = new DataTransfer(); data.setData('text/plain', text);
      editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }
    return textOf(editor).includes(text.slice(0, 8).trim());
  }

  // —— 渲染结果 ——
  const SCORE_LABELS = [['style', '像我'], ['hook', '开头'], ['engagement', '互动'], ['risk', '风险']];
  function render(review) {
    body.replaceChildren();
    if (review.raw !== undefined) {
      body.append(make('div', 'xrv-muted', 'AI 没按格式回答，下面是它的原话：'), make('div', 'xrv-revised', review.raw || '（空）'));
      return;
    }
    const verdict = make('div', 'xrv-verdict'), badge = make('span', 'xrv-badge', review.verdict || '已审完');
    badge.dataset.v = review.verdict; verdict.append(badge, make('span', '', review.summary));
    const scores = make('div', 'xrv-scores');
    for (const [key, label] of SCORE_LABELS) {
      const v = review.scores[key]; if (v === null) continue;
      const chip = make('span', 'xrv-score', `${label} ${v}/10`);
      chip.dataset.bad = String(key === 'risk' ? v >= 6 : v <= 3); chip.title = key === 'risk' ? '越高越危险' : '越高越好';
      scores.append(chip);
    }
    body.append(verdict);
    if (scores.childElementCount) body.append(scores);
    if (review.issues.length) {
      const list = make('ul', 'xrv-issues');
      for (const issue of review.issues) {
        const li = make('li', 'xrv-issue'), level = make('span', 'xrv-level', issue.level); level.dataset.l = issue.level;
        li.append(level, make('span', '', issue.text)); list.append(li);
      }
      body.append(list);
    }
    const original = state.editors.map(textOf).join('\n\n');
    if (review.revised && review.revised !== original) {
      const label = make('div', 'xrv-muted', `改好的一版（X 计数 ${xLength(review.revised)}/280）`);
      const box = make('div', 'xrv-revised', review.revised), row = make('div', 'xrv-row');
      const replace = make('button', 'xrv-btn primary', '替换进输入框'), copy = make('button', 'xrv-btn', '复制');
      replace.type = copy.type = 'button';
      const single = state.editors.length === 1;
      replace.disabled = !single; if (!single) replace.title = '这是一串多条的帖子，请复制后自己分段粘贴';
      replace.addEventListener('mousedown', e => e.preventDefault());
      replace.addEventListener('click', e => {
        if (!e.isTrusted) return; e.preventDefault(); e.stopPropagation();
        const editor = state.editors[0];
        if (editor?.isConnected && fill(editor, review.revised)) { replace.textContent = '已替换'; show('已替换进输入框，可以接着改；发不发由你决定'); }
        else show('发帖框已经关了，没能替换；可以先复制', true);
      });
      copy.addEventListener('click', async e => {
        if (!e.isTrusted) return;
        try { await navigator.clipboard.writeText(review.revised); copy.textContent = '已复制'; } catch { show('浏览器不让自动复制，请手动选中复制', true); }
      });
      row.append(replace, copy); body.append(label, box, row);
    } else if (review.revised) body.append(make('div', 'xrv-muted', '不用改，原稿就行。'));
  }

  async function review(editors, root, ctx, button) {
    if (state.busy || disposed) return;
    const texts = editors.map(textOf).filter(Boolean);
    Object.assign(state, { editors, root, button, result: null });
    if (!texts.length) { body.replaceChildren(); show('发帖框还是空的：先写点内容再审', true); return; }
    state.busy = true; state.requestId = 'rv-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
    body.replaceChildren(); flash(button, '审稿中…');
    show('正在用「' + (source.selectedOptions[0]?.textContent || 'AI') + '」审稿…' + (source.value === 'direct' ? '' : '（本机约 10–60 秒）'));
    let result;
    try { result = await chrome.runtime.sendMessage({ type: 'X_SUITE_AI', task: 'x_review', input: buildInput(texts, ctx), requestId: state.requestId }); }
    catch { result = { ok: false, error: 'EXTENSION_UNAVAILABLE' }; }
    state.busy = false; state.requestId = null;
    if (!result?.ok) { flash(button, '失败', 3000); show(say(result?.error), result?.error !== 'CANCELLED'); return; }
    state.result = parseReview(result.result); render(state.result); flash(button, '审完了', 3000);
    show(state.result.raw !== undefined ? '审完了（格式不标准）' : '审完了');
  }
  action.addEventListener('click', e => {
    if (!e.isTrusted) return; e.preventDefault();
    if (state.busy && state.requestId) void chrome.runtime.sendMessage({ type: 'X_SUITE_AI_CANCEL', requestId: state.requestId }).catch(() => {});
    else if (state.editors.some(x => x.isConnected)) review(state.editors.filter(x => x.isConnected), state.root, state.root ? replyContext(state.root, state.editors[0]) : null, state.button);
  });
  close.addEventListener('click', e => { if (e.isTrusted) panel.hidden = true; });

  // —— 在每个发帖框的工具栏里放「审稿」——
  function composerOf(bar) {
    for (let n = bar.parentElement, i = 0; n && i < 14; n = n.parentElement, i++) if (n.querySelector(EDITOR)) return n;
    return null;
  }
  function addButtons() {
    for (const bar of document.querySelectorAll('[data-testid="toolBar"]')) {
      if (bar.querySelector('.xrv-tool') || bar.closest('[data-xrv],[data-xra],[data-xrw]')) continue;
      const root = composerOf(bar); if (!root) continue;
      const tool = make('button', 'xrv-tool', '审稿'); tool.type = 'button'; tool.title = 'AI 审稿：看看能不能发、哪里要改（不会自动发送）';
      tool.addEventListener('mousedown', e => e.preventDefault());
      tool.addEventListener('click', e => {
        if (!e.isTrusted) return; e.preventDefault(); e.stopPropagation();
        const editors = [...root.querySelectorAll(EDITOR)].filter(x => !x.closest('[data-xrv],[data-xra],[data-xrw]'));
        if (!editors.length) { show('没找到发帖框', true); return; }
        review(editors, root, replyContext(root, editors[0]), tool);
      });
      (bar.querySelector('[role="tablist"],[data-testid="ScrollSnap-List"]') || bar.firstElementChild || bar).append(tool);
    }
  }
  function scan() {
    scanTimer = null; if (disposed) return;
    if (!chrome.runtime?.id) { dispose(); return; }
    addButtons();
  }
  function schedule(delay = 250) { if (!scanTimer && !disposed) scanTimer = setTimeout(scan, delay); }
  const observer = new MutationObserver(records => { if (records.some(r => !panel.contains(r.target))) schedule(); });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  function dispose() {
    disposed = true; try { chrome.storage.onChanged.removeListener(onStorage); } catch { /* ignore */ }
    observer.disconnect(); clearTimeout(scanTimer); css.remove(); panel.remove(); document.querySelectorAll('.xrv-tool').forEach(n => n.remove());
  }
  globalThis.__xSuiteReviewAI = Object.freeze({ parseReview, xLength, dispose });
  schedule(0);
})();
