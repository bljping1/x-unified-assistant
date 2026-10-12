/* Final full-extension sidebar integration in an isolated offline profile. */
const {chromium}=require('playwright');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),output=process.env.X_SUITE_TEST_ARTIFACTS||path.resolve(root,'../../work/sidebar-domestic/combined');
const markup=`<div class="native"><div class="search"><form role="search"><input aria-label="搜索" data-testid="SearchBox_Search_Input"></form></div><aside class="live"><h2>Live on X</h2><a href="/i/spaces/fixture">测试直播</a></aside><section id="keep"><h2>Who to follow</h2>保留的原生推荐</section></div>`;
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>body{margin:0;font:15px/1.5 system-ui;color:#0f1419;background:white}.layout{display:grid;grid-template-columns:minmax(0,620px) 350px;gap:30px;max-width:1000px;margin:auto}main{min-height:3000px}article{border:1px solid #ddd;padding:20px;margin-bottom:10px;height:220px}.native{display:flex;flex-direction:column}.search{position:fixed;top:0;width:350px;height:56px;z-index:1;background:white}input{box-sizing:border-box;width:100%;height:44px;border-radius:30px;border:1px solid #bbb;padding:10px}.live,#keep{border:1px solid #ddd;border-radius:16px;padding:15px;margin-top:12px}@media(max-width:999px){.layout{display:block}.sidebar{display:none}}</style><body><div class="layout"><main><h1>离线验证主页</h1>${'<article>合成内容，不涉及真实账号</article>'.repeat(10)}</main><div class="sidebar" data-testid="sidebarColumn">${markup}</div></div></body></html>`;
(async()=>{
 await fs.mkdir(output,{recursive:true});const profile=await fs.mkdtemp(path.join(output,'profile-'));
 const context=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.X_SUITE_BROWSER||'/Users/canghai/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',viewport:{width:1440,height:1200},args:[`--disable-extensions-except=${path.join(root,'extension')}`,`--load-extension=${path.join(root,'extension')}`,'--disable-background-networking']});
 let page;const results=[],errors=[];
 try{
  await context.setOffline(true);await context.route('https://x.com/**',route=>route.fulfill({contentType:'text/html',body:html}));
  let worker=context.serviceWorkers()[0];if(!worker)worker=await context.waitForEvent('serviceworker');
  await worker.evaluate(()=>{
   globalThis.fixtureRequests=[];const original=globalThis.fetch;
   globalThis.fetch=async(input,options)=>{
    const url=new URL(String(input));
    if(url.hostname==='newsnow.busiyi.world'){const id=url.searchParams.get('id');fixtureRequests.push(id);const domain={weibo:'weibo.com',zhihu:'zhihu.com',baidu:'baidu.com',douyin:'douyin.com'}[id];return new Response(JSON.stringify({id,status:'success',updatedTime:Date.now(),items:Array.from({length:30},(_,i)=>({title:`【合成${id}】第${i+1}条国内热点，验证榜单布局`,url:`https://${domain}/fixture/${i}`}))}),{headers:{'Content-Type':'application/json'}})}
    if(url.hostname==='xbangdan.com')return new Response(JSON.stringify({updated:Math.floor(Date.now()/1000),rate:Array.from({length:30},(_,i)=>({id:String(1000+i),h:'fixture',n:'合成作者',t:'中文榜合成内容，验证双卡片布局和内部滚动',v:12000,l:12,r:1200,age:1,c:'ai_coding'})),views:[{id:"2000",h:"fixture",n:"合成作者",t:"中文热帖榜合成内容",v:12000,l:12,r:1200,age:1,c:"ai_coding"}]}));
    return original(input,options);
   };
  });
  page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto('https://x.com/home');
  const host=page.locator('#x-suite-x-hotspots-sidebar'),x=host.locator('.xhs-card'),domestic=host.locator('.xds-card');
  await x.locator('.xhs-item').first().waitFor();await domestic.getByRole('heading',{name:'国内热点'}).waitFor();await domestic.locator('.xds-item').first().waitFor();
  const geometry=await host.evaluate(n=>{const a=n.shadowRoot.querySelector('.xhs-card').getBoundingClientRect(),b=n.shadowRoot.querySelector('.xds-card').getBoundingClientRect();return{xTop:a.top,xBottom:a.bottom,domesticTop:b.top,searchBottom:document.querySelector('.search').getBoundingClientRect().bottom}});
  assert.ok(geometry.xTop>=geometry.searchBottom+12);assert.ok(geometry.domesticTop>=geometry.xBottom+11);assert.equal(await page.locator('.live').isVisible(),false);assert.equal(await page.locator('#keep').isVisible(),true);
  results.push('PASS full shipped manifest mounts X then domestic cards below fixed search; only Live on X is hidden');
  assert.deepEqual(await worker.evaluate(()=>fixtureRequests),['weibo']);
  await domestic.getByRole('button',{name:'抖音',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#x-suite-x-hotspots-sidebar').shadowRoot.querySelector('.xds-link')?.textContent.includes('douyin'));
  assert.deepEqual(await worker.evaluate(()=>fixtureRequests),['weibo','douyin']);assert.equal(await x.locator('.xhs-item').count(),30);
  results.push('PASS domestic switch requests only selected platform and leaves X ranking intact');
  await x.getByRole('button',{name:'收起',exact:true}).click();assert.equal(await x.locator('#xhs-body').isVisible(),false);assert.equal(await domestic.locator('.xds-body').isVisible(),true);
  await domestic.getByRole('button',{name:'收起',exact:true}).click();await x.getByRole('button',{name:'展开',exact:true}).click();assert.equal(await x.locator('#xhs-body').isVisible(),true);assert.equal(await domestic.locator('.xds-body').isVisible(),false);
  await domestic.getByRole('button',{name:'展开',exact:true}).click();
  await domestic.locator('.xds-list').evaluate(n=>n.scrollTop=250);assert.ok(await domestic.locator('.xds-list').evaluate(n=>n.scrollTop>0));assert.equal(await x.locator('.xhs-list').evaluate(n=>n.scrollTop),0);
  results.push('PASS independent collapse and independent internal scrolling in both cards');
  await page.screenshot({path:path.join(output,'双榜单-1440.png'),fullPage:false});
  const requests=await worker.evaluate(()=>fixtureRequests.length);
  await page.evaluate(markup=>{history.pushState({},'', '/notifications');document.querySelector('[data-testid="sidebarColumn"]').innerHTML=markup},markup);
  await domestic.locator('.xds-item').first().waitFor();await page.waitForFunction(()=>getComputedStyle(document.querySelector('.live')).display==='none');assert.equal(await host.count(),1);assert.equal(await domestic.count(),1);assert.match(await domestic.locator('.xds-link').first().innerText(),/douyin/);assert.equal(await worker.evaluate(()=>fixtureRequests.length),requests);
  await page.setViewportSize({width:390,height:844});await host.waitFor({state:'detached'});assert.equal(await page.locator('.live').evaluate(n=>n.style.display),'');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  results.push('PASS SPA sidebar replacement preserves selected platform without duplicate cards or fetch; narrow unmount restores Live style');
  assert.deepEqual(errors,[]);await fs.writeFile(path.join(output,'results.json'),JSON.stringify({status:'PASS',results,geometry,errors,realAccount:false},null,2));console.log(results.join('\n'));
 }catch(e){if(page)await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});throw e}finally{await context.close();await fs.rm(profile,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
