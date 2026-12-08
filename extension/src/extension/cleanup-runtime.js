import {planFollowingLocations} from '../core/following-locations.js';
import {createCleanupBookmarkLoader} from './cleanup-bookmark-loader.js';
import {createRequestedAccountResolver} from './requested-account.js';
import {installCleanupNotice} from './cleanup-notice.js';
import {createProfileRelationReader} from './profile-relation-reader.js';
import {createCleanupTargetRechecker} from './cleanup-target-recheck.js';
import {createCleanupRecheckController} from './cleanup-recheck-controller.js';
import {createCleanupRecheckMessageHandler,RECHECK_MESSAGES} from './cleanup-recheck-messages.js';
import {reconcileCleanupResults} from './cleanup-recovery.js';
import {createCleanupScanRechecker} from './cleanup-scan-recheck.js';
import {createCleanupPreviews,createCleanupPreviewMessageHandler} from './cleanup-previews.js';
import {createCleanupTasks} from './cleanup-tasks.js';
import {createCleanupPage} from './cleanup-page.js';
import {createCleanupPageSetup} from './cleanup-page-setup.js';
import {createCleanupEvidence} from './cleanup-evidence.js';
import {createCleanupFollowingTransport} from './cleanup-following-transport.js';
import {createCleanupFollowingLoader} from './cleanup-following-loader.js';
import {createCleanupLocator} from './cleanup-locator.js';
import {createCleanupActionAdapter} from './cleanup-action-adapter.js';
import {createCleanupRunner} from './cleanup-runner.js';
import {createCleanupWorkflow} from './cleanup-workflow.js';
import {createCleanupController} from './cleanup-controller.js';
import {createCleanupMessageHandler,CLEANUP_MESSAGES} from './cleanup-messages.js';
export const CLEANUP_RUNTIME_MESSAGES=new Set([...CLEANUP_MESSAGES,...RECHECK_MESSAGES,'blue-friends:cleanup-page','blue-friends:cleanup-preview','blue-friends:cleanup-confirm','blue-friends:cleanup-cancel']);
// Production composition; construction/recovery never starts an X action.
export function createCleanupRuntime({api,loadAccount,verifyAccount,db,operationGate,authorize=async()=>{},maxItems=Number.MAX_SAFE_INTEGER,onError=()=>{}}){
 const resolveRequestedAccount=createRequestedAccountResolver(api,verifyAccount);
 const previews=createCleanupPreviews(api.storage.local,{loadAccount,verifyAccount,resolveRequestedAccount,loadTasks:()=>tasks.history()});
 const tasks=createCleanupTasks(api.storage.local,{loadAccount,loadConfirmedPreview:previews.loadConfirmed,loadExecutionConfirmation:previews.loadExecutionConfirmation});
 const pages=createCleanupPage(api,tasks,{setup:createCleanupPageSetup(api),notice:(tabId,url,action)=>api.scripting.executeScript({target:{tabId},world:'ISOLATED',func:installCleanupNotice,args:[url,action]})});
 const evidence=createCleanupEvidence({api,pages,tasks});
 const transport=createCleanupFollowingTransport({api,pages,evidence});
 const loader=createCleanupFollowingLoader({transport,maxItems});
 const bookmarks=createCleanupBookmarkLoader({transport});
 const routes=new Map(),failedGroups=new Set(),verifiedRoutes=new Set();
 const locator=createCleanupLocator({api,evidence,tasks,
  ensureLoaded:scope=>{if(verifiedRoutes.has(scope.taskId))return Promise.resolve(true);const route=routes.get(scope.taskId)?.get(scope.personId);return route?.kind==='bookmark'?bookmarks.ensureLoaded({...scope,groupKey:route.key,bookmark:route.bookmark,deadline:Math.min(scope.deadline,Date.now()+60000)}):loader.ensureLoaded(scope)},
  position:scope=>verifiedRoutes.has(scope.taskId)?null:routes.get(scope.taskId)?.get(scope.personId)?.kind==='bookmark'?bookmarks.position(scope):loader.position(scope),
  generation:scope=>bookmarks.generation(scope)});
 const adapter=createCleanupActionAdapter({api,evidence});
 async function planTask(task){
  const account=await loadAccount(task.accountId);if(account?.instanceId!==task.preview.instanceId)throw Error('RESTORED_ACCOUNT');
  const batches=typeof db.scanEvidence==='function'?await db.scanEvidence(task.accountId):[];
  const groups=planFollowingLocations(account,task.items,batches,Date.now(),task.preview?.action==='follow-back'?'followers':'following');
  const planned=await tasks.configureRoutes({id:task.id,groups});
  routes.clear();failedGroups.clear();verifiedRoutes.clear();routes.set(task.id,new Map(groups.flatMap(g=>g.personIds.map(id=>[id,g]))));return planned;
 }
 async function nextQueued(scope){
  const task=(await tasks.history()).tasks.find(t=>t.id===scope.taskId);
  if(task?.status!=='running'||task.accountId!==scope.accountId||task.items.some(i=>i.status==='inflight')||task.items.find(i=>i.status==='queued')?.personId!==scope.personId)throw Error('TARGET_NOT_QUEUED');return task;
 }
 async function switchPage(scope,profile,verifiedFollowers=false){
  await nextQueued(scope);const page=await pages.check({id:scope.taskId});
  const account=await loadAccount(scope.accountId),handle=account?.people?.[scope.personId]?.handle;
  if(profile&&!/^[A-Za-z0-9_]{1,15}$/.test(handle||''))throw Error('TARGET_HANDLE_REQUIRED');
  await pages.release({id:scope.taskId});await nextQueued(scope);
  await pages.open({id:scope.taskId,accountId:scope.accountId,handle:page.handle,...(profile?{profileTarget:{personId:scope.personId,handle}}:verifiedFollowers?{verifiedFollowers:true}:{})});
 }
 adapter.prepareTarget=async scope=>{
  const task=await nextQueued(scope);
  if(task.verifiedFallback){
   const item=task.items.find(i=>i.personId===scope.personId),page=await pages.check({id:scope.taskId});
   const verified=item.executionRoute==='verified';
   await tasks.locating({id:scope.taskId,...scope,phase:verified?'locating-verified':'profile-fallback'});
   if(verified){
    if(page.kind!=='verified-followers'){
     if(verifiedRoutes.has(scope.taskId))throw Error('VERIFIED_PAGE_LOST');
     await switchPage(scope,false,true);verifiedRoutes.add(scope.taskId);
    }
   }else if(page.kind!=='profile'||page.personId!==scope.personId)await switchPage(scope,true);
   return;
  }
  const route=routes.get(scope.taskId)?.get(scope.personId),fallback=route&&failedGroups.has(scope.taskId+route.key);
  const profile=route?.kind!=='bookmark'||fallback,page=await pages.check({id:scope.taskId});
  await tasks.locating({id:scope.taskId,...scope,phase:fallback?'profile-fallback':profile?'locating-profile':'locating-batch'});
  if(profile?(page.kind!=='profile'||page.personId!==scope.personId):page.kind==='profile')await switchPage(scope,profile);
 };
 const read=adapter.readRelation;
 // Only positioning failures BEFORE a claim may choose another read-only route.
 const fallbackErrors=new Set(['BOOKMARK_TARGET_MISSING','BOOKMARK_UNAVAILABLE','BOOKMARK_TIMEOUT','TARGET_LOCATION_STALLED','TARGET_LOCATION_LIMIT','TARGET_LOCATION_TIMEOUT','VIRTUALIZER_UNCONFIRMED','VIRTUALIZER_CHANGED']);
 adapter.readRelation=async scope=>{
  const page=await pages.check({id:scope.taskId});
  if(page.kind!=='profile')try{await locator.locate(scope)}catch(error){
   const task=await nextQueued(scope);
   // Only the pre-claim ordinary-list locator may select this alternate page.
   // Its own list starts at the top; ordinary cursors and response taps are discarded.
   if(error.message==='RATE_LIMITED'&&page.setup?.listKind==='followers'&&task.preview?.action==='follow-back'&&!task.verifiedFallback){
    await tasks.useVerifiedFallback({id:scope.taskId,...scope});
    return {rescheduled:true};
   }
   if(task.verifiedFallback){
    if(page.kind==='verified-followers'&&fallbackErrors.has(error.message)){
     await tasks.deferToProfile({id:scope.taskId,...scope,reason:error.message});return {rescheduled:true};
    }
    throw error;
   }
   const route=routes.get(scope.taskId)?.get(scope.personId);
   if(route?.kind!=='bookmark'||!fallbackErrors.has(error.message))throw error;
   await nextQueued(scope);await evidence.checkPage(scope);
   failedGroups.add(scope.taskId+route.key);
   await tasks.locating({id:scope.taskId,...scope,phase:'profile-fallback'});
   await switchPage(scope,true);await evidence.checkPage(scope);
  }
  try{return await read(scope)}catch(error){
   if(page.kind==='verified-followers'&&['VERIFIED_TARGET_NOT_BLUE','VERIFIED_RELATION_UNCONFIRMED','TARGET_NOT_RENDERED'].includes(error.message)){
    await tasks.deferToProfile({id:scope.taskId,...scope,reason:error.message});return {rescheduled:true};
   }
   throw error;
  }
 };
 const release=pages.release;
 pages.release=async args=>{try{return await release(args)}finally{loader.forget({taskId:args.id});bookmarks.forget({taskId:args.id});evidence.forget({taskId:args.id});locator.forget({taskId:args.id})}};
 const runner=createCleanupRunner({tasks,adapter,authorize});
 const workflow=createCleanupWorkflow({tasks,runner,db,operationGate});
 const controller=createCleanupController({tasks,previews,workflow,pages,verifyAccount,resolveRequestedAccount,loadAccount,planTask,onError});
 let recovering=true;
 const baseReady=(async()=>{await tasks.ready;const result=await workflow.recover();await pages.recover();return result})().finally(()=>{recovering=false});
 let targetController,resultReadScope=null;
 const checkActive=async args=>{
  if(resultReadScope){
   const t=(await tasks.history()).tasks.find(t=>t.id===resultReadScope.taskId);
   if(args.accountId!==resultReadScope.accountId||t?.status!=='running'||!t.items.some(i=>i.personId===resultReadScope.personId&&i.status==='inflight'))return false;
   await evidence.checkPage(resultReadScope);return true;
  }
  return targetController?.checkActive(args)??false;
 };
 const profileReader=createProfileRelationReader({api,checkActive});
 evidence.readResult=async scope=>{
  if(resultReadScope)throw Error('PROFILE_READER_BUSY');resultReadScope=scope;
  try{return await profileReader.read({...scope,deadline:Date.now()+30000})}
  finally{resultReadScope=null}
 };
 const targetRechecker=createCleanupTargetRechecker({authorize,tasks,loadAccount,verifyAccount,readTarget:args=>profileReader.read(args),recover:()=>reconcileCleanupResults({tasks,db}),checkActive});
 targetController=createCleanupRecheckController({storage:api.storage.local,operationGate,verifyAccount,run:args=>targetRechecker.run(args),recover:async()=>{await baseReady;await profileReader.recover()}});
 const ready=Promise.all([baseReady,targetController.ready]).then(([result])=>result);
 const targetMessage=createCleanupRecheckMessageHandler(api,targetController);
 // A scan commit can hold the admission gate: do not reacquire it here.
 const recheck=createCleanupScanRechecker({tasks,recover:()=>reconcileCleanupResults({tasks,db})});
 const previewMessage=createCleanupPreviewMessageHandler(api,previews),executionMessage=createCleanupMessageHandler(api,controller);
 return {
  async acceptCommittedEvidence(batch){await ready;return recheck(batch)},
  tasks,pages,ready,isRechecking:()=>targetController.isRunning()||profileReader.isRunning(),recheckSettled:()=>targetController.settled(),isExecuting:()=>recovering||controller.isExecuting(),settled:()=>controller.settled(),
  async message(request,sender){
   if(request?.type==='blue-friends:cleanup-page'){
    try{
     await ready;const scope=await pages.authorizeSender(sender);
     if(request.action==='stop')await controller.stop({id:scope.taskId});
     else if(request.action==='interact'){await tasks.abort({id:scope.taskId,reason:'EXECUTION_ERROR',errorCode:'CLEANUP_PAGE_INTERACTION',interaction:request.interaction});await workflow.recover();}
     else if(request.action==='return'){
      const url=api.runtime.getURL('ui/index.html'),open=(await api.tabs.query({url:url+'*'})).find(t=>t.url?.split('#')[0]===url);
      if(open)await api.tabs.update(open.id,{active:true});else await api.tabs.create({url:url+'#relations',active:true});
     }else if(request.action!=='status')throw Error('INVALID_PAGE_ACTION');
     return {status:(await tasks.history()).tasks.find(t=>t.id===scope.taskId)?.status??'stopped'};
    }catch{return {status:'unavailable'}}
   }
   if(!CLEANUP_RUNTIME_MESSAGES.has(request?.type))return {status:'failed',reason:'UNKNOWN_MESSAGE'};
   try{
    // Status is read-only and its own store waits for restart classification.
    // It is also used to recover a lost submission receipt during startup.
    if(!['blue-friends:cleanup-status','blue-friends:cleanup-recheck-status'].includes(request.type))await ready;
    return await (RECHECK_MESSAGES.has(request.type)?targetMessage:CLEANUP_MESSAGES.has(request.type)?executionMessage:previewMessage)(request,sender)
   }
   catch(error){return {status:'failed',reason:error.message}}
  }
 };
}
