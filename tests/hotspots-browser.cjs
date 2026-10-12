/* Independent temporary Chrome profile. Set X_SUITE_LIVE_NEWSNOW=1 for four public GET requests. */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

async function main() {
  const project = path.resolve(__dirname, '..'), extension = path.join(project, 'extension');
  const output = process.env.X_SUITE_TEST_ARTIFACTS || path.join(project, 'verification', 'hotspots');
  fs.mkdirSync(output, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'x-suite-hotspots-'));
  let context;
  const result = { at: new Date().toISOString(), checks: [], live: { status: 'NOT_RUN' }, pageErrors: [] };
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium', headless: true, viewport: { width: 1440, height: 1100 },
      ...(process.env.X_SUITE_BROWSER ? { executablePath: process.env.X_SUITE_BROWSER } : {}),
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--disable-background-networking', '--no-first-run'],
    });
    await context.setOffline(true);
    // No X, model, or publishing sites are contacted by this check.
    await context.route('https://**/*', route => new URL(route.request().url()).hostname === 'newsnow.busiyi.world' ? route.continue() : route.abort());
    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20000 });
    const id = worker.url().split('/')[2];
    await worker.evaluate(() => {
      globalThis.__originalHotspotFetch = globalThis.fetch;
      globalThis.__hotspotRequests = [];
      globalThis.fetch = async (url, options) => {
        if (!String(url).startsWith('https://newsnow.busiyi.world/api/s?')) throw new Error('Unrelated network request blocked by test');
        const source = new URL(url).searchParams.get('id');
        globalThis.__hotspotRequests.push({ source, credentials: options.credentials });
        if (globalThis.__hotspotFailure === source) throw new Error('模拟网络中断');
        const host = { weibo: 'weibo.com', zhihu: 'zhihu.com', baidu: 'baidu.com', douyin: 'douyin.com' }[source];
        return new Response(JSON.stringify({ id: source, status: 'cache', updatedTime: Date.now() - 600000, items: [
          { title: `测试热点 ${source} <img src=x onerror=alert(1)>`, url: `https://${host}/one` },
          { title: `第二条 ${source}`, url: `https://${host}/two` },
          { title: '不安全链接不显示', url: 'javascript:alert(1)' },
        ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
    });
    const page = await context.newPage();
    page.on('pageerror', error => result.pageErrors.push(error.message));
    await page.goto(`chrome-extension://${id}/suite/index.html#hotspots`);
    await page.waitForFunction(() => document.querySelectorAll('.hotspot-link').length === 8 && !document.querySelector('.hotspots-refresh')?.disabled);
    assert.equal(await page.locator('.hotspot-source').count(), 4);
    assert.equal(await page.locator('.hotspots-view img').count(), 0);
    assert.match(await page.locator('.hotspot-link').first().textContent(), /<img/);
    assert.equal(await page.getByText('不安全链接不显示', { exact: true }).count(), 0);
    assert.equal(await page.locator('.hotspot-link').first().getAttribute('rel'), 'noopener noreferrer');
    assert.equal((await worker.evaluate(() => globalThis.__hotspotRequests)).length, 4);
    result.checks.push('PASS: manifest, worker messages and four-source UI load; remote titles remain literal text and unsafe links are removed');

    await page.getByLabel('热点平台', { exact: true }).selectOption('douyin');
    await page.getByLabel('筛选热点关键词', { exact: true }).fill('第二条');
    assert.equal(await page.locator('.hotspot-link').count(), 1);
    assert.match(await page.locator('.hotspot-link').textContent(), /douyin/);
    await page.getByRole('button', { name: '刷新榜单', exact: true }).click();
    await page.getByText(/距上次请求不足 1 分钟/).waitFor();
    assert.equal((await worker.evaluate(() => globalThis.__hotspotRequests)).length, 4);
    assert.equal(await page.getByLabel('筛选热点关键词', { exact: true }).inputValue(), '第二条');
    result.checks.push('PASS: platform/keyword filters and manual refresh throttling preserve input');

    const before = await worker.evaluate(async () => {
      const key = 'xSuite.hotspots.newsnow.v1.douyin', snapshot = (await chrome.storage.local.get(key))[key];
      const original = { fetchedAt: snapshot.fetchedAt, items: snapshot.items };
      snapshot.lastAttemptAt = Date.now() - 61000;
      await chrome.storage.local.set({ [key]: snapshot });
      globalThis.__hotspotFailure = 'douyin';
      return original;
    });
    await page.getByRole('button', { name: '刷新榜单', exact: true }).click();
    await page.locator('.hotspot-error').filter({ hasText: '模拟网络中断' }).waitFor();
    const after = await worker.evaluate(async () => (await chrome.storage.local.get('xSuite.hotspots.newsnow.v1.douyin'))['xSuite.hotspots.newsnow.v1.douyin']);
    assert.equal(after.fetchedAt, before.fetchedAt);
    assert.deepEqual(after.items, before.items);
    assert.equal(await page.locator('.hotspot-link').count(), 1);
    result.checks.push('PASS: failed refresh retains the previous snapshot, original fetch time and active filter');

    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    result.checks.push('PASS: narrow-screen layout has no horizontal page overflow');
    await page.setViewportSize({ width: 1440, height: 1100 });

    if (process.env.X_SUITE_LIVE_NEWSNOW === '1') {
      await worker.evaluate(async () => {
        globalThis.fetch = globalThis.__originalHotspotFetch;
        delete globalThis.__hotspotFailure;
        await chrome.storage.local.remove(['weibo', 'zhihu', 'baidu', 'douyin'].map(id => 'xSuite.hotspots.newsnow.v1.' + id));
      });
      await context.setOffline(false);
      await page.reload();
      await page.waitForFunction(() => document.querySelector('.hotspots-status')?.textContent.includes('榜单已检查') || document.querySelector('.hotspots-status')?.textContent.includes('部分来源获取失败'), null, { timeout: 25000 });
      const response = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'X_SUITE_HOTSPOTS_GET' }));
      assert.equal(response.ok, true);
      const sources = response.sources.map(source => ({ id: source.id, count: source.items.length, fetchedAt: source.fetchedAt, providerReportedUpdatedAt: source.providerReportedUpdatedAt, providerStatus: source.providerStatus, error: source.error }));
      result.live = { status: sources.every(source => source.count > 0 && !source.error) ? 'PASS' : 'PARTIAL', sources };
      fs.writeFileSync(path.join(output, 'live-snapshot.json'), JSON.stringify(response, null, 2));
      await page.screenshot({ path: path.join(output, '国内热点.png'), fullPage: true });
      result.checks.push('PASS: real public NewsNow GET requests complete in the loaded Chrome extension; per-source results recorded separately');
    }
    assert.deepEqual(result.pageErrors, []);
    result.status = 'PASS';
  } catch (error) {
    result.status = 'FAIL'; result.error = error.stack; process.exitCode = 1;
  } finally {
    await context?.close();
    fs.rmSync(profile, { recursive: true, force: true });
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
