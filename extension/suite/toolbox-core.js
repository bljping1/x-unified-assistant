// 工具箱的纯函数：定时发帖清单、X 发帖链接、水印位置、限流自查（看自己的浏览量变化）。页面、后台和测试共用。
export const SCHEDULE_KEY = 'x-suite:schedule:v1';
export const WATERMARK_KEY = 'x-suite:watermark:v1';
export const ALARM_PREFIX = 'xsuite-post:';
export const MAX_SCHEDULE = 50, MAX_POST = 4000;
export const LATE_MS = 10 * 60000; // 到点后 10 分钟内还算准时；更晚（电脑睡着或 Chrome 关着）算错过，不自动弹出发帖页

export const intentUrl = text => 'https://x.com/intent/post?' + new URLSearchParams({text: String(text || '').slice(0, MAX_POST)});
const STATES = ['pending', 'opened', 'missed', 'cancelled'];
export function cleanItem(v) {
  if (!v || typeof v !== 'object' || typeof v.text !== 'string' || !v.text.trim() || !Number.isSafeInteger(v.at) || v.at <= 0) return null;
  return {id: /^[a-z0-9]{8,24}$/.test(v.id || '') ? v.id : null, text: v.text.slice(0, MAX_POST), at: v.at, state: STATES.includes(v.state) ? v.state : 'pending',
    created: Number.isSafeInteger(v.created) ? v.created : v.at, done: Number.isSafeInteger(v.done) ? v.done : null};
}
// 只保留认得出的条目：待发的全留，已处理的只留最近 20 条，总数不超过 50。
export function cleanSchedule(list) {
  const items = (Array.isArray(list) ? list : []).map(cleanItem).filter(x => x?.id);
  const pending = items.filter(x => x.state === 'pending').sort((a, b) => a.at - b.at);
  const rest = items.filter(x => x.state !== 'pending').sort((a, b) => (b.done || b.at) - (a.done || a.at)).slice(0, 20);
  return [...pending, ...rest].slice(0, MAX_SCHEDULE);
}
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 12);

// 水印：位置 → 文字锚点（canvas 坐标），满屏平铺单独处理。
export const WATERMARK_SPOTS = Object.freeze([['br', '右下角'], ['bl', '左下角'], ['tr', '右上角'], ['tl', '左上角'], ['c', '正中间'], ['tile', '满屏平铺']]);
export function watermarkAnchor(spot, width, height, margin) {
  const left = spot === 'bl' || spot === 'tl', top = spot === 'tr' || spot === 'tl';
  if (spot === 'c') return {x: width / 2, y: height / 2, align: 'center', baseline: 'middle'};
  return {x: left ? margin : width - margin, y: top ? margin : height - margin, align: left ? 'left' : 'right', baseline: top ? 'top' : 'bottom'};
}
export function cleanWatermark(v) {
  const o = v && typeof v === 'object' ? v : {};
  const num = (x, lo, hi, d) => Number.isFinite(Number(x)) ? Math.min(hi, Math.max(lo, Number(x))) : d;
  return {text: typeof o.text === 'string' ? o.text.slice(0, 60) : '', spot: WATERMARK_SPOTS.some(([s]) => s === o.spot) ? o.spot : 'br',
    size: num(o.size, 2, 12, 4), opacity: num(o.opacity, 10, 100, 70), color: ['light', 'dark'].includes(o.color) ? o.color : 'light'};
}

// 限流自查的数据部分：只看你自己的帖子在本机记下的浏览量，最近 7 天 vs 前 7 天。
export function viewTrend(growth) {
  const now = growth?.totals, before = growth?.previous;
  if (!now || !before) return {level: 'none', text: '还没有你自己帖子的浏览数据：在 X 上打开自己的主页刷一下，再回来看。'};
  const avg = t => t.posts + t.replies ? Math.round(t.views / (t.posts + t.replies)) : null;
  const a = avg(now), b = avg(before);
  if (a === null || b === null || (now.posts + now.replies) < 3 || (before.posts + before.replies) < 3)
    return {level: 'none', recent: a, previous: b, text: '数据还不够（最近 7 天和前 7 天都要有 3 条以上帖子）：多发几条、在 X 上打开自己的主页刷一下再来看。'};
  const change = b ? Math.round((a - b) / b * 100) : 0;
  const level = change <= -60 ? 'bad' : change <= -35 ? 'warn' : 'ok';
  const text = level === 'bad' ? '最近一周平均浏览量掉了一大半：可能被限流了，按下面几步自查一下（也可能只是内容没打中）。'
    : level === 'warn' ? '最近一周平均浏览量明显下降：先别慌，按下面几步自查一下。' : '最近一周平均浏览量没有明显下降，暂时看不出限流迹象。';
  return {level, recent: a, previous: b, change, text};
}
