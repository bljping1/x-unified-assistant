/* Isolated synthetic X page, no daily browser, credentials or external requests. */
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || '/Users/canghai/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..'), output = process.env.FLOATING_ARTIFACTS || path.resolve(root, '../../work/floating-api/toolbar-browser');
const executablePath = process.env.CHROME_TEST_EXECUTABLE || '/Users/canghai/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const KEY = 'xSuite.floatingToolbar.v1';
(async () => {
  await fs.mkdir(output, {recursive:true});
  const scripts = await Promise.all(['floating-toolbar.js','reader-content.js'].map(name => fs.readFile(path.join(root,'extension/suite',name),'utf8')));
  const css = await fs.readFile(path.join(root,'extension/suite/reader.css'),'utf8');
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}body{margin:0;font:16px/1.6 system-ui;color:#17242c;background:#fff}header{padding:20px 40px;border-bottom:1px solid #ddd}main{max-width:820px;margin:30px auto;min-height:1800px;border:1px solid #ddd;padding:25px}button{padding:40px!important;font:30px serif!important}</style><header>合成 X 页面 · 无真实账号 <a data-testid="AppTabBar_Profile_Link" href="/fixtureowner">测试账号</a></header><main><h1>右侧可拖动工具栏</h1><p>用于测试默认位置、拖动、键盘、记忆和窗口边界。</p></main></html>`;
  let stored = {}, writes = 0; const report = {checks:[], errors:[], network:'All requests fulfilled locally or aborted; synthetic account and mock extension APIs.'};
  const browser = await chromium.launch({executablePath,headless:true,args:['--disable-background-networking']});
  try {
    const context = await browser.newContext({viewport:{width:1440,height:960}});
    await context.route('**/*', route => route.request().url().startsWith('https://x.com/') ? route.fulfill({status:200,contentType:'text/html',body:html}) : route.abort());
    await context.exposeBinding('__readPrefs', (_, key) => ({[key]:structuredClone(stored[key])}));
    await context.exposeBinding('__writePrefs', (_, value) => { Object.assign(stored,structuredClone(value)); writes++; });
    await context.addInitScript(() => {
      window.__messages=[];
      window.chrome={runtime:{id:'floating-fixture', getURL:path => 'chrome-extension://floating-fixture/'+path, onMessage:{addListener(){}}, sendMessage:async message => {
        window.__messages.push(message);
        if (window.__runtimeError) throw new Error(window.__runtimeError);
        return {ok:true,settings:{}};
      }},storage:{local:{get:key=>window.__readPrefs(key),set:value=>window.__writePrefs(value)},onChanged:{addListener(){}}}};
      window.XSuiteReaderCore={settings:()=>({}),handle:value=>String(value).toLowerCase(),xUrl:value=>new URL(value,location.origin).href,extractArticle:()=>null};
    });
    await context.addInitScript(scripts[0]);
    await context.addInitScript(source => document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('script');s.textContent=source;document.body.append(s);}),scripts[1]);
    const page = await context.newPage(); page.on('pageerror',e=>report.errors.push(e.message));
    await page.goto('https://x.com/home');
    const dock=page.locator('.xsr-float'), handle=page.getByRole('button',{name:'移动 X 助手工具栏',exact:true});
    await handle.waitFor();
    await page.waitForFunction(() => {
      const dock = document.querySelector('.xsr-float');
      const rect = dock?.getBoundingClientRect();
      return dock?.shadowRoot?.querySelector('.xsr-live')?.textContent.includes('资料归属') &&
        Math.abs(rect.right - 1424) < 2 && Math.abs(rect.top + rect.height / 2 - 480) < 2;
    });
    const bounds=()=>dock.boundingBox();
    let box=await bounds();
    assert.ok(Math.abs(box.x+box.width-1424)<2); assert.ok(Math.abs(box.y+box.height/2-480)<2); assert.ok(box.width<=114);
    const buttons=await dock.locator('.body>button').evaluateAll(nodes=>nodes.map(n=>({label:n.textContent,y:n.getBoundingClientRect().y,h:n.getBoundingClientRect().height})));
    assert.deepEqual(buttons.map(x=>x.label),['X 助手','采集已加载','恢复显示','互动排名','API 设置']);
    assert.ok(buttons.every((v,i)=>v.h<45&&(!i||v.y>buttons[i-1].y))); report.checks.push('PASS right-middle vertical default, narrow width and hostile page CSS isolation');
    await page.screenshot({path:path.join(output,'悬浮工具栏-默认.png')});
    const before=await bounds(), grip=await handle.boundingBox(), previousWrites=writes;
    await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await page.mouse.down();await page.mouse.move(grip.x-350,grip.y-170,{steps:8});
    assert.equal(writes,previousWrites); await page.mouse.up();await page.waitForTimeout(80);
    const moved=await bounds();assert.ok(moved.x<before.x-300&&moved.y<before.y-100); assert.equal(writes,previousWrites+1);
    assert.equal((await page.evaluate(()=>window.__messages.filter(m=>m.type==='X_SUITE_CAPTURE'||m.type==='X_SUITE_READER_OPEN'))).length,0);
    await page.reload();await handle.waitFor();await page.waitForTimeout(120);box=await bounds();assert.ok(Math.abs(box.x-moved.x)<2&&Math.abs(box.y-moved.y)<2);
    report.checks.push('PASS pointer drag, save only on release, position restored after reload; no collection/open action from drag');
    await handle.focus();const keyBefore=await bounds();await page.keyboard.press('ArrowLeft');await page.keyboard.press('Shift+ArrowDown');box=await bounds();assert.equal(box.x,keyBefore.x-10);assert.equal(box.y,keyBefore.y+40);
    await page.keyboard.press('Home');box=await bounds();assert.ok(Math.abs(box.x+box.width-1424)<2&&Math.abs(box.y+box.height/2-480)<2);
    await page.getByRole('button',{name:'收起 X 助手工具栏'}).click();assert.equal(await dock.locator('.body').isVisible(),false);await page.waitForTimeout(80);await page.reload();await handle.waitFor();await page.waitForTimeout(120);assert.equal(await dock.locator('.body').isVisible(),false);
    await page.getByRole('button',{name:'展开 X 助手工具栏'}).click();assert.equal(await dock.locator('.body').isVisible(),true);report.checks.push('PASS keyboard movement/reset and collapse preference across reload');
    await page.setViewportSize({width:390,height:700});await page.waitForTimeout(100);
    box=await bounds();assert.ok(box.x>=8&&box.y>=8&&box.x+box.width<=382&&box.y+box.height<=692);
    const small=await handle.boundingBox();await page.mouse.move(small.x+10,small.y+10);await page.mouse.down();await page.mouse.move(1,1,{steps:5});await page.mouse.up();box=await bounds();assert.ok(box.x>=8&&box.y>=8);
    await page.setViewportSize({width:320,height:260});await page.waitForTimeout(100);box=await bounds();assert.ok(box.x+box.width<=312&&box.y+box.height<=253);
    report.checks.push('PASS narrow and short viewport boundary clamping and reachable controls');
    await page.setViewportSize({width:1440,height:960});await handle.focus();await page.keyboard.press('Home');
    await page.getByRole('button',{name:'API 设置',exact:true}).click();assert.equal(await page.evaluate(()=>window.__messages.some(m=>m.type==='X_SUITE_READER_OPEN'&&m.view==='ai')),true);
    const safeBefore=await bounds(), writeBefore=writes;
    await handle.evaluate(node=>{node.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));node.dispatchEvent(new PointerEvent('pointerdown',{pointerId:3,button:0,isPrimary:true,clientX:1,clientY:1,bubbles:true}));node.dispatchEvent(new PointerEvent('pointermove',{pointerId:3,isPrimary:true,clientX:200,clientY:200,bubbles:true}));});
    await page.waitForTimeout(80);assert.deepEqual(await bounds(),safeBefore);assert.equal(writes,writeBefore);report.checks.push('PASS direct API settings entry, synthetic page gestures rejected');
    await page.evaluate(()=>{history.pushState({},'','/i/lists/fixture');document.querySelector('main').append(document.createElement('p'));});await page.waitForTimeout(450);assert.equal(await dock.count(),1);
    await page.evaluate(()=>{window.__runtimeError='Could not establish connection. Receiving end does not exist.';});
    await page.getByRole('button',{name:'X 助手',exact:true}).click();
    await dock.getByText(/后台暂未连接.*重新加载扩展/).waitFor();
    await page.evaluate(()=>{window.__runtimeError='Extension context invalidated.';});
    await page.getByRole('button',{name:'X 助手',exact:true}).click();
    await dock.getByText(/扩展已重新加载，请刷新当前 X 页面/).waitFor();
    report.checks.push('PASS disconnected and reloaded extension contexts show different recovery instructions');
    await page.screenshot({path:path.join(output,'悬浮工具栏-竖向.png')});
    await page.evaluate(()=>{chrome.runtime.id=undefined;});await dock.waitFor({state:'detached',timeout:4000});assert.equal(report.errors.length,0);report.checks.push('PASS SPA single toolbar and invalid extension context cleanup');
    assert.ok(stored[KEY]);assert.equal(report.errors.length,0);
    await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
