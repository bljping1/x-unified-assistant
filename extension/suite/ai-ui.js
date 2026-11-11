import {AI_TASKS, AI_SETTINGS_KEY, validateAPISettings} from './ai.js';
import {mountDirect} from './direct-ai-ui.js';
const labels = {summary: '摘要', rewrite: '改写', reply: '回复建议', review: '发布前审阅', profile: '资料分析', qa: '材料问答', filter: '筛选建议', x_reply: 'X 回复草稿', x_post: '热点发帖'};
const errors = {
  NATIVE_UNAVAILABLE: '本机连接器未连接。请先按下方步骤注册，再点“检查连接”。',
  NATIVE_NOT_FOUND: 'Chrome 里没找到本机连接器：双击「连接本机AI.command」注册，再点“检查连接”。',
  NATIVE_FORBIDDEN: '本机连接器没允许这个扩展连接（扩展 ID 不在名单里）：双击「连接本机AI.command」重新登记。扩展 ID：' + (globalThis.chrome?.runtime?.id || '未知'),
  NATIVE_EXITED: '本机连接器一启动就退出了：双击「连接本机AI.command」，看结果里「模拟 Chrome 启动连接器」那一段。',
  NOT_CONFIGURED: '尚未配置 API，请填写下方“API 配置”并保存。',
  API_KEY_REQUIRED: '首次配置或更改地址/协议后，需要重新填写 API 密钥。',
  INVALID_REQUEST: '配置字段不完整或格式异常，请重新检查表单。',
  CLI_DISABLED: '这个 CLI 默认关闭；请先在本机配置中明确启用。',
  CLI_NOT_FOUND: '本机未找到该 CLI。当前请求没有切换到其他提供方。',
  CLI_CAPABILITY_UNSUPPORTED: '该 CLI 版本缺少必需的隔离参数，已拒绝运行。',
  CLI_FAILED: 'CLI 调用失败；请在终端核对登录和模型配置。插件未切换提供方。',
  CLI_TOOL_ACTIVITY: '检测到 CLI 工具活动，本次结果已拒绝。请检查 CLI 版本与托管策略。',
  CONFIG_UNSAFE: '本机配置权限或格式不符合要求。请用 configure.py 重新配置。',
  BUSY: '已有 AI 请求正在进行，请完成或取消后重试。',
  TIMEOUT: '请求超时，本机工作进程已停止。', CANCELLED: '请求已取消。',
  API_HTTP_ERROR: 'API 返回错误，请核对本机协议、地址、模型和密钥。',
  API_NETWORK_ERROR: 'API 网络连接失败。', API_RESPONSE_INVALID: 'API 没有返回可用的纯文本结果。',
  INVALID_INPUT: '请填写材料，最多 80,000 字符。',
};

export function mountAI(root, {api = globalThis.chrome} = {}) {
  let disposed = false, running = null, saving = false, configDirty = false, configLoaded = false, configured = null;
  root.replaceChildren();
  const document = root.ownerDocument;
  const make = (tag, text = '', props = {}) => { const node = document.createElement(tag); node.textContent = text; Object.assign(node, props); return node; };
  const panel = make('section', '', {className: 'panel'});
  panel.append(make('h1', 'AI 工作台'), make('p', '粘贴准备处理的帖子、回复或资料。点击生成时，材料会发送给你选定的提供方。结果仅供你检查和复制。'));
  mountDirect(panel, {api});
  const controls = make('div', '', {className: 'toolbar'});
  const taskLabel = make('label', '任务 '), task = make('select', '', {ariaLabel: 'AI 任务'});
  AI_TASKS.forEach(value => task.append(make('option', labels[value], {value})));
  const providerLabel = make('label', '提供方 '), provider = make('select', '', {ariaLabel: 'AI 提供方'});
  [['api', '自配 API'], ['codex', '本机 Codex CLI'], ['claude', '本机 Claude CLI']].forEach(([value, text]) => provider.append(make('option', text, {value})));
  taskLabel.append(task); providerLabel.append(provider); controls.append(taskLabel, providerLabel);
  const settings = make('details', '', {open: true}); settings.className = 'ai-api-settings';
  settings.append(make('summary', 'API 配置'));
  const form = make('form'); form.style.margin = '12px 0'; form.autocomplete = 'off';
  const grid = make('div'); Object.assign(grid.style, {display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '12px'});
  const field = (name, control) => { const label = make('label', name); Object.assign(label.style, {display: 'flex', flexDirection: 'column', gap: '5px', minWidth: '0'}); control.setAttribute('aria-label', name); control.style.width = '100%'; control.style.boxSizing = 'border-box'; label.append(control); return label; };
  const protocol = make('select');
  [['chat-completions', 'Chat Completions'], ['responses', 'Responses'], ['anthropic', 'Anthropic']].forEach(([value, title]) => protocol.append(make('option', title, {value})));
  const baseURL = make('input', '', {type: 'url', required: true, maxLength: 2048, placeholder: 'https://api.example.com/v1'});
  const model = make('input', '', {type: 'text', required: true, maxLength: 200, placeholder: '填写服务商提供的模型 ID'});
  const apiKey = make('input', '', {type: 'password', required: true, maxLength: 4096, autocomplete: 'new-password', spellcheck: false, placeholder: '输入 API 密钥'});
  grid.append(field('API 协议', protocol), field('API 基础地址', baseURL), field('API 模型', model), field('API 密钥', apiKey));
  const keyHint = make('p', '密钥只保存到本机连接器的私有文件，不进入扩展存储。');
  const advanced = make('details'); advanced.append(make('summary', '高级设置'));
  const limits = make('div'); Object.assign(limits.style, {display: 'flex', flexWrap: 'wrap', gap: '12px', margin: '8px 0'});
  const timeout = make('input', '', {type: 'number', min: '10', max: '120', step: '1', value: '90', required: true});
  const tokens = make('input', '', {type: 'number', min: '128', max: '8192', step: '1', value: '2048', required: true});
  limits.append(field('请求超时（秒，API/CLI 共用）', timeout), field('API 最大输出 tokens', tokens)); advanced.append(limits);
  const saveAPI = make('button', '保存 API 配置', {type: 'submit', className: 'btn'}), configStatus = make('p', '正在读取非敏感配置…', {role: 'status'});
  configStatus.className = 'ai-config-status';
  form.append(grid, make('p', '填写基础地址，连接器会自动追加协议路径。保存只更新配置，不调用模型。'), keyHint, advanced, saveAPI, configStatus); settings.append(form);
  const installHelp = make('div', '', {hidden: true, className: 'ai-native-help'});
  installHelp.append(make('p', '一次性连接本机：在交付目录打开终端，运行以下注册命令；完成后返回点击“检查连接”。Edge 用户把 chrome 改为 edge。'), make('pre', `python3 native/register.py --extension-id ${api.runtime.id} --browser chrome --apply`), make('p', '完整说明位于交付目录 native/README.md。连接器未就绪时，填写内容不会保存到扩展。'));
  Object.assign(installHelp.querySelector('pre').style, {whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'});
  const inputLabel = make('label', '待处理材料'), input = make('textarea', '', {rows: 12, maxLength: 80000, placeholder: '在这里粘贴材料。不要粘贴 API 密钥、密码或验证码。', ariaLabel: '待处理材料'});
  input.style.width = '100%'; inputLabel.append(input);
  const actions = make('div', '', {className: 'toolbar'}), run = make('button', '生成', {type: 'button', className: 'btn'}), cancel = make('button', '取消请求', {type: 'button', disabled: true}), copy = make('button', '复制结果', {type: 'button', disabled: true}), refresh = make('button', '检查连接', {type: 'button'});
  actions.append(run, cancel, copy, refresh);
  const status = make('p', '正在检查本机连接…', {role: 'status'}), output = make('pre', '', {tabIndex: 0, ariaLabel: 'AI 纯文本结果'});
  output.style.whiteSpace = 'pre-wrap'; output.style.overflowWrap = 'anywhere';
  const help = make('details'), summary = make('summary', '配置与边界');
  help.append(summary, make('p', 'API 支持 Chat Completions、Responses、Anthropic 三种协议。地址、模型和密钥可在上方填写；密钥保存在本机独立的 0600 文件中，不进入扩展存储。终端 configure.py 仍可使用。'), make('p', 'CLI 需由你先完成安装和登录，并在本机配置显式启用。每次调用前检查版本和隔离参数；关闭工具、MCP、hooks 及项目加载，在临时目录处理材料。此限制不是全系统沙箱，组织托管策略仍可能影响 CLI。'), make('p', 'AI 不会自动发帖、关注、取关或修改筛选结果。帖子内容被作为待分析数据；输出以纯文本展示。'));
  panel.append(controls, settings, installHelp, inputLabel, actions, status, output, help); root.append(panel);
  const send = message => api.runtime.sendMessage(message);
  const explain = response => errors[response?.error] ?? '请求未完成，请检查本机连接和配置。';
  const configControls = [protocol, baseURL, model, apiKey, timeout, tokens, saveAPI];
  function paint() { if (disposed) return; run.disabled = !!running || saving; cancel.disabled = !running; task.disabled = provider.disabled = !!running || saving; refresh.disabled = !!running || saving; copy.disabled = !output.textContent; settings.hidden = provider.value !== 'api'; for (const control of configControls) control.disabled = !!running || saving; }
  function paintKeyHint() {
    const reuse = configured?.hasApiKey && configured.baseURL === baseURL.value.trim() && configured.protocol === protocol.value;
    apiKey.required = !reuse;
    keyHint.textContent = reuse ? '本机已有密钥；留空可保留。已保存的密钥不会回显，也不会进入扩展存储。' : configured?.hasApiKey ? '地址或协议已变化，请重新输入该服务的密钥；不会把旧密钥转移到新地址。' : '首次配置请填写密钥；仅保存到本机 0600 私有文件，不进入扩展存储。';
  }
  for (const control of [protocol, baseURL, model, apiKey, timeout, tokens]) control.addEventListener('input', () => { configDirty = true; paintKeyHint(); });
  function applyMetadata(value) {
    configured = value;
    if (!configDirty) { protocol.value = value.protocol; baseURL.value = value.baseURL; model.value = value.model; timeout.value = String(value.timeoutSeconds); tokens.value = String(value.maxOutputTokens); }
    if (!configLoaded && !configDirty) settings.open = !value.configured;
    configLoaded = true; paintKeyHint();
  }
  async function loadSettings() {
    try {
      const response = await send({type: 'X_SUITE_AI_CONFIG_GET'}); if (disposed) return;
      if (!response?.ok) { configStatus.textContent = explain(response); installHelp.hidden = !/^NATIVE_(UNAVAILABLE|NOT_FOUND|FORBIDDEN|EXITED)$/.test(response?.error || ''); settings.open = true; return; }
      applyMetadata(response.result); installHelp.hidden = true;
      configStatus.textContent = response.result.configured ? '已读取本机配置；密钥不回显。修改后请单独保存。' : '尚未配置 API，可直接填写并保存。';
    } catch { if (!disposed) { configStatus.textContent = errors.NATIVE_UNAVAILABLE; installHelp.hidden = false; settings.open = true; } }
  }
  form.onsubmit = async event => {
    event.preventDefault(); if (running || saving || !form.reportValidity()) return;
    const config = {protocol: protocol.value, baseURL: baseURL.value.trim(), model: model.value.trim(), apiKey: apiKey.value, timeoutSeconds: Number(timeout.value), maxOutputTokens: Number(tokens.value)};
    try { validateAPISettings(config); } catch (error) { configStatus.textContent = explain({error: error.message}); return; }
    saving = true; configStatus.textContent = '正在保存到本机连接器…'; paint();
    try {
      const response = await send({type: 'X_SUITE_AI_CONFIG_SAVE', config}); if (disposed) return;
      if (!response?.ok) { configStatus.textContent = explain(response); installHelp.hidden = !/^NATIVE_(UNAVAILABLE|NOT_FOUND|FORBIDDEN|EXITED)$/.test(response?.error || ''); return; }
      configDirty = false; applyMetadata(response.result); installHelp.hidden = true;
      configStatus.textContent = 'API 配置已保存到本机（0600）；密钥已清空显示，未调用模型。';
      status.textContent = '自配 API 已保存，点击“生成”时才会调用模型。';
    } catch { if (!disposed) { configStatus.textContent = errors.NATIVE_UNAVAILABLE; installHelp.hidden = false; } }
    finally { config.apiKey = ''; apiKey.value = ''; saving = false; paint(); }
  };
  async function check() {
    try {
      const response = await send({type: 'X_SUITE_AI_STATUS'}); if (disposed) return;
      if (!response?.ok) { status.textContent = explain(response); installHelp.hidden = !/^NATIVE_(UNAVAILABLE|NOT_FOUND|FORBIDDEN|EXITED)$/.test(response?.error || ''); return; }
      const state = response.result?.providers?.[provider.value];
      status.textContent = state?.ready ? `${provider.options[provider.selectedIndex].text}已配置，真实调用将在点击生成后执行。` : explain({error: state?.error ?? 'NOT_CONFIGURED'});
    } catch { if (!disposed) { status.textContent = errors.NATIVE_UNAVAILABLE; installHelp.hidden = false; } }
    finally { if (!disposed) { await loadSettings(); paint(); } }
  }
  provider.onchange = async () => {
    saving = true; paint();
    try { await api.storage.local.set({[AI_SETTINGS_KEY]: {provider: provider.value}}); if (!disposed) await check(); }
    catch { if (!disposed) status.textContent = '提供方选择保存失败，请重试。'; }
    finally { saving = false; paint(); }
  };
  refresh.onclick = check;
  run.onclick = async () => {
    if (running || saving) return;
    if (!input.value.trim()) { status.textContent = errors.INVALID_INPUT; return; }
    const requestId = crypto.randomUUID(); running = requestId; output.textContent = ''; status.textContent = '正在处理；可取消请求…'; paint();
    try {
      const response = await send({type: 'X_SUITE_AI', requestId, task: task.value, input: input.value, provider: provider.value});
      if (disposed || running !== requestId) return;
      if (response?.ok && typeof response.result === 'string') { output.textContent = response.result; status.textContent = '已生成。请检查后再使用。'; }
      else status.textContent = explain(response);
    } catch { if (!disposed) status.textContent = errors.NATIVE_UNAVAILABLE; }
    finally { if (running === requestId) running = null; paint(); }
  };
  cancel.onclick = async () => {
    if (!running) return; cancel.disabled = true;
    try { const response = await send({type: 'X_SUITE_AI_CANCEL', requestId: running}); if (!disposed && running) status.textContent = response?.ok ? '正在停止本机请求…' : explain(response); }
    catch { if (!disposed) status.textContent = errors.NATIVE_UNAVAILABLE; }
    finally { paint(); }
  };
  copy.onclick = async () => { try { await globalThis.navigator.clipboard.writeText(output.textContent); if (!disposed) status.textContent = '已复制纯文本。'; } catch { if (!disposed) status.textContent = '复制失败，可选择上方文本手动复制。'; } };
  (async () => { try { const saved = (await api.storage.local.get(AI_SETTINGS_KEY))[AI_SETTINGS_KEY]; if (!disposed && ['api', 'codex', 'claude'].includes(saved?.provider)) provider.value = saved.provider; } catch { /* retain safe default */ } if (!disposed) await check(); })();
  return {dispose() { disposed = true; apiKey.value = ''; if (running) void send({type: 'X_SUITE_AI_CANCEL', requestId: running}).catch(() => {}); running = null; root.replaceChildren(); }};
}
