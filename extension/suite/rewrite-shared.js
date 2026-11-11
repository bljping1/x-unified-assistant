// 改写用的写法、字数、拼材料、加粗：X 页面里的改写面板（普通内容脚本）和扩展页（模块 import）共用这一份。
// 这个文件不能有 import / export，只往 globalThis 上挂一个只读对象。
(() => {
  'use strict';
  if (globalThis.__xSuiteRewrite) return;
  const freeze = Object.freeze;
  const REWRITE_STYLES = freeze([
    {id: 'title', label: '标题公式', rule: '第一行写一个抓眼球的标题（用数字、反差、悬念或利益点等标题公式，不当标题党），空一行后写正文。'},
    {id: 'hook', label: '钩子开头', rule: '第一句必须是钩子：反常识、提问、冲突或把结果放在最前，让人想往下看；后面把信息讲清楚。'},
    {id: 'standard', label: '标准改写', rule: '保留原意和全部关键信息，换一种更清楚、更自然的说法和结构。'},
    {id: 'story', label: '叙事表达', rule: '用讲故事的方式组织：场景、冲突、转折、结论；可以描述事件里的人和事，但不编造亲身经历。'},
    {id: 'flash', label: '热点快讯', rule: '快讯体：第一句说清发生了什么，接着补两三条最关键的信息（时间、数字、影响），干净利落。'},
    {id: 'viral', label: 'X爆文体', rule: 'X 爆文结构：强钩子开头，短句、多分行，信息密度高，中间给出干货或反差，结尾抛问题或金句引导互动。'},
  ].map(freeze));
  const REWRITE_LENGTHS = freeze([['source', '基于原文'], ['50', '约 50 字'], ['100', '约 100 字'], ['200', '约 200 字'], ['300', '约 300 字'], ['500', '约 500 字'], ['800', '约 800 字'], ['1000', '约 1000 字']].map(freeze));
  const count = text => Array.from(String(text || '').replace(/\s+/g, '')).length;
  // X 计数：中日韩字符算 2，链接算 23，其余算 1。
  function xLength(text) {
    let n = 0; const s = String(text || '').replace(/https?:\/\/\S+/g, () => { n += 23; return ''; });
    for (const ch of s) n += /[ᄀ-ᇿ⺀-꓏가-힯豈-﫿︰-﹏＀-￯　-〿]/.test(ch) || ch.codePointAt(0) > 0xffff ? 2 : 1;
    return n;
  }
  function rewriteInput({style, length, extra, sources}) {
    const s = REWRITE_STYLES.find(x => x.id === style) || REWRITE_STYLES[2];
    const len = length === 'source' || !REWRITE_LENGTHS.some(([v]) => v === length) ? '与原文篇幅相近' : `约 ${length} 字`;
    const body = (sources || []).filter(x => x?.text?.trim()).map((x, i) => `（素材 ${i + 1}${x.title ? '，' + x.title : ''}）\n${x.text.trim()}`).join('\n\n');
    return (`【写法】${s.label}：${s.rule}\n\n【字数】${len}\n\n【附加要求】${String(extra || '').trim() || '无'}\n\n【原文素材】\n${body}`).slice(0, 30000);
  }
  // X 里的「加粗」：把英文字母和数字换成 Unicode 数学粗体（中文没有粗体字符，保持原样）。再点一次还原。
  const BOLD = [[0x41, 0x5a, 0x1d400], [0x61, 0x7a, 0x1d41a], [0x30, 0x39, 0x1d7ce]];
  function toggleBold(text) {
    const chars = Array.from(String(text || ''));
    const isBold = c => BOLD.some(([lo, hi, start]) => { const p = c.codePointAt(0); return p >= start && p <= start + (hi - lo); });
    const anyPlain = chars.some(c => BOLD.some(([lo, hi]) => c.codePointAt(0) >= lo && c.codePointAt(0) <= hi));
    return chars.map(c => {
      const p = c.codePointAt(0);
      if (anyPlain) { const r = BOLD.find(([lo, hi]) => p >= lo && p <= hi); return r ? String.fromCodePoint(r[2] + p - r[0]) : c; }
      if (isBold(c)) { const r = BOLD.find(([lo, hi, start]) => p >= start && p <= start + (hi - lo)); return String.fromCodePoint(r[0] + p - r[2]); }
      return c;
    }).join('');
  }
  function cleanRewrite(value) {
    return String(value || '').replace(/\r/g, '').replace(/^```[a-z]*\n?|\n?```$/g, '').replace(/^(?:改写(?:后)?(?:的)?(?:正文|内容|结果)?[:：]\s*)/, '').trim();
  }
  Object.defineProperty(globalThis, '__xSuiteRewrite', {value: freeze({REWRITE_STYLES, REWRITE_LENGTHS, count, xLength, rewriteInput, toggleBold, cleanRewrite}), configurable: false, writable: false});
})();
