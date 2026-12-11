import assert from 'node:assert/strict';
import test from 'node:test';
import {createAccount,createDirectedPreview,createManagedUnfollowPreview,matchesCleanupRelation,checkPreview} from '../extension/src/core/relations.js';
import {mergeListObservations} from '../extension/src/core/merge-list-observations.js';
import {createCleanupPreviews} from '../extension/src/extension/cleanup-previews.js';
import {createCleanupTasks} from '../extension/src/extension/cleanup-tasks.js';
import {createCleanupRunner} from '../extension/src/extension/cleanup-runner.js';
import {createCleanupActionAdapter} from '../extension/src/extension/cleanup-action-adapter.js';
const at=Date.now(), old=at-3*86400000;
function row(id,mutual,observedAt=old){
  return {id,handle:'user'+id,outgoing:'yes',incoming:mutual?'yes':'no',observedAt,
    relationEvidence:{kind:'following-response-v1',following:true,followedBy:mutual,observedAt}};
}
function account(){
  const a=mergeListObservations(createAccount('1'),[row('2',true),row('3',false),row('4',true,at),row('5',true)]);
  a.favorites=['5'];return a;
}
test('only an explicitly previewed mutual account is eligible; ordinary cleanup, favorites and 24h rules persist',()=>{
  const a=account();
  assert.throws(()=>createManagedUnfollowPreview(a,['2'],at,'preview-id'));
  for(const id of ['1','4','5','99'])assert.throws(()=>createDirectedPreview(a,[id],at,'preview-id','audit-unfollow'));
  const p=createDirectedPreview(a,['2','3'],at,'preview-id','audit-unfollow');
  assert.deepEqual(p.mutualIds,['2']);
  assert.equal(checkPreview(a,{...p,mutualIds:['2','3']},'1',at).ok,false);
  assert.equal(matchesCleanupRelation('audit-unfollow',{following:true,followedBy:null},true),false);
  assert.equal(matchesCleanupRelation('audit-unfollow',{following:true,followedBy:true,accountStatus:'restricted'},true),false);
});
test('confirmed batch unfollows approved mutual, skips newly mutual, and results use the normal queue',async()=>{
  const a=account(),values={},storage={get:async k=>({[k]:structuredClone(values[k])}),set:async v=>Object.assign(values,structuredClone(v))};
  let serial=0;const options={loadAccount:async()=>a,now:()=>at,uuid:()=>String(++serial).padStart(10,'0')};
  const previews=createCleanupPreviews(storage,{...options,verifyAccount:async()=>({accountId:'1'})});
  const tasks=createCleanupTasks(storage,{...options,loadConfirmedPreview:previews.loadConfirmed,loadExecutionConfirmation:previews.loadExecutionConfirmation});
  const p=await previews.create({accountId:'1',selectedIds:['2','3'],owner:'test',action:'audit-unfollow'});
  await assert.rejects(tasks.start({previewId:p.id,activeAccountId:'1'}));
  await previews.confirm({id:p.id,owner:'test'});
  const task=await tasks.start({previewId:p.id,activeAccountId:'1'});
  const steps=[];let followed=true;
  const evidence={checkPage:async()=>({accountId:'1',owned:true,url:'https://x.com/user2',documentId:'doc',tabId:2}),
    readRelation:async({personId})=>({accountId:'1',personId,handle:'user'+personId,following:personId==='2'?followed:true,followedBy:true,observedAt:at})};
  const api={scripting:{executeScript:async({args:[{step}]})=>{
    steps.push(step);if(step==='confirm')followed=false;
    return [{frameId:0,documentId:'doc',result:step==='inspect'?{ready:true}:{dispatched:true}}];
  }}};
  const adapter=createCleanupActionAdapter({api,evidence,now:()=>at,wait:async()=>{}});
  const result=await createCleanupRunner({tasks,adapter,now:()=>at,wait:async()=>{}}).run({id:task.id});
  assert.equal(result.status,'completed');assert.deepEqual(result.items.map(i=>i.status),['succeeded','skipped']);
  assert.deepEqual(steps,['open','inspect','confirm']);
});
