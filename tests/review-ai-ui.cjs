/* Offline MV3 regression for 发帖框「审稿」: synthetic X page, mocked background. Never posts. */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.REVIEW_AI_OUTPUT || path.join(os.tmpdir(), 'review-ai-ui');
const executablePath = process.env.X_SUITE_BROWSER || undefined;
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
body{margin:0;font:15px system-ui}main{width:600px;margin:20px auto}.composer{border:1px solid #ddd;padding:12px;margin-bottom:16px}
.editor{min-height:60px;border:1px solid #ccc;padding:8px}.tools{display:flex;align-items:center;justify-content:space-between;margin-top:8px}
[role=dialog]{position:fixed;inset:40px;background:#fff;border:1px solid #999;padding:16px;display:flex;flex-direction:column}
</style><main>
<div class="composer" id="home"><div class="editor" data-testid="tweetTextarea_0" contenteditable="true" role="textbox"></div>
<div class="tools"><div data-testid="toolBar"><div role="tablist"><button>图片</button><button>GIF</button></div></div><button data-testid="tweetButtonInline" id="send">发帖</button></div></div>
<article data-testid="tweet" id="post"><div data-testid="User-Name"><a href="/DesertCamelX">沙漠骆驼</a></div><div data-testid="tweetText">兄弟们，今天 X 又改算法了，评论权重变高。</div>
<div role="group"><button data-testid="reply" id="reply">回复</button></div></article>
</main><script>
window.sendCount=0; document.getElementById('send').addEventListener('click',()=>window.sendCount++);
document.getElementById('reply').addEventListener('click',()=>{ if(document.querySelector('[role=dialog]'))return;
 const d=document.createElement('div');d.setAttribute('role','dialog');
 d.innerHTML='<article data-testid="tweet"><div data-testid="User-Name"><a href="/DesertCamelX">沙漠骆驼</a></div><div data-testid="tweetText">兄弟们，今天 X 又改算法了，评论权重变高。</div></article><div class="editor" data-testid="tweetTextarea_0" contenteditable="true" role="textbox"></div><div class="tools"><div data-testid="toolBar"><div role="tablist"><button>图片</button></div></div><button data-testid="tweetButton" id="send2">回复</button></div>';
 document.body.append(d); d.querySelector('#send2').addEventListener('click',()=>window.sendCount++);});
</script></html>`;
const REVIEW = JSON.stringify({ verdict: '改改再发', summary: '观点清楚，但开头有点平', scores: { style: 8, hook: 4, engagement: 6, risk: 7 },
  issues: [{ level: '高', text: '“必涨粉”说得太满，改成“我试了有用”' }, { level: '低', text: '结尾可以抛个问题' }], revised: '兄弟们，评论区真的是被低估的涨粉入口😂 我试了一周有用，你们呢？' });
(async () => {
  await fs.mkdir(output, { recursive: true });
  const fixture = await fs.mkdtemp(path.join(output, 'fixture-')), profile = await fs.mkdtemp(path.join(os.tmpdir(), 'review-ai-profile-'));
  await fs.copyFile(path.join(root, 'extension/suite/review-ai.js'), path.join(fixture, 'review-ai.js'));
  await fs.writeFile(path.join(fixture, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Review AI offline', version: '1.0.0', permissions: ['storage'], background: { service_worker: 'worker.js' }, content_scripts: [{ matches: ['https://x.com/*'], js: ['review-ai.js'], run_at: 'document_idle' }] }));
  await fs.writeFile(path.join(fixture, 'worker.js'), `globalThis.messages=[];globalThis.mode='ok';
chrome.runtime.onMessage.addListener((m,s,reply)=>{messages.push({m,url:s.url,frame:s.frameId});
 if(m.type!=='X_SUITE_AI')return false;
 if(mode==='error'){reply({ok:false,error:'CLI_FAILED',requestId:m.requestId});return false;}
 const text = mode==='raw' ? '整体还行，就是开头弱了点。' : '好的，审稿结果如下：\\n' + ${JSON.stringify(REVIEW)};
 setTimeout(()=>reply({ok:true,requestId:m.requestId,result:text}),100);return true;});`);
  const context = await chromium.launchPersistentContext(profile, { executablePath, headless: true, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${fixture}`, `--load-extension=${fixture}`] });
  const results = [], errors = [];
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === 'https://x.com' ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort());
    await new Promise(r => setTimeout(r, 800));
    const worker = context.serviceWorkers().find(w => w.url().endsWith('/worker.js')) || await context.waitForEvent('serviceworker');
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://x.com/home');
    const tool = page.locator('#home [data-testid=toolBar] .xrv-tool');
    await tool.waitFor();
    results.push('PASS 发帖框工具栏出现「审稿」');

    await tool.click();
    await page.waitForFunction(() => /空的/.test(document.querySelector('.xrv-float .xrv-status')?.textContent || ''));
    assert.equal((await worker.evaluate(() => messages.filter(x => x.m.type === 'X_SUITE_AI').length)), 0);
    results.push('PASS 发帖框是空的：提示先写内容，不调用 AI');

    const editor = page.locator('#home [data-testid=tweetTextarea_0]');
    await editor.fill('兄弟们，评论区必涨粉，信我');
    await page.evaluate(() => document.querySelector('#home .xrv-tool').click());
    await page.waitForTimeout(400);
    assert.equal((await worker.evaluate(() => messages.filter(x => x.m.type === 'X_SUITE_AI').length)), 0);
    results.push('PASS 页面脚本伪造的点击被忽略，不调用 AI');

    await tool.click();
    await page.waitForFunction(() => document.querySelector('.xrv-float .xrv-badge')?.textContent === '改改再发');
    const sent = (await worker.evaluate(() => messages.filter(x => x.m.type === 'X_SUITE_AI'))).at(-1);
    assert.equal(sent.m.task, 'x_review'); assert.equal(sent.m.provider, undefined); assert.equal(sent.frame, 0);
    assert.equal(sent.m.input, '【待审稿子】\n兄弟们，评论区必涨粉，信我');
    const panelText = await page.locator('.xrv-float').innerText();
    for (const want of ['观点清楚，但开头有点平', '像我 8/10', '开头 4/10', '互动 6/10', '风险 7/10', '说得太满', '改好的一版']) assert.ok(panelText.includes(want), want);
    assert.equal(await page.locator('.xrv-score[data-bad=true]').count(), 1);
    await page.screenshot({ path: path.join(output, 'review-ai.png') });
    results.push('PASS 审稿结果：结论、四项打分（风险高标红）、问题、改好的一版都显示');

    await page.locator('.xrv-float .xrv-btn.primary').click();
    assert.equal((await editor.innerText()).trim(), '兄弟们，评论区真的是被低估的涨粉入口😂 我试了一周有用，你们呢？');
    results.push('PASS 点「替换进输入框」才改字');

    await page.locator('#reply').click();
    const dialogTool = page.locator('[role=dialog] [data-testid=toolBar] .xrv-tool');
    await dialogTool.waitFor();
    await page.locator('[role=dialog] [data-testid=tweetTextarea_0]').fill('确实，我最近评论多了涨粉明显');
    await dialogTool.click();
    await page.waitForFunction(() => document.querySelector('.xrv-float .xrv-badge')?.textContent === '改改再发' && !/审稿中/.test(document.querySelector('[role=dialog] .xrv-tool').textContent));
    const replyMsg = (await worker.evaluate(() => messages.filter(x => x.m.type === 'X_SUITE_AI'))).at(-1);
    assert.match(replyMsg.m.input, /^【待审稿子】\n确实，我最近评论多了涨粉明显\n\n【回复的原帖】\n原帖作者：@DesertCamelX/);
    results.push('PASS 回复框里审稿会带上原帖作为参照');

    await worker.evaluate(() => { mode = 'raw'; });
    await dialogTool.click();
    await page.waitForFunction(() => /格式不标准/.test(document.querySelector('.xrv-float .xrv-status')?.textContent || ''));
    assert.match(await page.locator('.xrv-float').innerText(), /开头弱了点/);
    results.push('PASS AI 没按格式回答时原话照样显示');

    await worker.evaluate(() => { mode = 'error'; });
    await dialogTool.click();
    await page.waitForFunction(() => /连接本机AI/.test(document.querySelector('.xrv-float .xrv-status')?.textContent || ''));
    results.push('PASS 本机 AI 出错时显示中文提示');

    assert.equal(await page.locator('.xrv-float .xrv-src').inputValue(), 'codex');
    await page.locator('.xrv-float .xrv-src').focus(); await page.keyboard.press('ArrowDown'); // 真实按键（脚本触发的切换会被忽略）
    await page.waitForTimeout(200);
    assert.equal((await worker.evaluate(() => chrome.storage.local.get('x-suite:ai-source:v1')))['x-suite:ai-source:v1'], 'claude');
    results.push('PASS 面板里可以切换用哪个 AI（与其他页面同步）');

    assert.equal(await page.evaluate(() => window.sendCount), 0);
    assert.deepEqual(errors, []);
    results.push('PASS 全程从未点击发送按钮，无页面错误');
    console.log(JSON.stringify({ status: 'PASS', results }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'FAIL', results, error: error.message, errors }, null, 2)); process.exitCode = 1;
  } finally { await context.close(); }
})();
