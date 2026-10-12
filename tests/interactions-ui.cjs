/* Fresh isolated extension, synthetic X pages, all network intercepted. No real account or API. */
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), extension = path.join(root, 'extension');
const artifacts = process.env.X_SUITE_TEST_ARTIFACTS || path.resolve(root, '../../work/home-interactions');
const tweet = (pid, uid, handle, extra = {}) => ({ rest_id: pid, core: { user_results: { result: { rest_id: uid, core: { screen_name: handle } } } }, legacy: { user_id_str: uid, ...extra } });
const fixture = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>body{margin:0;font-family:sans-serif}main{max-width:600px;margin:auto}article{display:flex;flex-direction:row;box-sizing:border-box;padding:12px;gap:8px;border:1px solid #ddd;width:100%}.avatar{flex:0 0 34px}.content{display:flex;flex-direction:column;min-width:0;flex:1}.header{display:flex;flex-direction:row;gap:10px}.body{white-space:pre-wrap;overflow-wrap:anywhere}nav{display:flex;flex-wrap:wrap;gap:10px;font-size:12px}[data-testid="User-Name"]{font-weight:bold;min-width:0}</style><script>window.__INITIAL_STATE__={"user":{"id_str":"1","screen_name":"alice"}}</script></head><body><nav><a data-testid="AppTabBar_Profile_Link" href="https://x.com/alice/">My profile</a><button data-testid="SideNav_AccountSwitcher_Button"><span>Alice</span><span>@alice</span></button></nav><main><article data-testid="tweet"><div class="avatar">头像</div><div class="content"><div class="header"><div data-testid="User-Name"><a href="/bob">Bob @bob</a></div><span>更多</span></div><a href="/bob/status/10"><time datetime="2026-09-28T01:00:00Z">今天</time></a><div class="body" data-testid="tweetText">本地合成帖子。\n这是用于互动标签的较长正文。\n标签应保持紧凑，不挤压正文。</div><div role="group"><button data-testid="reply">2</button><button data-testid="retweet">3</button><button data-testid="like">10</button></div></div></article></main></body></html>`;
(async () => {
 fs.mkdirSync(artifacts,{recursive:true});const profile=fs.mkdtempSync(path.join(artifacts,'profile-'));
 const context=await chromium.launchPersistentContext(profile,{channel:'chromium',...(process.env.X_SUITE_BROWSER?{executablePath:process.env.X_SUITE_BROWSER}:{}),headless:true,viewport:{width:800,height:850},args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--disable-background-networking','--no-first-run']});
 const results=[],errors=[],payloads=new Map();let releaseSlow,slowStarted,page,geometry;
 try {
  await context.setOffline(true);
  await context.route('**/*',async route=>{ const url=new URL(route.request().url());if(url.origin!=='https://x.com')return route.abort();if(url.pathname.includes('/graphql/')){const key=url.searchParams.get('case');if(key==='slow'){slowStarted?.();await new Promise(r=>releaseSlow=r)}return route.fulfill({contentType:'application/json',body:JSON.stringify({data:{tweets:payloads.get(key)||[]}})})}return route.fulfill({contentType:'text/html',body:fixture}) });
  let worker=context.serviceWorkers()[0];if(!worker)worker=await context.waitForEvent('serviceworker');
  page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));await page.goto('https://x.com/home');await page.locator('.xsi-box summary').waitFor();
  const summary=()=>page.locator('.xsi-box summary').first();
  async function emit(key,posts,endpoint='HomeTimeline'){payloads.set(key,posts);await page.evaluate(({key,endpoint})=>fetch(`/i/api/graphql/fixture/${endpoint}?case=${key}`).then(r=>r.json()),{key,endpoint})}
  async function expectCounts(outgoing,incoming){await page.waitForFunction(({outgoing,incoming})=>document.querySelector('.xsi-box summary')?.textContent===(outgoing==='未知'&&incoming==='未知'?'互动 · 暂无本机记录':`已见互动 我→他 ${outgoing} · 他→我 ${incoming}`),{outgoing,incoming},{timeout:12000})}
  await expectCounts('未知','未知');results.push('PASS absolute same-origin viewer including trailing slash reaches the shared numeric-ID probe');
  // Already-rendered navigation may precede the inline numeric identity evidence.
  await page.evaluate(()=>{document.querySelector('script:not([src])').textContent='window.__INITIAL_STATE__={}'});
  await page.waitForFunction(()=>document.querySelector('.xsi-box summary')?.textContent==='互动 · 账号信息未就绪');
  assert.match(await summary().getAttribute('title'),/数字 ID/);
  const recoveryStarted=Date.now();
  await page.evaluate(()=>{document.querySelector('script:not([src])').textContent='window.__INITIAL_STATE__={"user":{"id_str":"1","screen_name":"alice"}}'});
  await expectCounts('未知','未知');const recoveryMs=Date.now()-recoveryStarted;assert.ok(recoveryMs<2500,`identity recovery took ${recoveryMs}ms`);results.push(`PASS temporarily missing numeric identity recovers from DOM evidence in ${recoveryMs}ms, without a 10s wait`);
  // A real storage error must never be disguised as account detection in progress.
  await worker.evaluate(()=>chrome.storage.local.set({'xSuite.interactions.v1':{version:0,accounts:{}}}));
  await page.waitForFunction(()=>document.querySelector('.xsi-box summary')?.textContent==='互动 · 读取失败');
  assert.match(await summary().getAttribute('title'),/互动存储结构异常/);
  await page.screenshot({path:path.join(artifacts,'互动真实读取错误.png'),fullPage:true});
  await worker.evaluate(()=>chrome.storage.local.remove('xSuite.interactions.v1'));await expectCounts('未知','未知');results.push('PASS storage error is visible as failure with its cause, and repairing storage resumes reading');
  // A request sent before any viewer is known must not be assigned to the later viewer.
  await page.evaluate(()=>document.querySelector('[data-testid="AppTabBar_Profile_Link"]').removeAttribute('href'));
  await page.waitForFunction(()=>document.querySelector('.xsi-box summary')?.textContent==='互动 · 等待识别账号');
  payloads.set('slow',[tweet('98','2','bob',{favorited:true})]);const unknownStart=new Promise(r=>slowStarted=r);
  await page.evaluate(()=>{window.unknownViewerFixture=fetch('/i/api/graphql/fixture/HomeTimeline?case=slow').then(r=>r.json())});await unknownStart;
  await page.evaluate(()=>document.querySelector('[data-testid="AppTabBar_Profile_Link"]').setAttribute('href','https://x.com/alice/'));releaseSlow();await page.evaluate(()=>window.unknownViewerFixture);
  await expectCounts('未知','未知');await page.waitForTimeout(400);
  const unassigned=await worker.evaluate(async()=> (await chrome.storage.local.get('xSuite.interactions.v1'))['xSuite.interactions.v1']);assert.equal(unassigned,undefined);results.push('PASS response started with unknown viewer is dropped after account recognition, never backfilled');
  await emit('like',[tweet('10','2','bob',{favorited:true})]);await expectCounts('1','未知');results.push('PASS real MAIN fetch -> isolated content -> probed worker -> local storage -> compact badge');
  await emit('duplicate',[tweet('10','2','bob',{favorited:true})]);await expectCounts('1','未知');
  await emit('reply',[tweet('20','2','bob',{in_reply_to_user_id_str:'1',in_reply_to_screen_name:'alice'})]);await expectCounts('1','1');results.push('PASS duplicate dedupe, incoming exact reply and incoming likes remain unknown');
  await emit('unlike',[tweet('10','2','bob',{favorited:false})]);await expectCounts('0','1');await emit('relike',[tweet('10','2','bob',{favorited:true})]);await expectCounts('1','1');results.push('PASS explicit unlike and re-like update without count inflation');
  payloads.set('slow',[tweet('10','2','bob',{favorited:false})]);const start=new Promise(r=>slowStarted=r);await page.evaluate(()=>{window.slowFixture=fetch('/i/api/graphql/fixture/HomeTimeline?case=slow').then(r=>r.json())});await start;
  await emit('newer',[tweet('10','2','bob',{favorited:true})]);releaseSlow();await page.evaluate(()=>window.slowFixture);await page.waitForTimeout(700);await expectCounts('1','1');results.push('PASS late older response cannot overwrite newer perspective');
  await page.evaluate(()=>{history.pushState({},'', '/i/lists/12345');document.querySelector('main').append(document.createTextNode('列表'))});
  await emit('list',[tweet('30','2','bob',{favorited:true})],'ListLatestTweetsTimeline');await expectCounts('2','1');results.push('PASS /i/lists timeline response and SPA route covered');
  await page.setViewportSize({width:320,height:820});await summary().focus();await page.keyboard.press('Enter');assert.equal(await page.locator('.xsi-box').evaluate(e=>e.open),true);assert.match(await page.locator('.xsi-detail').innerText(),/对方点赞及通知历史未完整读取/);
  await page.keyboard.press('Enter');geometry=await page.locator('.xsi-box').evaluate(e=>{const r=e.getBoundingClientRect(),a=e.closest('article').getBoundingClientRect();return{height:e.querySelector('summary').getBoundingClientRect().height,right:r.right,articleRight:a.right,width:r.width,parent:e.parentElement.className}});assert.ok(geometry.height<=28&&geometry.right<=geometry.articleRight&&geometry.width<=320);results.push('PASS 320px compact <=28px summary, in content column, keyboard details');await page.screenshot({path:path.join(artifacts,'列表双向互动-320px.png'),fullPage:true});
  // The header is unsafe, but the real post body still has a safe content column.
  await page.evaluate(()=>{const a=document.querySelector('article'),name=a.querySelector('[data-testid="User-Name"]');a.prepend(name);a.querySelector('.xsi-box')?.remove()});
  await page.locator('.content > .xsi-box').waitFor();
  assert.equal(await page.locator('.xsi-box').evaluate(node=>node.nextElementSibling?.dataset.testid),'tweetText');
  assert.equal(await page.locator('article').evaluate(node=>getComputedStyle(node).flexDirection),'row');
  assert.equal(await page.locator('article').getAttribute('style'),null);
  results.push('PASS unsafe header falls back above the main body in its existing column without changing X layout');
  await page.screenshot({path:path.join(artifacts,'正文备用锚点-320px.png'),fullPage:true});
  // No safe parent: never inject into the horizontal article; class-only changes retry.
  await page.evaluate(()=>{const style=document.createElement('style');style.textContent='.content.unmountable{display:contents}';document.head.append(style);document.querySelector('.content').classList.add('unmountable')});
  await page.waitForFunction(()=>document.querySelectorAll('.xsi-box').length===0);
  await page.evaluate(()=>document.querySelector('.content').classList.remove('unmountable'));
  await page.locator('.content > .xsi-box').waitFor();
  await page.evaluate(()=>document.querySelector('.content').style.display='contents');
  await page.waitForFunction(()=>document.querySelectorAll('.xsi-box').length===0);
  await page.evaluate(()=>document.querySelector('.content').style.display='flex');
  await page.locator('.content > .xsi-box').waitFor();
  results.push('PASS class-only and style-only layout recovery retries mounting; unsafe horizontal layout remains untouched');
  // Pure same-origin absolute profile URLs and the trailing slash home route work.
  await page.evaluate(()=>{document.querySelector('article > [data-testid="User-Name"] a').href='https://x.com/bob/';history.pushState({},'', '/home/')});
  await page.waitForFunction(()=>document.querySelector('.xsi-box summary')?.getAttribute('aria-label')?.startsWith('@bob'));
  await expectCounts('2','1');results.push('PASS absolute same-origin author profile and /home/ keep the main author badge');
  // Retweet context, embedded quote names and nested quote articles must not become the main author.
  await page.setViewportSize({width:800,height:850});
  await page.evaluate(()=>{const a=document.querySelector('article'),context=document.createElement('div');context.dataset.testid='socialContext';context.innerHTML='<div data-testid="User-Name"><a href="/reposter">Reposter</a></div>';a.prepend(context);const quote=document.createElement('div');quote.dataset.testid='quoteTweet';quote.setAttribute('role','link');quote.innerHTML='<article data-testid="tweet"><div data-testid="User-Name"><a href="/quoted">Quoted author</a></div><div data-testid="tweetText">Quoted body</div></article>';document.querySelector('.content').prepend(quote)});
  await page.waitForTimeout(500);assert.equal(await page.locator('.xsi-box').count(),1);assert.match(await summary().getAttribute('aria-label'),/^@bob /);assert.equal(await page.locator('[data-testid="quoteTweet"] .xsi-box').count(),0);
  await page.evaluate(()=>document.querySelector('article > [data-testid="User-Name"]').remove());
  await page.waitForFunction(()=>document.querySelectorAll('.xsi-box').length===0);
  await page.evaluate(()=>{const header=document.createElement('div');header.dataset.testid='User-Name';header.innerHTML='<a href="https://x.com/bob">Bob @bob</a>';document.querySelector('main > article').prepend(header)});
  await page.locator('.content > .xsi-box').waitFor();assert.match(await summary().getAttribute('aria-label'),/^@bob /);
  results.push('PASS missing main author never borrows quoted or repost-context identity; nested quoted article receives no badge');
  await page.evaluate(()=>{document.querySelector('[data-testid="quoteTweet"]').remove();document.querySelector('[data-testid="socialContext"]').remove()});
  await page.evaluate(()=>{document.querySelector('.header').prepend(document.querySelector('[data-testid="User-Name"]'))});await page.locator('.xsi-box').waitFor();
  await page.evaluate(()=>{const name=document.querySelector('[data-testid="User-Name"] a');name.href='/dave';name.textContent='Dave @dave'});await page.waitForFunction(()=>document.querySelector('.xsi-box summary')?.getAttribute('aria-label')?.startsWith('@dave'));assert.match(await summary().innerText(),/暂无本机记录/);results.push('PASS reused virtual article removes prior author counts');
  await page.evaluate(()=>{document.querySelector('[data-testid="AppTabBar_Profile_Link"]').setAttribute('href','/carol');document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]').innerHTML='<span>Carol</span><span>@carol</span>';document.querySelector('script:not([src])').textContent='window.__INITIAL_STATE__={"user":{"id_str":"3","screen_name":"carol"}}';const name=document.querySelector('[data-testid="User-Name"] a');name.href='/bob';name.textContent='Bob @bob'});
  await emit('carol',[tweet('10','2','bob')]);await expectCounts('未知','未知');
  const state=await worker.evaluate(async()=>{return(await chrome.storage.local.get('xSuite.interactions.v1'))['xSuite.interactions.v1']});assert.equal(Object.keys(state.accounts).length,2);assert.ok(state.accounts['1'].events['1:2:like:10']);assert.equal(Object.values(state.accounts['3'].events).length,0);results.push('PASS fresh stable owner probe isolates account storage and clears old badge');
  payloads.set('slow',[tweet('99','2','bob',{favorited:true})]);const oldStart=new Promise(r=>slowStarted=r);await page.evaluate(()=>{window.oldAccountFixture=fetch('/i/api/graphql/fixture/HomeTimeline?case=slow').then(r=>r.json())});await oldStart;
  await page.evaluate(()=>{document.querySelector('[data-testid="AppTabBar_Profile_Link"]').setAttribute('href','/alice');document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]').innerHTML='<span>Alice</span><span>@alice</span>';document.querySelector('script:not([src])').textContent='window.__INITIAL_STATE__={"user":{"id_str":"1","screen_name":"alice"}}'});releaseSlow();await page.evaluate(()=>window.oldAccountFixture);
  await emit('after-account',[tweet('10','2','bob')],'ListLatestTweetsTimeline');await expectCounts('2','1');
  const clean=await worker.evaluate(async()=>{return(await chrome.storage.local.get('xSuite.interactions.v1'))['xSuite.interactions.v1']});assert.equal(clean.accounts['1'].events['1:2:like:99'],undefined);assert.equal(clean.accounts['3'].events['3:2:like:99'],undefined);results.push('PASS response pinned before account switch is discarded, not assigned to either current or stale owner');
  payloads.set('xhr',[tweet('40','2','bob',{in_reply_to_user_id_str:'1',in_reply_to_screen_name:'alice'})]);await page.evaluate(()=>new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('GET','/i/api/graphql/fixture/ListLatestTweetsTimeline?case=xhr');x.onload=resolve;x.onerror=reject;x.send()}));await expectCounts('2','2');results.push('PASS native XHR observation shares dedupe and list rendering path');
  // The display is home/list-only; observation coverage still includes detail/profile/search.
  await page.evaluate(()=>{history.pushState({},'', '/bob/status/10');document.querySelector('main').append(document.createTextNode('详情'))});
  await page.waitForFunction(()=>!document.querySelector('.xsi-box'));
  await emit('detail-observe',[tweet('70','2','bob',{favorited:true})],'TweetDetail');
  await worker.evaluate(async()=>{});
  await page.waitForTimeout(700);
  let detailState=await worker.evaluate(async()=> (await chrome.storage.local.get('xSuite.interactions.v1'))['xSuite.interactions.v1']);assert.ok(detailState.accounts['1'].events['1:2:like:70']);
  await page.evaluate(()=>{history.pushState({},'', '/home');document.querySelector('[data-testid="User-Name"] a').href='/alice'});
  await page.waitForFunction(()=>!document.querySelector('.xsi-box'));
  await emit('self-only',[tweet('71','2','bob',{favorited:true})],'UserTweets');await page.waitForTimeout(700);
  detailState=await worker.evaluate(async()=> (await chrome.storage.local.get('xSuite.interactions.v1'))['xSuite.interactions.v1']);assert.ok(detailState.accounts['1'].events['1:2:like:71']);
  await page.evaluate(()=>document.querySelector('[data-testid="User-Name"] a').href='/bob');await expectCounts('4','2');results.push('PASS detail route and home without a displayed peer still record supported passive observations');
  await page.setViewportSize({width:800,height:850});await page.screenshot({path:path.join(artifacts,'双向互动-账号隔离.png'),fullPage:true});
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(artifacts,'results.json'),JSON.stringify({status:'PASS',realAccount:false,network:'offline; all X responses intercepted; no external requests',results,geometry,errors},null,2));console.log(results.join('\n'));
 } catch(error) { if(page)await page.screenshot({path:path.join(artifacts,'failure.png'),fullPage:true}).catch(()=>{});fs.writeFileSync(path.join(artifacts,'results.json'),JSON.stringify({status:'FAIL',realAccount:false,results,errors,failure:error.stack},null,2));throw error;
 } finally { await context.close();fs.rmSync(profile,{recursive:true,force:true}) }
})().catch(e=>{console.error(e);process.exitCode=1});
