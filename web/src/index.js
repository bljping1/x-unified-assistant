import html from './app.html';
import { createApp } from './core.js';
// 用 Cloudflare 自带的缓存保存每个榜单（免费，不需要数据库）。
// workers.dev 域名上 Cache API 可能不生效，所以先放一层内存缓存兜底。
const memory = new Map();
const cache = {
  async get(key) {
    if (memory.has(key)) return memory.get(key);
    try { const r = await caches.default.match(key); if (r) { const v = await r.json(); memory.set(key, v); return v; } } catch {}
    return null;
  },
  async put(key, value, ttl) {
    memory.set(key, value);
    try { await caches.default.put(key, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=' + ttl } })); } catch {}
  },
};
export default createApp({ html, cache });
