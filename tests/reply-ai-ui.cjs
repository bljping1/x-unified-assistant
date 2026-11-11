/* Offline MV3 regression for 「AI回复」: synthetic X page, mocked background. Never posts. */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.REPLY_AI_OUTPUT || path.join(os.tmpdir(), 'reply-ai-ui');
const executablePath = process.env.X_SUITE_BROWSER || undefined;
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
body{margin:0;font:15px system-ui}main{width:600px;margin:20px auto}article{border:1px solid #ddd;padding:12px}
[role=group]{display:flex;justify-content:space-between;align-items:center;margin-top:8px}[role=group]>div{flex:1}
[role=dialog]{position:fixed;inset:40px;background:#fff;border:1px solid #999;padding:16px;display:flex;flex-direction:column}
.editor{min-height:60px;border:1px solid #ccc;padding:8px}.tools{display:flex;align-items:center;justify-content:space-between}
</style><main>
<article data-testid="tweet" id="post"><div data-testid="User-Name"><a href="/DesertCamelX">沙漠骆驼</a></div>
<div data-testid="tweetText">兄弟姐妹们，早上好。昨天有一位兄弟在我的帖子下写了一条评论，一天就涨了200多个粉丝。</div>
<div role="group"><div><button data-testid="reply" id="reply">回复 44</button></div><div><button data-testid="retweet">转</button></div><div><button data-testid="like">赞</button></div></div></article>
</main><script>
window.sendCount=0;
window.realistic=false;
document.getElementById('reply').addEventListener('click',()=>{ if(document.querySelector('[role=dialog]'))return;
 if(window.realistic){const d=document.createElement('div');d.setAttribute('role','dialog');
  d.innerHTML='<div><a href="/tngzhyn6" role="link">唐知音</a> <span>@tngzhyn6 · 2小时</span><div lang="zh">4000路！如履薄冰！感谢各位的支持！</div></div><div class="DraftEditor-root"><div class="editor" contenteditable="true" role="textbox"></div></div><div class="tools"><div><button>图片</button></div><button id="send">回复</button></div>';
  document.body.append(d); d.querySelector('#send').addEventListener('click',()=>window.sendCount++); return;}
 const d=document.createElement('div');d.setAttribute('role','dialog');
 d.innerHTML='<article data-testid="tweet"><div data-testid="User-Name"><a href="/DesertCamelX">沙漠骆驼</a></div><div data-testid="tweetText">兄弟姐妹们，早上好。昨天有一位兄弟在我的帖子下写了一条评论，一天就涨了200多个粉丝。</div></article><div class="editor" data-testid="tweetTextarea_0" contenteditable="true" role="textbox"></div><div class="tools"><div data-testid="toolBar"><div role="tablist"><button>图片</button><button>GIF</button></div></div><button data-testid="tweetButton" id="send">Reply</button></div>';
 document.body.append(d); d.querySelector('#send').addEventListener('click',()=>window.sendCount++);});
</script></html>`;
(async () => {
  await fs.mkdir(output, { recursive: true });
  const fixture = await fs.mkdtemp(path.join(output, 'fixture-')), profile = await fs.mkdtemp(path.join(os.tmpdir(), 'reply-ai-profile-'));
  await fs.copyFile(path.join(root, 'extension/suite/reply-ai.js'), path.join(fixture, 'reply-ai.js'));
  await fs.writeFile(path.join(fixture, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Reply AI offline', version: '1.0.0', background: { service_worker: 'worker.js' }, content_scripts: [{ matches: ['https://x.com/*'], js: ['reply-ai.js'], run_at: 'document_idle' }] }));
  await fs.writeFile(path.join(fixture, 'worker.js'), `globalThis.messages=[];globalThis.mode='ok';
chrome.runtime.onMessage.addListener((m,s,reply)=>{messages.push({m,url:s.url,frame:s.frameId});
 if(m.type!=='X_SUITE_AI')return false;
 if(mode==='error'){reply({ok:false,error:'NOT_CONFIGURED',requestId:m.requestId});return false;}
 setTimeout(()=>reply({ok:true,requestId:m.requestId,result:'1. 早上好！评论区确实是被低估的涨粉入口\\n2. 认真写评论比发十条水帖有用\\n3. 想知道那条评论写了啥'}),100);return true;});`);
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless: true, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${fixture}`, `--load-extension=${fixture}`] });
  const results = [], errors = [];
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === 'https://x.com' ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort());
    await new Promise(r => setTimeout(r, 800));
    const worker = context.serviceWorkers().find(w => w.url().endsWith('/worker.js')) || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://x.com/home');
    const tl = page.locator('#post [role=group] > .xra-tl').filter({ hasText: 'AI回复' });
    await tl.waitFor();
    assert.equal(await page.evaluate(() => document.querySelector('.xra-tl').previousElementSibling.contains(document.getElementById('reply'))), true);
    results.push('PASS 时间线回复按钮旁出现「AI回复」');

    await page.evaluate(() => document.querySelector('.xra-tl').click());
    await page.waitForTimeout(500);
    assert.equal(await page.locator('[role=dialog]').count(), 0);
    assert.equal((await worker.evaluate(() => messages.length)), 0);
    results.push('PASS 页面脚本伪造的点击被忽略，不打开回复框、不调用 AI');

    await tl.click();
    const editor = page.locator('[role=dialog] [data-testid="tweetTextarea_0"]');
    await page.waitForFunction(() => document.querySelector('[role=dialog] [data-testid="tweetTextarea_0"]')?.innerText.includes('评论区确实是被低估'));
    const sent = await worker.evaluate(() => messages.filter(x => x.m.type === 'X_SUITE_AI'));
    assert.equal(sent.length, 1); assert.equal(sent[0].m.task, 'x_reply'); assert.equal(sent[0].m.provider, undefined);
    assert.match(sent[0].m.input, /@DesertCamelX/); assert.match(sent[0].m.input, /200多个粉丝/); assert.equal(sent[0].frame, 0);
    assert.equal(await page.locator('.xra-float .xra-draft').count(), 3);
    assert.equal(await page.locator('[role=dialog] [data-testid=toolBar] .xra-tool').count(), 1);
    results.push('PASS 点一下：自动打开回复框、读原帖、生成并填入第 1 条，显示 3 条备选');

    await page.locator('.xra-float .xra-draft').nth(2).click();
    assert.equal((await editor.innerText()).trim(), '想知道那条评论写了啥');
    assert.equal(await page.locator('.xra-float .xra-draft[aria-pressed=true]').innerText(), '想知道那条评论写了啥');
    results.push('PASS 点备选草稿会整段替换输入框内容');

    await editor.fill('我自己写的');
    await page.locator('[role=dialog] .xra-tool').click();
    await page.waitForFunction(() => /没覆盖/.test(document.querySelector('.xra-float .xra-status')?.textContent || ''));
    assert.equal((await editor.innerText()).trim(), '我自己写的');
    results.push('PASS 输入框已有内容时重新生成不会覆盖');

    await worker.evaluate(() => { mode = 'error'; });
    await page.locator('[role=dialog] .xra-tool').click();
    await page.waitForFunction(() => /API 设置/.test(document.querySelector('.xra-float .xra-status')?.textContent || ''));
    results.push('PASS AI 未配置时显示中文提示');

    await page.evaluate(() => document.querySelector('[role=dialog]').remove());
    await worker.evaluate(() => { mode = 'ok'; });
    await page.evaluate(() => { window.realistic = true; });
    await tl.click();
    await page.waitForFunction(() => document.querySelector('[role=dialog] [role=textbox]')?.innerText.includes('评论区确实是被低估'));
    const last = (await worker.evaluate(() => messages.filter(x => x.m.type === 'X_SUITE_AI'))).at(-1);
    assert.match(last.m.input, /200多个粉丝/);
    assert.equal(await page.locator('.xra-float:not([hidden])').count(), 1);
    results.push('PASS 回复框没有标准标记（无工具栏/无 testid）时仍能生成并填入，提示面板悬浮在屏幕下方');

    assert.equal(await page.evaluate(() => window.sendCount), 0);
    assert.deepEqual(errors, []);
    await page.screenshot({ path: path.join(output, 'reply-ai.png') });
    results.push('PASS 全程从未点击发送按钮，无页面错误');
    console.log(JSON.stringify({ status: 'PASS', results }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'FAIL', results, error: error.message, errors }, null, 2)); process.exitCode = 1;
  } finally { await context.close(); }
})();
