/* 合成 X 页面 → MAIN hook → 内容脚本 → 后台存储 → 成长看板/圈内榜页面。全部网络拦截，不连真实账号。 */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), extension = path.join(root, 'extension');
const artifacts = process.env.X_SUITE_TEST_ARTIFACTS || path.join(root, 'verification', 'growth');
const H = 3600000, NOW = Date.now();
const user = (id, h, f, name) => ({ __typename: 'User', rest_id: id, core: { screen_name: h, name: name || h }, legacy: { followers_count: f } });
const tweet = (id, u, ago, v, l, c, reply) => ({ __typename: 'Tweet', rest_id: id, core: { user_results: { result: u } }, views: { count: String(v) }, legacy: { id_str: id, user_id_str: u.rest_id, created_at: new Date(NOW - ago).toUTCString(), favorite_count: l, reply_count: c, retweet_count: 1, quote_count: 0, ...(reply ? { in_reply_to_status_id_str: '1' } : {}) } });
const fixture = `<!doctype html><html><head><meta charset="utf-8"><script>window.__INITIAL_STATE__={"user":{"id_str":"9","screen_name":"bljping1"}}</script></head><body><nav><a data-testid="AppTabBar_Profile_Link" href="/bljping1">Profile</a></nav><main>timeline</main></body></html>`;
(async () => {
  fs.mkdirSync(artifacts, { recursive: true }); const profile = fs.mkdtempSync(path.join(artifacts, 'profile-'));
  const context = await chromium.launchPersistentContext(profile, { ...(process.env.X_SUITE_BROWSER ? { executablePath: process.env.X_SUITE_BROWSER } : {}), headless: true, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--no-first-run'] });
  const results = [], errors = []; let payload = {};
  try {
    await context.route('**/*', route => { const url = new URL(route.request().url()); if (url.protocol === 'chrome-extension:') return route.continue(); if (url.origin !== 'https://x.com') return route.abort(); if (url.pathname.includes('/graphql/')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(payload) }); return route.fulfill({ contentType: 'text/html', body: fixture }); });
    let worker = context.serviceWorkers()[0]; if (!worker) worker = await context.waitForEvent('serviceworker');
    const extId = new URL(worker.url()).host;
    // 前几天的粉丝记录，模拟已使用一段时间。
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://x.com/home'); await page.waitForTimeout(800);
    const me = user('9', 'bljping1', 1280, '深夜提灯人'), a = user('2', 'alpha_cn', 8600, '阿尔法'), b = user('3', 'bigv', 152000, '大V'), c = user('4', 'newbie', 640, '新人');
    const entries = [tweet('100', me, 3 * H, 5400, 42, 8), tweet('101', me, 30 * H, 1200, 10, 2), tweet('102', me, 5 * H, 300, 3, 1, true), tweet('200', a, 2 * H, 2600, 30, 4), tweet('201', a, 6 * H, 800, 5, 1), tweet('202', a, 20 * H, 400, 2, 0, true), tweet('300', b, H, 88000, 900, 120), tweet('400', c, 4 * H, 90, 1, 0)];
    payload = { data: { home: { home_timeline_urt: { instructions: [{ entries: entries.map(t => ({ content: { itemContent: { tweet_results: { result: t } } } })) }] } } } };
    await page.evaluate(() => fetch('/i/api/graphql/x/HomeTimeline?v=1').then(r => r.json()));
    const stored = async () => (await worker.evaluate(() => chrome.storage.local.get('xSuite.growth.v1')))['xSuite.growth.v1'];
    for (let i = 0; i < 40 && !(await stored())?.accounts?.bljping1; i++) await page.waitForTimeout(250);
    const s = await stored(); assert.ok(s?.accounts?.bljping1, 'growth stored'); assert.equal(Object.keys(s.accounts.bljping1.posts).length, 8); assert.equal(s.accounts.bljping1.meId, '9');
    results.push('PASS 页面已加载的 GraphQL → MAIN hook → 内容脚本 → 后台本机存储');
    // 加两条历史粉丝快照，让涨粉与趋势有数据。
    await worker.evaluate(() => chrome.storage.local.get('xSuite.growth.v1').then(r => { const st = r['xSuite.growth.v1'], acc = st.accounts.bljping1, t = Date.now(), d = Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / 86400000);
      acc.users['9'].snaps = [[d - 20, 1100], [d - 10, 1180], [d - 6, 1210], [d - 2, 1250], [d, 1280]]; acc.users['2'].snaps = [[d - 5, 8000], [d, 8600]]; acc.users['3'].snaps = [[d - 3, 151000], [d, 152000]];
      return chrome.storage.local.set({ 'xSuite.growth.v1': st }); }));
    await worker.evaluate(() => chrome.storage.local.set({ 'blue-friends:last-profile': { profile: { handle: 'bljping1', name: '深夜提灯人', accountId: '9' } } }));
    const suite = await context.newPage(); suite.on('pageerror', e => errors.push(e.message));
    await suite.goto(`chrome-extension://${extId}/suite/index.html#growth`);
    await suite.locator('.growth-card').first().waitFor();
    const cards = await suite.locator('.growth-card').allInnerTexts();
    assert.match(cards[0], /1,280/); assert.match(cards[0], /\+100/); assert.match(cards[1], /6,900/);
    assert.equal(await suite.locator('.growth-top li').count(), 3);
    assert.equal(await suite.locator('#page-title').innerText(), '成长看板');
    await suite.screenshot({ path: path.join(artifacts, '成长看板.png'), fullPage: true }); results.push('PASS 成长看板：粉丝 +100（7 天）、浏览 6,900、前 3 条帖子');
    await suite.locator('select[aria-label="时间范围"]').selectOption('1');
    await suite.waitForFunction(() => /今日/.test(document.querySelector('.growth-card small')?.textContent || ''));
    results.push('PASS 切换今日窗口');
    await suite.locator('.growth-tabs button', { hasText: '圈内榜' }).first().click();
    await suite.locator('.growth-table').waitFor();
    assert.equal(await suite.locator('#page-title').innerText(), '圈内榜');
    let rows = await suite.locator('.growth-table tbody tr').allInnerTexts();
    assert.match(rows[0], /阿尔法/); assert.match(await suite.locator('.growth-me').innerText(), /排第 2/);
    await suite.screenshot({ path: path.join(artifacts, '圈内榜-发帖.png'), fullPage: true });
    await suite.locator('.growth-tabs button', { hasText: '流速最快' }).click(); await suite.waitForFunction(() => /大V/.test(document.querySelector('.growth-table tbody tr')?.textContent || ''));
    await suite.locator('.growth-tabs button', { hasText: '涨粉最快' }).click(); await suite.waitForFunction(() => /大V/.test(document.querySelector('.growth-table tbody tr')?.textContent || '') && document.querySelectorAll('.growth-table tbody tr').length === 3);
    await suite.screenshot({ path: path.join(artifacts, '圈内榜-涨粉.png'), fullPage: true });
    await suite.locator('select[aria-label="粉丝量分层"]').selectOption('xl'); await suite.waitForFunction(() => document.querySelectorAll('.growth-table tbody tr').length === 1);
    results.push('PASS 圈内榜：发帖/流速/涨粉切换、粉丝分层、我的排名');
    await suite.setViewportSize({ width: 390, height: 844 }); await suite.goto(`chrome-extension://${extId}/suite/index.html#growth`); await suite.locator('.growth-card').first().waitFor();
    const overflow = await suite.evaluate(() => document.querySelector('.growth').scrollWidth - document.querySelector('.growth').clientWidth); assert.ok(overflow <= 1, 'no overflow ' + overflow);
    await suite.screenshot({ path: path.join(artifacts, '成长看板-窄屏.png'), fullPage: true }); results.push('PASS 窄屏无横向溢出');
    assert.deepEqual(errors, []); console.log(results.join('\n'));
  } catch (e) { console.log(results.join('\n')); console.error('FAIL', e); process.exitCode = 1; }
  finally { await context.close(); fs.rmSync(profile, { recursive: true, force: true }); }
})();
