/* Real isolated MV3 content script + current backend; fetch is mocked in its worker. */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/Users/canghai/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.X_SIDEBAR_ARTIFACTS || path.resolve(root, '../../work/x-sidebar/sidebar-browser');
const executablePath = process.env.X_SUITE_BROWSER || '/Users/canghai/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const SIDEBAR = '#x-suite-x-hotspots-sidebar';
const sidebarMarkup = `<div class="sticky-column"><div class="inner-wrapper"><div class="search-wrapper"><form role="search"><input data-testid="SearchBox_Search_Input" aria-label="搜索" placeholder="搜索"></form></div><div id="legacy-addon-card" class="fixture-card">其他插件的旧榜单（保留）</div><section class="fixture-card native-trends">原生推荐内容</section></div></div>`;
const coexistMarkup = `<div style="min-height:3718px"><div style="position:sticky;bottom:-2849px"><div id="coexist-trending" aria-label="Trending" style="display:flex;flex-direction:column">
<div id="refreshing-card" data-refreshing-xbd-root="true" style="--xbd-top-offset:81px;margin-top:var(--xbd-top-offset);height:1600px;flex-shrink:0">Refreshing 旧榜单（合成示意，保留）</div>
<div id="xhunt-card" data-plasmo-shadow-container-autocreated="true" style="height:1000px;flex-shrink:0">XHunt 卡片（合成示意，保留）</div>
<div id="native-branch" data-plasmo-shadow-container-usesiblings="true" style="display:flex;flex-direction:column"><div id="fixed-search" style="position:fixed;top:0;width:350px;height:53px;background:white;z-index:1"><form role="search"><input data-testid="SearchBox_Search_Input" aria-label="搜索" placeholder="搜索"></form></div><section style="height:1000px">原生 Live on X（合成示意，保留）</section></div>
</div></div></div>`;
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#0f1419;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.layout{display:grid;grid-template-columns:minmax(0,620px) 350px;gap:28px;max-width:1040px;margin:0 auto;padding:12px 15px}.primary{min-width:0}.post{padding:20px;border:1px solid #ddd;margin-bottom:12px;height:240px}.sidebar{min-width:0;width:100%;display:block}.sticky-column{position:sticky;top:0;display:flex;flex-direction:column;gap:0}.search-wrapper{position:sticky;top:0;display:block;padding:0 0 4px}form{margin:0;display:flex;flex-direction:column}input{width:100%;border:1px solid #cbd4da;border-radius:999px;background:transparent;color:inherit;padding:12px 15px;font:inherit}.fixture-card{border:1px solid #cbd4da;border-radius:15px;padding:16px;margin:10px 0;background:var(--fixture-card,transparent)}button{font:32px serif!important;padding:40px!important}a{color:inherit}.nav{padding:10px;border-bottom:1px solid #ccd5dc;font-weight:700}@media(max-width:1150px){.layout{grid-template-columns:minmax(0,1fr) 320px}}@media(max-width:999px){.layout{grid-template-columns:minmax(0,1fr)}.sidebar{display:block!important}}
</style><body><div class="nav">合成 X 页面 · 无账号</div><div class="layout"><main class="primary"><h1>主页</h1>${'<article class="post">用于回归测试的合成帖子。<br>此页面不读取或操作真实账号。</article>'.repeat(5)}</main><aside data-testid="sidebarColumn" class="sidebar">${sidebarMarkup}</aside></div></body></html>`;

(async () => {
  await fs.mkdir(output, { recursive: true });
  const fixture = await fs.mkdtemp(path.join(output, 'fixture-extension-'));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'x-sidebar-profile-'));
  await fs.copyFile(path.join(root, 'extension/suite/x-hotspots-sidebar.js'), path.join(fixture, 'sidebar.js'));
  await fs.copyFile(path.join(root, 'extension/suite/x-hotspots-background.js'), path.join(fixture, 'background.js'));
  for (const name of ['growth-background.js', 'growth-core.js']) await fs.copyFile(path.join(root, 'extension/suite', name), path.join(fixture, name));
  await fs.writeFile(path.join(fixture, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'X sidebar isolated regression', version: '1.0.0', permissions: ['storage'], background: { service_worker: 'worker.js', type: 'module' }, content_scripts: [{ matches: ['https://x.com/*', 'https://twitter.com/*'], js: ['sidebar.js'], run_at: 'document_idle' }] }));
  await fs.writeFile(path.join(fixture, 'worker.js'), `import {installXHotspots} from './background.js';
import {readLocalHotposts} from './growth-background.js';
globalThis.__messages=[];globalThis.__fetches=0;globalThis.__fail=false;globalThis.__backup=false;globalThis.__now=null;
const posts=Array.from({length:30},(_,i)=>({id:String(1000+i),h:'fixture'+i,n:i===0?'<img src=x onerror=window.__pwned=1>':'作者 '+(i+1),t:i===0?'<script>window.__pwned=1</script> AI 内容安全测试，全部远端文字必须作为文本显示。':'这是第 '+(i+1)+' 条中文观察，保留源排名与简短摘要，供侧栏阅读布局回归。',v:80000-i*1700,r:9000-i*160,l:i*12,age:i===29?null:(i%12)/2,c:['ai_coding','finance','growth'][i%3]}));
globalThis.__payload={rate:posts,views:[...posts].reverse(),updated:Math.floor(Date.now()/1000)-1800};
chrome.runtime.onMessage.addListener(request=>{__messages.push(structuredClone(request));return false});
installXHotspots(chrome,{readLocal:(viewer,at)=>readLocalHotposts(chrome,viewer,at),now:()=>__now??Date.now(),fetchImpl:async url=>{const parsed=new URL(url);
  if(parsed.origin==='https://lanbuzhu.org' && parsed.pathname==='/api/open/v1/hot'){
    if(!__backup)return {ok:false,status:503};
    const sort=parsed.searchParams.get('sort');
    return {ok:true,text:async()=>JSON.stringify({sort,hours:24,rows:[{id:'980',text:'备用来源中文帖子',account:{handle:'Backup',track:'ai'},created_at:new Date(Date.now()-3600000).toISOString(),views:100,per_hour:25}]})};
  }
  if(parsed.origin!=='https://xbangdan.com'||parsed.pathname!=='/hot.json'||(parsed.searchParams.has('t')&&!/^\\d+$/.test(parsed.searchParams.get('t'))))throw Error('unexpected source URL');__fetches++;if(__fail===403)return {ok:false,status:403};if(__fail)throw Error('模拟来源离线');return {ok:true,text:async()=>JSON.stringify(__payload)}}});`);
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless: true, viewport: { width: 1440, height: 1100 }, args: [`--disable-extensions-except=${fixture}`, `--load-extension=${fixture}`, '--disable-background-networking', '--disable-component-update', '--no-first-run'] });
  const results = [], screenshots = [], errors = [];
  try {
    await context.route('**/*', route => /^https:\/\/(?:x\.com|twitter\.com)\//.test(route.request().url()) ? route.fulfill({ contentType: 'text/html', body: new URL(route.request().url()).pathname === '/coexist' ? html.replace(sidebarMarkup, coexistMarkup).replace('</style>', '.nav{display:none}.layout{padding-top:0}</style>') : html }) : route.abort());
    let worker = context.serviceWorkers()[0]; if (!worker) worker = await context.waitForEvent('serviceworker');
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto('https://x.com/home');
    const host = () => page.locator(SIDEBAR), list = () => host().locator('.xhs-list');
    await host().locator('.xhs-item').first().waitFor();
    const calls = () => worker.evaluate(() => ({ fetches: __fetches, messages: __messages }));
    const expire = () => worker.evaluate(async () => { const key = 'xSuite.hotspots.xbangdan.v1'; const value = (await chrome.storage.local.get(key))[key]; value.lastAttemptAt = Date.now() - 181000; await chrome.storage.local.set({ [key]: value }); });
    assert.equal((await calls()).fetches, 1);
    assert.equal(await host().count(), 1);
    assert.equal(await page.locator('#legacy-addon-card').innerText(), '其他插件的旧榜单（保留）');
    assert.equal(await page.evaluate(() => { const host = document.querySelector('#x-suite-x-hotspots-sidebar'), search = document.querySelector('.search-wrapper'), legacy = document.querySelector('#legacy-addon-card'); return search.nextElementSibling === host && !!(host.compareDocumentPosition(legacy) & Node.DOCUMENT_POSITION_FOLLOWING); }), true);
    // Tutti keeps its own card directly below search whenever siblings change.
    const contest = await page.evaluate(async () => {
      const search = document.querySelector('.search-wrapper');
      const board = document.querySelector('#x-suite-x-hotspots-sidebar');
      const peer = document.createElement('peacetech-tutti-sidebar');
      search.after(peer);
      let repairs = 0;
      const observer = new MutationObserver(() => {
        if (search.nextElementSibling !== peer) { repairs++; search.after(peer); }
      });
      observer.observe(search.parentElement, {childList:true});
      try {
        await new Promise(resolve => setTimeout(resolve, 1050));
        return {repairs, peerFirst:search.nextElementSibling === peer, boardStable:peer.nextElementSibling === board};
      } finally { observer.disconnect(); peer.remove(); }
    });
    assert.deepEqual(contest, {repairs:0, peerFirst:true, boardStable:true}, 'sidebar widgets must settle without competing for the first slot');
    results.push('PASS Tutti remains directly below search with zero reorder attempts across multiple observer cycles');
    assert.match(await host().evaluate(node => getComputedStyle(node).fontFamily), /system|BlinkMac|Segoe/);
    assert.ok(await host().locator('.xhs-item').count() > 20);
    assert.equal(await host().locator('img,script').count(), 0); assert.equal(await page.evaluate(() => window.__pwned), undefined);
    const linkSafety = await host().locator('.xhs-post').evaluateAll(nodes => nodes.every(node => node.target === '_blank' && node.rel === 'noopener noreferrer' && /^https:\/\/x\.com\/[^/]+\/status\/\d+$/.test(node.href)));
    assert.equal(linkSafety, true); results.push('PASS search-only sticky wrapper crossed, entire sticky column retained; card precedes old plugin/native trends without deleting them; shadow text/link isolation');
    assert.match(await host().locator('.xhs-check-time').innerText(), /最近检查/);
    assert.equal(await host().locator('.xhs-details').evaluate(node => node.open), false);
    assert.equal(await host().locator('.xhs-status').isVisible(), false);
    assert.match(await host().locator('.xhs-count').innerText(), /24小时窗口.*含1条时龄未知/);
    await host().getByRole('button', { name: 'AI', exact: true }).focus(); await page.keyboard.press('Enter');
    assert.equal(await host().getByRole('button', { name: 'AI', exact: true }).getAttribute('aria-pressed'), 'true');
    await host().getByRole('button', { name: '3小时', exact: true }).click();
    const shortCount = await host().locator('.xhs-item').count();
    await host().getByRole('button', { name: '24小时', exact: true }).click(); assert.ok(await host().locator('.xhs-item').count() > shortCount);
    await host().getByRole('button', { name: '全部', exact: true }).click();
    await host().getByRole('button', { name: '热帖榜', exact: true }).click(); assert.equal(await host().locator('.xhs-metric small').first().innerText(), '总曝光');
    await host().getByRole('button', { name: '增速榜', exact: true }).click();
    await host().getByRole('button', { name: '收起', exact: true }).focus(); await page.keyboard.press('Enter');
    assert.equal(await host().locator('#xhs-body').isVisible(), false);
    await page.keyboard.press('Enter'); assert.equal(await host().locator('#xhs-body').isVisible(), true);
    results.push('PASS trusted keyboard controls, categories, snapshot-age windows, board switch and collapsible card');
    // Timeline churn must not repeatedly repaint the ranking or steal its focus.
    await host().locator('.xhs-post').first().focus();
    await page.evaluate(() => { const shadow = document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot; window.__focused = shadow.activeElement; window.__repaints = 0; new MutationObserver(records => { window.__repaints += records.length; }).observe(shadow.querySelector('.xhs-list'), { subtree: true, childList: true, characterData: true }); for (let i=0;i<30;i++) document.querySelector('.primary').append(document.createTextNode(' ')); });
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => window.__repaints), 0);
    assert.equal(await page.evaluate(() => document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot.activeElement === window.__focused), true);
    await host().getByRole('button', { name: '刷新X中文榜' }).focus();
    // Keep injection checks above, but use clean, explicitly synthetic preview data.
    await worker.evaluate(() => { for (const [index, item] of __payload.rate.entries()) { item.n = `合成作者 ${index + 1}`; item.t = ['【合成示意】把重复的开发步骤交给工具，把判断留给自己。AI 编程工作流的一点观察。', '【合成示意】读财经信息时，先核对数据口径，再看醒目的结论。', '【合成示意】内容创作不一定需要更多热点，也可以把一个观察说明白。'][index % 3]; } });
    await expire(); await host().getByRole('button', { name: '刷新X中文榜' }).click();
    await page.waitForFunction(() => document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot.querySelector('.xhs-text')?.textContent.startsWith('【合成示意】'));
    async function shot(name) { const filename = path.join(output, name); await page.screenshot({ path: filename }); screenshots.push(filename); }
    await shot('X中文榜-1440-明亮.png');
    await page.evaluate(() => { document.body.style.backgroundColor = '#000'; document.body.style.color = '#e7e9ea'; });
    await page.waitForFunction(() => document.querySelector('#x-suite-x-hotspots-sidebar')?.dataset.theme === 'dark'); await shot('X中文榜-1440-暗色.png');
    await page.evaluate(() => { history.pushState({}, '', '/notifications'); document.querySelector('.primary h1').textContent = '通知'; document.querySelector('[data-testid="sidebarColumn"]').innerHTML = ''; });
    await host().waitFor({ state: 'detached' });
    await page.locator('[data-testid="sidebarColumn"]').evaluate((node, markup) => { node.innerHTML = markup; }, sidebarMarkup);
    await host().waitFor(); assert.equal(await host().count(), 1);
    await page.evaluate(() => { history.pushState({}, '', '/i/lists/123'); document.querySelector('.primary h1').textContent = '列表'; document.body.style.backgroundColor = '#15202b'; });
    await page.setViewportSize({ width: 1100, height: 1000 });
    await page.waitForFunction(() => document.querySelector('#x-suite-x-hotspots-sidebar')?.dataset.theme === 'dim'); await shot('X中文榜-1100-昏暗.png');
    await page.setViewportSize({ width: 390, height: 844 }); await host().waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-testid="sidebarColumn"]').isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await shot('X中文榜-390-隐藏.png');
    const beforeMissing = (await calls()).fetches;
    await page.locator('[data-testid="sidebarColumn"]').evaluate(node => node.remove());
    await page.setViewportSize({ width: 1440, height: 1100 }); await page.waitForTimeout(300); assert.equal(await host().count(), 0);
    await page.evaluate(markup => { const aside = document.createElement('aside'); aside.dataset.testid='sidebarColumn';aside.className='sidebar';aside.innerHTML=markup;document.querySelector('.layout').append(aside); }, sidebarMarkup);
    await host().waitFor(); assert.equal((await calls()).fetches, beforeMissing);
    results.push('PASS home/notifications/list SPA rebuild, missing sidebar, no duplicate or main-column fallback; 1440/1100/390 widths; light/dark/dim themes');
    await list().evaluate(node => { node.scrollTop = 250; });
    const scrollBefore = await list().evaluate(node => node.scrollTop);
    await expire(); await host().getByRole('button', { name: '刷新X中文榜' }).click();
    await page.waitForFunction(() => document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot.querySelector('.xhs-refresh').getAttribute('aria-disabled') === 'false');
    assert.ok(Math.abs(await list().evaluate(node => node.scrollTop) - scrollBefore) < 1);
    const oldText = await list().innerText();
    await worker.evaluate(() => { __fail = true; }); await expire(); await host().getByRole('button', { name: '刷新X中文榜' }).click();
    await host().locator('.xhs-status[data-error="true"]').waitFor();
    assert.equal(await list().innerText(), oldText); assert.ok(Math.abs(await list().evaluate(node => node.scrollTop) - scrollBefore) < 1);
    await worker.evaluate(() => { __fail = false; });
    results.push('PASS manual refresh keeps internal scroll; upstream error keeps existing ranking, source time and reading position');
    // Native virtual time advances the actual content-script timers without editing the shipped JS.
    const cdp = await context.newCDPSession(page); const worlds = [];
    cdp.on('Runtime.executionContextCreated', event => worlds.push(event.context)); await cdp.send('Runtime.enable');
    let world;
    for (const candidate of worlds) {
      const probe = await cdp.send('Runtime.evaluate', { contextId: candidate.id, expression: 'Boolean(globalThis.__xSuiteHotspotsSidebar)' });
      if (probe.result.value) { world = candidate; break; }
    }
    assert.ok(world, 'extension isolated world must be identifiable');
    await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
    async function advance(ms) {
      const future = await page.evaluate(delta => Date.now() + delta, ms);
      await worker.evaluate(now => { __now = now; }, future);
      // CDP advances native timers, but its Date override is not shared with the
      // extension isolated world. Align that world's clock and the worker mock.
      await cdp.send('Runtime.evaluate', { contextId: world.id, expression: `Date.now=()=>${future}` });
      const done = new Promise(resolve => cdp.once('Emulation.virtualTimeBudgetExpired', resolve));
      await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: ms, maxVirtualTimeTaskStarvationCount: 10000 }); await done;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    const fetchBeforeAuto = (await calls()).fetches;
    await host().locator('.xhs-post').nth(2).focus();
    const focusedHref = await host().locator('.xhs-post').nth(2).getAttribute('href');
    const firstId = await host().locator('.xhs-item').first().getAttribute('data-id');
    await worker.evaluate(() => { __payload.rate.reverse(); });
    await advance(181000);
    assert.ok((await calls()).fetches > fetchBeforeAuto);
    assert.equal(await page.evaluate(() => document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot.activeElement?.getAttribute('href')), focusedHref);
    assert.equal(await host().locator('.xhs-item').first().getAttribute('data-id'), firstId);
    assert.match(await host().locator('.xhs-status').innerText(), /焦点移开后更新/);
    await host().locator('.xhs-refresh').focus();
    assert.notEqual(await host().locator('.xhs-item').first().getAttribute('data-id'), firstId);
    const beforeHidden = (await calls()).fetches;
    await page.locator('[data-testid="sidebarColumn"]').evaluate(node => { node.style.display = 'none'; }); await advance(500);
    await advance(181000); assert.equal((await calls()).fetches, beforeHidden);
    await page.locator('[data-testid="sidebarColumn"]').evaluate(node => { node.style.display = 'block'; }); await advance(500);
    assert.ok((await calls()).fetches > beforeHidden);
    results.push('PASS actual 3-minute timer, focus-safe reordered auto update, CSS-hidden sidebar pauses requests, visible resume checks overdue data');
    // Headless Chromium exposes every tab as visible. Set only the isolated
    // world's visibility boundary to exercise the real visibilitychange handler.
    const beforeDocumentHidden = (await calls()).fetches;
    await cdp.send('Runtime.evaluate', { contextId: world.id, expression: `Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});document.dispatchEvent(new Event('visibilitychange'));` });
    await advance(181000); assert.equal((await calls()).fetches, beforeDocumentHidden);
    await cdp.send('Runtime.evaluate', { contextId: world.id, expression: `delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));` });
    await advance(500); assert.ok((await calls()).fetches > beforeDocumentHidden);
    results.push('PASS simulated hidden-document boundary clears timer; visibility resume performs overdue check');
    const priorSource = await host().locator('.xhs-source-time').innerText();
    const priorFetched = (await host().locator('.xhs-fetched-time').innerText()).split(' · 最近检查')[0];
    const rollback = await page.evaluate(() => Date.now() - 3600000), beforeRollback = (await calls()).fetches;
    await worker.evaluate(now => { __now = now; __fail = true; }, rollback);
    await cdp.send('Runtime.evaluate', { contextId: world.id, expression: `Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});document.dispatchEvent(new Event('visibilitychange'));Date.now=()=>${rollback};delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));` });
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.ok((await calls()).fetches > beforeRollback, 'future cached timestamps must not freeze auto refresh');
    assert.equal(await host().locator('.xhs-source-time').innerText(), priorSource);
    assert.equal((await host().locator('.xhs-fetched-time').innerText()).split(' · 最近检查')[0], priorFetched);
    assert.match(await host().locator('.xhs-status').innerText(), /时间|时钟/);
    await worker.evaluate(() => { __fail = false; }); await advance(500);
    results.push('PASS clock rollback retains verified source/fetch timestamps and old rows; future attempts cannot permanently stop refresh');
    // MAIN-world events must not provide a request channel.
    const beforeMessage = (await calls()).messages.length;
    await page.evaluate(() => { window.postMessage({ type:'X_SUITE_X_HOTSPOTS_REFRESH',force:true }, '*'); document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot.querySelector('.xhs-refresh').click(); });
    await advance(200); assert.equal((await calls()).messages.length, beforeMessage);
    await cdp.send('Runtime.evaluate', { contextId: world.id, expression: `chrome.runtime.sendMessage=async()=>{throw new Error('Extension context invalidated.')}` });
    await advance(181000); assert.equal(await host().count(), 0);
    await page.evaluate(() => document.querySelector('.primary').append(document.createTextNode('更新'))); await advance(500); assert.equal(await host().count(), 0);
    results.push('PASS untrusted page events cannot refresh; invalid extension context removes card, timer and mutation observer');
    // Native DevTools verified this sibling structure: two third-party cards
    // precede the native branch, although its search is fixed at the page top.
    await worker.evaluate(async () => { __now = null; __fail = false; __payload.updated = Math.floor(Date.now() / 1000) - 1800; await chrome.storage.local.clear(); });
    const coexist = await context.newPage(); coexist.on('pageerror', error => errors.push(error.message));
    const beforeCoexist = (await calls()).fetches;
    await coexist.goto('https://x.com/coexist');
    const coexistHost = coexist.locator(SIDEBAR);
    await coexistHost.locator('.xhs-item').first().waitFor();
    assert.equal((await calls()).fetches, beforeCoexist + 1, 'visible placement must allow its first refresh');
    const coexistGeometry = () => coexist.evaluate(() => {
      const host = document.querySelector('#x-suite-x-hotspots-sidebar'), search = document.querySelector('#fixed-search');
      return { margin: parseFloat(getComputedStyle(host).marginTop), top: host.getBoundingClientRect().top, documentTop: host.getBoundingClientRect().top + scrollY, searchBottom: search.getBoundingClientRect().bottom, height: innerHeight, position: getComputedStyle(host).position,
        order: [...document.querySelector('#coexist-trending').children].filter(node => node !== host).map(node => node.id), beforeLegacy: host.nextElementSibling?.id === 'refreshing-card', parent: host.parentElement.id };
    });
    const initialCoexist = await coexistGeometry();
    assert.deepEqual(initialCoexist.order, ['refreshing-card', 'xhunt-card', 'native-branch']);
    assert.equal(initialCoexist.beforeLegacy, true); assert.equal(initialCoexist.parent, 'coexist-trending');
    assert.equal(initialCoexist.position, 'static'); assert.equal(initialCoexist.margin, 81);
    assert.ok(initialCoexist.top >= initialCoexist.searchBottom + 12 && initialCoexist.top < initialCoexist.height);
    assert.ok((await coexistHost.locator('.xhs-item').first().boundingBox()).y < initialCoexist.height);
    await coexist.evaluate(() => { window.__coexistNodes = ['refreshing-card', 'xhunt-card', 'native-branch'].map(id => { const node = document.getElementById(id); return { node, html: node.outerHTML }; }); });
    for (const y of [250, 0, 250, 0]) {
      await coexist.evaluate(y => { window.scrollTo(0, y); for (let i = 0; i < 12; i++) document.querySelector('#coexist-trending').className = `churn-${y}-${i}`; }, y);
      await coexist.waitForTimeout(250);
      const geometry = await coexistGeometry();
      assert.equal(geometry.margin, initialCoexist.margin); assert.ok(Math.abs(geometry.documentTop - initialCoexist.documentTop) < 1);
      assert.equal(geometry.beforeLegacy, true); assert.equal(await coexistHost.count(), 1);
    }
    assert.equal(await coexist.evaluate(() => window.__coexistNodes.every(({ node, html }) => node.isConnected && node.outerHTML === html)), true, 'other cards and their styles must stay unchanged');
    assert.equal(await coexist.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const coexistShot = path.join(output, 'X中文榜-1440-旧插件共存.png'); await coexist.screenshot({ path: coexistShot }); screenshots.push(coexistShot);
    await coexist.evaluate(() => { document.querySelector('#fixed-search').style.top = '7px'; document.querySelector('#fixed-search').style.height = '70px'; document.querySelector('#refreshing-card').style.setProperty('--xbd-top-offset', '50px'); });
    await coexist.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('#x-suite-x-hotspots-sidebar')).marginTop) === 89);
    await coexist.locator('[data-testid="sidebarColumn"]').evaluate((node, markup) => { history.pushState({}, '', '/notifications'); node.innerHTML = markup; }, coexistMarkup);
    await coexistHost.waitFor(); await coexist.waitForTimeout(250);
    assert.equal((await coexistGeometry()).margin, 81); assert.equal((await coexistGeometry()).beforeLegacy, true); assert.equal(await coexistHost.count(), 1);
    results.push('PASS confirmed fixed-search/Refreshing/XHunt/native sibling layout: first-screen ranking precedes legacy cards, original DOM/style/order retained, computed top gap stable across scroll/reconcile/SPA and adapts to search geometry');
    await coexist.locator('[data-testid="sidebarColumn"]').evaluate(node => { node.innerHTML = '<div id="horizontal-branch" style="display:flex;flex-direction:row"><div id="horizontal-search" style="display:flex;flex-direction:row"><form role="search"><input data-testid="SearchBox_Search_Input" aria-label="搜索"></form></div><div id="horizontal-legacy">其他卡片</div></div>'; });
    await coexistHost.waitFor({ state: 'detached' });
    await coexist.locator('#horizontal-branch').evaluate(node => { node.style.flexDirection = 'column'; });
    await coexistHost.waitFor();
    assert.equal(await coexist.evaluate(() => document.querySelector('#horizontal-search').nextElementSibling?.id === 'x-suite-x-hotspots-sidebar' && document.querySelector('#x-suite-x-hotspots-sidebar').nextElementSibling?.id === 'horizontal-legacy'), true);
    assert.equal(await coexistHost.evaluate(node => getComputedStyle(node).marginTop), '12px');
    results.push('PASS second parent climb cannot consume a horizontal content fork; safe local column placement recovers and clears legacy top gap');
    const fixedOnly = `<div id="native-only" style="display:flex;flex-direction:column"><div id="fixed-only-search" style="position:fixed;top:8px;height:64px;width:350px;background:white;z-index:1"><form role="search"><input data-testid="SearchBox_Search_Input" placeholder="搜索"></form></div><aside id="live-module" aria-label="Live on X" style="display:flex;border:1px solid #ddd;border-radius:16px"><h2>Live on X</h2><a href="/i/spaces/fixture">直播推荐</a></aside><section id="retained-recommendation"><h2>Who to follow</h2><p>保留的其他推荐</p></section></div>`;
    await coexist.locator('[data-testid="sidebarColumn"]').evaluate((node, markup) => { window.scrollTo(0,0); node.innerHTML = markup; }, fixedOnly);
    await coexistHost.waitFor();
    await coexist.waitForFunction(() => getComputedStyle(document.querySelector('#live-module')).display === 'none');
    const gap = await coexist.evaluate(() => ({header:document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot.querySelector('.xhs-header').getBoundingClientRect().top,search:document.querySelector('#fixed-only-search').getBoundingClientRect().bottom,margin:parseFloat(document.querySelector('#x-suite-x-hotspots-sidebar').style.marginTop)}));
    assert.equal(gap.margin,84); assert.ok(gap.header >= gap.search + 12,JSON.stringify(gap));
    assert.equal(await coexist.locator('#retained-recommendation').isVisible(),true);
    assert.equal(await coexist.locator('#fixed-only-search input').isVisible(),true);
    await coexist.locator('#fixed-only-search input').fill('合成搜索'); assert.equal(await coexist.locator('#fixed-only-search input').inputValue(),'合成搜索');
    results.push('PASS standalone fixed search reserves its height without legacy extensions; X title clears search and search input remains usable');
    await coexist.locator('#live-module h2').evaluate(node => { node.textContent = 'Who to follow'; });
    await coexist.waitForFunction(() => getComputedStyle(document.querySelector('#live-module')).display === 'flex');
    await coexist.locator('#live-module h2').evaluate(node => { node.textContent = 'Live on X'; });
    await coexist.waitForFunction(() => getComputedStyle(document.querySelector('#live-module')).display === 'none');
    await coexist.setViewportSize({width:390,height:844}); await coexistHost.waitFor({state:'detached'});
    assert.equal(await coexist.locator('#live-module').evaluate(node=>node.style.display),'flex');
    await coexist.setViewportSize({width:1440,height:1100}); await coexistHost.waitFor();
    await coexist.waitForFunction(() => getComputedStyle(document.querySelector('#live-module')).display === 'none');
    const liveShot=path.join(output,'固定搜索与隐藏直播.png');await coexist.screenshot({path:liveShot});screenshots.push(liveShot);
    results.push('PASS only the sidebar Live on X module is hidden; recycled heading, narrow-screen unmount and reattach restore exact prior display');
    await coexist.close();
    await worker.evaluate(async () => {
      __fail = 403;
      const now = Date.now(), hour = 3600000;
      const [cacheKey, growthKey] = ['xSuite.hotspots.xbangdan.v1', 'xSuite.growth.v1'];
      const cached = (await chrome.storage.local.get(cacheKey))[cacheKey];
      const previous = now - 3 * 24 * hour;
      const old = { ...cached, sourceUpdatedAt: previous, fetchedAt: previous, lastAttemptAt: previous };
      const account = (author, posts) => ({ meId: '9', users: { '1': { handle: author, name: author } }, posts });
      const post = (text, views, age) => ({ a: '1', x: text, t: now - age * hour, s: now - 0.1 * hour, v: views, l: 50 });
      await chrome.storage.local.set({ [cacheKey]: old, [growthKey]: { version: 1, accounts: {
        reader: account('sample_author', {
          '901': post('近期中文帖子，曝光速度更高', 7500, 1),
          '902': post('较早中文帖子，累计曝光更高', 12000, 5),
          '903': post('过期中文帖子', 30000, 25),
          '904': post('讨论 Web3 的中文帖子', 50000, 1),
        }),
        second: account('second_author', { '905': post('第二个账号曾看到的中文帖子', 5500, 2) }),
      } } });
    });
    const fallback = await context.newPage();
    fallback.on('pageerror', error => errors.push(error.message));
    await fallback.goto('https://x.com/home');
    const fallbackHost = fallback.locator(SIDEBAR);
    await fallback.evaluate(() => {
      const link = document.createElement('a');
      link.dataset.testid = 'AppTabBar_Profile_Link'; link.href = '/reader'; document.body.prepend(link);
    });
    const source = fallbackHost.locator('.xhs-source-time');
    await fallback.waitForFunction(() => document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot.querySelector('.xhs-source-time').textContent.includes('本机观察'));
    const order = () => fallbackHost.locator('.xhs-item').evaluateAll(rows => rows.map(row => row.dataset.id));
    assert.deepEqual(await order(), ['901', '902']);
    await fallbackHost.getByRole('button', { name: '热帖榜', exact: true }).click();
    assert.deepEqual(await order(), ['902', '901']);
    await fallbackHost.getByRole('button', { name: '3小时', exact: true }).click();
    assert.deepEqual(await order(), ['901']);
    assert.equal(await fallbackHost.getByRole('link', { name: /在 X 看中文热门/ }).isVisible(), true);
    const cache = await worker.evaluate(async () => (await chrome.storage.local.get('xSuite.hotspots.xbangdan.v1'))['xSuite.hotspots.xbangdan.v1']);
    assert.match(cache.error, /HTTP 403/);
    assert.ok(cache.boards.rate.some(row => row.id === '1000'));
    assert.equal(cache.local, undefined);
    await fallback.evaluate(() => { document.querySelector('[data-testid="AppTabBar_Profile_Link"]').href = '/second'; });
    await fallbackHost.locator('.xhs-item[data-id="905"]').waitFor();
    assert.deepEqual(await order(), ['905']);
    await fallback.evaluate(() => { document.querySelector('[data-testid="AppTabBar_Profile_Link"]').href = '/no_sample'; });
    await fallbackHost.getByText(/旧快照的3小时窗口/).waitFor();
    assert.ok((await order()).includes('1000'));
    assert.ok(!(await order()).includes('905'));
    await fallback.evaluate(() => { document.querySelector('[data-testid="AppTabBar_Profile_Link"]').href = '/reader'; });
    await fallbackHost.locator('.xhs-item[data-id="901"]').waitFor();
    await worker.evaluate(() => { __backup = true; });
    await expire();
    await fallbackHost.getByRole('button', { name: '刷新X中文榜' }).click();
    await fallbackHost.getByRole('button', { name: '热度榜', exact: true }).waitFor();
    assert.match(await source.innerText(), /来源：蓝不住/);
    assert.equal(await fallbackHost.getByRole('link', { name: /完整榜单/ }).getAttribute('href'), 'https://lanbuzhu.org/data/posts');
    assert.deepEqual(await order(), ['980']);
    assert.equal(await fallbackHost.getByRole('link', { name: /话题原站/ }).count(), 0);
    await worker.evaluate(() => { __fail = false; });
    await expire();
    await fallbackHost.getByRole('button', { name: '刷新X中文榜' }).click();
    await fallback.waitForFunction(() => document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot.querySelector('.xhs-source-time').textContent.includes('来源：X榜单'));
    assert.match(await source.innerText(), /来源：X榜单/);
    assert.equal(await fallbackHost.getByRole('link', { name: /在 X 看中文热门/ }).isVisible(), false);
    results.push('PASS two failed sources use current-account observations or a labeled historical snapshot; backup heat ranking and links appear on recovery, then the primary regains priority');
    await fallback.close();
    assert.deepEqual(errors, []);
    const record = { status: 'PASS', realAccount: false, network: 'Synthetic X pages only; actual extension backend with injected mock fetch; no real account/API writes.', results, screenshots, errors };
    await fs.writeFile(path.join(output, 'results.json'), JSON.stringify(record, null, 2)); console.log(JSON.stringify(record, null, 2));
  } finally { await context.close(); await fs.rm(profile, { recursive: true, force: true }); await fs.rm(fixture, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
