// 「用哪个 AI」：设置页、发帖助手共用的切换控件和中文报错（X 页面里的「AI回复」有一份同样内容的精简版）。
import {SOURCE_KEY, AI_SOURCES, DIRECT_KEY, DIRECT_PROVIDERS, AI_SETTINGS_KEY, validDirect, resolveSource} from './ai.js';

export const SOURCE_LABELS = Object.freeze({codex: '本机 ChatGPT', claude: '本机 Claude', direct: 'API 直连'});
export const SOURCE_HINTS = Object.freeze({
  codex: '用这台 Mac 上已登录的 ChatGPT（Codex），不用 API Key',
  claude: '用这台 Mac 上已登录的 Claude（Claude Code），不用 API Key',
  direct: '用「API 直连」里保存的 DeepSeek / ChatGPT API Key',
});
const SETUP = '双击 X统一助手 文件夹里的「连接本机AI.command」';
export const AI_ERRORS = Object.freeze({
  NOT_CONFIGURED: '「API 直连」还没填 Key：到「AI / API 设置」填好，或者改用本机 ChatGPT / Claude。',
  API_KEY_REQUIRED: '「API 直连」还没填 Key。',
  NATIVE_UNAVAILABLE: '本机连接器还没装好：' + SETUP + '。',
  NATIVE_NOT_FOUND: 'Chrome 里没找到本机连接器（还没注册）：' + SETUP + '。',
  NATIVE_FORBIDDEN: '本机连接器没有允许这个扩展连接（扩展 ID 不在名单里）：' + SETUP + '，它会自动登记这个扩展。扩展 ID：' + (globalThis.chrome?.runtime?.id || '未知') + '。',
  NATIVE_EXITED: '本机连接器一启动就退出了：' + SETUP + '，看结果里「模拟 Chrome 启动连接器」那一段。',
  CLI_NOT_FOUND: '这台 Mac 上没找到这个 AI 的命令行程序：' + SETUP + '，按提示安装或登录。',
  CLI_DISABLED: '本机 AI 还没启用：' + SETUP + '。',
  CLI_CAPABILITY_UNSUPPORTED: '本机 AI 程序版本太旧，更新后再' + SETUP + '。',
  CLI_FAILED: '本机 AI 运行出错（常见原因：没登录、额度用完或网络不通）：' + SETUP + ' 检查。',
  CLI_TOOL_ACTIVITY: 'AI 试图调用工具，已拦下，这次结果作废；再试一次。',
  NATIVE_FAILED: '本机连接器出错，再试一次。', NATIVE_PROTOCOL_ERROR: '本机连接器出错，再试一次。',
  CONFIG_UNSAFE: '本机 AI 设置文件有问题：' + SETUP + '。', AI_SETTINGS_UNAVAILABLE: '读取 AI 设置失败，请刷新页面。',
  API_KEY_INVALID: 'API Key 无效或没有权限，请到「AI / API 设置」重新粘贴。', API_BALANCE: 'AI 账户余额不足，请到服务商后台充值。',
  API_RATE_LIMIT: '请求太频繁，稍等一会儿再试。', API_MODEL_INVALID: '模型名不对，换回默认模型试试。',
  API_NETWORK_ERROR: '连不上 AI 接口：ChatGPT API 在国内需要开代理；DeepSeek 一般可直连。', API_HTTP_ERROR: 'AI 接口返回错误，稍后再试。',
  API_RESPONSE_INVALID: 'AI 返回内容异常，再试一次。', TIMEOUT: '生成超时，再试一次（本机 AI 第一次启动会慢一些）。',
  BUSY: '另一个 AI 请求正在进行，稍后再试。', CANCELLED: '已取消。', UNTRUSTED_SENDER: '扩展刚更新，请刷新页面后再试。',
});
export const explainAI = code => AI_ERRORS[code] || `生成失败（${String(code || '未知错误').slice(0, 60)}）`;

export async function currentSource(api = globalThis.chrome) {
  const s = await api.storage.local.get([SOURCE_KEY, DIRECT_KEY, AI_SETTINGS_KEY]);
  const value = resolveSource(s[SOURCE_KEY], s[DIRECT_KEY], s[AI_SETTINGS_KEY], 'x_reply');
  return AI_SOURCES.includes(value) ? value : 'direct'; // 'api' = 本机连接器里的自配 API，归到「API 直连」一类显示
}
export function directLabel(direct) { return validDirect(direct) ? DIRECT_PROVIDERS[direct.provider].label : '未填 Key'; }

// 紧凑下拉框：「用 [本机 Claude ▾]」。和其他页面、X 页面里的选择实时同步。
export function mountSourcePicker(container, {api = globalThis.chrome, label = '用', onChange = null} = {}) {
  const doc = container.ownerDocument, wrap = doc.createElement('label'), select = doc.createElement('select');
  wrap.className = 'ai-source-picker'; Object.assign(wrap.style, {display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap'});
  select.setAttribute('aria-label', '用哪个 AI 生成');
  for (const id of AI_SOURCES) { const o = doc.createElement('option'); o.value = id; o.textContent = SOURCE_LABELS[id]; o.title = SOURCE_HINTS[id]; select.append(o); }
  wrap.append(doc.createTextNode(label), select); container.append(wrap);
  const sync = async () => { try { select.value = await currentSource(api); select.title = SOURCE_HINTS[select.value]; } catch { /* keep */ } };
  select.addEventListener('change', async () => { select.title = SOURCE_HINTS[select.value]; await api.storage.local.set({[SOURCE_KEY]: select.value}); onChange?.(select.value); });
  const listener = (changes, area) => { if (area === 'local' && (changes[SOURCE_KEY] || changes[DIRECT_KEY])) void sync(); };
  api.storage.onChanged?.addListener(listener);
  void sync();
  return {select, dispose() { api.storage.onChanged?.removeListener(listener); wrap.remove(); }};
}
