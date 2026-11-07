import {DIRECT_KEY, DIRECT_PROVIDERS, validDirect, STYLE_KEY, normalizeStyle, STYLE_MAX_SAMPLES, SOURCE_KEY, AI_SOURCES} from './ai.js';
import {DEFAULT_STYLE} from './reply-style-default.js';
import {SOURCE_LABELS, SOURCE_HINTS, currentSource, explainAI} from './ai-source.js';
const TEST_INPUT = '原帖作者：@example\n原帖内容：\n今天第一次用 AI 帮我写回复，感觉挺方便的。';

// 「用哪个 AI」：本机 ChatGPT / 本机 Claude / API 直连。AI回复 和 发帖助手 都按这里的选择（它们里面也能随时切换）。
function mountSourceChooser(container, api, make) {
  const box = make('section', '', {className: 'ai-source'});
  Object.assign(box.style, {border: '2px solid #1d9bf0', borderRadius: '12px', padding: '12px 14px', margin: '12px 0', background: '#1d9bf014'});
  const title = make('div', '用哪个 AI 写回复和帖子'); Object.assign(title.style, {fontWeight: '800', fontSize: '16px', marginBottom: '8px'});
  const list = make('div'); Object.assign(list.style, {display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '8px'});
  const radios = {}, notes = {};
  for (const id of AI_SOURCES) {
    const card = make('label'); Object.assign(card.style, {display: 'flex', gap: '8px', alignItems: 'flex-start', border: '1px solid #8884', borderRadius: '10px', padding: '8px 10px', cursor: 'pointer', minWidth: '0'});
    const radio = make('input', '', {type: 'radio', name: 'x-suite-ai-source', value: id});
    Object.assign(radio.style, {width: 'auto', flex: '0 0 auto', margin: '3px 0 0'});
    const text = make('span'); Object.assign(text.style, {minWidth: '0', flex: '1 1 auto', textAlign: 'left'});
    const name = make('strong', SOURCE_LABELS[id]), hint = make('small', SOURCE_HINTS[id]), note = make('small', '');
    for (const n of [hint, note]) Object.assign(n.style, {display: 'block', opacity: n === hint ? '.7' : '1', overflowWrap: 'anywhere'});
    text.append(name, hint, note); card.append(radio, text); list.append(card);
    radios[id] = radio; notes[id] = note;
    radio.addEventListener('change', async () => { if (radio.checked) { await api.storage.local.set({[SOURCE_KEY]: id}); status.textContent = `已切换到「${SOURCE_LABELS[id]}」。`; } });
  }
  const row = make('div'); Object.assign(row.style, {display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginTop: '10px'});
  const test = make('button', '测试当前 AI', {type: 'button', className: 'btn'}), recheck = make('button', '重新检查', {type: 'button'});
  const status = make('p', '', {role: 'status'}); status.style.margin = '8px 0 0';
  row.append(test, recheck);
  const help = make('p', '本机 ChatGPT / Claude 用你电脑上已经登录的账号，不用填 Key、不额外花 API 的钱。第一次用前，双击 X统一助手 文件夹里的「连接本机AI.command」，它会自动接好并各试一次。');
  Object.assign(help.style, {fontSize: '13px', opacity: '.8', margin: '8px 0 0'});
  box.append(title, list, row, status, help); container.append(box);
  // 面板可能先建好再插进页面：插进去过、后来又被移走，才算已关闭。
  let seen = false; const alive = () => box.isConnected ? (seen = true) : !seen;
  async function refresh() {
    if (!alive()) return;
    try {
      radios[await currentSource(api)].checked = true;
      const direct = (await api.storage.local.get(DIRECT_KEY))[DIRECT_KEY];
      notes.direct.textContent = validDirect(direct) ? '✓ 已填：' + DIRECT_PROVIDERS[direct.provider].label + ' · ' + direct.model : '还没填 Key（在下面「API 直连设置」里填）';
    } catch { /* storage unavailable */ }
    let st = null; try { st = await api.runtime.sendMessage({type: 'X_SUITE_AI_STATUS'}); } catch { st = null; }
    for (const id of ['codex', 'claude']) {
      const p = st?.ok ? st.result?.providers?.[id] : null;
      notes[id].textContent = p?.ready ? '✓ 已接好（实际能不能生成，点「测试当前 AI」）' : '✗ ' + explainAI(st?.ok ? (p?.error || 'CLI_DISABLED') : 'NATIVE_UNAVAILABLE');
      notes[id].style.color = p?.ready ? '#00a35c' : '#d4380d';
    }
  }
  test.addEventListener('click', async () => {
    test.disabled = true;
    const source = await currentSource(api).catch(() => 'codex');
    status.textContent = `正在用「${SOURCE_LABELS[source]}」测试…` + (source === 'direct' ? '' : '（本机 AI 每次会启动一下，约 10–60 秒）');
    try {
      const r = await api.runtime.sendMessage({type: 'X_SUITE_AI', task: 'x_reply', input: TEST_INPUT});
      status.textContent = r?.ok ? `「${SOURCE_LABELS[source]}」能用。示例回复：` + String(r.result).split('\n')[0].slice(0, 80) : `「${SOURCE_LABELS[source]}」测试失败：` + explainAI(r?.error);
    } catch { status.textContent = '测试失败：扩展后台没响应，请重新加载扩展。'; }
    finally { test.disabled = false; }
  });
  recheck.addEventListener('click', () => { status.textContent = ''; void refresh(); });
  const listener = (changes, area) => {
    if (!alive()) { api.storage.onChanged?.removeListener(listener); return; }
    if (area === 'local' && (changes[SOURCE_KEY] || changes[DIRECT_KEY])) void refresh();
  };
  api.storage.onChanged?.addListener(listener);
  void refresh();
}
// 一键直连：只在扩展自己的设置页填写密钥；不回显已保存的密钥。
export function mountDirect(container, {api = globalThis.chrome} = {}) {
  const doc = container.ownerDocument, make = (tag, text = '', props = {}) => Object.assign(doc.createElement(tag), {textContent: text}, props);
  mountSourceChooser(container, api, make);
  const box = make('details', '', {open: false, className: 'ai-direct'});
  Object.assign(box.style, {border: '1px solid #1d9bf055', borderRadius: '12px', padding: '10px 14px', margin: '12px 0', background: '#1d9bf00d'});
  box.append(make('summary', 'API 直连设置：DeepSeek / ChatGPT API Key（上面选「API 直连」时用）'));
  const grid = make('div'); Object.assign(grid.style, {display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '10px', margin: '10px 0'});
  const field = (name, control) => { const l = make('label', name); Object.assign(l.style, {display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '0'}); control.setAttribute('aria-label', name); control.style.width = '100%'; control.style.boxSizing = 'border-box'; l.append(control); return l; };
  const provider = make('select');
  for (const [id, p] of Object.entries(DIRECT_PROVIDERS)) provider.append(make('option', p.label, {value: id}));
  const model = make('input', '', {type: 'text', maxLength: 200, spellcheck: false});
  const key = make('input', '', {type: 'password', maxLength: 4096, autocomplete: 'new-password', spellcheck: false, placeholder: '粘贴 API Key（sk-…）'});
  grid.append(field('服务商', provider), field('模型', model), field('API Key', key));
  const row = make('div'); Object.assign(row.style, {display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center'});
  const save = make('button', '保存', {type: 'button', className: 'btn'}), test = make('button', '测试生成', {type: 'button'}), clear = make('button', '删除密钥', {type: 'button'});
  const status = make('p', '正在读取…', {role: 'status'});
  row.append(save, test, clear);
  box.append(grid, make('p', 'DeepSeek 在 platform.deepseek.com 申请 Key，国内可直连；ChatGPT 用 platform.openai.com 的 API Key，需要代理。密钥只存在本机这个扩展里，不同步、不进备份，X 页面读不到。'), row, status);
  container.append(box);
  let saved = null;
  const defaults = () => { if (!model.value || Object.values(DIRECT_PROVIDERS).some(p => p.model === model.value)) model.value = DIRECT_PROVIDERS[provider.value].model; };
  provider.addEventListener('change', defaults);
  function paint(text) {
    status.textContent = text ?? (validDirect(saved) ? `已保存：${DIRECT_PROVIDERS[saved.provider].label} · ${saved.model} · 密钥已保存（不显示）` : '未填：粘贴 API Key 点保存（保存后会自动切到「API 直连」）。');
    clear.disabled = !saved; test.disabled = !validDirect(saved);
    key.placeholder = validDirect(saved) ? '已保存；留空表示不更换' : '粘贴 API Key（sk-…）';
  }
  async function load() {
    saved = (await api.storage.local.get(DIRECT_KEY))[DIRECT_KEY] ?? null;
    if (saved?.provider && DIRECT_PROVIDERS[saved.provider]) provider.value = saved.provider;
    model.value = saved?.model || DIRECT_PROVIDERS[provider.value].model; paint();
  }
  save.addEventListener('click', async () => {
    const next = {provider: provider.value, model: model.value.trim() || DIRECT_PROVIDERS[provider.value].model,
      apiKey: key.value.trim() || (saved?.provider === provider.value ? saved.apiKey : '')};
    if (!validDirect(next)) { paint(next.apiKey ? '密钥或模型格式不对，请检查。' : '请先粘贴 API Key。'); return; }
    await api.storage.local.set({[DIRECT_KEY]: next, [SOURCE_KEY]: 'direct'}); saved = next; key.value = ''; paint('已保存，并切换到「API 直连」。点「测试生成」确认能用。');
  });
  clear.addEventListener('click', async () => { await api.storage.local.remove(DIRECT_KEY); saved = null; key.value = ''; paint('已删除密钥，一键直连已关闭。'); });
  test.addEventListener('click', async () => {
    test.disabled = true; paint('正在测试…');
    try {
      await api.storage.local.set({[SOURCE_KEY]: 'direct'});
      const r = await api.runtime.sendMessage({type: 'X_SUITE_AI', task: 'x_reply', input: TEST_INPUT});
      paint(r?.ok ? '测试成功，示例回复：' + String(r.result).split('\n')[0].slice(0, 80) : '测试失败：' + explainAI(r?.error));
    } catch { paint('测试失败：扩展后台没响应，请重新加载扩展。'); }
    finally { test.disabled = !validDirect(saved); }
  });
  load().catch(() => paint('读取设置失败，请刷新页面。'));
  // 「我的风格」单独放一块，不藏在默认收起的「API 直连设置」里。
  mountStyle(container, api, make, field);
}

function mountStyle(box, api, make, field) {
  const wrap = make('details', '', {open: true, className: 'ai-style'});
  Object.assign(wrap.style, {border: '1px solid #8884', borderRadius: '12px', padding: '10px 14px', margin: '12px 0'});
  wrap.append(make('summary', '我的风格（AI回复、发帖助手、审稿都按这里的语气）'));
  const guide = make('textarea', '', {rows: 7, maxLength: 2000, spellcheck: false});
  const samples = make('textarea', '', {rows: 12, spellcheck: false, placeholder: '每行一条你自己写过的回复或帖子'});
  const grid = make('div'); Object.assign(grid.style, {display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '10px', margin: '8px 0'});
  grid.append(field('风格要点（每行一条）', guide), field(`我的例句（每行一条，最多 ${STYLE_MAX_SAMPLES} 条）`, samples));
  const row = make('div'); Object.assign(row.style, {display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center'});
  const save = make('button', '保存风格', {type: 'button', className: 'btn'}), reset = make('button', '恢复默认', {type: 'button'});
  const status = make('p', '', {role: 'status'});
  row.append(save, reset);
  wrap.append(make('p', '默认内容来自你 9 月发过的帖子和回复。觉得 AI 写得不像，就删掉不像的例句、补几条你最近满意的回复。只存在本机扩展里。'), grid, row, status);
  box.append(wrap);
  const fill = (value, text) => { const v = normalizeStyle(value); guide.value = v.guide; samples.value = v.samples.join('\n'); status.textContent = text; };
  api.storage.local.get(STYLE_KEY).then(r => fill(r[STYLE_KEY], r[STYLE_KEY] ? '已使用你保存的风格。' : '当前使用默认风格（来自你的历史帖子）。'), () => { status.textContent = '读取风格失败，请刷新页面。'; });
  save.addEventListener('click', async () => {
    const value = normalizeStyle({guide: guide.value, samples: samples.value.split('\n')});
    await api.storage.local.set({[STYLE_KEY]: value}); fill(value, `已保存：${value.samples.length} 条例句。下次点「AI回复」生效。`);
  });
  reset.addEventListener('click', async () => { await api.storage.local.remove(STYLE_KEY); fill(DEFAULT_STYLE, '已恢复默认风格。'); });
  mountStylePicker(wrap, grid, samples, api, make);
}

// 按数据挑例句：从成长看板记下的「自己发的帖子」里，挑表现最好的原创和回复，勾选后放进例句框（保存仍由你点）。
const shortNum = n => n == null ? '—' : n >= 10000 ? (Math.round(n / 1000) / 10) + '万' : String(n);
function mountStylePicker(wrap, grid, samples, api, make) {
  const box = make('div', '', {className: 'style-picker'});
  Object.assign(box.style, {border: '1px dashed #8886', borderRadius: '10px', padding: '8px 10px', margin: '8px 0'});
  const head = make('div'); Object.assign(head.style, {display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center'});
  const pick = make('button', '从我的帖子里挑例句', {type: 'button', className: 'btn'}), days = make('select');
  days.setAttribute('aria-label', '时间范围');
  for (const [v, t] of [[30, '最近 30 天'], [60, '最近 60 天'], [90, '最近 90 天']]) days.append(make('option', t, {value: String(v)}));
  days.value = '60'; days.style.width = 'auto';
  head.append(make('strong', '按数据挑例句'), pick, days);
  const status = make('p', '按你自己帖子的浏览、点赞和回复，挑出表现最好的原创和回复当例句。只有你自己发的帖子会记下正文，都存在本机。', {role: 'status'});
  Object.assign(status.style, {fontSize: '13px', margin: '6px 0'});
  const list = make('div'); Object.assign(list.style, {display: 'flex', flexDirection: 'column', gap: '6px'});
  const actions = make('div'); Object.assign(actions.style, {display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '6px'}); actions.hidden = true;
  const replace = make('button', '用选中的替换例句', {type: 'button', className: 'btn'}), append = make('button', '追加到例句', {type: 'button'});
  actions.append(replace, append); box.append(head, status, list, actions);
  wrap.insertBefore(box, grid.nextSibling);
  const flat = t => t.replace(/\s*\n+\s*/g, ' ').trim();
  function row(c) {
    const label = make('label'); Object.assign(label.style, {display: 'flex', gap: '8px', alignItems: 'flex-start', border: '1px solid #8883', borderRadius: '8px', padding: '6px 8px', cursor: 'pointer'});
    const check = make('input', '', {type: 'checkbox', checked: true}); Object.assign(check.style, {width: 'auto', flex: '0 0 auto', marginTop: '3px'});
    check.dataset.text = flat(c.text);
    const body = make('span'); Object.assign(body.style, {minWidth: '0', flex: '1 1 auto', textAlign: 'left'});
    const text = make('span', c.text); Object.assign(text.style, {display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'});
    const when = new Date(c.t).toLocaleDateString('zh-CN', {month: 'numeric', day: 'numeric'});
    const meta = make('small', `${c.reply ? '回复' : '原创'} · ${when} · 浏览 ${shortNum(c.views)} · 赞 ${shortNum(c.likes)} · 评 ${shortNum(c.replies)}` + (c.ratio ? ` · 是你平时的 ${c.ratio} 倍` : ''));
    Object.assign(meta.style, {display: 'block', opacity: '.7'});
    body.append(text, meta); label.append(check, body); return label;
  }
  pick.addEventListener('click', async () => {
    pick.disabled = true; status.textContent = '正在从你的帖子数据里挑…'; list.replaceChildren(); actions.hidden = true;
    try {
      const r = await api.runtime.sendMessage({type: 'X_SUITE_GROWTH_STYLE', days: Number(days.value)});
      if (!r?.ok) { status.textContent = '读取失败：' + (r?.error || '扩展后台没响应，请重新加载扩展'); return; }
      const st = r.style, all = [...st.originals, ...st.replies];
      if (!all.length) {
        status.textContent = st.mine && !st.withText
          ? `记到了你 ${st.mine} 条帖子的数据，但还没有正文（这个功能是新加的）。打开你的 X 主页，往下刷一刷「帖子」和「回复」两栏，再回来点一次。`
          : '还没有足够的数据：打开你的 X 主页，往下刷一刷「帖子」和「回复」两栏，再回来点一次。';
        return;
      }
      if (st.originals.length) list.append(make('strong', `表现最好的原创（${st.originals.length}）`), ...st.originals.map(row));
      if (st.replies.length) list.append(make('strong', `表现最好的回复（${st.replies.length}）`), ...st.replies.map(row));
      actions.hidden = false;
      status.textContent = `@${st.handle} · ${st.days} 天内有正文的帖子 ${st.withText} 条，挑出 ${all.length} 条。不像你的取消勾选，再点下面的按钮。`;
    } catch { status.textContent = '读取失败：扩展后台没响应，请重新加载扩展。'; }
    finally { pick.disabled = false; }
  });
  const chosen = () => [...list.querySelectorAll('input[type=checkbox]')].filter(c => c.checked).map(c => c.dataset.text).filter(Boolean);
  function put(mode) {
    const picked = chosen(); if (!picked.length) { status.textContent = '先勾选至少一条。'; return; }
    const existing = mode === 'append' ? samples.value.split('\n').map(x => x.trim()).filter(Boolean) : [];
    const merged = [...new Set([...existing, ...picked])].slice(0, STYLE_MAX_SAMPLES);
    samples.value = merged.join('\n');
    status.textContent = `已放进例句框（共 ${merged.length} 条${mode === 'append' && existing.length + picked.length > STYLE_MAX_SAMPLES ? `，超过 ${STYLE_MAX_SAMPLES} 条的部分没放进去` : ''}）。看一眼没问题，就点「保存风格」。`;
    samples.focus();
  }
  replace.addEventListener('click', () => put('replace'));
  append.addEventListener('click', () => put('append'));
}
