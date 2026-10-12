import {collectScanBatch} from './scan-batch.js';

// Only scroll a verified task document. No focus, clicks or navigation.
export function advanceFollowingPage({handle},root=document){
 if(!root.querySelector('[data-testid=AppTabBar_Profile_Link]'))return {reason:'ACCOUNT_NAVIGATION_UNAVAILABLE'};
 if(root.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')?.toLowerCase()!==`/${handle.toLowerCase()}`)return {reason:'account-mismatch'};
 const scroller=root.scrollingElement;
 if(!scroller)return {reason:'not-ready'};
 const before=scroller.scrollTop;
 scroller.scrollTop+=Math.max(1,Math.floor(scroller.clientHeight/2));
 return {reason:'advanced',moved:scroller.scrollTop!==before};
}

// Bounded slice used by the background controller; visibility does not affect task ownership.
export function createScanRunner({tasks,tabs,api,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 let busy=false;
 return {async run({id,size=20,maxBatches=20,delayMs=500,pauseAtLimit=true}){
  if(busy)throw Error('RUNNER_ALREADY_ACTIVE');
  if(!Number.isSafeInteger(maxBatches)||maxBatches<1||maxBatches>100||!Number.isSafeInteger(delayMs)||delayMs<100||delayMs>2000)throw Error('INVALID_RUN_SLICE');
  busy=true;
  try{
   // Wait for the task document without reserving any row-reading allowance.
   for(let attempt=0;attempt<40;attempt++){
    const current=await tasks.status();
    if(current?.id!==id)throw Error('TASK_NOT_FOUND');
    if(current.status!=='running')return current;
    const page=await tabs.check({id});
    if(!page.loading)break;
    if(attempt===39)throw Error('PAGE_LOAD_TIMEOUT');
    await wait(250);
   }
   let stagnant=0;
   for(let i=0;i<maxBatches;i++){
    const before=await tasks.status();
    if(before?.id!==id)throw Error('TASK_NOT_FOUND');
    if(before.status!=='running')return before;
    const current=await collectScanBatch({tasks,tabs,api,id,size,allowEmpty:true});
    if(current.status!=='running')return current;
    let progressed=current.cursor!==before.cursor;
    if(current.batchReason==='batch-end'){
     const {tabId}=await tabs.check({id});
     const results=await api.scripting.executeScript({target:{tabId},world:'ISOLATED',func:advanceFollowingPage,args:[{handle:current.handle}]});
     await tabs.check({id});
     const advancement=results.find(r=>r.frameId===0)?.result;
     if(advancement?.reason!=='advanced')throw Error('PAGE_ADVANCE_BLOCKED');
     // Mounted cards can extend several viewports below the current position.
     // Empty reads while advancing toward their end are not a stalled list.
     progressed=progressed||advancement.moved===true;
    }
    stagnant=progressed?0:stagnant+1;
    if(stagnant>=3)return await tasks.pause({id,reason:'NO_PROGRESS'});
    await wait(delayMs);
   }
   const current=await tasks.status();
   return pauseAtLimit&&current?.id===id&&current.status==='running'?await tasks.pause({id,reason:'RUN_SLICE_ENDED'}):current;
  }catch(error){
   const current=await tasks.status();
   if(current?.id===id&&current.status==='running')await tasks.pause({id,reason:'PAGE_ERROR'});
   throw error;
  }finally{busy=false}
 }};
}
