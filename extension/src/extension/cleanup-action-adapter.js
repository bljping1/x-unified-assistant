import {matchesCleanupRelation} from '../core/relations.js';
import {followBackClick} from '../collection/follow-back-click.js';
import {cleanupClickStep} from '../collection/cleanup-click-step.js';
// All steps stay pinned to one document. No retries of dispatches and no success
// inferred from button disappearance. Target location remains the reader's job.
export function createCleanupActionAdapter({api,evidence,now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 return {
  checkPage:scope=>evidence.checkPage(scope),
  readRelation:scope=>evidence.readRelation(scope),
  // Click guards re-read the pinned target, never reposition a claimed list row.
  readCurrentRelation:scope=>evidence.readRelation(scope),
  async execute({taskId,accountId,personId,token,guard,action,mutualApproved=false,onResultCheck}){
   if(action!==undefined&&!['follow-back','unfollow-selected','audit-unfollow'].includes(action))throw Error('INVALID_ACTION');
   const followBack=action==='follow-back',scope={taskId,accountId,personId};
   const before=await evidence.readRelation(scope);
   if(!before.handle||!matchesCleanupRelation(action,before,mutualApproved))throw Error('ACTION_PRECONDITION_CHANGED');
   const binding=await evidence.checkPage(scope);
   const same=async()=>{const page=await evidence.checkPage(scope);if(page.documentId!==binding.documentId||page.tabId!==binding.tabId||page.url!==binding.url)throw Error('DOCUMENT_CHANGED');};
   async function step(name){
    await same();
    if(name!=='inspect'&&!await guard())throw Error('ACTION_REVOKED');
    const frames=await api.scripting.executeScript({target:{tabId:binding.tabId,documentIds:[binding.documentId]},world:'ISOLATED',injectImmediately:true,func:followBack?followBackClick:cleanupClickStep,args:[{reportErrors:true,step:name,taskId,token,personId,targetHandle:before.handle,observerHandle:binding.observerHandle,url:binding.url,expiresAt:now()+1500,profile:binding.kind==='profile'}]});
    const main=frames.filter(f=>f.frameId===0);
    if(main.length!==1||main[0].documentId!==binding.documentId)throw Error('DOCUMENT_CHANGED');
    // The next step/result read verifies identity and document again; avoid a
    // redundant complete identity round trip after every dispatch.
    const result=main[0].result;
    if(result?.error)throw Error(/^[A-Z_]{3,80}$/.test(result.error)?result.error:'CLICK_SCRIPT_FAILED');
    return result;
   }
   async function observeResult(){
    if(onResultCheck&&!await onResultCheck())throw Error('ACTION_REVOKED');
    // Give the active view a short chance to settle, then use one fresh read.
    const deadline=now()+(typeof evidence.readResult==='function'?4000:15000);let last=null;
    for(let i=0;i<60&&now()<deadline;i++){
     try{last=await evidence.readRelation(scope);await same()}
     catch(error){
      // A React button/state transition is not a failed click. Only re-read;
      // identity, ownership, document changes and other errors still stop here.
      if(!['PROFILE_VIEW_CONFLICT','TARGET_NOT_RENDERED'].includes(error.message))throw error;
      await same();
      last=null;
     }
     if(last&&Number.isSafeInteger(last.observedAt)&&last.observedAt<=now()&&now()-last.observedAt<=5000&&(followBack?last.following===true&&last.followedBy===true:last.following===false))return {accountId,personId,token,actionDispatched:true,following:last.following,...(followBack?{followedBy:last.followedBy}:{}),observedAt:last.observedAt};
     await wait(250);
    }
    if(typeof evidence.readResult==='function'){
     if(onResultCheck&&!await onResultCheck('rechecking-result'))throw Error('ACTION_REVOKED');
     // One independent read-only page can recover stale React result state.
     // This path never invokes an action or repeats the original dispatch.
     const verified=await evidence.readResult({...scope,targetHandle:before.handle,observerHandle:binding.observerHandle});
     await same();
     if(verified?.accountId!==accountId||verified?.personId!==personId||!Number.isSafeInteger(verified?.observedAt)||verified.observedAt>now()||now()-verified.observedAt>5000)throw Error('POSTCONDITION_UNCONFIRMED');
     last=verified;
     if(followBack?last.following===true&&last.followedBy===true:last.following===false)return {accountId,personId,token,actionDispatched:true,following:last.following,...(followBack?{followedBy:last.followedBy}:{}),observedAt:last.observedAt};
    }
    if(last&&typeof last.following==='boolean'&&(followBack?last.following===false:last.following===true))return {accountId,personId,token,actionDispatched:true,following:last.following,observedAt:last.observedAt,unchanged:true};
    throw Error('POSTCONDITION_UNCONFIRMED');
   }
   if(followBack){
    if((await step('follow'))?.dispatched!==true)throw Error('ACTION_DISPATCH_UNCONFIRMED');
    return observeResult();
   }
   if((await step('open'))?.dispatched!==true)throw Error('OPEN_DISPATCH_UNCONFIRMED');
   let ready=false;
   for(let i=0;i<15;i++){const state=await step('inspect');if(state?.ready===true){ready=true;break}if(state?.actionSettling===true)return observeResult();if(state?.menuReady===true){if((await step('select-menu'))?.dispatched!==true)throw Error('OPEN_DISPATCH_UNCONFIRMED')}await wait(100)}
   // X may apply the action without presenting a confirmation sheet. A missing
   // sheet is not an outcome: reconcile once using the same guarded result path.
   // It never reopens the control or repeats a menu/confirm dispatch.
   if(!ready)return observeResult();
   // Re-read explicit fields after opening the sheet, before destructive confirm.
   const fresh=await evidence.readRelation(scope);
   if(!matchesCleanupRelation(action,fresh,mutualApproved)||fresh.handle?.toLowerCase()!==before.handle.toLowerCase())throw Error('ACTION_PRECONDITION_CHANGED');
   if((await step('confirm'))?.dispatched!==true)throw Error('CONFIRM_DISPATCH_UNCONFIRMED');
   return observeResult();
  }
 };
}
