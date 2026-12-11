import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {readFollowingAudit, auditFollowing} from '../extension/suite/following-audit.js';

const source=readFileSync(new URL('../extension/suite/activity30-page.js',import.meta.url),'utf8');
const day=86400000, now=Date.now(), cutoff=now-30*day;
const location=new URL('https://x.com/example/with_replies');
function fixture({created=now-500*day,privateAccount=false,count=2}={}) {
  const context=vm.createContext({URL,location});
  vm.runInContext(source,context);
  const page=context.XSuiteActivity30Page;
  function capture(op,vars,user,status=200){
    const url=new URL('/i/api/graphql/test/'+op,location);
    url.searchParams.set('variables',JSON.stringify(vars));
    page.capture(url,{data:{user:{result:user}}},status,location.href);
  }
  capture('UserByScreenName',{screen_name:'example'},{rest_id:'7',core:{screen_name:'example',created_at:new Date(created).toISOString()},legacy:{protected:privateAccount,statuses_count:count}});
  function timeline(entries,{cursor,pin,id='7'}={}){
    const instructions=[{type:'TimelineAddEntries',entries}];
    if(pin) instructions.push({type:'TimelinePinEntry',entry:pin});
    capture('UserTweetsAndReplies',{userId:id,cursor},{rest_id:id,timeline_v2:{timeline:{instructions}}});
  }
  return {timeline,capture,read:()=>page.read('7',cutoff)};
}
function entry(at,{author='7',repost=false}={}){
  const legacy={user_id_str:author,created_at:new Date(at).toISOString()};
  if(repost) legacy.retweeted_status_result={};
  return {entryId:'tweet-33',content:{itemContent:{tweet_results:{result:{legacy}}}}};
}

test('rolling 30 days includes the boundary, authored replies and quotes; excludes pure reposts and other authors',()=>{
  const f=fixture();
  const module={entryId:'profile-conversation-123',content:{items:[{item:{itemContent:entry(cutoff).content.itemContent}}]}};
  f.timeline([module,entry(now,{author:'8'})]);
  assert.equal(f.read().status,'recent');
  f.timeline([entry(cutoff-1),entry(now,{repost:true}),entry(now,{author:'8'})]);
  assert.equal(f.read().status,'quiet');
  f.timeline([entry(cutoff-1)],{pin:entry(now)});
  assert.equal(f.read().status,'recent');
  f.timeline([],{pin:entry(cutoff-1)});
  assert.equal(f.read().status,'unknown');
});

test('only a valid first page or a mature zero-post profile supplies a negative observation',()=>{
  const f=fixture();
  f.timeline([entry(cutoff-1)],{cursor:'later'});
  assert.equal(f.read(),null);
  f.timeline([entry(cutoff-1),{entryId:'tweet-123',content:{}}]);
  assert.equal(f.read().status,'unknown');
  f.timeline([entry(cutoff-1)],{id:'9'});
  assert.equal(f.read().status,'unknown');
  const privateUser=fixture({privateAccount:true,count:0});
  assert.equal(privateUser.read().status,'unknown');
  assert.equal(fixture({count:0}).read().reason,'zero');
  const young=fixture({count:0,created:now-day});young.timeline([]);
  assert.equal(young.read().status,'unknown');
  f.capture('UserTweetsAndReplies',{userId:'7'},null,429);
  assert.equal(f.read().status,'rate');
});

test('active scan targets include every page and the results respect membership, freshness and newer authored posts',async()=>{
  const users=Object.fromEntries(Array.from({length:65},(_,i)=>[String(i+1),{handle:'user'+i,followAt:now,iFollow:true}]));
  const a={meId:'99',users,posts:{}}, state={accounts:{me:a}};
  const api={storage:{local:{get:async()=>({})}}};
  const roster=await readFollowingAudit(api,state,{viewer:'me'},now,true);
  assert.equal(roster.targets.length,65);
  const report={results:{'1':{status:'quiet',reason:'zero',checkedAt:now},'2':{status:'unknown',checkedAt:now},'3':{status:'quiet',checkedAt:now-day}}};
  const result=group=>auditFollowing(a,null,{group,days:30},now,report);
  assert.deepEqual(result('quiet30').rows.map(r=>r.id),['1']);
  assert.deepEqual(result('uncertain30').rows.map(r=>r.id),['2']);
  a.posts.new={a:'1',t:now-day};
  assert.equal(result('quiet30').rows.length,0);
  users['2'].iFollow=false;
  assert.equal(result('uncertain30').rows.length,0);
});
