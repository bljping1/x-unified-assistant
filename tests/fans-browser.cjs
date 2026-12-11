/* 粉丝体检：合成 X 粉丝页 → MAIN hook（粉丝列表只交给成长记录）→ 后台本机存储 → 粉丝体检页面。全部网络拦截，不连真实账号。 */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), extension = path.join(root, 'extension');
const artifacts = process.env.X_SUITE_TEST_ARTIFACTS || path.join(os.tmpdir(), 'fans-browser');
const DAY = 86400000, NOW = Date.now();
const fixture = `<!doctype html><html><head><meta charset="utf-8"></head><body><nav><a data-testid="AppTabBar_Profile_Link" href="/bljping1">Profile</a></nav><main>followers</main></body></html>`;
const fan = (id, h, { followers = 3, following = 2000, posts = 0, created = NOW - 10 * DAY, avatar = 'https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png', bio = '', blue = false, followsMe = true } = {}) => ({
  __typename: 'User', rest_id: id, is_blue_verified: blue, core: { screen_name: h, name: h.toUpperCase(), created_at: new Date(created).toUTCString() }, avatar: { image_url: avatar }, profile_bio: { description: bio },
  relationship_perspectives: { following: false, followed_by: followsMe }, legacy: { followers_count: followers, friends_count: following, statuses_count: posts } });
const page = users => ({ data: { user: { result: { timeline: { timeline: { instructions: [{ type: 'TimelineAddEntries', entries: users.map(u => ({ content: { entryType: 'TimelineTimelineItem', itemContent: { itemType: 'TimelineUser', user_results: { result: u } } } })) }] } } } } } });
(async () => {
  fs.mkdirSync(artifacts, { recursive: true }); const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fans-profile-'));
  const context = await chromium.launchPersistentContext(profile, { ...(process.env.X_SUITE_BROWSER ? { executablePath: process.env.X_SUITE_BROWSER } : {}), headless: true, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--no-first-run'] });
  const results = [], errors = []; const payloads = {};
  try {
    await context.route('**/*', route => { const url = new URL(route.request().url()); if (url.protocol === 'chrome-extension:') return route.continue(); if (url.origin !== 'https://x.com') return route.abort();
      const op = url.pathname.match(/\/graphql\/[^/]+\/([A-Za-z]+)/)?.[1]; if (op) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(payloads[op] || {}) }); return route.fulfill({ contentType: 'text/html', body: fixture }); });
    await new Promise(r => setTimeout(r, 1500));
    const worker = context.serviceWorkers().find(w => w.url().endsWith('/src/extension/background.js')) || await context.waitForEvent('serviceworker');
    const extId = new URL(worker.url()).host;
    const x = await context.newPage(); x.on('pageerror', e => errors.push(e.message));
    await x.goto('https://x.com/bljping1/followers'); await x.waitForTimeout(800);
    payloads.UserByScreenName = { data: { user: { result: { __typename: 'User', rest_id: '9', core: { screen_name: 'bljping1', name: '深夜提灯人' }, legacy: { followers_count: 40 } } } } };
    payloads.Followers = page([fan('11', 'zombie12345678'), fan('12', 'old_writer', { followers: 900, following: 300, posts: 3000, created: NOW - 1000 * DAY, avatar: 'https://pbs.twimg.com/a.jpg', bio: '写东西的', blue: true }),
      fan('13', 'quiet_guy', { followers: 6, following: 120, posts: 3, created: NOW - 400 * DAY, avatar: 'https://pbs.twimg.com/b.jpg' }), fan('14', 'bot_farm', { followers: 0, following: 4800, posts: 1, created: NOW - 3 * DAY })]);
    await x.evaluate(() => fetch('/i/api/graphql/a/UserByScreenName?v=1').then(r => r.json()));
    await x.evaluate(() => fetch('/i/api/graphql/b/Followers?v=1').then(r => r.json()));
    const stored = async () => (await worker.evaluate(() => chrome.storage.local.get('xSuite.growth.v1')))['xSuite.growth.v1'];
    for (let i = 0; i < 40 && !(await stored())?.accounts?.bljping1?.users?.['14']; i++) await x.waitForTimeout(250);
    const users = (await stored()).accounts.bljping1.users;
    assert.equal(users['11'].fb, true); assert.equal(users['11'].da, true); assert.equal(users['14'].fg, 4800);
    const interactions = await worker.evaluate(() => chrome.storage.local.get(null).then(all => Object.keys(all).filter(k => /interaction/i.test(k)).map(k => JSON.stringify(all[k]))));
    assert.ok(!interactions.some(v => v.includes('zombie12345678')), '粉丝列表不进互动排名');
    results.push('PASS 在 X 粉丝页翻到的粉丝资料（只给成长记录）存进本机');

    const suite = await context.newPage(); suite.on('pageerror', e => errors.push(e.message));
    await suite.goto(`chrome-extension://${extId}/suite/index.html#fans`);
    const frame = suite.frameLocator('iframe.embedded');
    await frame.locator('.fs-row').first().waitFor();
    assert.equal(await suite.locator('#page-title').innerText(), '关系管理');
    const cards = await frame.locator('.fs-card').allInnerTexts();
    assert.match(cards[0], /已记录的粉丝（你共有 40 粉丝）\s*4/); assert.match(cards[1], /2（50%）/); assert.match(cards[2], /1（25%）/); assert.match(cards[3], /1（25%）/);
    assert.deepEqual(await frame.locator('.fs-who a').allInnerTexts(), ['@zombie12345678', '@bot_farm']);
    const first = await frame.locator('.fs-row').first().innerText();
    for (const want of ['100', '默认头像', '一条帖子都没发过', '注册不到 30 天', '粉丝 3 · 关注 2,000']) assert.ok(first.includes(want), want);
    await suite.screenshot({ path: path.join(artifacts, 'fans.png'), fullPage: true });
    results.push('PASS 粉丝体检页：分档统计、疑似僵尸列表、理由和资料');

    await frame.getByRole('button', { name: '全部粉丝' }).click();
    await frame.locator('.fs-row').nth(3).waitFor();
    assert.equal(await frame.locator('.fs-row').last().locator('.fs-who a').innerText(), '@old_writer');
    await frame.getByRole('button', { name: '低质量' }).click();
    await frame.locator('.fs-row').filter({hasText:'@quiet_guy'}).waitFor();
    assert.equal(await frame.locator('.fs-row').count(),1);
    results.push('PASS 切换疑似僵尸 / 低质量 / 全部');

    const popup = context.waitForEvent('request', { predicate: r => r.url() === 'https://x.com/bljping1/followers' });
    await frame.getByRole('button', { name: '去 X 翻粉丝列表' }).click(); await popup;
    results.push('PASS 「去 X 翻粉丝列表」打开自己的粉丝页');
    assert.deepEqual(errors, []);
    results.push('PASS 无页面错误');
    console.log(JSON.stringify({ status: 'PASS', results }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'FAIL', results, error: error.message, errors }, null, 2)); process.exitCode = 1;
  } finally { await context.close(); fs.rmSync(profile, {recursive:true, force:true}); }
})();
