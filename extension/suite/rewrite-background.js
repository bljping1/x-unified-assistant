// AI 改写页的后台：读取链接（X 推文 / 普通网页）、可选的「图片 API」生图、从 X 时间线带着原帖打开改写页。
// 文字改写本身走 ai.js 的 X_SUITE_AI（本机 ChatGPT / 本机 Claude / API 直连）。
export const LINK_READ_MESSAGE = 'X_SUITE_LINK_READ';
export const IMAGE_API_MESSAGE = 'X_SUITE_IMAGE_API';
export const IMAGE_MODELS_MESSAGE = 'X_SUITE_IMAGE_MODELS';
export const OPEN_REWRITE_MESSAGE = 'X_SUITE_OPEN_REWRITE';
export const TWEET_TEXT_MESSAGE = 'X_SUITE_TWEET_TEXT';
export const HANDOFF_KEY = 'x-suite:rewrite-handoff:v1';
export const IMAGE_API_KEY = 'x-suite:image-api:v1';
export const IMAGE_SIZES = Object.freeze({'16:9': '1536x1024', '9:16': '1024x1536', '1:1': '1024x1024'});
const MAX_PAGE = 2_000_000, MAX_TEXT = 8000, MAX_IMAGE = 8_000_000;
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const fail = error => ({ok: false, error});

export function statusId(url) {
  try {
    const u = new URL(url);
    if (!['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'mobile.x.com'].includes(u.hostname)) return null;
    return u.pathname.match(/^\/[A-Za-z0-9_]{1,15}\/status(?:es)?\/(\d{5,25})/)?.[1] || null;
  } catch { return null; }
}
export function webUrl(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.') ? u : null; } catch { return null; }
}
const decode = s => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d{1,6});/g, (_, n) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }).replace(/&amp;/g, '&');
const strip = html => decode(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t\f\v]+/g, ' ').replace(/ *\n */g, '\n').trim();
// 从 HTML 里取标题和正文：优先 <article>，否则拼所有段落；去掉脚本、样式、导航和页脚。
export function htmlToText(html) {
  const s = String(html || '').slice(0, MAX_PAGE).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)\b[\s\S]*?<\/\1>/gi, ' ');
  const meta = name => s.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']*)["']`, 'i'))?.[1] ||
    s.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${name}["']`, 'i'))?.[1] || '';
  const title = strip(meta('og:title') || s.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').slice(0, 200);
  const scope = s.match(/<article\b[\s\S]*?<\/article>/i)?.[0] || s.match(/<main\b[\s\S]*?<\/main>/i)?.[0] || s;
  // 段落至少 8 个字（去掉「分享」「点赞」之类的碎片），标题至少 4 个字。
  const paragraphs = [...scope.matchAll(/<(p|h[1-4]|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => [m[1].toLowerCase(), strip(m[2])])
    .filter(([tag, t]) => t.length >= (tag[0] === 'h' ? 4 : 8)).map(([, t]) => t);
  const body = (paragraphs.length ? paragraphs.join('\n') : strip(scope)).slice(0, MAX_TEXT);
  return {title, text: body || strip(meta('og:description') || meta('description')).slice(0, MAX_TEXT)};
}
// X 公开推文接口（与卡片功能同一个来源）：不登录、不带 Cookie。
export function syndicationUrl(id) {
  const u = new URL('https://cdn.syndication.twimg.com/tweet-result');
  u.searchParams.set('id', id); u.searchParams.set('lang', 'zh');
  u.searchParams.set('token', ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, ''));
  return u.toString();
}
export function tweetText(data) {
  if (!plain(data)) return null;
  const text = String(data.note_tweet?.note_tweet_results?.result?.text || data.text || '').replace(/\s*https:\/\/t\.co\/\w+\s*$/g, '').trim();
  if (!text) return null;
  const quoted = plain(data.quoted_tweet) && data.quoted_tweet.text ? `\n\n（引用 @${data.quoted_tweet.user?.screen_name || '未知'}）${String(data.quoted_tweet.text).slice(0, 1500)}` : '';
  return {author: String(data.user?.screen_name || '').slice(0, 15), name: String(data.user?.name || '').slice(0, 50), text: decode(text + quoted).slice(0, MAX_TEXT)};
}

export function validImageApi(v) {
  return !!(plain(v) && typeof v.baseURL === 'string' && webUrl(v.baseURL) && !/[?#]/.test(v.baseURL) && typeof v.apiKey === 'string' && /^[\x21-\x7e]{8,4096}$/.test(v.apiKey) &&
    typeof v.model === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,199}$/.test(v.model));
}
const base = url => url.replace(/\/+$/, '');
const IMAGE_MODEL_HINT = /image|dall|imagen|imagine|seedream|flux|kolors|stable|sdxl|sd3|cogview|wanx|midjourney|recraft|ideogram|hidream|qwen-image/i;

export function installRewrite(api = globalThis.chrome, {fetcher = (...a) => fetch(...a)} = {}) {
  const fromSuite = sender => {
    try {
      const target = new URL(api.runtime.getURL('suite/index.html')), source = new URL(sender?.url);
      return sender.id === api.runtime.id && (sender.frameId == null || sender.frameId === 0) && source.protocol === target.protocol && source.host === target.host && source.pathname === target.pathname;
    } catch { return false; }
  };
  const fromX = sender => {
    try { return sender?.id === api.runtime.id && sender.frameId === 0 && Number.isInteger(sender.tab?.id) && new URL(sender.url).origin === 'https://x.com'; } catch { return false; }
  };
  async function readLink(url) {
    const id = statusId(url);
    if (id) {
      let r; try { r = await fetcher(syndicationUrl(id), {credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(15000)}); } catch { return fail('LINK_NETWORK_ERROR'); }
      if (!r.ok) return fail(r.status === 404 ? 'LINK_NOT_FOUND' : 'LINK_READ_FAILED');
      let data; try { data = await r.json(); } catch { return fail('LINK_READ_FAILED'); }
      const t = tweetText(data); if (!t) return fail('LINK_EMPTY');
      return {ok: true, kind: 'x', url, title: `@${t.author}${t.name ? `（${t.name}）` : ''}`, author: t.author, text: t.text};
    }
    const u = webUrl(url); if (!u) return fail('LINK_INVALID');
    if (api.permissions?.contains && !(await api.permissions.contains({origins: [u.origin + '/*']}))) return fail('LINK_PERMISSION');
    let r; try { r = await fetcher(u.toString(), {credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(20000)}); } catch { return fail('LINK_NETWORK_ERROR'); }
    if (!r.ok) return fail(r.status === 404 ? 'LINK_NOT_FOUND' : 'LINK_READ_FAILED');
    if (!/text\/html|application\/xhtml|text\/plain/i.test(r.headers?.get?.('content-type') || 'text/html')) return fail('LINK_NOT_TEXT');
    const html = (await r.text()).slice(0, MAX_PAGE);
    const page = /text\/plain/i.test(r.headers?.get?.('content-type') || '') ? {title: u.hostname, text: html.slice(0, MAX_TEXT)} : htmlToText(html);
    return page.text ? {ok: true, kind: 'web', url: u.toString(), title: page.title || u.hostname, text: page.text} : fail('LINK_EMPTY');
  }
  async function imageApi(message) {
    const settings = (await api.storage.local.get(IMAGE_API_KEY))[IMAGE_API_KEY];
    if (!validImageApi(settings)) return fail('IMAGE_API_NOT_CONFIGURED');
    if (typeof message.prompt !== 'string' || !message.prompt.trim() || message.prompt.length > 4000 || !Object.hasOwn(IMAGE_SIZES, message.ratio)) return fail('INVALID_REQUEST');
    let r;
    try {
      r = await fetcher(base(settings.baseURL) + '/images/generations', {method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(180000),
        headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + settings.apiKey},
        body: JSON.stringify({model: settings.model, prompt: message.prompt.trim(), n: 1, size: settings.sizes?.[message.ratio] || IMAGE_SIZES[message.ratio]})});
    } catch (e) { return fail(e?.name === 'TimeoutError' ? 'TIMEOUT' : 'API_NETWORK_ERROR'); }
    if (!r.ok) { const s = r.status; return fail(s === 401 || s === 403 ? 'API_KEY_INVALID' : s === 402 ? 'API_BALANCE' : s === 429 ? 'API_RATE_LIMIT' : s === 400 || s === 404 ? 'IMAGE_API_REJECTED' : 'API_HTTP_ERROR'); }
    let data; try { data = await r.json(); } catch { return fail('API_RESPONSE_INVALID'); }
    const item = Array.isArray(data?.data) ? data.data[0] : null;
    if (typeof item?.b64_json === 'string' && item.b64_json.length <= MAX_IMAGE && /^[A-Za-z0-9+/=\s]+$/.test(item.b64_json)) {
      const b64 = item.b64_json.replace(/\s+/g, ''), mime = b64.startsWith('/9j/') ? 'image/jpeg' : b64.startsWith('UklGR') ? 'image/webp' : 'image/png';
      return {ok: true, image: `data:${mime};base64,${b64}`, revisedPrompt: typeof item.revised_prompt === 'string' ? item.revised_prompt.slice(0, 2000) : null};
    }
    if (typeof item?.url === 'string' && webUrl(item.url)) return {ok: true, image: item.url, remote: true};
    return fail('API_RESPONSE_INVALID');
  }
  async function imageModels(message) {
    const u = webUrl(message.baseURL); if (!u || /[?#]/.test(message.baseURL)) return fail('IMAGE_API_URL_INVALID');
    const saved = (await api.storage.local.get(IMAGE_API_KEY))[IMAGE_API_KEY];
    const key = typeof message.apiKey === 'string' && message.apiKey ? message.apiKey : saved?.apiKey;
    if (typeof key !== 'string' || !/^[\x21-\x7e]{8,4096}$/.test(key)) return fail('API_KEY_REQUIRED');
    let r; try { r = await fetcher(base(message.baseURL) + '/models', {credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000), headers: {Authorization: 'Bearer ' + key}}); }
    catch { return fail('API_NETWORK_ERROR'); }
    if (!r.ok) return fail(r.status === 401 || r.status === 403 ? 'API_KEY_INVALID' : 'IMAGE_API_NO_MODELS');
    let data; try { data = await r.json(); } catch { return fail('API_RESPONSE_INVALID'); }
    const ids = (Array.isArray(data?.data) ? data.data : []).map(m => typeof m?.id === 'string' ? m.id : '').filter(id => /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,199}$/.test(id));
    const images = ids.filter(id => IMAGE_MODEL_HINT.test(id));
    return {ok: true, models: (images.length ? images : ids).slice(0, 200), filtered: images.length > 0};
  }
  async function handle(message, sender) {
    if (message.type === OPEN_REWRITE_MESSAGE) {
      if (!fromX(sender)) return fail('UNTRUSTED_SENDER');
      const text = typeof message.text === 'string' ? message.text.slice(0, MAX_TEXT) : '', url = statusId(message.url) ? String(message.url).slice(0, 300) : '';
      const author = /^[A-Za-z0-9_]{1,15}$/.test(message.author || '') ? message.author : '';
      const result = typeof message.result === 'string' ? message.result.slice(0, MAX_TEXT) : '';
      if (!text.trim() && !url) return fail('INVALID_REQUEST');
      await api.storage.local.set({[HANDOFF_KEY]: {text, url, author, result, at: Date.now()}});
      await api.tabs.create({url: api.runtime.getURL('suite/index.html#rewrite')});
      return {ok: true};
    }
    if (message.type === TWEET_TEXT_MESSAGE) {
      // X 页面里的改写面板：时间线上的长文只显示一部分，用公开接口读全文（只接受 X 帖子链接）。
      if (!fromX(sender)) return fail('UNTRUSTED_SENDER');
      if (typeof message.url !== 'string' || message.url.length > 300 || !statusId(message.url)) return fail('LINK_INVALID');
      const r = await readLink(message.url);
      return r.ok ? {ok: true, text: r.text, author: r.author} : r;
    }
    if (!fromSuite(sender)) return fail('UNTRUSTED_SENDER');
    if (message.type === LINK_READ_MESSAGE) return typeof message.url === 'string' && message.url.length <= 2048 ? readLink(message.url) : fail('LINK_INVALID');
    if (message.type === IMAGE_API_MESSAGE) return imageApi(message);
    if (message.type === IMAGE_MODELS_MESSAGE) return imageModels(message);
    return fail('INVALID_REQUEST');
  }
  const types = new Set([LINK_READ_MESSAGE, IMAGE_API_MESSAGE, IMAGE_MODELS_MESSAGE, OPEN_REWRITE_MESSAGE, TWEET_TEXT_MESSAGE]);
  const listener = (message, sender, reply) => {
    if (!types.has(message?.type)) return false;
    handle(message, sender).then(reply, () => reply(fail('REWRITE_FAILED'))); return true;
  };
  api.runtime.onMessage.addListener(listener);
  return {handle, dispose() { api.runtime.onMessage.removeListener(listener); }};
}
