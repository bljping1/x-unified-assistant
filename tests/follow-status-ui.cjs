/* Offline MV3 regression: real vendor scripts + real Blue Friends inline script. */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/Users/canghai/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.FOLLOW_STATUS_UI_OUTPUT || path.resolve(root, '../../work/follow-status-contrast');
const executablePath = process.env.X_SUITE_BROWSER || '/Users/canghai/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const name = (handle, verified = false) => `<div data-testid="User-Name" class="user-name"><div class="name-row"><a href="/${handle}"><span class="nickname">合成作者</span></a>${verified ? '<svg data-testid="icon-verified" width="18" height="18"><circle cx="9" cy="9" r="8" fill="#1d9bf0"/></svg>' : ''}</div><a href="/${handle}" class="handle">@${handle}</a></div>`;
const article = (id, handle, verified = false, extra = '') => `<article data-testid="tweet" id="${id}"><div class="avatar">头像</div><div class="content">${name(handle, verified)}<div data-testid="tweetText">离线合成帖子，不涉及真实账号操作。</div>${extra}<div class="actions">回复 · 转发 · 赞</div></div></article>`;
const cases = ['mutual', 'outgoing', 'incoming', 'neither', 'partial', 'unknown'];
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui;color:#17232c}nav{padding:8px}main{max-width:600px;margin:auto}article{display:flex;padding:10px;gap:8px;border:1px solid #dde4ea}.avatar{flex:0 0 30px;font-size:10px}.content{flex:1;min-width:0}[data-testid=tweetText]{padding:10px 0}.user-name{display:flex;min-width:0;flex-direction:column}.name-row{display:flex;align-items:center;min-width:0}.nickname{font-weight:600;white-space:nowrap}.handle{font-size:12px;color:#637485}a{color:inherit;text-decoration:none}.actions{font-size:12px;color:#65788b}section{padding:10px;border:1px solid #ccd5dc}[role=link]{padding:8px;border:1px solid #ccd5dc}button{font:inherit}
</style><nav><a data-testid="AppTabBar_Profile_Link" href="/alice">合成观察账号</a></nav><main>${cases.map((h, i) => article('post-' + h, h, i % 2 === 0)).join('')}${article('post-mainauthor', 'mainauthor', false, `<div data-testid="quoteTweet" role="link">${name('quoted')}</div><div data-testid="socialContext">${name('retweeter')}</div>`)}<section data-testid="notification" id="notification">${name('notifier')}<div role="link" id="notification-quote">${name('quoted')}</div></section><section data-testid="notification" id="ambiguous"><div data-testid="User-Name"><a href="/actor_a">甲</a><a href="/actor_b">乙</a></div></section><section data-testid="UserCell" id="evidence">${name('evidence')}<button data-testid="77-unfollow">正在关注</button><span data-testid="userFollowIndicator">关注了你</span></section></main></html>`;
const graphUser = (handle, relationship) => ({ core: { screen_name: handle }, relationship_perspectives: relationship });
const payload = { data: { users: [graphUser('mutual', { following: true, followed_by: true }), graphUser('outgoing', { following: true, followed_by: false }), graphUser('incoming', { following: false, followed_by: true }), graphUser('neither', { following: false, followed_by: false }), graphUser('partial', { following: true }), graphUser('unknown', {}), graphUser('quoted', { following: true, followed_by: true }), graphUser('retweeter', { following: true, followed_by: true }), graphUser('notifier', { following: false, followed_by: true })] } };
(async () => {
  await fs.mkdir(output, { recursive: true });
  const fixture = await fs.mkdtemp(path.join(output, 'fixture-extension-')), profile = await fs.mkdtemp(path.join(os.tmpdir(), 'follow-status-profile-'));
  for (const file of ['content.js', 'content.css', 'relationship-parser.js', 'page-hook.js']) await fs.copyFile(path.join(root, 'extension/vendor/follow-status', file), path.join(fixture, file));
  await fs.copyFile(path.join(root, 'extension/src/extension/x-inline.js'), path.join(fixture, 'x-inline.js'));
  await fs.writeFile(path.join(fixture, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Offline follow relationship UI', version: '1.0.0', permissions: ['storage'], background: { service_worker: 'worker.js' }, content_scripts: [{ matches: ['https://x.com/*'], js: ['relationship-parser.js', 'page-hook.js'], world: 'MAIN', run_at: 'document_start' }, { matches: ['https://x.com/*'], js: ['content.js'], css: ['content.css'], run_at: 'document_idle' }, { matches: ['https://x.com/*'], js: ['x-inline.js'], run_at: 'document_idle' }] }));
  await fs.writeFile(path.join(fixture, 'worker.js'), `globalThis.messages=[];chrome.runtime.onMessage.addListener((m,s,reply)=>{messages.push(m);reply(m.type==='blue-friends:inline-person'?{status:'error',reason:'TARGET_UNVERIFIED'}:{status:'ok',accountId:'fixture',favorites:[],unconnected:[],restricted:[],lostBlue:[]});});`);
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless: true, viewport: { width: 1280, height: 1000 }, args: [`--disable-extensions-except=${fixture}`, `--load-extension=${fixture}`, '--disable-background-networking', '--disable-component-update'] });
  const results = [], screenshots = [], errors = [], requests = [];
  try {
    await context.setOffline(true);
    let responsePayload = payload, pendingResponse = null;
    await context.route('**/*', async route => {
      const url = new URL(route.request().url()); requests.push({ url: url.href, method: route.request().method() });
      if (url.origin !== 'https://x.com') return route.abort();
      if (url.pathname === '/fixture-block.js') { await new Promise(resolve => setTimeout(resolve, 400)); return route.fulfill({contentType:'application/javascript',body:'/* delayed synthetic parser blocker */'}); }
      if (url.pathname.includes('/i/api/graphql/')) {
        if (url.searchParams.has('delay')) { pendingResponse = route; return; }
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(responsePayload) });
      }
      return route.fulfill({ contentType: 'text/html', body: url.searchParams.has('early') ? html.replace('</nav>', '</nav><script>fetch("/i/api/graphql/fixture/HomeTimeline").then(r=>r.json())</script><script src="/fixture-block.js"></script>') : html });
    });
    // Deliberately defer the isolated receiver to document_idle: the real hook must retain an earlier page response.
    const earlyPage = await context.newPage(); earlyPage.on('pageerror',e=>errors.push(e.message));
    await earlyPage.goto('https://x.com/home?early=1');
    await earlyPage.waitForFunction(()=>document.querySelector('#post-mutual .x-follow-status')?.textContent==='互关');
    await earlyPage.close(); results.push('PASS real MAIN response before the delayed isolated receiver is delivered through ready handshake without another API request');
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://x.com/home');
    await page.locator('#post-mutual [data-bf-inline]').waitFor({ state: 'attached' });
    const badge = id => page.locator('#' + id + ' .x-follow-status').first();
    await badge('post-mutual').waitFor();
    assert.equal(await badge('post-mutual').innerText(), '关系待识别');
    await page.evaluate(() => fetch('/i/api/graphql/fixture/HomeTimeline').then(r => r.json()));
    await page.waitForFunction(() => document.querySelector('#post-mutual .x-follow-status')?.textContent === '互关');
    for (const [id, expected] of Object.entries({ mutual: '互关', outgoing: '我已关注 · 他未关注', incoming: '我未关注 · 他已关注', neither: '我未关注 · 他未关注', partial: '我已关注 · 他：未知', unknown: '关系待识别' })) assert.equal(await badge('post-' + id).innerText(), expected);
    assert.equal(await badge('post-partial').getAttribute('data-followed-by'), 'unknown');
    assert.match(await badge('post-unknown').getAttribute('title'), /未知不代表未关注/);
    results.push('PASS real passive fetch/parser bridge renders mutual, both one-way states, neither, partial and fully unknown without treating missing fields as false');
    const colors = await page.evaluate(()=>{
      const mutual=getComputedStyle(document.querySelector('#post-mutual .x-follow-status'));
      const missing=[...document.querySelectorAll('.x-follow-direction[data-state="no"]')].map(node=>({text:node.textContent,color:getComputedStyle(node).color,weight:getComputedStyle(node).fontWeight}));
      const unknown=[...document.querySelectorAll('.x-follow-direction[data-state="unknown"]')].map(node=>getComputedStyle(node).color);
      return {mutual:{color:mutual.color,background:mutual.backgroundColor,font:mutual.fontSize,weight:mutual.fontWeight,opacity:mutual.opacity},missing,unknown};
    });
    assert.deepEqual(colors.mutual,{color:'rgb(255, 255, 255)',background:'rgb(0, 107, 71)',font:'12px',weight:'750',opacity:'1'});
    assert.ok(colors.missing.length>=4 && colors.missing.every(value=>/未关注/.test(value.text)&&value.color==='rgb(180, 35, 24)'&&Number(value.weight)>=700));
    assert.ok(colors.unknown.length>0 && colors.unknown.every(color=>color!=='rgb(180, 35, 24)'));
    assert.equal(await badge('post-unknown').locator('[data-state="no"]').count(),0);
    results.push('PASS mutual badge uses opaque dark green and white 12px bold text; only confirmed unfollowed directions are red bold, unknown is neutral');
    await page.locator('[data-testid="AppTabBar_Profile_Link"]').evaluate(node=>node.href='https://x.com/alice/');
    await page.evaluate(()=>fetch('/i/api/graphql/fixture/ListLatestTweetsTimeline').then(r=>r.json()));
    await page.waitForFunction(()=>document.querySelector('#post-mutual .x-follow-status')?.textContent==='互关');
    results.push('PASS same-origin absolute viewer URL and passive list timeline retain relationship data');

    assert.equal(await badge('post-mainauthor').innerText(), '关系待识别');
    assert.equal(await page.locator('[data-testid="quoteTweet"] .x-follow-status,[data-testid="socialContext"] .x-follow-status').count(), 0);
    assert.equal(await badge('notification').innerText(), '我未关注 · 他已关注');
    assert.equal(await page.locator('#notification-quote .x-follow-status').count(), 0);
    assert.equal(await page.locator('#ambiguous .x-follow-status').count(), 0);
    results.push('PASS explicit notification author supported; quote/retweet attribution and ambiguous multi-author surfaces are not used as tweet-author relationship evidence');
    assert.equal(await badge('evidence').innerText(), '互关');
    await page.locator('#evidence [data-testid="77-unfollow"]').evaluate(node => { node.dataset.testid = '77-follow'; node.textContent = '关注'; });
    await page.waitForFunction(() => document.querySelector('#evidence .x-follow-status')?.textContent === '我未关注 · 他已关注');
    await page.locator('#evidence [data-testid="userFollowIndicator"]').evaluate(node => node.remove());
    await page.waitForFunction(() => document.querySelector('#evidence .x-follow-status')?.textContent === '我未关注 · 他：未知');
    results.push('PASS same-author visible follow/unfollow controls and follows-you indicator are fallback evidence; absent indicator remains unknown');
    // Actual Blue Friends placement code runs beside the vendor renderer.
    await page.waitForTimeout(500);
    const stable = await page.evaluate(() => {
      const roots = [...document.querySelectorAll('article > .content > [data-testid="User-Name"]')];
      window.__relationChanges = 0; window.__watch = new MutationObserver(r => { window.__relationChanges += r.length; });
      roots.forEach(root => window.__watch.observe(root, { subtree: true, childList: true }));
      return roots.every(root => { const badge = root.querySelector('.x-follow-status'), icon = root.querySelector('[data-bf-inline]'), verified = root.querySelector('[data-testid="icon-verified"]'); return !!badge && !!icon && (verified ? badge.nextSibling === verified && verified.nextSibling === icon : badge.nextSibling === icon); });
    });
    assert.equal(stable, true);
    await page.waitForTimeout(700); assert.equal(await page.evaluate(() => window.__relationChanges), 0, 'two renderers must not compete to move the badge/icon');
    await page.evaluate(() => window.__watch.disconnect());
    // The retired brand button must stay hidden; its hover card no longer opens.
    assert.equal(await page.locator('#post-mutual [data-bf-inline]').evaluate(node => getComputedStyle(node).display), 'none');
    assert.equal(await page.locator('[data-bf-inline-panel]').count(), 0);
    results.push('PASS retired Blue Friends brand mounts stay hidden with no hover card; verified and unverified author placements settle without DOM reorder loops');
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 }); await page.waitForTimeout(100);
      const layout = await page.locator('article > .content > [data-testid="User-Name"]').evaluateAll(roots => roots.map(root => { const badge = root.querySelector('.x-follow-status'), article = root.closest('article'); return { badgeHeight: badge.getBoundingClientRect().height, headerHeight: root.getBoundingClientRect().height, overflow: article.scrollWidth - article.clientWidth }; }));
      assert.ok(layout.every(x => x.badgeHeight <= 24 && x.headerHeight <= 48 && x.overflow <= 1), JSON.stringify({ width, layout }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (width !== 320) { const file = path.join(output, `follow-status-${width}.png`); await page.screenshot({ path: file, fullPage: true }); screenshots.push(file); }
    }
    results.push('PASS 1280/390/320 widths: compact single-line relation text, no extra header row or horizontal post overflow');
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.locator('#post-outgoing [data-testid="User-Name"] a').evaluateAll(nodes => nodes.forEach(node => { node.href = '/replacement'; }));
    await page.waitForFunction(() => document.querySelector('#post-outgoing .x-follow-status')?.dataset.handle === 'replacement');
    assert.equal(await badge('post-outgoing').innerText(), '关系待识别');
    await page.evaluate(markup => { history.pushState({}, '', '/i/lists/123'); document.querySelector('#post-outgoing .content').innerHTML = markup; }, name('incoming') + '<div data-testid="tweetText">重建作者节点</div>');
    await page.waitForFunction(() => document.querySelector('#post-outgoing .x-follow-status')?.textContent === '我未关注 · 他已关注');
    assert.equal(await page.locator('#post-outgoing .x-follow-status').count(), 1);
    await badge('post-outgoing').evaluate(node => node.parentElement.append(node.cloneNode(true)));
    await page.waitForFunction(() => document.querySelectorAll('#post-outgoing .x-follow-status').length === 1);
    results.push('PASS author href-only replacement clears prior author state; list SPA/React rebuild and cloned badges recover without duplication');
    // A response captured under Alice must not populate Carol after href switches.
    await page.evaluate(() => { window.__delayed = fetch('/i/api/graphql/fixture/HomeTimeline?delay=1').then(r => r.json()); });
    while (!pendingResponse) await new Promise(resolve => setTimeout(resolve, 10));
    await page.locator('[data-testid="AppTabBar_Profile_Link"]').evaluate(node => { node.href = '/carol'; });
    await page.waitForFunction(() => document.querySelector('#post-mutual .x-follow-status')?.textContent === '关系待识别');
    assert.equal(await badge('evidence').innerText(), '关系待识别', 'old visible controls must not leak the previous account relationship');
    await pendingResponse.fulfill({ contentType: 'application/json', body: JSON.stringify(payload) }); await page.evaluate(() => window.__delayed);
    await page.waitForTimeout(100); assert.equal(await badge('post-mutual').innerText(), '关系待识别');
    await page.locator('[data-testid="AppTabBar_Profile_Link"]').evaluate(node => { node.href = '/alice'; });
    await page.waitForTimeout(100); assert.equal(await badge('evidence').innerText(), '关系待识别');
    responsePayload = { data: { user: graphUser('mutual', { following: false, followed_by: true }) } };
    await page.evaluate(() => fetch('/i/api/graphql/fixture/HomeTimeline').then(r => r.json()));
    await page.waitForFunction(() => document.querySelector('#post-mutual .x-follow-status')?.textContent === '我未关注 · 他已关注');
    await page.locator('#evidence [data-testid="77-follow"]').evaluate(node => { node.dataset.testid = '77-unfollow'; node.textContent = '正在关注'; });
    await page.waitForFunction(() => document.querySelector('#evidence .x-follow-status')?.textContent === '我已关注 · 他：未知');
    results.push('PASS account href-only switch, switch-back, delayed old-account response and reused DOM evidence remain isolated; fresh same-account observations restore states');
    await page.locator('[data-testid="AppTabBar_Profile_Link"]').evaluate(node => node.remove());
    await page.waitForFunction(() => document.querySelectorAll('.x-follow-status').length === 0);
    assert.ok(requests.every(r => r.method === 'GET'));
    let worker = context.serviceWorkers()[0]; if (!worker) worker = await context.waitForEvent('serviceworker');
    const messages = await worker.evaluate(() => messages);
    assert.ok(messages.every(m => ['blue-friends:inline-state', 'blue-friends:inline-targets', 'blue-friends:inline-person'].includes(m.type)));
    assert.deepEqual(errors, []);
    results.push('PASS missing viewer removes labels; only explicit test GET requests and existing read-only Blue Friends messages, no follow/favorite/publish actions');
    const record = { status: 'PASS', passedGroups: results.length, realAccount: false, network: 'All requests locally fulfilled or aborted; native page-hook consumes synthetic JSON responses.', results, screenshots, errors };
    await fs.writeFile(path.join(output, 'results.json'), JSON.stringify(record, null, 2)); console.log(JSON.stringify(record, null, 2));
  } finally { await context.close(); await fs.rm(profile, { recursive: true, force: true }); await fs.rm(fixture, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
