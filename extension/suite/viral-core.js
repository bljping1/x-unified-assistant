// 爆文页的纯函数：监控名单、关键词搜索条件 → X 高级搜索链接、时间显示。页面和测试共用。
export const WATCH_KEY = 'x-suite:watch:v1';
export const SEARCHES_KEY = 'x-suite:searches:v1';
export const VIRAL_PREFS_KEY = 'x-suite:viral-prefs:v1';
export const MAX_WATCH = 50, MAX_SEARCHES = 12;
const DAY = 86400000;

// 「@Name」「Name」「https://x.com/Name」「x.com/Name/status/1」都认成 name（小写）；认不出返回 null。
export function parseHandle(value) {
  const s = String(value || '').trim();
  const m = s.match(/^@?([A-Za-z0-9_]{1,15})$/) || s.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:[/?#]|$)/i);
  const h = m?.[1]?.toLowerCase();
  return h && !['home', 'explore', 'search', 'i', 'settings', 'messages', 'notifications', 'compose', 'intent', 'hashtag'].includes(h) ? h : null;
}
export const cleanWatch = list => [...new Set((Array.isArray(list) ? list : []).map(parseHandle).filter(Boolean))].slice(0, MAX_WATCH);

const words = v => String(v || '').split(/[\s,，、;；]+/).map(x => x.trim()).filter(Boolean).slice(0, 12);
const int = (v, max) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? Math.min(n, max) : 0; };
export const SEARCH_LANGS = Object.freeze([['', '不限语言'], ['zh', '中文'], ['en', '英文'], ['ja', '日文']]);
export const SEARCH_DAYS = Object.freeze([[0, '不限时间'], [1, '最近 1 天'], [3, '最近 3 天'], [7, '最近 7 天'], [30, '最近 30 天']]);
export function cleanSearch(v) {
  if (!v || typeof v !== 'object') return null;
  const s = {
    id: /^[a-z0-9]{6,24}$/.test(v.id || '') ? v.id : Math.random().toString(36).slice(2, 12).padEnd(8, '0'),
    name: String(v.name || '').trim().slice(0, 30), words: String(v.words || '').trim().slice(0, 200), any: words(v.any).join(' '), exclude: words(v.exclude).join(' '),
    lang: SEARCH_LANGS.some(([x]) => x === v.lang) ? v.lang : '', days: SEARCH_DAYS.some(([x]) => x === Number(v.days)) ? Number(v.days) : 0,
    minLikes: int(v.minLikes, 1000000), minReposts: int(v.minReposts, 1000000), minReplies: int(v.minReplies, 1000000), originals: v.originals === true, sort: v.sort === 'live' ? 'live' : 'top',
  };
  return s.words || s.any ? s : null;
}
export const cleanSearches = list => (Array.isArray(list) ? list : []).map(cleanSearch).filter(Boolean).slice(0, MAX_SEARCHES);
const localDate = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
// X 高级搜索语法：关键词（全部包含）、(a OR b)、-排除、lang:、min_faves:、min_retweets:、min_replies:、-filter:replies、since:
export function searchQuery(v, now = Date.now()) {
  const s = cleanSearch(v); if (!s) return '';
  const parts = [];
  if (s.words) parts.push(s.words);
  const any = words(s.any); if (any.length) parts.push(any.length > 1 ? `(${any.join(' OR ')})` : any[0]);
  for (const x of words(s.exclude)) parts.push('-' + x.replace(/^-+/, ''));
  if (s.lang) parts.push(`lang:${s.lang}`);
  if (s.minLikes) parts.push(`min_faves:${s.minLikes}`);
  if (s.minReposts) parts.push(`min_retweets:${s.minReposts}`);
  if (s.minReplies) parts.push(`min_replies:${s.minReplies}`);
  if (s.originals) parts.push('-filter:replies');
  if (s.days) parts.push(`since:${localDate(now - s.days * DAY)}`);
  return parts.join(' ');
}
export function searchUrl(v, now = Date.now()) {
  const q = searchQuery(v, now); if (!q) return '';
  return 'https://x.com/search?' + new URLSearchParams({q, src: 'typed_query', f: v?.sort === 'live' ? 'live' : 'top'});
}
// 监控账号的最新原创：from:a OR from:b …（每组最多 15 个，X 搜索框太长会失败）。
export function watchSearchUrls(list) {
  const handles = cleanWatch(list), out = [];
  for (let i = 0; i < handles.length; i += 15) {
    const group = handles.slice(i, i + 15);
    out.push('https://x.com/search?' + new URLSearchParams({q: `(${group.map(h => 'from:' + h).join(' OR ')}) -filter:replies`, src: 'typed_query', f: 'live'}));
  }
  return out;
}
export function timeAgo(t, now = Date.now()) {
  const m = Math.max(0, Math.floor((now - t) / 60000));
  return m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : `${Math.floor(m / 1440)} 天前`;
}
