import {mountFollowingTarget} from '../collection/mount-following-target.js';
// Locates only a selected, already-loaded target. Pagination is a separate gate;
// failure never means the target was checked, skipped, or successfully unfollowed.
export function createCleanupLocator({api,evidence,tasks,ensureLoaded,position=()=>null,generation=()=>0,now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 let busy=false;const located=new Map();
 return {forget:({taskId})=>located.delete(taskId),async locate(scope){
  if(busy)throw Error('LOCATOR_ALREADY_ACTIVE');busy=true;
  let deadline=now()+900000,binding;
  async function check(){
   if(now()>=deadline)throw Error('TARGET_LOCATION_TIMEOUT');
   const task=(await tasks.history()).tasks.find(t=>t.id===scope.taskId);
   if(task?.status!=='running'||task.accountId!==scope.accountId||!task.items.some(i=>i.personId===scope.personId&&i.status==='queued'))throw Error('TARGET_NOT_QUEUED');
   const page=await evidence.checkPage(scope);
   if(page?.owned!==true||page.accountId!==scope.accountId)throw Error('EXECUTION_PAGE_UNAVAILABLE');
   if(binding&&(page.tabId!==binding.tabId||page.documentId!==binding.documentId||page.url!==binding.url||page.observerHandle!==binding.observerHandle))throw Error('DOCUMENT_CHANGED');
   binding??=page;return page;
  }
  try{
   await check();
   if(typeof ensureLoaded!=='function'||await ensureLoaded({...scope,check,deadline})!==true)throw Error('TARGET_PAGE_NOT_LOADED');
   await check();deadline=now()+60000;let stalls=0,lastY=null,mountStarted=false;
   const index=position(scope),prior=located.get(scope.taskId);
   const forward=Number.isSafeInteger(index)&&prior?.documentId===binding.documentId&&prior.generation===generation(scope)&&index>=prior.index;
   for(let step=0;step<400;step++){
    const page=await check();
    const frames=await api.scripting.executeScript({target:{tabId:page.tabId,documentIds:[page.documentId]},world:'MAIN',func:mountFollowingTarget,args:[{url:page.url,handle:page.observerHandle,personId:scope.personId,expiresAt:Math.min(deadline,now()+1500),reset:!mountStarted&&!forward}]});
    const main=frames.filter(f=>f.frameId===0);
    if(main.length!==1||main[0].documentId!==page.documentId)throw Error('DOCUMENT_CHANGED');
    await check();const result=main[0].result;
    // A buffered response can precede React mounting its first list cell.
    // Wait only for this transient state; ownership and task guards run each time.
    if(result?.error==='NO_CELL'){await wait(250);continue}
    if(result?.error)throw Error(result.error);
    mountStarted=true;
    if(result?.rendered===true){if(Number.isSafeInteger(index))located.set(scope.taskId,{documentId:binding.documentId,index,generation:generation(scope)});return {rendered:true,steps:step+1}}
    if(result?.rendered!==false||!Number.isFinite(result.scrollY))throw Error('INVALID_MOUNT_RESULT');
    stalls=lastY===result.scrollY?stalls+1:0;lastY=result.scrollY;
    // The alternate list loads through its own scrolling; allow bounded load time.
    if(stalls>=(binding.kind==='verified-followers'?20:3))throw Error('TARGET_LOCATION_STALLED');
    await wait(binding.kind==='verified-followers'?500:250);
   }
   throw Error('TARGET_LOCATION_LIMIT');
  }finally{busy=false}
 }};
}
