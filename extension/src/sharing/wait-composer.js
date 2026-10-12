const URL='https://x.com/compose/post';
/** Subscribe before navigating; throttled timers must not miss a committed page. */
export function navigateToComposer(api,tabId,{timeoutMs=15000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 return new Promise((resolve,reject)=>{
  let finished=false,timer;
  const finish=(error,tab)=>{if(finished)return;finished=true;clearTimer(timer);api.tabs.onUpdated?.removeListener(updated);api.tabs.onRemoved?.removeListener(removed);error?reject(error):resolve(tab)};
  const check=async(final=false)=>{
   try{const tab=await api.tabs.get(tabId);if(finished)return;
    if(tab.url===URL&&(!tab.pendingUrl||tab.pendingUrl===URL))finish(null,tab);
    else if(final)finish(Error('PAGE_LOAD_TIMEOUT'));
   }catch(error){finish(error)}
  };
  const updated=(id,change)=>{if(id===tabId&&(change.url||change.status))void check()};
  const removed=id=>{if(id===tabId)finish(Error('SHARE_TAB_CLOSED'))};
  api.tabs.onUpdated?.addListener(updated);api.tabs.onRemoved?.addListener(removed);
  timer=setTimer(()=>void check(true),timeoutMs);
  Promise.resolve().then(()=>api.tabs.update(tabId,{url:URL})).then(()=>check(),error=>finish(error));
 });
}
