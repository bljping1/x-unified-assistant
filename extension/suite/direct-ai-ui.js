import {DIRECT_KEY, DIRECT_PROVIDERS, validDirect, STYLE_KEY, normalizeStyle, STYLE_MAX_SAMPLES} from './ai.js';
import {DEFAULT_STYLE} from './reply-style-default.js';
const ERRORS = {
  API_KEY_INVALID: '密钥无效或没有权限，请核对后重新保存。', API_BALANCE: '账户余额不足，请到服务商后台充值。',
  API_RATE_LIMIT: '请求太频繁，稍等一会儿再试。', API_MODEL_INVALID: '模型名不对，换回默认模型试试。',
  API_NETWORK_ERROR: '连不上接口：ChatGPT 在国内需要开代理；DeepSeek 一般可直连。', TIMEOUT: '请求超时，再试一次。',
  API_HTTP_ERROR: '接口返回错误，稍后再试。', API_RESPONSE_INVALID: '接口返回内容异常。', BUSY: '已有 AI 请求在进行，稍后再试。',
};
// 一键直连：只在扩展自己的设置页填写密钥；不回显已保存的密钥。
export function mountDirect(container, {api = globalThis.chrome} = {}) {
  const doc = container.ownerDocument, make = (tag, text = '', props = {}) => Object.assign(doc.createElement(tag), {textContent: text}, props);
  const box = make('details', '', {open: true, className: 'ai-direct'});
  Object.assign(box.style, {border: '1px solid #1d9bf055', borderRadius: '12px', padding: '10px 14px', margin: '12px 0', background: '#1d9bf00d'});
  box.append(make('summary', '一键直连（推荐）：DeepSeek / ChatGPT —— 时间线「AI回复」用它'));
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
    status.textContent = text ?? (validDirect(saved) ? `已启用：${DIRECT_PROVIDERS[saved.provider].label} · ${saved.model} · 密钥已保存（不显示）` : '未启用：填好 API Key 点保存，时间线「AI回复」就会用它。');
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
    await api.storage.local.set({[DIRECT_KEY]: next}); saved = next; key.value = ''; paint('已保存。点「测试生成」确认能用。');
  });
  clear.addEventListener('click', async () => { await api.storage.local.remove(DIRECT_KEY); saved = null; key.value = ''; paint('已删除密钥，一键直连已关闭。'); });
  test.addEventListener('click', async () => {
    test.disabled = true; paint('正在测试…');
    try {
      const r = await api.runtime.sendMessage({type: 'X_SUITE_AI', task: 'x_reply', input: '原帖作者：@example\n原帖内容：\n今天第一次用 AI 帮我写回复，感觉挺方便的。'});
      paint(r?.ok ? '测试成功，示例回复：' + String(r.result).split('\n')[0].slice(0, 80) : '测试失败：' + (ERRORS[r?.error] || r?.error || '未知错误'));
    } catch { paint('测试失败：扩展后台没响应，请重新加载扩展。'); }
    finally { test.disabled = !validDirect(saved); }
  });
  load().catch(() => paint('读取设置失败，请刷新页面。'));
  mountStyle(box, api, make, field);
}

function mountStyle(box, api, make, field) {
  const wrap = make('details', '', {open: true}); wrap.style.marginTop = '12px';
  wrap.append(make('summary', '我的风格（AI回复会模仿这里的语气）'));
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
}
