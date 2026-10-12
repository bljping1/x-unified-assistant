/* Offline MV3 regression: 特别关注 moved onto the .x-follow-status badge. */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/Users/canghai/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.FAVORITE_BADGE_OUTPUT || path.resolve(root, '../../work/favorite-badge-contrast');
const executablePath = process.env.X_SUITE_BROWSER || '/Users/canghai/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const name = (handle, verified = false) => `<div data-testid="User-Name" class="user-name"><div class="name-row"><a href="/${handle}"><span class="nickname">合成作者</span></a>${verified ? '<svg data-testid="icon-verified" width="18" height="18"><circle cx="9" cy="9" r="8" fill="#1d9bf0"/></svg>' : ''}</div><a href="/${handle}" class="handle">@${handle}</a></div>`;
const article = (id, handle, verified = false) => `<article data-testid="tweet" id="${id}"><div class="avatar">头像</div><div class="content">${name(handle, verified)}<div data-testid="tweetText">离线合成帖子，不涉及真实账号操作。</div><div class="actions">回复 · 转发 · 赞</div></div></article>`;
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui;color:#17232c}nav{padding:8px}main{max-width:600px;margin:auto}article{display:flex;padding:10px;gap:8px;border:1px solid #dde4ea}.avatar{flex:0 0 30px;font-size:10px}.content{flex:1;min-width:0}[data-testid=tweetText]{padding:10px 0}.user-name{display:flex;min-width:0;flex-direction:column}.name-row{display:flex;align-items:center;min-width:0}.nickname{font-weight:600;white-space:nowrap}.handle{font-size:12px;color:#637485}a{color:inherit;text-decoration:none}.actions{font-size:12px;color:#65788b}
</style><nav><a data-testid="AppTabBar_Profile_Link" href="/alice">合成观察账号</a></nav><main>${article('post-mutual', 'mutual', true)}${article('post-outgoing', 'outgoing', false)}${article('post-neither', 'neither', false)}</main></html>`;
const graphUser = (handle, relationship) => ({ core: { screen_name: handle }, relationship_perspectives: relationship });
const payload = { data: { users: [graphUser('mutual', { following: true, followed_by: true }), graphUser('outgoing', { following: true, followed_by: false }), graphUser('neither', { following: false, followed_by: false })] } };
(async () => {
  await fs.mkdir(output, { recursive: true });
  const fixture = await fs.mkdtemp(path.join(output, 'fixture-extension-')), profile = await fs.mkdtemp(path.join(os.tmpdir(), 'favorite-badge-profile-'));
  for (const file of ['content.js', 'content.css', 'relationship-parser.js', 'page-hook.js']) await fs.copyFile(path.join(root, 'extension/vendor/follow-status', file), path.join(fixture, file));
  await fs.copyFile(path.join(root, 'extension/suite/favorite-badge.js'), path.join(fixture, 'favorite-badge.js'));
  await fs.writeFile(path.join(fixture, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Offline favorite badge UI', version: '1.0.0', permissions: ['storage'], background: { service_worker: 'worker.js' }, content_scripts: [{ matches: ['https://x.com/*'], js: ['relationship-parser.js', 'page-hook.js'], world: 'MAIN', run_at: 'document_start' }, { matches: ['https://x.com/*'], js: ['content.js'], css: ['content.css'], run_at: 'document_start' }, { matches: ['https://x.com/*'], js: ['favorite-badge.js'], run_at: 'document_idle' }] }));
  await fs.writeFile(path.join(fixture, 'worker.js'), `globalThis.messages=[];let favorites=['mutual'];let failNext=false;const reply=m=>{messages.push(m);if(m.type==='blue-friends:inline-state')return{status:'ok',accountId:'acct1',unconnected:[],restricted:[],lostBlue:[],favorites:favorites.map(h=>({id:'p-'+h,handle:h}))};if(m.type==='blue-friends:inline-person'){if(failNext){failNext=false;return{status:'failed',reason:'TARGET_UNVERIFIED'}}return{status:'ok',accountId:'acct1',personId:'p-'+m.handle,handle:m.handle,name:'合成作者',favorite:favorites.includes(m.handle)}}if(m.type==='blue-friends:inline-favorite'){favorites=m.enabled?[...new Set([...favorites,m.handle])]:favorites.filter(h=>h!==m.handle);return{status:'ok',accountId:'acct1',personId:'p-'+m.handle,handle:m.handle,name:'合成作者',favorite:m.enabled}}return{status:'error'}};chrome.runtime.onMessage.addListener((m,s,respond)=>respond(reply(m)));`);
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless: true, viewport: { width: 1280, height: 1000 }, args: [`--disable-extensions-except=${fixture}`, `--load-extension=${fixture}`, '--disable-background-networking', '--disable-component-update'] });
  const results = [], screenshots = [], errors = [], requests = [];
  try {
    await context.setOffline(true);
    await context.route('**/*', async route => {
      const url = new URL(route.request().url()); requests.push({ url: url.href, method: route.request().method() });
      if (url.origin !== 'https://x.com') return route.abort();
      if (url.pathname.includes('/i/api/graphql/')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(payload) });
      return route.fulfill({ contentType: 'text/html', body: html });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://x.com/home');
    await page.waitForSelector('#post-mutual .x-follow-status');
    await page.evaluate(() => fetch('/i/api/graphql/fixture/HomeTimeline').then(r => r.json()));
    await page.waitForFunction(() => document.querySelector('#post-mutual .x-follow-status')?.textContent === '互关');
    // Saved favorite paints red with button semantics; unsaved stays neutral.
    await page.waitForFunction(() => document.querySelector('#post-mutual .x-follow-status')?.dataset.favorite === 'true');
    const initial = await page.evaluate(() => {
      const mutual = getComputedStyle(document.querySelector('#post-mutual .x-follow-status')), outgoing = getComputedStyle(document.querySelector('#post-outgoing .x-follow-status'));
      return { mutual: { background: mutual.backgroundColor, color: mutual.color, cursor: mutual.cursor }, outgoing: { background: outgoing.backgroundColor }, role: document.querySelector('#post-mutual .x-follow-status').getAttribute('role'), pressed: document.querySelector('#post-mutual .x-follow-status').getAttribute('aria-pressed') };
    });
    assert.deepEqual(initial.mutual, { background: 'rgb(180, 35, 24)', color: 'rgb(255, 255, 255)', cursor: 'pointer' });
    assert.equal(initial.role, 'button'); assert.equal(initial.pressed, 'true');
    assert.equal(await page.getAttribute('#post-outgoing .x-follow-status', 'data-favorite'), 'false');
    assert.notEqual(initial.outgoing.background, 'rgb(180, 35, 24)');
    results.push('PASS saved favorite renders the mutual badge red, clickable and pressed; unsaved badges stay neutral');
    // Clicking the badge toggles the favorite off, then back on, without navigating.
    await page.click('#post-mutual .x-follow-status');
    await page.waitForFunction(() => document.querySelector('#post-mutual .x-follow-status')?.dataset.favorite === 'false');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#post-mutual .x-follow-status')).backgroundColor), 'rgb(0, 107, 71)');
    assert.equal(await page.getAttribute('#post-mutual .x-follow-status', 'data-busy'), null);
    assert.equal(page.url(), 'https://x.com/home');
    await page.click('#post-mutual .x-follow-status');
    await page.waitForFunction(() => document.querySelector('#post-mutual .x-follow-status')?.dataset.favorite === 'true');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#post-mutual .x-follow-status')).backgroundColor), 'rgb(180, 35, 24)');
    results.push('PASS clicking 互关 toggles 特别关注 off/on with red↔green states and no link navigation');
    // Favorites can also be set from a non-mutual badge.
    await page.click('#post-outgoing .x-follow-status');
    await page.waitForFunction(() => document.querySelector('#post-outgoing .x-follow-status')?.dataset.favorite === 'true');
    await page.click('#post-outgoing .x-follow-status');
    await page.waitForFunction(() => document.querySelector('#post-outgoing .x-follow-status')?.dataset.favorite === 'false');
    results.push('PASS non-mutual relation badges support the same toggle');
    // Keyboard path: Enter operates the focused badge.
    await page.focus('#post-mutual .x-follow-status'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#post-mutual .x-follow-status')?.dataset.favorite === 'false');
    await page.focus('#post-mutual .x-follow-status'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#post-mutual .x-follow-status')?.dataset.favorite === 'true');
    results.push('PASS Enter key toggles the focused badge');
    // Verification failure surfaces a readable notice instead of mutating state.
    await page.evaluate(() => { window.__failNext = true; });
    let worker = context.serviceWorkers()[0]; if (!worker) worker = await context.waitForEvent('serviceworker');
    await worker.evaluate(() => { failNext = true; });
    await page.click('#post-neither .x-follow-status');
    await page.waitForFunction(() => /暂时无法核实此用户/.test(document.querySelector('#post-neither .x-follow-status')?.title || ''));
    assert.equal(await page.getAttribute('#post-neither .x-follow-status', 'data-favorite'), 'false');
    results.push('PASS target verification failure shows a readable notice and leaves the badge unchanged');
    // The retired Blue Friends brand button stays hidden even if still mounted.
    const hidden = await page.evaluate(() => {
      const host = document.createElement('span'); host.setAttribute('data-bf-inline', ''); host.textContent = '遗留'; document.querySelector('#post-mutual .name-row').append(host);
      return getComputedStyle(host).display;
    });
    assert.equal(hidden, 'none');
    results.push('PASS leftover [data-bf-inline] brand mounts are display:none via stylesheet');
    const messages = await worker.evaluate(() => messages);
    assert.ok(messages.every(m => ['blue-friends:inline-state', 'blue-friends:inline-person', 'blue-friends:inline-favorite'].includes(m.type)));
    assert.deepEqual(errors, []);
    assert.ok(requests.every(r => r.method === 'GET'));
    const file = path.join(output, 'favorite-badge-1280.png'); await page.screenshot({ path: file, fullPage: true }); screenshots.push(file);
    results.push('PASS only read/state message types used; no page errors; screenshots saved');
    const record = { status: 'PASS', passedGroups: results.length, realAccount: false, network: 'All requests locally fulfilled or aborted.', results, screenshots, errors };
    await fs.writeFile(path.join(output, 'results.json'), JSON.stringify(record, null, 2)); console.log(JSON.stringify(record, null, 2));
  } finally { await context.close(); await fs.rm(profile, { recursive: true, force: true }); await fs.rm(fixture, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
