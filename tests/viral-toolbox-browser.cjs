/* 爆文 / 账号监控 / 关键词搜索 / 工具箱 / 新版本提醒：加载整个扩展（临时副本），只用合成数据，不联网、不登录 X。Linux 上请用 LANG=C.UTF-8 运行（中文下载文件名）。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.VIRAL_TOOLBOX_OUTPUT || path.join(os.tmpdir(), 'viral-toolbox');
const executablePath = process.env.X_SUITE_BROWSER || undefined;
// 1×1 透明 PNG 放大成 400×300 的纯色图（用 canvas 在页面里生成更省事，这里只要一张合法 PNG）
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
(async () => {
  await fs.mkdir(output, { recursive: true });
  const ext = await fs.mkdtemp(path.join(output, 'ext-')), profile = await fs.mkdtemp(path.join(os.tmpdir(), 'viral-toolbox-profile-'));
  await fs.cp(path.join(root, 'extension'), ext, { recursive: true });
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless: true, viewport: { width: 1360, height: 1000 }, acceptDownloads: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run'] });
  const results = [], errors = [];
  context.on('page', p => p.on('pageerror', e => errors.push(p.url() + ' ' + e.message)));
  try {
    await context.route('**/*', route => route.request().url().startsWith('chrome-extension://') ? route.continue() : route.abort());
    await new Promise(r => setTimeout(r, 1500));
    let worker = context.serviceWorkers().find(w => w.url().endsWith('/src/extension/background.js')) || await context.waitForEvent('serviceworker', { predicate: w => w.url().endsWith('/src/extension/background.js') });
    const id = worker.url().split('/')[2];
    const NOW = Date.now();
    await worker.evaluate(async now => {
      const G = globalThis.XSuiteGrowthCore, H = 3600000;
      const user = (id, h, f) => ({ __typename: 'User', rest_id: id, core: { screen_name: h, name: h.toUpperCase() }, legacy: { followers_count: f } });
      const tw = (id, u, ago, text, views, likes, type) => ({ __typename: 'Tweet', rest_id: id, core: { user_results: { result: u } }, views: { count: String(views) },
        legacy: { id_str: id, created_at: new Date(now - ago).toUTCString(), full_text: text, favorite_count: likes, reply_count: 3, retweet_count: 2, quote_count: 0, ...(type ? { extended_entities: { media: [{ type }] } } : {}) } });
      const me = user('9', 'tester', 100), bob = user('2', 'bobviral', 52000), amy = user('3', 'amywatch', 800);
      const page = { data: { a: [me, tw('101', bob, 2 * H, 'AI 工具三连发：这三个开源项目今天全部爆了，第一个已经 2 万星。', 12000, 320, 'photo'),
        tw('102', bob, 20 * H, '十小时前的纯文字长帖，讲清楚了 X 新算法怎么给评论加权。', 30000, 90),
        tw('103', amy, 1 * H, '监控账号的小视频', 150, 2, 'video'), tw('104', me, H, '我自己的帖子', 999, 9),
        tw('105', me, 3 * 86400000, '我上周的帖子', 900, 9), tw('106', me, 4 * 86400000, '我上周的帖子 2', 900, 9), tw('107', me, 5 * 86400000, '我上周的帖子 3', 900, 9)] } };
      const s = G.emptyState(); G.apply(s, 'tester', G.extract(page), now, { watch: ['amywatch'] });
      await chrome.storage.local.set({ 'xSuite.growth.v1': s, 'x-suite:watch:v1': ['amywatch'] });
    }, NOW);
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/suite/index.html#viral`);
    await page.locator('.vr-card').first().waitFor();
    assert.equal(await page.locator('#page-title').innerText(), '爆文');
    assert.deepEqual(await page.locator('.vr-card header b').allInnerTexts(), ['BOBVIRAL', 'BOBVIRAL', 'AMYWATCH']);
    const first = await page.locator('.vr-card').first().innerText();
    for (const want of ['🔥 爆发', '图文', 'AI 工具三连发', '1.2万', '5.2万 粉']) assert.ok(first.includes(want), want);
    assert.ok((await page.locator('.vr-card').nth(2).innerText()).includes('监控'));
    await page.screenshot({ path: path.join(output, 'viral.png'), fullPage: true });
    results.push('PASS 爆文页：按爆发指数列出刷到过的爆款（自己的帖子不进），显示级别、形式、数据和监控标记');

    await page.locator('.vr-filters select[aria-label="全部形式"]').selectOption('video');
    await page.waitForFunction(() => document.querySelectorAll('.vr-card').length === 1);
    await page.locator('.vr-filters select[aria-label="全部形式"]').selectOption('all');
    await page.locator('.vr-filters select[aria-label="全部级别"]').selectOption('hot');
    await page.waitForFunction(() => document.querySelectorAll('.vr-card').length === 1 && document.querySelector('.vr-text').textContent.startsWith('AI 工具'));
    await page.locator('.vr-filters select[aria-label="全部级别"]').selectOption('all');
    await page.locator('.vr-filters select[aria-label="全部账号"]').selectOption('watch');
    await page.waitForFunction(() => document.querySelectorAll('.vr-card').length === 1 && /监控账号/.test(document.querySelector('.vr-text').textContent));
    await page.locator('.vr-filters select[aria-label="全部账号"]').selectOption('all');
    assert.equal((await page.evaluate(() => chrome.storage.local.get('x-suite:viral-prefs:v1')))['x-suite:viral-prefs:v1'].scope, 'all');
    results.push('PASS 筛选：形式、级别、只看监控都生效，筛选条件会记住');

    await page.locator('.vr-card').first().getByRole('button', { name: '+ 监控' }).click();
    await page.waitForFunction(async () => (await chrome.storage.local.get('x-suite:watch:v1'))['x-suite:watch:v1'].includes('bobviral'));
    await page.locator('.vr-card').first().getByRole('button', { name: '✏️ AI 改写' }).click();
    await page.waitForFunction(() => location.hash === '#rewrite' && document.querySelector('.rw textarea')?.value.startsWith('AI 工具三连发'));
    assert.match(await page.locator('.rw-status').first().innerText(), /@bobviral/);
    results.push('PASS 卡片上「+ 监控」加进监控名单；「AI 改写」带着原帖跳到改写页');

    await page.goto(`chrome-extension://${id}/suite/index.html#viral`);
    await page.getByRole('tab', { name: '👀 账号监控' }).click();
    await page.getByPlaceholder('@账号 或 主页链接，例如 @elonmusk').fill('https://x.com/NewOne/status/1');
    await page.getByRole('button', { name: '添加监控' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.vr-row').length === 3);
    assert.deepEqual((await page.evaluate(() => chrome.storage.local.get('x-suite:watch:v1')))['x-suite:watch:v1'], ['amywatch', 'bobviral', 'newone']);
    await page.getByPlaceholder('@账号 或 主页链接，例如 @elonmusk').fill('home');
    await page.getByRole('button', { name: '添加监控' }).click();
    assert.match(await page.locator('.vr-status').nth(1).innerText(), /没认出账号/);
    results.push('PASS 账号监控：粘主页 / 帖子链接都能加，认不出的会提示');

    await page.getByRole('tab', { name: '🔍 关键词搜索' }).click();
    await page.getByLabel('关键词（全部包含）').fill('AI 工具');
    await page.getByLabel('任一词（空格分开）').fill('ChatGPT Claude');
    await page.getByLabel('最少赞').fill('100');
    await page.getByLabel('语言').selectOption('zh');
    assert.equal(await page.locator('.vr-query').innerText(), 'AI 工具 (ChatGPT OR Claude) lang:zh min_faves:100');
    await page.getByRole('button', { name: '保存这个搜索' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.vr-rows')[1]?.querySelectorAll('.vr-row').length === 1);
    const request = context.waitForEvent('request', { predicate: r => r.url().startsWith('https://x.com/search') });
    await page.locator('.vr-rows').nth(1).getByRole('button', { name: '搜索' }).click();
    const url = new URL((await request).url()); assert.equal(url.searchParams.get('q'), 'AI 工具 (ChatGPT OR Claude) lang:zh min_faves:100'); assert.equal(url.searchParams.get('f'), 'top');
    for (const p of context.pages()) if (p.url().startsWith('chrome-error://')) await p.close();
    results.push('PASS 关键词搜索：拼好 X 高级搜索语句，保存后一键打开');

    await page.goto(`chrome-extension://${id}/suite/index.html#toolbox`);
    await page.getByPlaceholder(/要定时发的内容/).fill('定时发帖测试：早上好');
    const at = NOW + 2 * 3600000, d = new Date(at), pad = n => String(n).padStart(2, '0');
    await page.locator('input[type=datetime-local]').fill(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
    await page.getByRole('button', { name: '⏰ 加入定时' }).click();
    await page.waitForFunction(() => /已安排在/.test(document.querySelector('.tb-status').textContent));
    worker = context.serviceWorkers().find(w => w.url().endsWith('/src/extension/background.js'));
    const alarms = await worker.evaluate(async () => { for (let i = 0; i < 20; i++) { const a = await chrome.alarms.getAll(); if (a.length) return a; await new Promise(r => setTimeout(r, 100)); } return []; });
    assert.equal(alarms.length, 1); assert.match(alarms[0].name, /^xsuite-post:/);
    assert.ok((await page.locator('.tb-items').first().innerText()).includes('定时发帖测试：早上好'));
    await page.locator('.tb-items').first().getByRole('button', { name: '取消' }).click();
    await worker.evaluate(async () => { for (let i = 0; i < 20 && (await chrome.alarms.getAll()).length; i++) await new Promise(r => setTimeout(r, 100)); });
    assert.equal((await worker.evaluate(() => chrome.alarms.getAll())).length, 0);
    results.push('PASS 定时发帖：加入后后台定好闹钟，取消后闹钟也撤掉');

    await page.getByRole('tab', { name: '💧 图片水印' }).click();
    assert.equal(await page.getByPlaceholder('@你的账号').inputValue(), '@tester');
    await page.locator('.tb input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForFunction(() => !document.querySelector('.tb-canvas').hidden && /已载入 1×1/.test(document.querySelectorAll('.tb-status')[1].textContent));
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '⬇ 下载加好水印的图' }).click();
    assert.match((await download).suggestedFilename(), /^photo-水印-\d{8}\.png$/);
    results.push('PASS 图片水印：默认填上你的账号，选图后本机加水印并下载');

    await page.getByRole('tab', { name: '🩺 限流自查' }).click();
    await page.waitForFunction(() => document.querySelector('.tb-trend b')?.textContent.length > 5);
    assert.equal(await page.getByPlaceholder(/你的用户名/).inputValue(), 'tester');
    assert.match(await page.locator('.tb-steps').innerText(), /from:tester/);
    await page.screenshot({ path: path.join(output, 'toolbox-shadow.png'), fullPage: true });
    results.push('PASS 限流自查：读你自己帖子的浏览量变化，给出用小号核对的步骤（自动填好用户名）');

    assert.equal(await page.locator('#update-banner').count(), 0);
    const manifestPath = path.join(ext, 'manifest.json'), manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    const running = manifest.version; manifest.version = '9.9.9'; await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    await page.reload(); await page.locator('#update-banner').waitFor();
    assert.match(await page.locator('#update-banner').innerText(), new RegExp(`新版本 v9\\.9\\.9（正在运行 v${running.replace(/\./g, '\\.')}）`));
    await page.screenshot({ path: path.join(output, 'update-banner.png') });
    // 无头 Chromium 里命令行加载的扩展不支持 runtime.reload（会直接卸载），这里只确认点按钮会记下当前页并调用 reload；
    // 重新打开工作台的逻辑在 update-background.test.mjs 里单独测。
    await page.evaluate(() => { chrome.runtime.reload = () => { window.__reloaded = true; }; });
    await page.getByRole('button', { name: '重新加载扩展' }).click();
    await page.waitForFunction(() => window.__reloaded === true);
    const flag = (await page.evaluate(() => chrome.storage.local.get('x-suite:reopen-after-reload')))['x-suite:reopen-after-reload'];
    assert.equal(flag.hash, '#toolbox'); assert.ok(Date.now() - flag.at < 60000);
    assert.equal(await page.getByRole('button', { name: '正在重新加载…' }).isDisabled(), true);
    results.push('PASS 新版本提醒：文件夹里的版本和正在运行的不同就出横幅（读的是磁盘上的文件），点一下记住当前页并重新加载扩展');

    assert.deepEqual(errors, []);
    results.push('PASS 无页面错误');
    console.log(JSON.stringify({ status: 'PASS', results }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'FAIL', results, error: error.message, errors }, null, 2)); process.exitCode = 1;
  } finally { await context.close(); }
})();
