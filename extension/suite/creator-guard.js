// Small shared policy layer. The bundled platform adapters remain unchanged.
export const PLATFORM_NAMES = Object.freeze({
  DYNAMIC_DOUYIN: '抖音图文', VIDEO_DOUYIN: '抖音视频',
  DYNAMIC_REDNOTE: '小红书图文', VIDEO_REDNOTE: '小红书视频',
  DYNAMIC_OKJIKE: '即刻图文', VIDEO_OKJIKE: '即刻视频'
});
export const MAX_INLINE_MEDIA_BYTES = 8 * 1024 * 1024;
export const MAX_TASK_BYTES = 24 * 1024 * 1024;
const MEDIA_HOSTS = new Set(['pbs.twimg.com', 'video.twimg.com']);

export function isExtensionSender(sender, runtimeId) {
  if (!runtimeId || sender?.id !== runtimeId) return false;
  try {
    const u = new URL(sender.url || '');
    return u.protocol === 'chrome-extension:' && u.hostname === runtimeId &&
      (sender.frameId == null || sender.frameId === 0);
  } catch { return false; }
}

export function isCreatorSender(sender, runtimeId) {
  if (isExtensionSender(sender, runtimeId)) return true;
  if (sender?.id !== runtimeId || sender?.frameId !== 0 || !Number.isInteger(sender?.tab?.id)) return false;
  try {
    const u = new URL(sender.url || '');
    return u.protocol === 'https:' && ['x.com', 'twitter.com'].includes(u.hostname) && !u.username && !u.password;
  } catch { return false; }
}

export function isPublishPage(sender, runtimeId) {
  return isExtensionSender(sender, runtimeId) && new URL(sender.url).pathname === '/tabs/publish.html';
}

export function isSafeXUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && ['x.com', 'twitter.com'].includes(u.hostname) && !u.username && !u.password;
  } catch { return false; }
}

export function isSafeMediaUrl(value, runtimeId = '') {
  if (typeof value !== 'string' || !value) return false;
  if (/^data:(image\/(?:png|jpeg|webp|gif)|video\/(?:mp4|webm));base64,[A-Za-z0-9+/=]+$/.test(value)) {
    return value.length <= Math.ceil(MAX_INLINE_MEDIA_BYTES * 4 / 3) + 128;
  }
  try {
    const u = new URL(value);
    if (u.username || u.password) return false;
    if (u.protocol === 'https:') return MEDIA_HOSTS.has(u.hostname);
    if (u.protocol === 'blob:') {
      const inner = new URL(value.slice(5));
      return (inner.protocol === 'https:' && ['x.com', 'twitter.com'].includes(inner.hostname)) ||
        (runtimeId && inner.protocol === 'chrome-extension:' && inner.hostname === runtimeId);
    }
  } catch { /* Invalid URL. */ }
  return false;
}

export function isSafeRemoteImage(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'pbs.twimg.com' && !u.username && !u.password; }
  catch { return false; }
}

export function normalizePublishData(input, runtimeId) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.platforms)) throw new Error('缺少分发目标');
  if (JSON.stringify(input).length > MAX_TASK_BYTES) throw new Error('素材总量过大，请减少内嵌图片或使用本地文件');
  const names = [...new Set(input.platforms.map(p => p?.name))];
  if (!names.length || names.some(name => !Object.hasOwn(PLATFORM_NAMES, name))) throw new Error('分发平台不在支持名单中');
  const isVideo = names[0].startsWith('VIDEO_');
  if (names.some(name => name.startsWith('VIDEO_') !== isVideo)) throw new Error('同一任务不能混用图文和视频目标');
  const src = input.data || {};
  if (typeof src.content !== 'string' || typeof src.title !== 'string') throw new Error('标题和正文必须是文本');
  if (src.content.length > 50000 || src.title.length > 500) throw new Error('标题或正文过长');
  const media = (item, kind) => {
    if (!item || !isSafeMediaUrl(item.url, runtimeId)) throw new Error('素材地址不受支持，仅接受本地图片/视频或 X 媒体');
    const type = String(item.type || (kind === 'image' ? 'image/png' : 'video/mp4'));
    if (!(kind === 'image' ? /^image\/(png|jpeg|webp|gif)$/ : /^video\/(mp4|webm|quicktime)$/).test(type)) throw new Error('素材格式不受支持');
    return { url: item.url, name: String(item.name || `${kind}.${kind === 'image' ? 'png' : 'mp4'}`).slice(0, 180), type };
  };
  const data = { title: src.title, content: src.content, tags: Array.isArray(src.tags) ? src.tags.filter(t => typeof t === 'string').map(t => t.slice(0, 60)).slice(0, 20) : [] };
  if (isVideo) data.video = media(src.video, 'video');
  else {
    if (src.images != null && !Array.isArray(src.images)) throw new Error('图片列表无效');
    if ((src.images || []).length > 20) throw new Error('每次最多 20 张图片');
    data.images = (src.images || []).map(item => media(item, 'image'));
    data.videos = [];
    if (!data.images.length && !data.content.trim()) throw new Error('正文和图片不能同时为空');
    if (!data.images.length && names.some(n => n !== 'DYNAMIC_OKJIKE')) throw new Error('抖音和小红书图文需要图片，请生成卡片或添加素材');
  }
  // Never inherit an older preference. The confirmation page starts unchecked.
  return { platforms: names.map(name => ({ name })), isAutoPublish: input.isAutoPublish === true, data };
}

export function contentSignature(task) {
  const { data, platforms } = task;
  return JSON.stringify({ platforms, title: data.title, content: data.content, tags: data.tags,
    images: data.images?.map(({ name, type }) => ({ name, type })),
    video: data.video ? { name: data.video.name, type: data.video.type } : undefined });
}

export function assertPublishConfirmation(message, sender, runtimeId, pending) {
  if (!isPublishPage(sender, runtimeId)) throw new Error('请在扩展的分发确认页执行');
  if (!pending || pending.used || Date.now() - pending.createdAt > 30 * 60 * 1000 || message.taskId !== pending.taskId) throw new Error('任务已过期或已执行，请重新发起');
  if (message.confirmation?.reviewed !== true) throw new Error('请核对本次平台、正文及素材后确认');
  const task = normalizePublishData(message.data, runtimeId);
  if (contentSignature(task) !== contentSignature(pending.data)) throw new Error('内容已变化，请重新创建并确认任务');
  if (task.isAutoPublish && message.confirmation?.autoApproved !== true) throw new Error('自动发布尚未获得本次明确确认');
  return task;
}

// Pure, Unicode-safe pagination. Width is approximate here and measured by Canvas in the UI.
export function paginateCardText(text, { columns = 24, rows = 16, measure = null, maxWidth = 0 } = {}) {
  columns = Math.max(4, Math.floor(Number(columns) || 24));
  rows = Math.max(1, Math.floor(Number(rows) || 16));
  const lines = [];
  for (const paragraph of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (!paragraph) { lines.push(''); continue; }
    let line = '', width = 0;
    for (const character of Array.from(paragraph)) {
      const units = /[\u0000-\u00ff]/.test(character) ? 0.55 : 1;
      const exceeds = measure && maxWidth > 0 ? measure(line + character) > maxWidth : width + units > columns;
      if (line && exceeds) { lines.push(line); line = ''; width = 0; }
      line += character; width += units;
    }
    lines.push(line);
  }
  const pages = [];
  for (let offset = 0; offset < lines.length; offset += rows) pages.push(lines.slice(offset, offset + rows));
  return pages.length ? pages : [['']];
}
