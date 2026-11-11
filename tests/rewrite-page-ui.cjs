/* Offline MV3 regression for X 页面里的「改写」面板: synthetic X page, mocked background. Never posts. */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.REWRITE_PAGE_OUTPUT || path.join(os.tmpdir(), 'rewrite-page-ui');
const executablePath = process.env.X_SUITE_BROWSER || undefined;
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
body{margin:0;font:15px system-ui}main{width:600px;margin:20px auto}.composer{border:1px solid #ddd;padding:12px;margin-bottom:16px}
.editor{min-height:60px;border:1px solid #ccc;padding:8px}.tools{display:flex;align-items:center;justify-content:space-between;margin-top:8px}
[role=dialog]{position:fixed;inset:40px;background:#fff;border:1px solid #999;padding:16px}article{border-bottom:1px solid #eee;padding:8px 0}
</style><nav><a href="/compose/post" data-testid="SideNav_NewTweet_Button" id="newpost">发帖</a></nav><main data-testid="primaryColumn">
<div class="composer" id="home"><div class="editor" data-testid="tweetTextarea_0" contenteditable="true" role="textbox"></div>
<div class="tools"><div data-testid="toolBar"><div role="tablist"><button>图片</button></div></div><button data-testid="tweetButtonInline" class="send">发帖</button></div></div>
<article data-testid="tweet" id="post"><div data-testid="User-Name"><a href="/DesertCamelX">沙漠骆驼</a><a href="/DesertCamelX/status/1234567890123"><time>1小时</time></a></div>
<div data-testid="tweetText">兄弟们，今天 X 又改算法了，评论权重变高。</div><div role="group"><div><button data-testid="reply">回复</button></div><div><button data-testid="like">赞</button></div></div></article>
<article data-testid="tweet" id="long"><div data-testid="User-Name"><a href="/LongWriter">长文</a><a href="/LongWriter/status/9876543210987"><time>2小时</time></a></div>
<div data-testid="tweetText">这是一篇长文的开头……</div><button data-testid="tweet-text-show-more-link">显示更多</button><div role="group"><div><button data-testid="reply">回复</button></div></div></article>
</main><script>
window.sendCount=0; document.addEventListener('click',e=>{ if(e.target.closest('.send,[data-testid=tweetButton]')) window.sendCount++; },true);
document.getElementById('newpost').addEventListener('click',e=>{ e.preventDefault(); if(document.querySelector('[role=dialog]'))return;
 const d=document.createElement('div');d.setAttribute('role','dialog');
 d.innerHTML='<div class="editor" data-testid="tweetTextarea_0" contenteditable="true" role="textbox"></div><div class="tools"><div data-testid="toolBar"><div role="tablist"><button>图片</button></div></div><button data-testid="tweetButton">发帖</button></div>';
 setTimeout(()=>document.body.append(d),200);});
</script></html>`;
(async () => {
  await fs.mkdir(output, { recursive: true });
  const fixture = await fs.mkdtemp(path.join(output, 'fixture-')), profile = await fs.mkdtemp(path.join(os.tmpdir(), 'rewrite-page-profile-'));
  const files = ['reply-ai.js', 'review-ai.js', 'rewrite-shared.js', 'rewrite-page.js'];
  for (const f of files) await fs.copyFile(path.join(root, 'extension/suite', f), path.join(fixture, f));
  await fs.writeFile(path.join(fixture, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Rewrite page offline', version: '1.0.0', permissions: ['storage'], background: { service_worker: 'worker.js' }, content_scripts: [{ matches: ['https://x.com/*'], js: files, run_at: 'document_idle' }] }));
  await fs.writeFile(path.join(fixture, 'worker.js'), `globalThis.messages=[];globalThis.mode='ok';
chrome.runtime.onMessage.addListener((m,s,reply)=>{messages.push({m,url:s.url,frame:s.frameId});
 if(m.type==='X_SUITE_TWEET_TEXT'){reply({ok:true,text:'这是一篇长文的开头……后面还有三段完整的内容，讲清楚了来龙去脉。'});return false;}
 if(m.type==='X_SUITE_OPEN_REWRITE'){reply({ok:true});return false;}
 if(m.type!=='X_SUITE_AI')return false;
 if(mode==='error'){reply({ok:false,error:'CLI_FAILED',requestId:m.requestId});return false;}
 const text = m.input.includes('我的草稿') ? '草稿改好了：评论区才是涨粉主场🔥' : '改写后的正文：\\nX 又改算法了👇\\n评论权重变高，现在多回复比多发帖有用。你试了吗？';
 setTimeout(()=>reply({ok:true,requestId:m.requestId,result:text}),100);return true;});`);
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless: true, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${fixture}`, `--load-extension=${fixture}`] });
  const results = [], errors = [];
  const ai = () => worker.evaluate(() => messages.filter(x => x.m.type === 'X_SUITE_AI'));
  let worker;
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === 'https://x.com' ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort());
    await new Promise(r => setTimeout(r, 800));
    worker = context.serviceWorkers().find(w => w.url().endsWith('/worker.js')) || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://x.com/home');
    const tl = page.locator('#post [role=group] > .xra-tl').filter({ hasText: '改写' });
    await tl.waitFor();
    const panel = page.locator('.xrw-float');

    await page.evaluate(() => [...document.querySelectorAll('.xra-tl')].find(b => b.textContent === '改写').click());
    await page.waitForTimeout(300);
    assert.equal(await panel.count(), 0);
    results.push('PASS 网页脚本伪造的点击被忽略，不弹面板');

    await tl.click();
    await panel.waitFor();
    assert.match(await panel.locator('.xrw-origin').innerText(), /^@DesertCamelX：兄弟们，今天 X 又改算法了/);
    assert.equal(await page.locator('.xrw-chip[aria-pressed=true]').innerText(), 'X爆文体');
    results.push('PASS 点时间线上的「改写」：就在当前页面弹出改写面板，带上原帖（默认 X爆文体）');

    await page.locator('.xrw-chip', { hasText: '热点快讯' }).click();
    await page.locator('.xrw-sel').selectOption('100');
    await page.locator('.xrw-extra').fill('语气轻松');
    await page.locator('.xrw-btn.primary', { hasText: '改写' }).click();
    await page.waitForFunction(() => document.querySelector('.xrw-out')?.value.startsWith('X 又改算法了'));
    assert.deepEqual((await worker.evaluate(() => chrome.storage.local.get('x-suite:rewrite-prefs:v1')))['x-suite:rewrite-prefs:v1'], { style: 'flash', length: '100', mine: true });
    let sent = (await ai()).at(-1);
    assert.equal(sent.m.task, 'x_rewrite'); assert.equal(sent.m.provider, undefined); assert.equal(sent.frame, 0);
    assert.match(sent.m.input, /^【写法】热点快讯：快讯体/); assert.match(sent.m.input, /【字数】约 100 字/); assert.match(sent.m.input, /【附加要求】语气轻松/);
    assert.match(sent.m.input, /【原文素材】\n（素材 1，@DesertCamelX 的 X 帖子）\n兄弟们，今天 X 又改算法了/);
    assert.match(await panel.locator('.xrw-meta').innerText(), /改写前 \d+ 字 → 改写后 \d+ 字 · X 计数 \d+\/280/);
    await page.screenshot({ path: path.join(output, 'rewrite-page.png') });
    results.push('PASS 选写法 / 字数 / 附加要求后改写：任务和材料正确，结果可编辑、显示字数和 X 计数');

    await page.locator('.xrw-btn', { hasText: '附原帖链接' }).click();
    assert.match(await page.locator('.xrw-out').inputValue(), /\n\nhttps:\/\/x\.com\/DesertCamelX\/status\/1234567890123$/);
    results.push('PASS 「附原帖链接」把原帖地址加在结尾');

    const home = page.locator('#home [data-testid=tweetTextarea_0]');
    await home.fill('我自己写了一半的草稿');
    await page.locator('.xrw-btn', { hasText: '填进发帖框' }).click();
    assert.equal((await home.innerText()).trim(), '我自己写了一半的草稿');
    assert.match(await panel.locator('.xrw-status').innerText(), /已经有字了/);
    await page.locator('.xrw-btn', { hasText: '再点一次覆盖' }).click();
    assert.match((await home.innerText()).trim(), /^X 又改算法了/);
    results.push('PASS 「填进发帖框」：发帖框里已有字时先提醒，再点一次才覆盖');

    await page.locator('.xrw-btn', { hasText: '配图 / 角度' }).click();
    const handoff = (await worker.evaluate(() => messages.filter(x => x.m.type === 'X_SUITE_OPEN_REWRITE'))).at(-1).m;
    assert.equal(handoff.author, 'DesertCamelX'); assert.match(handoff.result, /^X 又改算法了/);
    results.push('PASS 「配图 / 角度 →」带着原帖和改写结果去扩展页');

    await page.locator('.xrw-float label', { hasText: '按我的风格写' }).click();
    await page.locator('.xrw-btn.primary', { hasText: '重新改写' }).click();
    await page.waitForFunction(() => !/改写…/.test(document.querySelector('.xrw-status').textContent));
    assert.equal((await ai()).at(-1).m.task, 'x_rewrite_free');
    results.push('PASS 不勾「按我的风格写」时用通用写法（x_rewrite_free）');

    await page.locator('#long [role=group] > .xra-tl', { hasText: '改写' }).click();
    await page.waitForFunction(() => /已读取全文/.test(document.querySelector('.xrw-status').textContent));
    assert.match(await panel.locator('.xrw-origin').innerText(), /后面还有三段完整的内容/);
    assert.equal((await worker.evaluate(() => messages.filter(x => x.m.type === 'X_SUITE_TWEET_TEXT'))).at(-1).m.url, 'https://x.com/LongWriter/status/9876543210987');
    assert.equal(await page.locator('.xrw-out').isVisible(), false);
    results.push('PASS 时间线上只显示一半的长文：自动读取全文再改写');

    await home.fill('评论区涨粉真的有用');
    const tool = page.locator('#home [data-testid=toolBar] .xrw-tool');
    await tool.click();
    assert.match(await panel.locator('.xrw-origin').innerText(), /^你的草稿：评论区涨粉真的有用/);
    await page.locator('.xrw-btn.primary', { hasText: '改写' }).click();
    await page.waitForFunction(() => document.querySelector('.xrw-out')?.value.startsWith('草稿改好了'));
    assert.match((await ai()).at(-1).m.input, /（素材 1，我的草稿）\n评论区涨粉真的有用/);
    await page.locator('.xrw-btn', { hasText: '替换进输入框' }).click();
    assert.equal((await home.innerText()).trim(), '草稿改好了：评论区才是涨粉主场🔥');
    await page.locator('.xrw-btn', { hasText: '换回原稿' }).click();
    assert.equal((await home.innerText()).trim(), '评论区涨粉真的有用');
    results.push('PASS 发帖框工具栏的「改写」：改写自己的草稿，替换进输入框，还能换回原稿');

    await page.goto('https://x.com/DesertCamelX');
    await page.locator('#post [role=group] > .xra-tl', { hasText: '改写' }).click();
    await page.locator('.xrw-btn.primary', { hasText: '改写' }).click();
    await page.waitForFunction(() => document.querySelector('.xrw-out')?.value.length > 0);
    await page.locator('.xrw-btn', { hasText: '填进发帖框' }).click();
    await page.waitForFunction(() => /已填进发帖框/.test(document.querySelector('.xrw-status').textContent));
    assert.match((await page.locator('[role=dialog] [data-testid=tweetTextarea_0]').innerText()).trim(), /^X 又改算法了/);
    assert.equal((await home.innerText()).trim(), '');
    results.push('PASS 不在首页时「填进发帖框」会打开 X 的发帖弹窗再填（首页顶部框不动）');

    await worker.evaluate(() => { mode = 'error'; });
    await page.locator('.xrw-btn.primary', { hasText: '重新改写' }).click();
    await page.waitForFunction(() => /连接本机AI/.test(document.querySelector('.xrw-status').textContent));
    results.push('PASS 本机 AI 出错时显示中文提示');

    assert.equal(await page.evaluate(() => window.sendCount), 0);
    assert.deepEqual(errors, []);
    results.push('PASS 全程从未点击发送按钮，无页面错误');
    console.log(JSON.stringify({ status: 'PASS', results }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'FAIL', results, error: error.message, errors }, null, 2)); process.exitCode = 1;
  } finally { await context.close(); }
})();
