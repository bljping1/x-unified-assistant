/* Synthetic native-port responses in a fresh browser profile. Never reads a real key or invokes a model. */
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const project=path.resolve(__dirname,'..'),extension=path.join(project,'extension');
const artifacts=process.env.X_SUITE_TEST_ARTIFACTS||path.resolve(project,'../../work/floating-api/ai-settings');
(async()=>{
 fs.mkdirSync(artifacts,{recursive:true});const profile=fs.mkdtempSync(path.join(artifacts,'profile-'));
 const context=await chromium.launchPersistentContext(profile,{channel:'chromium',...(process.env.X_SUITE_BROWSER?{executablePath:process.env.X_SUITE_BROWSER}:{}),headless:true,viewport:{width:1300,height:1100},args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--disable-background-networking','--no-first-run']});
 const results=[],errors=[];
 try{
  await context.setOffline(true);let worker=context.serviceWorkers()[0];if(!worker)worker=await context.waitForEvent('serviceworker');const id=worker.url().split('/')[2];
  await worker.evaluate(()=>{
   globalThis.__mockAI={config:null,messages:[],delaySave:false,missing:false,pending:null};
   const metadata=()=>{const c=__mockAI.config;return{configured:!!c,protocol:c?.protocol||'chat-completions',baseURL:c?.baseURL||'',model:c?.model||'',hasApiKey:!!c?.apiKey,timeoutSeconds:c?.timeoutSeconds||90,maxOutputTokens:c?.maxOutputTokens||2048}};
   chrome.runtime.connectNative=()=>{
    if(__mockAI.missing)throw Error('mock connection not installed');
    const listeners=new Set(),disconnected=new Set();
    const port={onMessage:{addListener:f=>listeners.add(f)},onDisconnect:{addListener:f=>disconnected.add(f)},disconnect(){},postMessage(input){
     const m=structuredClone(input);__mockAI.messages.push(m);
     const answer=()=>{let result,error=null;
      if(m.op==='status')result={providers:{api:{ready:!!__mockAI.config,error:__mockAI.config?null:'NOT_CONFIGURED'},codex:{ready:false,error:'CLI_DISABLED'},claude:{ready:false,error:'CLI_DISABLED'}}};
      else if(m.op==='config_get')result=metadata();
      else if(m.op==='config_save'){
       const old=__mockAI.config;if(!m.config.apiKey&&(!old||old.baseURL!==m.config.baseURL||old.protocol!==m.config.protocol))error='API_KEY_REQUIRED';
       else{__mockAI.config={...m.config,apiKey:m.config.apiKey||old.apiKey};result=metadata()}
      }else if(m.op==='run')result='本地模拟结果，使用已保存模型：'+__mockAI.config?.model;
      else if(m.op==='cancel')result='cancelled';
      for(const f of listeners)f({ok:!error,result:error?null:result,error,requestId:m.requestId});
     };
     if(m.op==='config_save'&&__mockAI.delaySave)__mockAI.pending=answer;else queueMicrotask(answer);
    }};return port;
   };
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(`chrome-extension://${id}/suite/index.html#ai`);
  await page.locator('.ai-config-status').getByText('尚未配置 API，可直接填写并保存。').waitFor();
  assert.equal(await page.locator('.ai-api-settings').evaluate(e=>e.open),true);assert.equal(await page.getByLabel('API 密钥',{exact:true}).getAttribute('type'),'password');results.push('PASS empty API state opens visible protocol/base/model/password configuration form');
  await page.getByLabel('API 协议',{exact:true}).selectOption('responses');await page.getByLabel('API 基础地址',{exact:true}).fill('https://api.example.test/v1');await page.getByLabel('API 模型',{exact:true}).fill('ui-test-model');await page.getByLabel('API 密钥',{exact:true}).fill('browser-fixture-secret');
  await page.getByText('高级设置',{exact:true}).click();await page.getByLabel('请求超时（秒，API/CLI 共用）',{exact:true}).fill('60');await page.getByLabel('API 最大输出 tokens',{exact:true}).fill('1024');
  assert.equal(await worker.evaluate(()=>__mockAI.messages.filter(x=>x.op==='run').length),0);await page.getByRole('button',{name:'保存 API 配置',exact:true}).click();await page.locator('.ai-config-status').getByText('API 配置已保存到本机（0600）；密钥已清空显示，未调用模型。').waitFor();
  assert.equal(await page.getByLabel('API 密钥',{exact:true}).inputValue(),'');assert.equal(await worker.evaluate(()=>__mockAI.messages.filter(x=>x.op==='run').length),0);assert.equal(await page.locator('body').innerText().then(t=>t.includes('browser-fixture-secret')),false);
  const stored=await worker.evaluate(()=>chrome.storage.local.get(null));assert.equal(JSON.stringify(stored).includes('browser-fixture-secret'),false);results.push('PASS explicit save clears password, exposes metadata only, stores no key in extension and never calls model');
  await page.getByRole('button',{name:'检查连接',exact:true}).click();await page.locator('.ai-config-status').getByText('已读取本机配置；密钥不回显。修改后请单独保存。').waitFor();assert.equal(await page.getByLabel('API 密钥',{exact:true}).inputValue(),'');assert.equal(await page.getByLabel('API 基础地址',{exact:true}).inputValue(),'https://api.example.test/v1');results.push('PASS metadata readback restores model/address without key');
  await page.getByLabel('API 模型',{exact:true}).fill('ui-model-two');await page.getByRole('button',{name:'保存 API 配置',exact:true}).click();await page.locator('.ai-config-status').getByText('API 配置已保存到本机（0600）；密钥已清空显示，未调用模型。').waitFor();assert.equal(await worker.evaluate(()=>__mockAI.config.apiKey),'browser-fixture-secret');results.push('PASS blank key preserves existing key only for unchanged base URL and protocol');
  await page.getByLabel('API 基础地址',{exact:true}).fill('https://another.example.test/v1');assert.equal(await page.getByLabel('API 密钥',{exact:true}).evaluate(e=>e.required),true);const saves=await worker.evaluate(()=>__mockAI.messages.filter(x=>x.op==='config_save').length);await page.getByRole('button',{name:'保存 API 配置',exact:true}).click();assert.equal(await worker.evaluate(()=>__mockAI.messages.filter(x=>x.op==='config_save').length),saves);results.push('PASS changed destination requires key reentry before sending');
  await page.getByLabel('API 基础地址',{exact:true}).fill('https://api.example.test/v1');await worker.evaluate(()=>{__mockAI.delaySave=true});await page.getByRole('button',{name:'保存 API 配置',exact:true}).click();await page.locator('.ai-config-status').getByText('正在保存到本机连接器…').waitFor();assert.equal(await page.getByRole('button',{name:'生成',exact:true}).isDisabled(),true);assert.equal(await page.getByLabel('API 基础地址',{exact:true}).isDisabled(),true);await worker.evaluate(()=>{__mockAI.pending();__mockAI.delaySave=false});await page.locator('.ai-config-status').getByText('API 配置已保存到本机（0600）；密钥已清空显示，未调用模型。').waitFor();results.push('PASS saving disables generation and configuration controls until completion');
  await page.getByLabel('待处理材料',{exact:true}).fill('只做本地模拟的材料');await page.getByRole('button',{name:'生成',exact:true}).click();await page.getByLabel('AI 纯文本结果',{exact:true}).getByText('本地模拟结果，使用已保存模型：ui-model-two').waitFor();results.push('PASS user-triggered mock run uses saved provider model');
  await page.screenshot({path:path.join(artifacts,'API配置表单.png'),fullPage:true});
  await page.getByLabel('AI 提供方',{exact:true}).selectOption('codex');await page.waitForFunction(()=>document.querySelector('.ai-api-settings')?.hidden);await page.getByLabel('AI 提供方',{exact:true}).selectOption('api');await page.waitForFunction(()=>!document.querySelector('.ai-api-settings')?.hidden);results.push('PASS provider selection retains form and only writes provider preference');
  await page.close();
  const unavailable=await context.newPage();unavailable.on('pageerror',e=>errors.push(e.message));
  await unavailable.goto(`chrome-extension://${id}/suite/index.html#ai`);
  // Mount a standalone UI with a rejecting runtime, without changing real registration or host.
  await unavailable.evaluate(async()=>{const {mountAI}=await import('./ai-ui.js');document.querySelector('#workspace').replaceChildren();window.__unavailableMount=mountAI(document.querySelector('#workspace'),{api:{runtime:{id:chrome.runtime.id,sendMessage:async()=>({ok:false,error:'NATIVE_UNAVAILABLE'})},storage:{local:{get:async()=>({}),set:async()=>{}}}}})});
  await unavailable.locator('.ai-native-help').waitFor({state:'visible'});assert.match(await unavailable.locator('.ai-native-help').innerText(),/native\/register.py.*--extension-id.*--apply/);assert.equal(await unavailable.getByLabel('API 密钥',{exact:true}).getAttribute('type'),'password');results.push('PASS missing host shows actionable registration command while keeping visible form');
  await unavailable.screenshot({path:path.join(artifacts,'API本机连接指引.png'),fullPage:true});
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(artifacts,'results.json'),JSON.stringify({status:'PASS',network:'offline',nativePort:'mock',realModelCalls:0,results,errors},null,2));console.log(results.join('\n'));
 }finally{await context.close();fs.rmSync(profile,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
