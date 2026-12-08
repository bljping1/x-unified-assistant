import assert from 'node:assert/strict';
import test from 'node:test';
import {applyObservation, createAccount, setPreferences} from '../extension/src/core/relations.js';
import {createCleanupController} from '../extension/src/extension/cleanup-controller.js';
import {createCleanupPreviews} from '../extension/src/extension/cleanup-previews.js';
import {createCleanupRecheckController, RECHECK_TASK_KEY} from '../extension/src/extension/cleanup-recheck-controller.js';
import {requestCleanup} from '../extension/ui/cleanup-request.js';

const channelClosed = 'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received';

function controllerFixture(){
 const task={id:'task-1',previewId:'preview-1',accountId:'1',status:'running',items:[{personId:'2'}]};
 const completed=[];
 const opening=Promise.withResolvers();
 const pageOpened=Promise.withResolvers();
 const controller=createCleanupController({
  tasks:{
   ready:Promise.resolve(),
   history:async()=>({tasks:[task]}),
   abort:async args=>{Object.assign(task,{status:'interrupted',reason:args.reason,errorCode:args.errorCode});},
  },
  previews:{
   loadOwnedPreview:async()=>({preview:{accountId:'1'}}),
   confirm:async()=>completed.push('confirmed'),
  },
  workflow:{
   async start(_args,{beforeAdmission}={}){await beforeAdmission();completed.push('stored');return structuredClone(task)},
   async stop(){task.status='stopped';return {task:structuredClone(task)}},
   async recover(){completed.push('recovered')},
   async run(){completed.push('ran')},
  },
  pages:{
   async open(){pageOpened.resolve();await opening.promise},
   async release(){completed.push('released')},
  },
  verifyAccount:async()=>({accountId:'1',handle:'owner'}),
 });
 const confirm=()=>controller.confirmAndStart({previewId:task.previewId,owner:'fixture-document'});
 return {controller,confirm,task,completed,opening,pageOpened:pageOpened.promise};
}

test('cleanup acknowledges a persisted task before page setup and honors stop during setup', {timeout:1000}, async()=>{
 const fixture=controllerFixture();
 const receipt=await fixture.confirm();
 assert.equal(receipt.status,'running');
 assert.deepEqual(fixture.completed,['confirmed','stored']);
 await fixture.pageOpened;
 assert.equal((await fixture.controller.stop({id:receipt.id})).status,'stopped');
 fixture.opening.resolve();
 await fixture.controller.settled();
 assert.deepEqual(fixture.completed,['confirmed','stored','released']);
});

test('a page setup failure after acknowledgment is recorded without executing the task', {timeout:1000}, async()=>{
 const fixture=controllerFixture();
 const receipt=await fixture.confirm();
 await fixture.pageOpened;
 fixture.opening.reject(Error('TARGET_HANDLE_REQUIRED'));
 await fixture.controller.settled();
 const latest=(await fixture.controller.status()).tasks.find(task=>task.previewId===receipt.previewId);
 assert.equal(latest.status,'interrupted');
 assert.equal(latest.errorCode,'TARGET_HANDLE_REQUIRED');
 assert.deepEqual(fixture.completed,['confirmed','stored','recovered','released']);
});

test('reading an approved preview does not wait on the task ledger of a concurrent continuation', {timeout:1000}, async()=>{
 const now=1800000000000;
 const account=setPreferences(applyObservation(createAccount('1'),{
  accountId:'1',observedAt:now-3600000,source:'fixture',
  following:[{id:'2'},{id:'3'}],followers:[],followingComplete:true,followersComplete:true,
 }),{protectRecent:false},now);
 const entries={};
 const readingTasks=Promise.withResolvers(), taskLedger=Promise.withResolvers();
 let i=0;
 const previews=createCleanupPreviews({
  get:async key=>({[key]:entries[key]}),set:async values=>Object.assign(entries,values),
 },{
  loadAccount:async()=>account,verifyAccount:async()=>({accountId:'1'}),
  loadTasks:async()=>{readingTasks.resolve();return taskLedger.promise},
  now:()=>now,uuid:()=>`preview-${++i}`,
 });
 const approved=await previews.create({accountId:'1',selectedIds:['2'],owner:'start-document',action:'unfollow-selected'});
 await previews.confirm({id:approved.id,owner:'start-document'});
 const continuation=previews.create({accountId:'1',owner:'continuation-document',sourceTaskId:'parent'});
 await readingTasks.promise;
 assert.equal((await previews.loadConfirmed(approved.id)).confirmed,true);
 taskLedger.resolve({tasks:[{
  id:'parent',accountId:'1',status:'stopped',preview:{instanceId:account.instanceId,action:'unfollow-selected'},
  items:[{personId:'3',status:'cancelled'}],
 }]});
 assert.deepEqual((await continuation).ids,['3']);
});

test('recheck status reports a worker restart while background recovery is pending', {timeout:1000}, async()=>{
 const replay=Promise.withResolvers();
 const controller=createCleanupRecheckController({
  storage:{
   get:async()=>({[RECHECK_TASK_KEY]:{id:'recheck-1',status:'running'}}),
   set:async()=>{},
  },
  operationGate:{},
  verifyAccount:async()=>null,run:async()=>null,recover:()=>replay.promise,
 });
 assert.equal((await controller.status()).reason,'WORKER_RESTARTED');
 replay.resolve();
 await controller.ready;
});

test('Chrome channel loss retries only status and never repeats confirmation', async()=>{
 const calls=[];
 const api={runtime:{async sendMessage(message){
  calls.push(message);
  if(calls.length===2)return {status:'ok',result:{tasks:[]}};
  throw Error(channelClosed);
 }}};
 assert.deepEqual(await requestCleanup(api,'status'),{tasks:[]});
 await assert.rejects(requestCleanup(api,'confirm-start',{previewId:'preview-1'}),/CLEANUP_CHANNEL_CLOSED/);
 assert.deepEqual(calls.map(call=>call.type),['blue-friends:cleanup-status','blue-friends:cleanup-status','blue-friends:cleanup-confirm-start']);
});
