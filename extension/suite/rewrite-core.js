// AI 改写页的纯函数：写法、字数、配图风格、拼材料、加粗、解析角度。页面和测试共用。
import './rewrite-shared.js';
export const {REWRITE_STYLES, REWRITE_LENGTHS, count, xLength, rewriteInput, toggleBold, cleanRewrite} = globalThis.__xSuiteRewrite;
export const IMAGE_STYLES = Object.freeze([
  {id: 'cyber', label: '赛博朋克', zh: '赛博朋克霓虹风：暗色夜景，品红和青色光效，未来科技感', en: 'cyberpunk neon style, dark night city, magenta and cyan glow, futuristic tech mood'},
  {id: '3d', label: '3D 盲盒', zh: '3D 盲盒潮玩风：Q 版小人，柔和棚拍光，马卡龙配色，光滑塑料质感', en: 'cute 3D blind-box toy style, chibi figures, soft studio lighting, pastel colors, glossy plastic'},
  {id: 'meme', label: '梗图冲击', zh: '梗图风：夸张表情和动作，高对比，构图有冲击力，幽默', en: 'bold meme-style illustration, exaggerated expressions, high contrast, punchy humorous composition'},
  {id: 'minimal', label: '极简高级', zh: '极简高级感：大量留白，低饱和配色，干净几何，杂志感', en: 'minimalist premium editorial style, generous negative space, muted palette, clean geometry'},
  {id: 'data', label: '数据涨势', zh: '数据可视化风：上涨曲线、柱状图和箭头，干净的信息图，绿色上升趋势', en: 'data visualization style, rising line charts, bars and arrows, clean infographic look, green upward trend'},
  {id: 'news', label: '新闻快讯', zh: '新闻快讯风：新闻台视觉，醒目的红色色块，戏剧化光线，紧迫感', en: 'breaking news visual, newsroom broadcast graphics, bold red accent bar, dramatic lighting, urgent mood'},
]);
export const IMAGE_RATIOS = Object.freeze([['16:9', '横版 16:9', 'landscape 16:9'], ['9:16', '竖版 9:16', 'portrait 9:16'], ['1:1', '方形 1:1', 'square 1:1']]);

const URL_RE = /https?:\/\/[^\s<>"'，。！？、）】]+/g;
// 「基于内容」框：链接和正文可以混着贴。返回去重后的链接（最多 5 个）和去掉链接后的正文。
export function splitSources(value) {
  const raw = String(value || '');
  const links = [...new Set((raw.match(URL_RE) || []).map(u => u.replace(/[.,;:!?]+$/, '')))].slice(0, 5);
  const text = raw.replace(URL_RE, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  // 去掉链接后只剩「看这个」「和」之类的零碎字，不算一份素材。
  const meaningful = Array.from(text.replace(/[\s\p{P}\p{S}]/gu, '')).length >= (links.length ? 6 : 1);
  return {links, text: meaningful ? text : ''};
}
export const anglesInput = topic => (`【主题】\n${String(topic || '').trim()}`).slice(0, 20000);
export function imageInput({text, style, ratio, english = false}) {
  const s = IMAGE_STYLES.find(x => x.id === style) || IMAGE_STYLES[3], r = IMAGE_RATIOS.find(x => x[0] === ratio) || IMAGE_RATIOS[0];
  return (`【内容】\n${String(text || '').trim().slice(0, 4000)}\n\n【画面风格】${s.label}：${english ? s.en : s.zh}\n\n【画幅】${r[1]}（${r[2]}）`);
}
export function parseAngles(raw) {
  return String(raw || '').replace(/\r/g, '').split('\n').map(l => l.match(/^\s*(?:\d{1,2}[.、．)]|[-•*])\s*(.+)$/)?.[1]?.trim()).filter(Boolean)
    .map(l => { const [name, ...rest] = l.split(/[｜|]/); return {name: name.trim().replace(/^[「“"]|[」”"]$/g, '').slice(0, 40), how: rest.join('｜').trim().slice(0, 120)}; })
    .filter(a => a.name).slice(0, 8);
}
