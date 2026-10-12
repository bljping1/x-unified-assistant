/* Offline Chromium integration: synthetic storage only; never uses an existing profile or X account. */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

const DAY = 86400000, KEY = 'xSuite.interactions.v1';
function syntheticState(now) {
  const users = { '900001': {handle: 'rank_viewer'}, '900002': {handle: 'rank_bob'}, '900003': {handle: 'rank_carol'}, '900004': {handle: 'rank_older'}, '900005': {handle: 'rank_legacy'}, '900006': {handle: 'rank_ancient'}, '900007': {handle: 'rank_unseen'}, '900008': {handle: 'rank_notime'} };
  const events = {};
  function add(actor, target, kind, postId, {days = 1, active = true, seenPositive = true, firstObservedAt = now - days * DAY, lastObservedAt = firstObservedAt} = {}) {
    events[`${actor}:${target}:${kind}:${postId}`] = {actor, target, kind, postId, active, seenPositive, perspective: actor === '900001', requestedAt: lastObservedAt, firstObservedAt, lastObservedAt};
  }
  for (const [kind, id] of [['like', '8100'], ['reply', '8101'], ['quote', '8103']]) add('900001', '900002', kind, id);
  add('900001', '900002', 'repost', '8102', {active: false, lastObservedAt: now - 60000});
  add('900002', '900001', 'reply', '8104'); add('900002', '900001', 'quote', '8105');
  add('900001', '900003', 'like', '8110');
  for (let i = 0; i < 4; i++) add('900003', '900001', 'reply', String(8111 + i), {lastObservedAt: now - 120000});
  add('900001', '900004', 'like', '8120', {days: 20});
  add('900001', '900005', 'reply', '8121', {days: 60});
  add('900001', '900006', 'quote', '8122', {days: 100});
  add('900001', '900007', 'like', '8123', {active: false, seenPositive: false});
  add('900001', '900008', 'like', '8124', {firstObservedAt: null, lastObservedAt: now - 50000});
  return {version: 1, accounts: {
    '900001': {users, events, firstObservedAt: now - 100 * DAY, updatedAt: now, capacityReached: false, truncated: false},
    '900099': {users: {'900099': {handle: 'rank_other'}, '900002': {handle: 'rank_bob'}}, events: {
      '900099:900002:like:8222': {actor: '900099', target: '900002', kind: 'like', postId: '8222', active: true, seenPositive: true, perspective: true, requestedAt: now - DAY, firstObservedAt: now - DAY, lastObservedAt: now - DAY}
    }, firstObservedAt: now - DAY, updatedAt: now - 1000, capacityReached: false, truncated: false}
  }};
}

async function main() {
  const project = path.resolve(__dirname, '..'), extension = path.join(project, 'extension');
  const artifactDir = path.resolve(project, '../../work/floating-api/interaction-ranking-browser');
  fs.mkdirSync(artifactDir, {recursive: true});
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'x-suite-ranking-'));
  const report = {status: 'RUNNING', network: 'offline; HTTP(S) requests aborted', syntheticFixture: true, realAccountActions: false, checks: [], errors: [], screenshots: [], layouts: [], profileRemoved: false};
  let context, failure;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium', ...(process.env.X_SUITE_BROWSER ? {executablePath: process.env.X_SUITE_BROWSER} : {}),
      headless: true, viewport: {width: 1440, height: 1050},
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--disable-background-networking', '--no-first-run']
    });
    await context.setOffline(true);
    await context.route(/^https?:\/\//, route => route.abort('internetdisconnected'));
    context.on('page', page => page.on('pageerror', error => report.errors.push(error.stack || error.message)));
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', {timeout: 20000});
    // 后台模块加载完成前 chrome.storage 还不可用，先等它就绪。
    for (let i = 0; i < 50 && !(await worker.evaluate(() => !!globalThis.chrome?.storage?.local)); i++) await new Promise(r => setTimeout(r, 100));
    const extensionId = new URL(worker.url()).host, fixture = syntheticState(Date.now());
    await worker.evaluate(async ({key, fixture}) => { await chrome.storage.local.set({[key]: fixture}); }, {key: KEY, fixture});
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/suite/index.html#interactions`);
    await page.locator('.ir-table tbody tr').first().waitFor();
    const message = {type: 'X_SUITE_INTERACTIONS_RANKING_GET', accountId: '900001', windowDays: 'all', sort: 'both', page: 0};
    const response = await page.evaluate(message => chrome.runtime.sendMessage(message), message);
    assert.equal(response.ok, true); assert.equal(response.data.account.accountId, '900001'); assert.equal(response.data.total, 6);
    assert.equal(response.data.coverage.complete, false); assert.equal(response.data.coverage.unknownTimeEvents, 1);
    assert.equal(Object.hasOwn(response.data, 'events'), false);
    const bob = response.data.rows.find(row => row.targetId === '900002');
    assert.equal(bob.outgoingTotal, 3); assert.equal(bob.incomingTotal, 2); assert.equal(bob.difference, 1); assert.equal(bob.outgoing.repost, 0);
    report.checks.push('PASS: real suite runtime message reaches the extension worker and returns isolated, deduplicated aggregates from synthetic storage');

    const ids = () => page.locator('.ir-table tbody tr').evaluateAll(rows => rows.map(row => row.dataset.targetId));
    async function waitForIds(expected) {
      await page.waitForFunction(expected => JSON.stringify([...document.querySelectorAll('.ir-table tbody tr')].map(row => row.dataset.targetId)) === JSON.stringify(expected), expected);
    }
    const bobCells = await page.locator('tr[data-target-id="900002"] td').allInnerTexts();
    assert.match(bobCells[1], /@rank_bob/); assert.match(bobCells[2], /^3\n/); assert.match(bobCells[2], /转帖 0/);
    assert.match(bobCells[3], /^2\n/); assert.match(bobCells[3], /赞 未知/); assert.equal(bobCells[4], '5'); assert.equal(bobCells[5], '+1');
    assert.equal(await page.locator('.ir-boundary').evaluate(node => node.open), false);
    assert.equal(await page.locator('.ir-author a').first().getAttribute('href'), 'https://x.com/rank_bob');
    report.checks.push('PASS: non-empty table displays both directions, difference, explicit cancellation zero, and unknown incoming types');

    const sort = page.getByLabel('互动排名排序', {exact: true}), window = page.getByLabel('互动排名首次记录窗口', {exact: true}), account = page.getByLabel('互动排名观察账号', {exact: true});
    await sort.selectOption('incoming'); await page.waitForFunction(() => document.querySelector('.ir-table tbody tr')?.dataset.targetId === '900003');
    await sort.selectOption('outgoing'); await page.waitForFunction(() => document.querySelector('.ir-table tbody tr')?.dataset.targetId === '900002');
    await sort.selectOption('both'); await waitForIds(['900002', '900003', '900008', '900004', '900005', '900006']);
    report.checks.push('PASS: real sort controls switch incoming/outgoing/both ranking order');
    await window.selectOption('7'); await waitForIds(['900002', '900003']);
    await window.selectOption('30'); await waitForIds(['900002', '900003', '900004']);
    await window.selectOption('90'); await waitForIds(['900002', '900003', '900004', '900005']);
    await window.selectOption('all'); await waitForIds(['900002', '900003', '900008', '900004', '900005', '900006']);
    assert.match(await page.locator('.ir-coverage').innerText(), /1 条记录缺少有效起点/);
    report.checks.push('PASS: 7/30/90/all first-record windows filter real rows; unknown timestamps appear only in all records');
    await account.selectOption('900099'); await waitForIds(['900002']);
    assert.match(await page.locator('.ir-observer').innerText(), /@rank_other/);
    assert.match(await page.locator('.ir-count').first().innerText(), /^1\n/); assert.equal(await page.locator('.ir-difference').innerText(), '未知');
    await account.selectOption('900001'); await waitForIds(['900002', '900003', '900008', '900004', '900005', '900006']);
    report.checks.push('PASS: selecting another local account does not reuse the first account\'s direction counts');

    for (const viewport of [{width: 1440, height: 1050, name: 'desktop'}, {width: 390, height: 844, name: 'narrow'}]) {
      await page.setViewportSize({width: viewport.width, height: viewport.height});
      await page.evaluate(() => document.fonts.ready);
      const layout = await page.evaluate(() => {
        const table = document.querySelector('.ir-results');
        return {viewportWidth: innerWidth, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, tableContainerWidth: table.clientWidth, tableScrollWidth: table.scrollWidth};
      });
      report.layouts.push({name: viewport.name, ...layout});
      const imagePath = path.join(artifactDir, `${viewport.name}.png`);
      await page.screenshot({path: imagePath, fullPage: true}); report.screenshots.push(imagePath);
      assert.ok(layout.documentWidth <= layout.viewportWidth + 1, `${viewport.name}: document overflows horizontally ${JSON.stringify(layout)}`);
      assert.ok(layout.bodyWidth <= layout.viewportWidth + 1, `${viewport.name}: body overflows horizontally ${JSON.stringify(layout)}`);
      if (viewport.name === 'narrow') assert.ok(layout.tableScrollWidth > layout.tableContainerWidth, 'Narrow table should scroll inside its container');
      report.checks.push(`PASS: ${viewport.name} screenshot captured; no document horizontal overflow; table scrolling stays local`);
    }
    const after = await worker.evaluate(async key => (await chrome.storage.local.get(key))[key], KEY);
    assert.deepEqual(after, fixture, 'Read-only ranking must not rewrite stored interaction samples');
    assert.deepEqual(report.errors, [], 'Uncaught page errors');
    report.checks.push('PASS: ranking reads leave synthetic storage unchanged and trigger no uncaught page errors');
    report.status = 'PASS';
  } catch (error) {
    failure = error; report.status = 'FAIL'; report.failure = error.stack || error.message;
  } finally {
    try { if (context) await context.close(); }
    finally { fs.rmSync(profile, {recursive: true, force: true}); report.profileRemoved = !fs.existsSync(profile); }
    fs.writeFileSync(path.join(artifactDir, 'results.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  }
  if (failure) throw failure;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
