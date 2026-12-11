// Run the shipped extension in an isolated Chromium profile with synthetic X responses.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const extension = path.resolve(__dirname, '../extension');
const now = Date.now(), stamp = n => new Date(now - n * 86400000).toUTCString();
function user(id, handle, name, bio, following, count) {
  return {__typename:'User', rest_id:id, core:{screen_name:handle, name, created_at:stamp(600)}, legacy:{followers_count:70, statuses_count:count},
    profile_bio:{description:bio}, relationship_perspectives:{following,followed_by:false}};
}
(async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),'audit-browser-'));
  const context = await chromium.launchPersistentContext(profile, {executablePath:process.env.X_SUITE_BROWSER,headless:true,
    viewport:{width:1280,height:820},args:['--disable-background-networking','--host-resolver-rules=MAP x.com ~NOTFOUND','--load-extension='+extension,'--disable-extensions-except='+extension]});
  const errors=[], requests=[], output=process.env.X_SUITE_TEST_ARTIFACTS;
  try {
    const roster=[user('10','sample_media','影像手记','原创黄推',true,80),user('11','paper_archive','旧报纸资料室','旧报刊整理',true,0),
      user('12','sunny_walk','沿途散步','散步和阅读',true,15),user('13','just_follower','其他账号','原创黄推',false,0)];
    const xhtml='<html><body><nav><a data-testid="AppTabBar_Profile_Link" href="/sample_owner">Profile</a></nav></body></html>';
    let throttleOnce=true;
    await context.route('**/*',r=>{
      const u=new URL(r.request().url());
      if(u.protocol==='chrome-extension:') return r.continue();
      if(u.origin!=='https://x.com') return r.abort();
      requests.push([r.request().method(),u.pathname]);
      if(u.pathname.endsWith('/Following')) return r.fulfill({json:{data:{users:roster}}});
      const variables=JSON.parse(u.searchParams.get('variables') || '{}');
      if(u.pathname.endsWith('/UserByScreenName')){
        const person=structuredClone(roster.find(p=>p.core.screen_name===variables.screen_name));
        person.legacy.statuses_count=4;
        if(person.rest_id==='12')person.privacy={protected:true};
        if(throttleOnce){throttleOnce=false;return r.fulfill({status:429,body:''});}
        return r.fulfill({json:{data:{user:{result:person}}}});
      }
      if(u.pathname.endsWith('/UserTweetsAndReplies')){
        const id=variables.userId;
        const itemContent={tweet_results:{result:{rest_id:'888'+id,legacy:{user_id_str:id,created_at:stamp(id==='10'?2:40),in_reply_to_status_id_str:'320'}}}};
        return r.fulfill({json:{data:{user:{result:{rest_id:id,timeline_v2:{timeline:{instructions:[{type:'TimelineAddEntries',entries:[
          {entryId:'profile-conversation-'+id,content:{items:[{item:{itemContent}}]}}
        ]}]}}}}}}});
      }
      if(u.pathname.endsWith('/with_replies')){
        const handle=u.pathname.split('/')[1], id=roster.find(p=>p.core.screen_name===handle).rest_id;
        const script='<script>Promise.all('+JSON.stringify([['UserByScreenName',{screen_name:handle}],['UserTweetsAndReplies',{userId:id}]])+'.map(([op,vars])=>fetch("/i/api/graphql/test/"+op+"?"+new URLSearchParams({variables:JSON.stringify(vars)}))))</script>';
        return r.fulfill({contentType:'text/html',body:xhtml.replace('</body>',script+'</body>')});
      }
      return r.fulfill({contentType:'text/html',body:xhtml});
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const url = worker.url().split('/src/')[0]+'/suite/index.html';
    const x=await context.newPage();
    await x.goto('https://x.com/sample_owner/following');
    await x.waitForFunction(()=>window.__xSuiteInteractionsHook);
    await x.evaluate(()=>fetch('/i/api/graphql/test/Following').then(r=>r.json()));
    const suite=await context.newPage();suite.on('pageerror',e=>errors.push(e.message));
    await suite.goto(url+'#overview');
    await suite.evaluate(async now=>{
      const {openDatabase}=await import('../src/storage/database.js');
      const {mergeListObservations}=await import('../src/core/merge-list-observations.js');
      const db=await openDatabase(),at=now-7*86400000;
      const owner={accountId:'1',handle:'sample_owner',identityStatus:'resolved'};
      await chrome.storage.local.set({'blue-friends:last-profile':{profile:owner},'blue-friends:profile:1':{profile:owner}});
      try{
        const people=[['10','sample_media','影像手记',true],['11','paper_archive','旧报纸资料室',false]];
        await db.mutate('1',a=>mergeListObservations(a,people.map(([id,handle,name,mutual])=>({
          id,handle,name,outgoing:'yes',incoming:mutual?'yes':'no',observedAt:at,
          relationEvidence:{kind:'following-response-v1',following:true,followedBy:mutual,observedAt:at}
        }))));
      }finally{db.close();}
    },now);
    const frame=suite.frameLocator('iframe.embedded');
    await suite.getByRole('link',{name:'体检我的关注'}).click();
    await frame.getByText('影像手记',{exact:true}).waitFor();
    const rows=frame.locator('.audit-row');
    assert.match(await frame.locator('.audit-status').innerText(),/@sample_owner 已记录 3 个/);
    assert.equal(await rows.first().getByRole('link',{name:/核对/}).getAttribute('href'),'https://x.com/i/user/10');
    assert.equal(await frame.getByRole('link',{name:'去 X 查看关注列表'}).getAttribute('href'),'https://x.com/sample_owner/following');
    assert.match(await rows.first().innerText(),/简介含「原创黄推」/);
    const search = new URL(await rows.last().getByRole('link',{name:'查近 90 天发言'}).getAttribute('href'));
    assert.equal(search.searchParams.get('q'), 'from:paper_archive since:' + new Date(now-90*86400000).toISOString().slice(0,10));
    // Referral uses the stable account ID and performs no remote relationship write.
    const popup=suite.waitForEvent('popup');
    await rows.first().getByRole('link',{name:/核对/}).click();
    const target=await popup;await target.waitForLoadState();assert.equal(target.url(),'https://x.com/i/user/10');await target.close();
    if(output){await fs.mkdir(output,{recursive:true});await suite.screenshot({path:path.join(output,'关注体检-桌面.png')});}
    await frame.getByRole('button',{name:/^疑似长期停更/}).click();
    await frame.locator('.audit-row').nth(1).waitFor({state:'detached'});
    assert.match(await rows.first().innerText(),/旧报纸资料室/);
    await frame.getByRole('button',{name:/^活跃度未知/}).click();
    await frame.getByText('沿途散步',{exact:true}).waitFor();
    await frame.getByRole('button',{name:/^待复核/}).click();
    for(const width of [390,320]){
      await suite.setViewportSize({width,height:844});
      assert.equal(await suite.locator('#view-picker').isVisible(),true);
      assert.equal(await suite.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await frame.getByRole('link',{name:'粉丝体检',exact:true}).click();await frame.locator('.fs').waitFor();
      await frame.getByRole('link',{name:'关注体检',exact:true}).click();await frame.getByText('影像手记',{exact:true}).waitFor();
      if(output && width===390) await suite.screenshot({path:path.join(output,'关注体检-窄屏.png')});
    }
    await frame.getByRole('button',{name:'选择本页'}).click();
    await frame.getByRole('button',{name:'预览批量取关'}).click();
    const dialog=frame.locator('#cleanup-preview');
    await dialog.waitFor();
    assert.match(await dialog.innerText(),/已选 2 人，其中 1 人与你互关/);
    assert.match(await dialog.innerText(),/原创黄推/);
    await dialog.getByRole('button',{name:'关闭预览'}).click();
    const ledger=await worker.evaluate(async()=>Object.values(await chrome.storage.local.get('blue-friends:cleanup-tasks:v1'))[0]);
    assert.equal(ledger?.tasks?.length || 0,0);
    await frame.getByRole('link',{name:'关注体检',exact:true}).click();
    await frame.getByText('影像手记',{exact:true}).waitFor();
    // Attach the fixture network router before an extension-created tab navigates.
    await worker.evaluate(()=>{
      const create=chrome.tabs.create.bind(chrome.tabs);
      chrome.tabs.create=async options=>{
        if (!options.url?.endsWith('/with_replies')) return create(options);
        const tab=await create({...options,url:'about:blank'});
        await new Promise(r=>setTimeout(r,250));
        return chrome.tabs.update(tab.id,{url:options.url});
      };
    });
    await frame.getByRole('button',{name:'检测近 30 天未发帖',exact:true}).click();
    await frame.getByText(/X 已限制读取频率/).waitFor();
    await frame.getByRole('button',{name:'继续检测近 30 天未发帖'}).click();
    await frame.getByText(/已检测 1\/3/).first().waitFor();
    await frame.getByRole('button',{name:'暂停检测'}).click();
    await frame.getByRole('button',{name:'继续检测近 30 天未发帖'}).waitFor();
    await frame.getByRole('link',{name:'粉丝体检',exact:true}).click();
    await frame.getByRole('link',{name:'关注体检',exact:true}).click();
    await frame.getByRole('button',{name:'继续检测近 30 天未发帖'}).click();
    await frame.getByText(/已检测 3\/3 · 未见发帖 1 · 有发帖 1 · 未能判断 1/).waitFor();
    await frame.getByRole('button',{name:/^近 30 天未见发帖/}).click();
    await frame.getByText('旧报纸资料室',{exact:true}).waitFor();
    assert.equal(await rows.count(),1);
    await frame.getByRole('button',{name:/^本次未能判断/}).click();
    await frame.getByText('沿途散步',{exact:true}).waitFor();
    await frame.getByRole('button',{name:/^待复核/}).click();
    roster[0].relationship_perspectives.following=false;
    await x.evaluate(()=>fetch('/i/api/graphql/test/Following').then(r=>r.json()));
    await frame.locator('.audit-row').nth(1).waitFor({state:'detached'});
    await frame.getByRole('button',{name:'刷新',exact:true}).click();
    await frame.getByText('旧报纸资料室',{exact:true}).waitFor();
    await frame.getByText(/已记录 2 个关注账号/).waitFor();
    assert.equal(await rows.first().locator('strong').innerText(),'旧报纸资料室');
    assert.deepEqual(errors,[]);assert.equal(requests.some(([method])=>method!=='GET'),false);
    console.log('PASS · 关注名单与筛选、批量预览、30 天发帖检测、限流暂停、跨页面继续、私密账号、390/320px 导航');
  } finally {await context.close();await fs.rm(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
