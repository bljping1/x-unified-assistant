/* Isolated MV3 regression for translating drafts. This fixture never visits the live X service. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const source = process.env.X_UA_EXTENSION || path.join(__dirname, '../extension');
const html = '<!doctype html><style>[contenteditable]{min-height:24px;white-space:pre-wrap}.editor-frame{height:32px;overflow:hidden}'
  + '[data-testid=toolBar]{display:flex;align-items:center;overflow:hidden}nav{flex:1 0 80%;min-width:0;overflow:hidden;white-space:nowrap}'
  + '.reply-modal{max-height:340px;overflow:auto}.original-post{height:760px}'
  + '.reply-footer{position:sticky;bottom:0;background:white}.toolbar-line{display:flex;width:100%}.toolbar-line [data-testid=toolBar]{width:100%}</style>'
  + '<main><form id="post"><div class="editor-frame"><div data-testid="tweetTextarea_0RichTextInputContainer">'
  + '<div contenteditable="true" data-testid="tweetTextarea_0"></div></div></div>'
  + '<div data-testid="toolBar"><nav>图片 GIF 投票 表情 计划发布 位置</nav><div><button data-testid="tweetButton">发布</button></div></div></form></main>'
  + '<script>window.setCount=0;window.sendCount=0;window.addEventListener("submit",e=>{e.preventDefault();sendCount++;});'
  + 'document.addEventListener("paste",e=>{if(!e.target.matches("[data-testid^=tweetTextarea_]"))return;'
  + 'e.preventDefault(); if(getSelection().toString()!==e.target.innerText)throw Error("Draft was not selected");'
  + 'e.target.textContent=e.clipboardData.getData("text/plain");setCount++; e.target.dispatchEvent(new Event("input",{bubbles:true}));});</script>';

const fakeTranslator = 'chrome.runtime.onMessage.addListener((message,sender,respond)=>{'
  + 'if(message.type!=="XUA_TRANSLATE_DRAFT")return false;'
  + 'const table={"谢谢你的分享。":"Thank you for sharing.","这是第二条。":"This is the second post.","你好":"Hello","这个有用。":"This is useful."};'
  + 'setTimeout(()=>respond({translations:message.paragraphs.map(text=>table[text])}),300);return true;});';

async function run() {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'xua-composer-test-'));
  const fixture = path.join(sandbox, 'extension');
  try {
    await fs.cp(source, fixture, { recursive: true });
    const manifestFile = path.join(fixture, 'manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
    assert.equal(manifest.version, '1.0.8');
    const entry = manifest.content_scripts.find(item => item.js.includes('suite/composer-translation-content.js'));
    assert.deepEqual(entry.matches, ['https://x.com/*', 'https://twitter.com/*']);
    manifest.background = { service_worker: 'test-translator.js' };
    await fs.writeFile(manifestFile, JSON.stringify(manifest));
    await fs.writeFile(path.join(fixture, 'test-translator.js'), fakeTranslator);

    const browser = await chromium.launchPersistentContext(path.join(sandbox, 'profile'), {
      executablePath: process.env.X_SUITE_BROWSER,
      headless: true,
      args: ['--disable-extensions-except=' + fixture, '--load-extension=' + fixture],
    });
    try {
      await browser.route('**/*', route => route.request().isNavigationRequest() && /^https:\/\/(?:x|twitter)\.com\//.test(route.request().url())
        ? route.fulfill({ contentType: 'text/html', body: html })
        : route.abort());
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto('https://x.com/home');

      const post = page.locator('#post');
      const editor = post.getByTestId('tweetTextarea_0');
      const translate = post.getByRole('button', { name: '中译英' });
      const undo = post.getByRole('button', { name: '恢复中文' });
      await editor.fill('Already English');
      await translate.waitFor();
      assert.equal(await translate.isDisabled(), true);
      await page.setViewportSize({ width: 320, height: 640 });
      assert.equal(await translate.evaluate(button => {
        const box = button.getBoundingClientRect();
        const visible = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        const row = button.closest('.xua-translate--footer');
        const toolbar = row?.nextElementSibling;
        return toolbar?.matches('[data-testid=toolBar]') && box.bottom <= toolbar.getBoundingClientRect().top && button.contains(visible);
      }), true);
      const original = '谢谢你的分享。 @writer #AI\n\nhttps://example.com/a?q=1';
      await editor.evaluate((node, text) => {
        node.textContent = text;
        node.dispatchEvent(new Event('input', { bubbles: true }));
      }, original);
      await translate.waitFor();
      await translate.evaluate(button => button.click());
      assert.equal(await editor.innerText(), original);
      await translate.click();
      await post.getByText('已替换为英文').waitFor();
      assert.equal(await editor.innerText(), 'Thank you for sharing. @writer #AI\n\nhttps://example.com/a?q=1');
      await undo.press('Enter');
      await post.getByText('已恢复中文').waitFor();
      assert.equal(await editor.innerText(), original);
      assert.equal(await page.evaluate(() => setCount), 2);

      await editor.fill('谢谢你的分享。');
      await translate.click();
      await editor.fill('我正在继续写。');
      await post.getByText('草稿已修改，请重新翻译。').waitFor();
      assert.equal(await editor.innerText(), '我正在继续写。');
      await editor.fill('出错');
      await translate.click();
      await post.getByText('翻译失败，请重试。').waitFor();
      assert.equal(await editor.innerText(), '出错');
      await editor.dispatchEvent('compositionstart');
      assert.equal(await translate.isDisabled(), true);
      await editor.dispatchEvent('compositionend');
      assert.equal(await translate.isEnabled(), true);

      await page.locator('main').evaluate(main => {
        main.insertAdjacentHTML('beforeend', '<section role="dialog" id="reply" class="reply-modal"><article class="original-post">原帖</article>'
          + '<div class="DraftEditor-root"><div role="textbox" contenteditable="true"></div></div>'
          + '<div class="reply-footer"><div class="toolbar-line"><div data-testid="toolBar"><nav>AI 图片 GIF 审稿 改写</nav>'
          + '<button data-testid="tweetButton">Reply</button></div></div></div></section>'
          + '<section id="dm"><textarea data-testid="dmComposerTextInput"></textarea></section>');
      });
      const reply = page.locator('#reply [role=textbox]');
      const replyButton = page.locator('#reply').getByRole('button', { name: '中译英' });
      const quote = page.getByTestId('tweetTextarea_1');
      const dm = page.getByTestId('dmComposerTextInput');
      await page.locator('#reply').evaluate(dialog => { dialog.scrollTop = dialog.scrollHeight; });
      await replyButton.waitFor();
      assert.equal(await replyButton.isDisabled(), true);
      await replyButton.evaluate(button => {
        const box = button.getBoundingClientRect();
        const dock = document.createElement('div');
        dock.id = 'fixture-overlapping-dock';
        Object.assign(dock.style, { position: 'fixed', left: (box.left - 5) + 'px', top: (box.top - 5) + 'px',
          width: (box.width + 10) + 'px', height: (box.height + 10) + 'px', zIndex: '2147483647', background: '#173842' });
        document.body.append(dock);
      });
      await page.waitForFunction(() => document.querySelector('#reply .xua-translate')?.matches(':popover-open'), null, { timeout: 7000 });
      const footer = await replyButton.evaluate(button => {
        const row = button.closest('.xua-translate--footer');
        const toolbar = row?.nextElementSibling?.querySelector('[data-testid=toolBar]');
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return { button: box.toJSON(), toolbar: toolbar?.getBoundingClientRect().toJSON(),
          clickable: button.contains(hit), hit: hit?.id || hit?.className || hit?.tagName };
      });
      assert.ok(footer.toolbar && footer.button.bottom <= footer.toolbar.top && footer.clickable, JSON.stringify(footer));
      await reply.fill('你好');
      await replyButton.click();
      await page.locator('#reply').getByText('已替换为英文').waitFor();
      assert.equal(await reply.innerText(), 'Hello');
      await page.locator('#fixture-overlapping-dock').evaluate(dock => dock.remove());
      await page.locator('main').evaluate(main => {
        main.insertAdjacentHTML('beforeend', '<section role="dialog" id="quote"><div contenteditable="true" data-testid="tweetTextarea_1"></div></section>');
      });
      await quote.fill('这是第二条。');
      await page.locator('#quote').getByRole('button', { name: '中译英' }).click();
      await page.locator('#quote').getByText('已替换为英文').waitFor();
      assert.equal(await quote.innerText(), 'This is the second post.');
      assert.equal(await reply.innerText(), 'Hello');
      await dm.fill('这个有用。');
      await page.locator('#dm').getByRole('button', { name: '中译英' }).click();
      await page.locator('#dm').getByText('已替换为英文').waitFor();
      assert.equal(await dm.inputValue(), 'This is useful.');
      assert.equal(await page.evaluate(() => sendCount), 0);
      assert.deepEqual(errors, []);

      await page.goto('https://twitter.com/compose/post');
      await page.getByTestId('tweetTextarea_0').fill('你好');
      await page.locator('#post').getByRole('button', { name: '中译英' }).waitFor();
      console.log(manifest.name + ' MV3 composer translation passed');
    } finally {
      await browser.close();
    }
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
