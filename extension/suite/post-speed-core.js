/* Average-views badge. Third-party MIT notice: see licenses/THIRD-PARTY-MIT.txt. */
(() => {
  'use strict';
  function count(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0 && value <= 1e12 ? value : null;
    if (typeof value !== 'string') return null;
    const match = value.trim().match(/^(\d+(?:[,\u00a0\u202f]\d{3})*(?:\.\d+)?)\s*([kKmMbB万亿]?)(?:\s*(?:views?\b|浏览|次浏览|次观看|观看|次查看|查看|次曝光|曝光).*)?$/i);
    if (!match) return null;
    const n = Number(match[1].replace(/[,\u00a0\u202f]/g, '')) * ({ k: 1e3, m: 1e6, b: 1e9, 万: 1e4, 亿: 1e8 }[match[2].toLowerCase()] || 1);
    return Number.isFinite(n) && n <= 1e12 ? n : null;
  }
  function format(value) {
    if (value >= 1e6) return `${+(value / 1e6).toFixed(1)}M`;
    if (value >= 1e3) return `${+(value / 1e3).toFixed(1)}k`;
    if (value > 0 && value < 1) return '<1';
    return String(Math.round(value));
  }
  function calculate(views, createdAt, now = Date.now()) {
    const total = count(views), created = typeof createdAt === 'string' && createdAt.trim() ? Date.parse(createdAt) : NaN;
    if (total === null || !Number.isFinite(created) || !Number.isFinite(now) || created > now) return null;
    const elapsed = now - created;
    // Tiny time windows exaggerate averages. Wait for one minute instead of inventing an age.
    if (elapsed < 60000) return { pending: true, total, created };
    const rate = total / (elapsed / 3600000), tier = rate >= 10000 ? 'hot' : rate >= 1000 ? 'rising' : 'normal';
    const label = { hot: '爆热', rising: '飙升', normal: '流速' }[tier];
    return { pending: false, total, created, rate, tier, text: `${label} ${format(rate)}/h` };
  }
  globalThis.XSuitePostSpeed = Object.freeze({ count, format, calculate });
})();
