/* Offline Chromium regression: every request is fulfilled locally or aborted. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/Users/canghai/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

const base = path.resolve(__dirname, '..');
const output = path.resolve(process.env.READER_UI_OUTPUT || path.join(base, '../../work/protection-24h/reader-ui'));
const executablePath = process.env.CHROME_TEST_EXECUTABLE || '/Users/canghai/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const before = process.argv.includes('--before');
const sourcePath = before ? path.join(output, 'reader-content.before.js') : path.join(base, 'extension/suite/reader-content.js');
const cssPath = before ? path.join(output, 'reader.before.css') : path.join(base, 'extension/suite/reader.css');
const controls = '<div class="native-actions" role="group" aria-label="帖子操作"><button data-testid="reply">回复</button><button data-testid="retweet">转发</button><button data-testid="like">赞</button><button data-testid="bookmark">书签</button><button aria-label="分享">分享</button></div>';
const content = (long, wrapped = false) => `<div class="author">测试作者 <span>@fixture</span></div><div data-testid="tweetText">${long ? '这是一段用于检验长帖布局的合成正文，不涉及真实账号。<br>'.repeat(20) : '短帖也应保留完整正文宽度。'}</div>${wrapped ? `<div class="native-wrapper">${controls}</div>` : controls}`;
const article = (id, long, wrapped = false) => `<article data-testid="tweet" data-post-id="${id}"><div class="tweet-shell"><div class="tweet-row"><div class="avatar">头像</div><div class="tweet-content">${content(long, wrapped)}</div></div></div></article>`;
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}body{margin:0;color:#17232c;background:white;font:15px/1.55 system-ui}nav{padding:5px 12px}main{width:100%;max-width:620px;margin:auto}article{display:flex;flex-direction:row;align-items:stretch;width:100%;padding:12px;border:1px solid #dde4ea}.tweet-shell{display:flex;flex:1 1 auto;flex-direction:column;min-width:0}.tweet-row{display:flex;flex-direction:row;min-width:0;gap:10px}.avatar{flex:0 0 38px;width:38px;height:38px;border-radius:50%;background:#e6eff7;font-size:12px;display:grid;place-items:center}.tweet-content{display:flex;flex:1 1 auto;flex-direction:column;min-width:0}.author{font-weight:600}.author span{font-weight:400;color:#627386}[data-testid=tweetText]{padding:10px 0;overflow-wrap:anywhere}.native-actions{display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:5px;min-width:0;width:100%;margin-top:8px}.native-actions button{padding:3px 0;min-width:0;border:0;border-radius:4px;background:#edf3f7;color:#26475a;font:12px/1.5 system-ui}.native-wrapper{display:flex;flex-direction:row;width:100%;min-width:0}button:focus-visible{outline:3px solid #b57700;outline-offset:2px}
</style><nav><a data-testid="AppTabBar_Profile_Link" href="/fixtureowner">测试账号</a></nav><main>${article('101', false)}${article('102', true)}${article('103', true, true)}</main>`;

async function measure(page) {
  return page.evaluate(() => [...document.querySelectorAll('article[data-testid="tweet"]')].map(article => {
    const rect = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const bar = article.querySelector('.xsr-actions');
    const column = article.querySelector('.tweet-content'), native = article.querySelector('.native-actions');
    return { id: article.dataset.postId, article: rect(article), column: rect(column), native: rect(native), bar: bar ? rect(bar) : null,
      barParent: bar?.parentElement.className, direction: bar ? getComputedStyle(bar).flexDirection : null,
      buttons: [...(bar?.querySelectorAll('button') || [])].map(node => ({ text: node.textContent, whiteSpace: getComputedStyle(node).whiteSpace, ...rect(node) })),
      overflow: article.scrollWidth - article.clientWidth, articleDirection: getComputedStyle(article).flexDirection };
  }));
}

(async () => {
  await fs.mkdir(output, { recursive: true });
  const [script, css] = await Promise.all([fs.readFile(sourcePath, 'utf8'), fs.readFile(cssPath, 'utf8')]);
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--disable-background-networking', '--disable-component-update', '--no-default-browser-check'] });
  const report = { mode: before ? 'before' : 'after', network: 'All HTTP requests are locally fulfilled or aborted; fake account and chrome API only.', layouts: [], checks: [] };
  try {
    for (const width of before ? [1280, 360] : [1280, 390, 320]) {
      const context = await browser.newContext({ viewport: { width, height: 960 } });
      await context.route('**/*', route => route.request().url() === 'https://x.com/__reader_fixture' ? route.fulfill({ status: 200, contentType: 'text/html', body: html }) : route.abort());
      const page = await context.newPage();
      await page.goto('https://x.com/__reader_fixture');
      await page.evaluate(() => {
        window.__messages = [];
        window.XSuiteReaderCore = {
          settings: value => ({ ...(value || {}) }), handle: value => String(value).replace(/^@/, '').toLowerCase(),
          xUrl: value => new URL(value, location.origin).href, count: () => null,
          extractArticle: article => ({ id: article.dataset.postId, handle: 'fixture', text: article.querySelector('[data-testid="tweetText"]')?.textContent || '', url: `https://x.com/fixture/status/${article.dataset.postId}` }),
          filterMatch: (post, settings) => settings.filterMode && post.id === '101' ? { mode: settings.filterMode, keyword: '合成测试' } : null
        };
        window.chrome = { runtime: {
          id: 'reader-layout-mock', getURL: p => `chrome-extension://reader-layout-mock/${p}`,
          onMessage: { addListener() {} }, sendMessage: async message => {
            window.__messages.push(structuredClone(message));
            if (message.type === 'X_SUITE_READER_GET') return { ok: true, settings: {}, ignored: {} };
            return { ok: true, count: message.payload?.posts.length || 0 };
          }
        }, storage: { onChanged: { addListener: fn => { window.__storageChanged = fn; } } } };
      });
      await page.addStyleTag({ content: css });
      const baseline = await measure(page);
      await page.addScriptTag({ content: script });
      await page.waitForFunction(() => document.querySelectorAll('article .xsr-actions').length === 3);
      const mounted = await measure(page);
      report.layouts.push({ width, baseline, mounted });
      await page.screenshot({ path: path.join(output, `${report.mode}-${width}.png`), fullPage: true });
      if (before) { await context.close(); continue; }
      for (let index = 0; index < mounted.length; index++) {
        const item = mounted[index];
        assert.equal(item.direction, 'row'); assert.equal(item.articleDirection, 'row');
        assert.ok(item.bar.height < 52, `toolbar is too high: ${width}/${item.id}: ${item.bar.height}`);
        assert.ok(item.buttons.every(button => button.height >= 26 && button.height < 40 && button.whiteSpace === 'nowrap'));
        assert.ok(Math.abs(item.buttons[0].top - item.buttons[1].top) < 1, 'buttons must stay in the same horizontal row');
        assert.ok(item.buttons[1].left >= item.buttons[0].right, 'buttons overlap');
        assert.ok(Math.abs(item.column.width - baseline[index].column.width) < 1, 'toolbar squeezes the post content');
        assert.ok(Math.abs(item.native.width - baseline[index].native.width) < 1, 'toolbar squeezes native controls');
        assert.ok(item.bar.top >= item.native.bottom - 1, 'toolbar overlaps native controls');
        assert.ok(item.bar.right <= item.column.right + 1 && item.bar.left >= item.column.left - 1, 'toolbar leaves content column');
        assert.ok(item.overflow <= 1, 'article overflows horizontally');
        assert.ok(item.article.height - baseline[index].article.height <= item.bar.height + 2, 'post height grows unexpectedly');
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
      const first = page.locator('article').first();
      const bookmark = first.getByRole('button', { name: '收藏', exact: true });
      await bookmark.focus();
      await page.evaluate(() => {
        window.__focusedButton = document.activeElement;
        const parent = document.querySelector('.author');
        for (let i = 0; i < 8; i++) parent.append(document.createTextNode(' '));
      });
      await page.waitForTimeout(950);
      assert.equal(await page.evaluate(() => document.activeElement === window.__focusedButton), true, 'observer refresh loses keyboard focus');
      assert.equal(await first.locator('.xsr-actions').count(), 1);
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => window.__messages.some(message => message.type === 'X_SUITE_CAPTURE' && message.payload.posts[0].id === '101' && message.payload.posts[0].bookmarked === true));
      const analyze = first.getByRole('button', { name: '分析', exact: true });
      await analyze.focus(); await page.keyboard.press('Space');
      await page.waitForFunction(() => window.__messages.some(message => message.type === 'X_SUITE_READER_OPEN' && message.view === 'insights' && message.post === '101'));
      // Rebuild the main content while retaining the article and its post ID, as React can do.
      await first.locator('.tweet-content').evaluate((node, markup) => { node.innerHTML = markup; }, content(false, true));
      await first.locator('.xsr-actions').waitFor(); assert.equal(await first.locator('.xsr-actions').count(), 1);
      assert.equal(await first.locator('.xsr-actions').evaluate(node => node.parentElement.className), 'tweet-content');
      await first.getByRole('button', { name: '收藏', exact: true }).focus(); await page.keyboard.press('Enter');
      await page.waitForFunction(() => window.__messages.filter(message => message.type === 'X_SUITE_CAPTURE' && message.payload.posts[0].bookmarked).length === 2);
      // A cloned stale bar must not become a second toolbar without working listeners.
      await first.locator('.xsr-actions').evaluate(node => node.parentElement.append(node.cloneNode(true)));
      await page.waitForFunction(() => document.querySelectorAll('article')[0].querySelectorAll('.xsr-actions').length === 1);
      // Keep collection tools available for collapsed posts, then restore the normal placement.
      await page.evaluate(() => window.__storageChanged({ 'xSuite.reader.v1': { newValue: { accounts: { fixtureowner: { settings: { filterMode: 'collapse' }, notes: {} } } } } }, 'local'));
      await first.locator('.xsr-filter-notice').waitFor();
      await first.getByRole('button', { name: '收藏', exact: true }).waitFor({ state: 'visible' });
      await first.getByRole('button', { name: '显示这条', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('article .xsr-actions')?.parentElement.className === 'tweet-content');
      // If the native tool row disappears temporarily, do not fall back to the article's flex row.
      await first.locator('.native-actions').evaluate(node => node.remove());
      await page.waitForFunction(() => document.querySelectorAll('article')[0].querySelectorAll('.xsr-actions').length === 0);
      await first.locator('.tweet-content').evaluate((node, markup) => node.insertAdjacentHTML('beforeend', markup), controls);
      await first.locator('.xsr-actions').waitFor(); assert.equal(await first.locator('.xsr-actions').count(), 1);
      // Some X layouts and the existing smoke fixture put all content directly in
      // a block/column article. It is safe to append after their direct tool row.
      await page.evaluate(markup => {
        for (const [id, display, direction] of [['201', 'block', 'row'], ['202', 'flex', 'column'], ['203', 'flow-root', 'row']]) {
          const article = document.createElement('article'); article.dataset.testid = 'tweet'; article.dataset.postId = id;
          article.style.display = display; article.style.flexDirection = direction;
          article.innerHTML = markup; document.querySelector('main').append(article);
        }
      }, content(false));
      for (const id of ['201', '202', '203']) {
        const direct = page.locator(`article[data-post-id="${id}"]`);
        await direct.locator(':scope > .xsr-actions').waitFor();
        const layout = await direct.evaluate(article => {
          const bar = article.querySelector('.xsr-actions'), native = article.querySelector('.native-actions');
          const buttons = [...bar.querySelectorAll('button')].map(node => node.getBoundingClientRect());
          return { height: bar.getBoundingClientRect().height, below: bar.getBoundingClientRect().top >= native.getBoundingClientRect().bottom,
            horizontal: Math.abs(buttons[0].top - buttons[1].top) < 1, overflow: article.scrollWidth - article.clientWidth, count: article.querySelectorAll('.xsr-actions').length };
        });
        assert.ok(layout.height < 52 && layout.below && layout.horizontal && layout.overflow <= 1);
        assert.equal(layout.count, 1);
      }
      // Never use a horizontal article as the fallback when its safe content
      // column/tool row is absent. Recover after the column is loaded later.
      await page.evaluate(() => {
        const article = document.createElement('article'); article.dataset.testid = 'tweet'; article.dataset.postId = '204';
        article.innerHTML = '<div data-testid="tweetText">原生工具栏尚未加载</div>';
        document.querySelector('main').append(article);
      });
      const delayed = page.locator('article[data-post-id="204"]');
      await page.waitForTimeout(550); assert.equal(await delayed.locator('.xsr-actions').count(), 0);
      await delayed.evaluate((article, markup) => article.insertAdjacentHTML('beforeend', markup), controls);
      await page.waitForTimeout(550); assert.equal(await delayed.locator('.xsr-actions').count(), 0, 'direct row article must not create a sidebar');
      await delayed.evaluate((article, markup) => { article.innerHTML = `<div class="tweet-content">${markup}</div>`; }, content(false));
      await delayed.locator('.tweet-content > .xsr-actions').waitFor(); assert.equal(await delayed.locator('.xsr-actions').count(), 1);
      report.checks.push({ width, keyboardBookmark: 'PASS', keyboardAnalysis: 'PASS', mutationFocus: 'PASS', reactRebuild: 'PASS', duplicateCleanup: 'PASS', collapseRestore: 'PASS', nativeRowRecovery: 'PASS', directBlockColumnFlowRoot: 'PASS', horizontalArticleDelayedRecovery: 'PASS' });
      await context.close();
    }
    await fs.writeFile(path.join(output, `${report.mode}-results.json`), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ mode: report.mode, widths: report.layouts.map(item => item.width), checks: report.checks, output }, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
