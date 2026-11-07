// 由 web/sync-shared.py 从 extension/suite/studio.js 生成，勿手改。
// 发帖助手：从国内热点（微博/知乎/百度/抖音）和 X 中文榜挑选题，按「写法」用 AI 写成帖子，
// 并始终带上「我的风格」。只生成草稿：复制、去 X 发帖页或转卡片都由用户自己完成，绝不自动发布。
export const STUDIO_STYLES = Object.freeze([
  { id: 'mine', label: '我的风格', hint: '按你平时的说话方式，像随手发的', rule: '完全按【我的风格】的语气写，像用户随手发的一条，短句、口语、可以自嘲和反转。' },
  { id: 'flash', label: '快讯速递派', hint: '简洁快速，第一时间播报消息', rule: '第一句话就说清发生了什么，再补一两句最关键的信息，干净利落，不发散。' },
  { id: 'data', label: '数据派', hint: '用数据和榜单说话，信息密度高', rule: '优先使用材料里已有的数字、排名、热度来组织观点；材料里没有的数字一律不写，不估算。' },
  { id: 'emotion', label: '情绪派', hint: '口语化、强情绪，把读者情绪带起来', rule: '口语化、有情绪张力，说出普通人的真实感受；不煽动对立，不攻击具体的人。' },
  { id: 'chat', label: '唠嗑派', hint: '第一人称聊天口吻，像朋友分享', rule: '用第一人称、像跟朋友唠嗑一样聊这件事，可以说说自己的看法和感受，但不编造具体经历。' },
  { id: 'joke', label: '段子手', hint: '幽默玩梗，把热点写成段子，轻松好转发', rule: '把热点写成段子：前面正常铺垫，最后一句反转或玩梗；轻松好转发，不低俗，不拿灾难和个人不幸开玩笑。' },
  { id: 'tech', label: '技术分析派', hint: '冷静专业，讲结构、原理、关键点', rule: '冷静专业地拆解：这件事的结构、原理或关键点是什么，为什么值得关注；不夸大，不下没有依据的结论。' },
  { id: 'ask', label: '互动提问派', hint: '抛个观点再反问，引导评论', rule: '先给一个鲜明但不极端的观点，最后用一个具体的问题把话题抛给读者，引导大家评论。' },
]);
export const STUDIO_SOURCES = Object.freeze([
  { id: 'weibo', label: '微博' }, { id: 'zhihu', label: '知乎' }, { id: 'baidu', label: '百度' }, { id: 'douyin', label: '抖音' }, { id: 'x', label: 'X热帖' }, { id: 'aihot', label: 'AI热点' },
]);
const DRAFTS_KEY = 'xSuite.studio.drafts.v1', CREATOR_KEY = 'xSuiteCreatorDraftV1', MAX_DRAFTS = 30;
const ERRORS = {
  NOT_CONFIGURED: '还没设置 AI：到「AI / API 设置 → 一键直连」填好 DeepSeek 或 ChatGPT 的 Key。', NATIVE_UNAVAILABLE: '还没设置 AI：到「AI / API 设置 → 一键直连」填好 Key。',
  API_KEY_INVALID: 'API Key 无效，请到「AI / API 设置」重新粘贴。', API_BALANCE: 'AI 账户余额不足。', API_RATE_LIMIT: '请求太频繁，稍等再试。',
  API_MODEL_INVALID: '模型名不对，换回默认模型试试。', API_NETWORK_ERROR: '连不上 AI 接口（ChatGPT 需要代理）。', TIMEOUT: '生成超时，再试一次。',
  BUSY: '另一个 AI 请求正在进行，稍后再试。', API_RESPONSE_INVALID: 'AI 返回内容异常，再试一次。', CANCELLED: '已取消。',
};
// X 计数：中日韩字符算 2，链接算 23，其余算 1。
export function xLength(text) {
  let n = 0; const s = String(text || '').replace(/https?:\/\/\S+/g, () => { n += 23; return ''; });
  for (const ch of s) n += /[ᄀ-ᇿ⺀-꓏가-힯豈-﫿︰-﹏＀-￯　-〿]/.test(ch) || ch.codePointAt(0) > 0xffff ? 2 : 1;
  return n;
}
export function studioInput({ style, length, topic, notes }) {
  const s = STUDIO_STYLES.find(x => x.id === style) || STUDIO_STYLES[0];
  const lines = [`【写法】${s.label}：${s.rule}`, `【长度】${length === 'long' ? '长帖（300～800 字，分段清晰）' : '短帖（不超过 140 个汉字）'}`];
  if (topic) lines.push(`【热点】（来源：${topic.source}${topic.rank ? ' 第 ' + topic.rank + ' 名' : ''}）\n${topic.title}${topic.extra ? '\n' + topic.extra : ''}`);
  if (notes?.trim()) lines.push(`【补充要点】\n${notes.trim()}`);
  return lines.join('\n\n').slice(0, 6000);
}
// 在帖子末尾附上原文链接（X 帖子链接会被 X 显示成引用卡片）；已存在则不重复。
export function withLink(text, url, on = true) {
  const body = String(text || '').split('\n').filter(line => !url || line.trim() !== url).join('\n').replace(/\s+$/, '');
  return on && url && /^https:\/\//.test(url) ? (body ? body + '\n\n' : '') + url : body;
}
export function cleanPost(value) {
  return String(value || '').replace(/\r/g, '').replace(/^\s*(?:正文|帖子|输出)[:：]\s*/, '').replace(/^["“「]+|["”」]+$/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

