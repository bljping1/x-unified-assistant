import {remainingCleanupIds} from '../core/cleanup-continuation.js';
import {selectManagedUnfollowCandidates,selectFollowBackCandidates} from '../core/relations.js';
import {createPreview,createFollowBackPreview,createManagedUnfollowPreview,checkPreview,checkExecutionPreview} from '../core/relations.js';
export const CLEANUP_PREVIEW_KEY='blue-friends:cleanup-previews:v1';
const fail=reason=>{throw Error(reason)};
// Background-only confirmation store. An extension UI references IDs; it cannot
// supply a preview, confirmation flag, account revision or expiry.
export function createCleanupPreviews(storage,{loadAccount,verifyAccount,resolveRequestedAccount,loadTasks,now=Date.now,uuid=()=>crypto.randomUUID()}){
 let chain=Promise.resolve(),fatal=null;
 const serial=fn=>{const result=chain.then(()=>{if(fatal)throw fatal;return fn()});chain=result.catch(()=>{});return result};
 const read=async()=>structuredClone((await storage.get(CLEANUP_PREVIEW_KEY))[CLEANUP_PREVIEW_KEY]??{});
 const write=async value=>{try{await storage.set({[CLEANUP_PREVIEW_KEY]:value})}catch(e){fatal=e;throw e}};
 async function accountFor(accountId){
  const actual=await (resolveRequestedAccount?resolveRequestedAccount(accountId):verifyAccount());
  if(!actual?.accountId||actual.accountId!==accountId)fail('ACCOUNT_MISMATCH');
  const account=await loadAccount(accountId);if(!account)fail('ACCOUNT_UNAVAILABLE');return account;
 }
 const ownerId=owner=>{if(typeof owner!=='string'||!owner.length||owner.length>200)fail('INVALID_PREVIEW_OWNER');return owner};
 async function validate(record){
  const account=await accountFor(record.preview.accountId);
  const result=checkPreview(account,record.preview,account.accountId,now());
  if(!result.ok)fail(result.reason);
 }
 function owned(records,id,owner){const r=records[id];if(!r||r.owner!==ownerId(owner))fail('PREVIEW_NOT_FOUND');return r}
 return {
  async create({accountId,selectedIds,owner,action,sourceTaskId}){
   ownerId(owner);
   // Task admission and execution can hold the task queue while reading a
   // confirmation. Never hold the preview queue while waiting for that queue.
   const ledger=sourceTaskId?await loadTasks():null;
   return serial(async()=>{
   const account=await accountFor(accountId);
   if(sourceTaskId){
    const source=ledger.tasks.find(t=>t.id===sourceTaskId);
    if(source?.accountId!==accountId||source.preview?.instanceId!==account.instanceId)fail('CONTINUATION_UNAVAILABLE');
    action=source.preview.action==='follow-back'?'follow-back':'unfollow-selected';
    const eligible=new Set(action==='follow-back'?selectFollowBackCandidates(account):selectManagedUnfollowCandidates(account,now()));
    const uncertain=new Set(ledger.tasks.flatMap(t=>t.accountId===accountId?t.items.filter(i=>i.status==='uncertain'&&!i.recheck).map(i=>i.personId):[]));
    selectedIds=remainingCleanupIds(source,ledger.tasks).filter(id=>eligible.has(id)&&!uncertain.has(id));
    if(!selectedIds.length)fail('NO_REMAINING_TARGETS');
   }
   if(action!==undefined&&!['follow-back','unfollow-selected'].includes(action))fail('INVALID_ACTION');
   const preview=action==='follow-back'?createFollowBackPreview(account,selectedIds,now(),uuid()):action==='unfollow-selected'?createManagedUnfollowPreview(account,selectedIds,now(),uuid()):createPreview(account,account.preferences,selectedIds,now(),uuid());
   if(sourceTaskId)preview.sourceTaskId=sourceTaskId;
   const records=await read();
   // One live confirmation per document, including when the dialog is replaced.
   for(const record of Object.values(records))if(record.owner===owner){record.confirmed=false;record.preview.status='cancelled'}
   records[preview.id]={owner,preview,confirmed:false};await write(records);
   return structuredClone(preview);
   });
  },
  loadOwnedPreview: ({id,owner})=>serial(async()=>{
   const record=owned(await read(),id,owner);await validate(record);
   return {preview:structuredClone(record.preview),confirmed:record.confirmed};
  }),
  confirm:({id,owner})=>serial(async()=>{
   const records=await read(),record=owned(records,id,owner);
   if(record.confirmed)fail('PREVIEW_ALREADY_CONFIRMED');
   await validate(record);record.confirmed=true;record.confirmedAt=now();await write(records);
   return {id,accountId:record.preview.accountId,confirmed:true};
  }),
  cancel:({id,owner})=>serial(async()=>{
   const records=await read(),record=owned(records,id,owner);
   record.confirmed=false;record.preview.status='cancelled';await write(records);return {id,cancelled:true};
  }),
  // The UI cannot execute a confirmation owned by another extension document.
  loadOwnedConfirmed: ({id,owner})=>serial(async()=>{
   const record=owned(await read(),id,owner);
   if(!record.confirmed)return null;
   await validate(record);return {preview:structuredClone(record.preview),confirmed:true};
  }),
  // Internal only: a running task was admitted while this confirmation was live.
  // Cancellation/replacement, account or snapshot changes still revoke execution.
  loadExecutionConfirmation: task=>serial(async()=>{
   const record=(await read())[task?.previewId];if(!record?.confirmed)return null;
   if(!Number.isSafeInteger(record.confirmedAt)||record.confirmedAt>task.createdAt)fail('INVALID_EXECUTION_CONFIRMATION');
   // Runner checks the bound execution page/account before claim and each click.
   // Re-probing unrelated tabs here both adds latency and changes identity scope.
   const account=await loadAccount(record.preview.accountId);
   if(!account)fail('ACCOUNT_UNAVAILABLE');
   const checked=checkExecutionPreview(account,record.preview,account.accountId,task,now());
   if(!checked.ok)fail(checked.reason);
   return {preview:structuredClone(record.preview),confirmed:true};
  }),
  // Internal queue dependency, intentionally not exposed as a message action.
  loadConfirmed: id=>serial(async()=>{
   const record=(await read())[id];if(!record?.confirmed)return null;
   await validate(record);return {preview:structuredClone(record.preview),confirmed:true};
  })
 };
}
export function createCleanupPreviewMessageHandler(api,previews){
 return async(request,sender)=>{
  const trusted=sender?.id===api.runtime.id&&sender.url?.split('#')[0]===api.runtime.getURL('ui/index.html')&&typeof sender.documentId==='string'&&sender.documentId.length>0;
  if(!trusted)return {status:'failed',reason:'UNTRUSTED_SENDER'};
  const actions={'blue-friends:cleanup-preview':'create','blue-friends:cleanup-confirm':'confirm','blue-friends:cleanup-cancel':'cancel'};
  const action=Object.hasOwn(actions,request?.type)?actions[request.type]:null;if(!action)return {status:'failed',reason:'UNKNOWN_MESSAGE'};
  try{
   const args=action==='create'?{accountId:request.accountId,selectedIds:request.selectedIds,action:request.action,sourceTaskId:request.sourceTaskId,owner:sender.documentId}:{id:request.id,owner:sender.documentId};
   return {status:'ok',result:await previews[action](args)};
  }catch(error){return {status:'failed',reason:error.message}}
 };
}
