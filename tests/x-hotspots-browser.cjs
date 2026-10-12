/* Isolated extension check; X_SUITE_LIVE_X=1 enables one anonymous xbangdan.com request. */
const { chromium } = require('playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');

async function main() {
  const project = path.resolve(__dirname, '..');
  const output = process.env.X_SUITE_TEST_ARTIFACTS || path.join(project, 'verification', 'x-hotspots');
  fs.mkdirSync(output, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'x-suite-x-hotspots-'));
  let context, page;
  const result = { at: new Date().toISOString(), checks: [], live: { status: 'NOT_RUN' }, pageErrors: [] };
  try {
    const extension = path.join(project, 'extension');
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium', headless: true, viewport: { width: 1440, height: 1050 },
      ...(process.env.X_SUITE_BROWSER ? { executablePath: process.env.X_SUITE_BROWSER } : {}),
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--disable-background-networking', '--no-first-run'],
    });
    await context.setOffline(true);
    await context.route('https://**/*', route => new URL(route.request().url()).hostname === 'xbangdan.com' ? route.continue() : route.abort());
    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20000 });
    const id = worker.url().split('/')[2];
    await worker.evaluate(() => {
      globalThis.__xOriginalFetch = globalThis.fetch;
      globalThis.__xRequests = 0;
      globalThis.fetch = async (url, options) => {
        const source = new URL(url);
        if (source.origin !== 'https://xbangdan.com' || source.pathname !== '/hot.json' || !/^\d+$/.test(source.searchParams.get('t')) || options.credentials !== 'omit') throw new Error('Unexpected request');
        globalThis.__xRequests++;
        if (globalThis.__xFailure) throw new Error('模拟 X榜单网络中断');
        const rate = [
          { id: '111', h: 'sample_ai', n: '测试作者', t: '<img src=x onerror=alert(1)> AI 测试帖', v: 1000, r: 50.5, l: 20, age: 6.2, c: 'ai_coding' },
          { id: '112', h: 'sample_web3', n: '测试作者', t: 'BTC crypto 示例', v: 2000, r: 500, l: 99, age: 1, c: 'finance' },
          { id: '113', h: 'sample_growth', n: '测试作者', t: '自媒体写作示例', v: 3000, r: 33, l: 30, age: 8, c: 'growth' },
        ];
        return new Response(JSON.stringify({ updated: Math.floor(Date.now() / 1000) - 120, rate, views: [...rate].reverse() }), { status: 200 });
      };
    });
    page = await context.newPage();
    page.on('pageerror', error => result.pageErrors.push(error.message));
    await page.goto(`chrome-extension://${id}/suite/index.html#xhotspots`);
    await page.waitForFunction(() => document.querySelectorAll('.x-hotspot-item').length === 2);
    assert.equal(await page.locator('.x-hotspots-view img').count(), 0);
    assert.match(await page.locator('.x-hotspot-item').first().innerText(), /<img/);
    assert.equal(await page.getByText('BTC crypto 示例', { exact: true }).count(), 0);
    assert.equal(await page.locator('.x-hotspot-link').first().getAttribute('href'), 'https://x.com/sample_ai/status/111');
    result.checks.push('PASS: X ranking route renders literal remote text, safe original-post links and Web3 exclusions');
    await page.getByLabel('X榜单类型', { exact: true }).selectOption('views');
    assert.equal(await page.locator('.x-hotspot-link').first().getAttribute('href'), 'https://x.com/sample_growth/status/113');
    await page.getByLabel('X榜单赛道', { exact: true }).selectOption('ai_coding');
    await page.getByLabel('筛选X热点关键词', { exact: true }).fill('测试帖');
    assert.equal(await page.locator('.x-hotspot-item').count(), 1);
    await page.getByRole('button', { name: '刷新X榜单', exact: true }).click();
    await page.getByText(/距上次请求不足 3 分钟/).waitFor();
    assert.equal(await worker.evaluate(() => globalThis.__xRequests), 1);
    result.checks.push('PASS: source board order, category/keyword filtering and three-minute request interval');
    const before = await worker.evaluate(async () => {
      const key = 'xSuite.hotspots.xbangdan.v1', data = (await chrome.storage.local.get(key))[key];
      const previous = { boards: data.boards, fetchedAt: data.fetchedAt, sourceUpdatedAt: data.sourceUpdatedAt };
      data.lastAttemptAt = Date.now() - 181000;
      await chrome.storage.local.set({ [key]: data }); globalThis.__xFailure = true;
      return previous;
    });
    await page.getByRole('button', { name: '刷新X榜单', exact: true }).click();
    await page.getByText(/模拟 X榜单网络中断/).first().waitFor();
    const after = await page.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'X_SUITE_X_HOTSPOTS_GET' })).data);
    assert.equal(after.fetchedAt, before.fetchedAt); assert.equal(after.sourceUpdatedAt, before.sourceUpdatedAt); assert.deepEqual(after.boards, before.boards);
    result.checks.push('PASS: failed refresh retains both boards, source update time and previous fetch time');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await page.setViewportSize({ width: 1440, height: 1050 });
    result.checks.push('PASS: narrow-screen layout fits the viewport');
    if (process.env.X_SUITE_LIVE_X === '1') {
      await worker.evaluate(async () => { globalThis.fetch = globalThis.__xOriginalFetch; await chrome.storage.local.remove('xSuite.hotspots.xbangdan.v1'); });
      await context.setOffline(false);
      await page.reload();
      await page.waitForFunction(() => {
        const status = document.querySelector('.x-hotspots-status')?.textContent || '';
        return status.includes('榜单已检查') || status.includes('榜单获取失败') || status.startsWith('获取失败，');
      }, null, { timeout: 25000 });
      const data = await page.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'X_SUITE_X_HOTSPOTS_GET' })).data);
      result.live = { status: !data.error && data.fetchedAt && data.boards.rate.length > 0 && data.boards.views.length > 0 ? 'PASS' : 'FAIL', error: data.error, fetchedAt: data.fetchedAt, sourceUpdatedAt: data.sourceUpdatedAt, counts: { rate: data.boards.rate.length, views: data.boards.views.length }, excluded: data.excluded };
      // Persist metadata and a small excerpt sample, not a full third-party data mirror.
      fs.writeFileSync(path.join(output, 'live-sample.json'), JSON.stringify({ ...data, boards: { rate: data.boards.rate.slice(0, 3), views: data.boards.views.slice(0, 3) } }, null, 2));
      await page.screenshot({ path: path.join(output, 'X中文榜.png') });
      result.checks.push('PASS: ordinary extension fetch completed; actual service outcome recorded under live');
    }
    assert.deepEqual(result.pageErrors, []);
    result.status = 'PASS';
  } catch (error) {
    result.status = 'FAIL'; result.error = error.stack; process.exitCode = 1;
    if (page) { result.pageText = (await page.locator('body').innerText().catch(() => '')).slice(0, 3000); }
  } finally {
    await context?.close(); fs.rmSync(profile, { recursive: true, force: true });
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
