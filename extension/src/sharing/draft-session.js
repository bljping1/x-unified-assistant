/** Platform-independent attachment coordinator. An approved, verified X adapter is still required. */
export class DraftError extends Error{constructor(code){super(code);this.code=code}}
const fail=code=>{throw new DraftError(code)};
const equalBinding=(s,i)=>s?.open===true&&s.accountId===i.accountId&&s.composerId===i.composerId&&s.sessionId===i.sessionId;
function checkSnapshot(s,intent){if(!equalBinding(s,intent))fail('COMPOSER_OR_ACCOUNT_CHANGED');if(typeof s.text!=='string'||!Array.isArray(s.attachments)||!Number.isInteger(s.maxAttachments)||s.maxAttachments<1)fail('UNSUPPORTED_COMPOSER');if(s.attachments.some(a=>typeof a.id!=='string'||!a.id)||new Set(s.attachments.map(a=>a.id)).size!==s.attachments.length)fail('UNSUPPORTED_COMPOSER');return s}
const matching=(snapshot,digest)=>snapshot.attachments.find(a=>a.digest===digest&&a.ready===true);
async function imageDigest(blob){
 if(!(blob instanceof Blob)||blob.type!=='image/png'||blob.size<8||blob.size>8*1024*1024)fail('INVALID_PNG');
 const bytes=new Uint8Array(await blob.arrayBuffer());if(![137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))fail('INVALID_PNG');
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
/** No publication method exists on this interface. All mutating calls target one bound composer. */
export class DraftSession{
 constructor({timeoutMs=15000,maxOperations=100}={}){this.operations=new Map();this.composers=new Map();this.timeoutMs=timeoutMs;this.maxOperations=maxOperations}
 async attach(intent,adapter,{signal}={}){
  // Capture the caller's values before hashing yields; later UI edits belong to a new intent.
  intent=Object.freeze({...intent});
  for(const key of ['operationId','accountId','composerId','sessionId'])if(typeof intent[key]!=='string'||!intent[key]||intent[key].length>100)fail('INVALID_INTENT');
  if(typeof intent.caption!=='string'||intent.caption.length>10000)fail('INVALID_CAPTION');
  const digest=await imageDigest(intent.blob),fingerprint=JSON.stringify([intent.accountId,intent.composerId,intent.sessionId,digest,intent.caption]);
  let operation=this.operations.get(intent.operationId);
  if(operation&&operation.fingerprint!==fingerprint)fail('OPERATION_CONFLICT');
  if(operation?.running)return operation.running;
  if(!operation){if(this.operations.size>=this.maxOperations)fail('SESSION_LIMIT');operation={fingerprint,digest,submissionStarted:false,mutationStarted:false,pendingCalls:0};this.operations.set(intent.operationId,operation)}
  const key=JSON.stringify([intent.accountId,intent.composerId,intent.sessionId]);
  const owner=this.composers.get(key);
  if(owner&&!owner.running&&!owner.pendingCalls)this.composers.delete(key);
  if(this.composers.has(key)){
   if(owner===operation)return {status:'needs_review',operationId:intent.operationId,published:false,reason:'ADAPTER_STILL_RUNNING'};
   fail('COMPOSER_BUSY');
  }
  this.composers.set(key,operation);
  operation.running=this.run(intent,adapter,operation,signal);
  try{return await operation.running}finally{operation.running=null;if(!operation.pendingCalls)this.composers.delete(key)}
 }
 async run(intent,adapter,operation,parentSignal){
  const controller=new AbortController();let timedOut=false;const abort=()=>controller.abort();if(parentSignal?.aborted)abort();parentSignal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(()=>{timedOut=true;controller.abort()},this.timeoutMs),signal=controller.signal;
  const call=async fn=>{if(signal.aborted)fail(timedOut?'TIMEOUT':'CANCELLED');let listener;const stopped=new Promise((_,reject)=>{listener=()=>reject(new DraftError(timedOut?'TIMEOUT':'CANCELLED'));signal.addEventListener('abort',listener,{once:true})});try{operation.pendingCalls++;const pending=Promise.resolve().then(()=>{if(signal.aborted)fail('CANCELLED');return fn()}).finally(()=>{operation.pendingCalls--});return await Promise.race([pending,stopped])}finally{signal.removeEventListener('abort',listener)}};
  const snapshot=async()=>checkSnapshot(await call(()=>adapter.snapshot({signal})),intent);
  const outcome=(status,extra={})=>({status,operationId:intent.operationId,published:false,...extra});
  try{
   let before=await snapshot();let found=matching(before,operation.digest);
   // Also protect companion attachments when the target image was already present.
   operation.existingIds??=before.attachments.map(a=>a.id);
   if(!found){
    if(operation.submissionStarted)return outcome('needs_review',{reason:'PREVIOUS_SUBMISSION_UNCONFIRMED'});
    if(before.attachments.length>=before.maxAttachments)fail('ATTACHMENT_LIMIT');
    // Capture existing attachment identities; never remove or recreate user attachments.
    operation.submissionStarted=true;operation.mutationStarted=true;
    await call(()=>adapter.submitPng({blob:intent.blob,digest:operation.digest,operationId:intent.operationId,...intentBinding(intent),signal}));
    await call(()=>adapter.waitForAttachment({digest:operation.digest,...intentBinding(intent),signal}));
    const observed=await snapshot();found=matching(observed,operation.digest);
    if(!found)fail('ATTACHMENT_NOT_VERIFIED');
    if(operation.existingIds.some(id=>!observed.attachments.some(a=>a.id===id)))fail('EXISTING_ATTACHMENT_CHANGED');
    before=observed;
   }
   if(operation.existingIds?.some(id=>!before.attachments.some(a=>a.id===id)))fail('EXISTING_ATTACHMENT_CHANGED');
   let caption='existing_text_preserved';
   if(!intent.caption)caption='not_requested';
   else if(before.text===intent.caption)caption='already_present';
   else if(before.text===''){
    // Adapter must implement the empty check and text change together, without overwriting edits.
    if(operation.captionAttempted)return outcome('needs_review',{reason:'PREVIOUS_CAPTION_UNCONFIRMED'});
    operation.captionAttempted=true;operation.mutationStarted=true;
    await call(()=>adapter.applyCaptionIfEmpty({text:intent.caption,...intentBinding(intent),signal}));
    const after=await snapshot();caption=after.text===intent.caption?'applied':'not_applied';
   }
   const final=await snapshot();if(!matching(final,operation.digest))fail('ATTACHMENT_REMOVED');
   if(operation.existingIds?.some(id=>!final.attachments.some(a=>a.id===id)))fail('EXISTING_ATTACHMENT_CHANGED');
   return outcome('attached',{attachmentId:found.id,caption,needsUserPublish:true});
  }catch(e){return outcome(operation.mutationStarted?'needs_review':e.code==='CANCELLED'?'cancelled':'failed',{reason:e.code??'ADAPTER_ERROR'})}
  finally{clearTimeout(timer);parentSignal?.removeEventListener('abort',abort)}
 }
}
function intentBinding({accountId,composerId,sessionId}){return {accountId,composerId,sessionId}}
