import {jumpFollowingPage} from '../collection/jump-following-page.js';
import {advanceFollowingPage} from '../collection/advance-following-page.js';
// Reuses the page observer, but authority comes from the cleanup task/page rather
// than a scan task. No website/runtime message can invoke this adapter directly.
export function createCleanupFollowingTransport({api,pages,evidence}){
 const bindings=new Map();
 async function verify(scope){
  const checked=await evidence.checkPage(scope),page=await pages.check({id:scope.taskId});
  if(!page.setup||checked.tabId!==page.tabId||checked.url!==page.url||checked.accountId!==page.setup.accountId)throw Error('RESPONSE_SETUP_MISSING');
  const prior=bindings.get(scope.taskId);
  if(prior&&(prior.documentId!==checked.documentId||prior.tabId!==checked.tabId||prior.setup.key!==page.setup.key||prior.url!==page.url))throw Error('DOCUMENT_CHANGED');
  const binding={...checked,setup:page.setup};bindings.set(scope.taskId,binding);return binding;
 }
 async function inject(scope,func,args){
  const page=await verify(scope);
  const frames=await api.scripting.executeScript({target:{tabId:page.tabId,documentIds:[page.documentId]},world:'MAIN',func,args:args(page)});
  const main=frames.filter(f=>f.frameId===0);
  if(main.length!==1||main[0].documentId!==page.documentId)throw Error('DOCUMENT_CHANGED');
  await verify(scope);if(main[0].error)throw Error('SCRIPT_EXECUTION_FAILED');return main[0].result;
 }
 const call=async(scope,method,args)=>{
  const result=await inject(scope,(key,method,args)=>{
   try{
    if(globalThis.__blueFriendsCleanupInteraction===true)throw Error('PAGE_SCOPE_CHANGED');
    const tap=globalThis[key];if(!tap||typeof tap[method]!=='function')throw Error('RESPONSE_TAP_MISSING');
    return {ok:true,value:tap[method](args)??null};
   }catch(error){return {ok:false,error:/^[A-Z_]{1,80}$/.test(error.message)?error.message:'RESPONSE_CALL_FAILED'}}
  },page=>[page.setup.key,method,args??null]);
  if(result?.ok!==true)throw Error(result?.error||'INVALID_RESPONSE_RESULT');return result.value;
 };
 return {
  bind:verify,
  status:scope=>call(scope,'status'),
  take:(scope,args)=>call(scope,'take',args),
  acknowledge:(scope,args)=>call(scope,'acknowledge',args),
  arm:(scope,args)=>call(scope,'arm',args),
  renew:(scope,args)=>call(scope,'renew',args),
  jump:(scope,entry)=>inject(scope,jumpFollowingPage,page=>[{accountId:page.accountId,handle:page.observerHandle,url:page.url,listKind:page.setup.listKind??'following',entry,expiresAt:Date.now()+1500}]),
  advance:scope=>inject(scope,advanceFollowingPage,page=>[{handle:page.observerHandle,url:page.url}]),
  forget:({taskId})=>bindings.delete(taskId)
 };
}
