import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/suite/interactions-core.js';
import { installInteractions, INTERACTIONS_KEY } from '../extension/suite/interactions-background.js';
const C = globalThis.XSuiteInteractionsCore;
const owner = { accountId: '1', handle: 'alice' };
const tweet = (postId, uid, h, extra = {}) => ({ rest_id: postId, core: { user_results: { result: { rest_id: uid, core: { screen_name: h } } } }, legacy: { id_str: postId, user_id_str: uid, ...extra } });
const read = s => C.summary(s, owner, ['bob']).byHandle.bob;
function batch(posts) { return C.extract({ data: { tweets: posts } }); }
test('observed pair events use actor IDs, never aggregate popularity or mentions', () => {
 const s=C.emptyState();C.apply(s,owner,batch([tweet('10','2','bob',{ favorite_count: 9999, reply_count: 400, full_text:'@alice' })]),100);
 assert.equal(read(s).incomingTotal,null);assert.equal(read(s).outgoingTotal,null);
});
test('duplicate observations deduplicate and explicit cancel/re-like updates the same event',()=>{
 const s=C.emptyState(),yes=batch([tweet('10','2','bob',{favorited:true,retweeted:true})]);
 C.apply(s,owner,yes,100);C.apply(s,owner,yes,200);assert.equal(read(s).outgoingTotal,2);assert.equal(Object.keys(s.accounts['1'].events).length,2);
 C.apply(s,owner,batch([tweet('10','2','bob')]),300);assert.equal(read(s).outgoingTotal,2);
 C.apply(s,owner,batch([tweet('10','2','bob',{favorited:false,retweeted:false})]),400);assert.equal(read(s).outgoingTotal,0);assert.equal(read(s).incomingTotal,null);
 C.apply(s,owner,yes,500);assert.equal(read(s).outgoingTotal,2);assert.equal(s.accounts['1'].events['1:2:like:10'].firstObservedAt,100);
});
test('reply, quote and repost require exact stable target evidence and count both directions',()=>{
 const b=tweet('10','2','bob'),a=tweet('11','1','alice');
 const quote={...tweet('12','1','alice'),quoted_status_result:{result:b}};
 const repost={...tweet('13','2','bob'),legacy:{...tweet('13','2','bob').legacy,retweeted_status_result:{result:a}}};
 const reply=tweet('14','2','bob',{in_reply_to_user_id_str:'1',in_reply_to_screen_name:'alice'});
 const s=C.emptyState();C.apply(s,owner,batch([quote,repost,reply]),100);
 assert.equal(read(s).outgoing.quote,1);assert.equal(read(s).incoming.repost,1);assert.equal(read(s).incoming.reply,1);assert.equal(read(s).incoming.like,null);
});
test('perspective cancellation overrides an old repost wrapper in the same batch',()=>{
 const original=tweet('10','2','bob',{retweeted:true}),wrapped={...tweet('11','1','alice'),legacy:{retweeted_status_result:{result:original}}};
 const s=C.emptyState();C.apply(s,owner,batch([wrapped]),100);assert.equal(read(s).outgoing.repost,1);
 const cancelled=tweet('10','2','bob',{retweeted:false});wrapped.legacy.retweeted_status_result.result=cancelled;
 C.apply(s,owner,batch([wrapped]),200);assert.equal(read(s).outgoing.repost,0);
});
test('same-handle conflicting IDs are unknown; different observers never share event counts',()=>{
 const s=C.emptyState();C.apply(s,owner,batch([tweet('10','2','bob',{favorited:true})]),100);
 const other={accountId:'3',handle:'carol'};C.apply(s,other,batch([tweet('10','2','bob')]),200);
 assert.equal(C.summary(s,other,['bob']).byHandle.bob.outgoingTotal,null);
 C.apply(s,owner,batch([tweet('11','4','bob')]),300);assert.equal(read(s).conflict,true);
});
test('caps preserve existing data, flag incomplete coverage and still process cancellation',()=>{
 const s=C.emptyState();C.apply(s,owner,batch([tweet('10','2','bob',{favorited:true})]),100);const a=s.accounts['1'];
 for(let i=0;i<C.LIMITS.events-1;i++)a.events['f'+i]={actor:'1',target:'2',kind:'reply',postId:String(100+i),active:true};
 C.apply(s,owner,batch([tweet('11','2','bob',{favorited:true}),tweet('10','2','bob',{favorited:false})]),200);
 assert.equal(a.capacityReached,true);assert.equal(a.events['1:2:like:10'].active,false);assert.equal(a.events['1:2:like:11'],undefined);
});
test('malformed/oversized observation batches reject before modification',()=>{
 const s=C.emptyState();assert.throws(()=>C.apply(s,owner,{posts:[{id:'10',authorId:'2',favorited:'yes'}],users:[]}));assert.deepEqual(s.accounts,{});
 assert.throws(()=>C.validateBatch({posts:new Array(201).fill({}),users:[]}));
});
test('background validates sender and freshly probed stable owner, persists isolated sample state',async()=>{
 let listener,active=owner;const store={};let probes=0;
 const api={runtime:{id:'unit',onMessage:{addListener:f=>listener=f,removeListener(){}}},storage:{local:{get:async k=>({[k]:store[k]}),set:async x=>Object.assign(store,structuredClone(x))}}};
 installInteractions(api,{probe:async()=>{probes++;return{status:'identified',profile:active}},now:()=>100});
 const sender={id:'unit',frameId:0,url:'https://x.com/home',tab:{id:7,url:'https://x.com/home'}};
 const send=(m,from=sender)=>new Promise(r=>listener(m,from,r));
 const message={type:'X_SUITE_INTERACTIONS_OBSERVE',viewer:'alice',handles:['bob'],batch:batch([tweet('10','2','bob',{favorited:true})])};
 assert.equal((await send(message,{...sender,id:'other'})).ok,false);assert.equal(probes,0);
 assert.equal((await send(message)).view.byHandle.bob.outgoingTotal,1);assert.ok(store[INTERACTIONS_KEY].accounts['1']);
 active={accountId:'3',handle:'carol'};assert.equal((await send(message)).waiting,true);assert.equal(store[INTERACTIONS_KEY].accounts['3'],undefined);
 active={accountId:'1',handle:'Alice'};assert.equal((await send({...message,viewer:'Alice'})).view.owner.handle,'alice');
 active={accountId:null,handle:'alice'};assert.equal((await send(message)).waiting,true);
});
test('late older perspective cannot override newer like/unlike or establish false historical zero',()=>{
 const s=C.emptyState();
 const observe=(active,requestedAt)=>({...batch([tweet('10','2','bob',{favorited:active})]),requestedAt});
 C.apply(s,owner,observe(false,200),300);assert.equal(read(s).outgoingTotal,null);
 C.apply(s,owner,observe(true,100),400);assert.equal(read(s).outgoingTotal,null);
 C.apply(s,owner,observe(true,500),600);assert.equal(read(s).outgoingTotal,1);
 C.apply(s,owner,observe(false,400),700);assert.equal(read(s).outgoingTotal,1);
});
test('repost wrapper inherited engagement belongs only to nested original author, not reposter',()=>{
 const original=tweet('10','3','carol',{favorited:true,retweeted:true});
 const wrapper={...tweet('11','2','bob',{favorited:true,retweeted:true,in_reply_to_user_id_str:'1',in_reply_to_screen_name:'alice'}),retweeted_status_result:{result:original}};
 const s=C.emptyState();C.apply(s,owner,batch([wrapper]),100);
 const v=C.summary(s,owner,['bob','carol']);assert.equal(v.byHandle.bob.outgoingTotal,null);assert.equal(v.byHandle.bob.incomingTotal,null);assert.equal(v.byHandle.carol.outgoing.like,1);assert.equal(v.byHandle.carol.outgoing.repost,1);
 assert.equal(Object.keys(s.accounts['1'].events).length,2);
});
test('background distinguishes temporary readiness from permission/read/identity failures without writing samples',async()=>{
 let listener,result,reads=0,writes=0;
 const api={runtime:{id:'unit',onMessage:{addListener:f=>listener=f,removeListener(){}}},storage:{local:{get:async()=>{reads++;return{}},set:async()=>{writes++}}}};
 installInteractions(api,{probe:async()=>result});
 const sender={id:'unit',frameId:0,url:'https://x.com/home',tab:{id:1,url:'https://x.com/home'}},message={type:'X_SUITE_INTERACTIONS_OBSERVE',viewer:'alice',handles:['bob'],batch:batch([tweet('10','2','bob',{favorited:true})])};
 const send=()=>new Promise(resolve=>listener(message,sender,resolve));
 for(const reason of ['ACCOUNT_NOT_READY','ACCOUNT_NAVIGATION_UNAVAILABLE','ACCOUNT_REGION_UNAVAILABLE','ACCOUNT_REGION_MISMATCH','ACCOUNT_CHANGED','PAGE_CHANGED']){
  result={status:'unavailable',reason};const response=await send();assert.equal(response.ok,false);assert.equal(response.waiting,true,reason);assert.equal(response.reason,reason);
 }
 result={status:'identified',profile:{handle:'alice',accountId:null,identityStatus:'IDENTITY_NOT_FOUND'}};assert.match((await send()).error,/数字 ID/);
 for(const reason of ['PERMISSION_REQUIRED','ACCOUNT_READ_FAILED','IDENTITY_CONFLICT','ACCOUNT_CONFLICT','SOURCE_LIMIT','UNRECOGNIZED_FAILURE']){
  result={status:'unavailable',reason};const response=await send();assert.equal(response.waiting,false,reason);assert.equal(response.reason,reason);assert.doesNotMatch(response.error,/等待识别当前账号/);
 }
 assert.equal(reads,0);assert.equal(writes,0);
});
