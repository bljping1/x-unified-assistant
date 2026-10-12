export function createAccountVerifier(probe){
 return async()=>{
  // Fresh read on every start/resume; never authorize from cached display state.
  const result=await probe();
  if(result?.status!=='identified')throw Error(result?.reason||'ACCOUNT_NOT_READY');
  const {accountId,handle,identityStatus}=result.profile||{};
  if(identityStatus!=='resolved'||typeof accountId!=='string'||!/^[1-9]\d{0,24}$/.test(accountId)||!/^[A-Za-z0-9_]{1,15}$/.test(handle||''))throw Error('ACCOUNT_ID_UNVERIFIED');
  return {accountId,handle};
 };
}

// Used by explicit scan and relationship actions, never by display refresh.
// A saved identity is a requested scope; this temporary page supplies fresh proof.
export function createInteractiveAccountVerifier(api,probe,{wait=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 return createAccountVerifier(async()=>{
  const existing=await probe();if(existing?.reason!=='OPEN_X_REQUIRED')return existing;
  const url='https://x.com/home';let tab;
  try{
   tab=await api.tabs.create({url,active:false});
   for(let i=0;i<60;i++){
    const current=await api.tabs.get(tab.id);
    if(current.discarded)throw Error('ACCOUNT_PAGE_UNAVAILABLE');
    const destination=current.pendingUrl||current.url||'';
    if(/^https:\/\/x\.com\/(?:i\/flow\/login|login)(?:[/?#]|$)/.test(destination))throw Error('X_LOGIN_REQUIRED');
    if(destination&&destination!=='about:blank'&&destination!==url)throw Error('ACCOUNT_PAGE_CHANGED');
    if(current.url===url&&!current.pendingUrl&&current.status!=='loading'){
     const result=await probe({tabId:tab.id});
     if(result?.status==='identified'&&result.profile?.identityStatus==='resolved')return result;
     if(result?.status!=='identified'&&!['ACCOUNT_NAVIGATION_UNAVAILABLE','ACCOUNT_REGION_UNAVAILABLE','ACCOUNT_REGION_MISMATCH','ACCOUNT_NOT_READY','ACCOUNT_READ_FAILED','PAGE_CHANGED'].includes(result?.reason))return result;
    }
    await wait(500);
   }
   throw Error('ACCOUNT_PAGE_TIMEOUT');
  }finally{
   if(tab){const current=await api.tabs.get(tab.id).catch(()=>null);
    // Only close our own untouched verification page. Never close a page the user took over.
    if(current&&!current.active&&current.url===url&&!current.pendingUrl)await api.tabs.remove(tab.id).catch(()=>{});
   }
  }
 });
}

// Keep the scan entry point compatible; all interactive actions share this policy.
export const createScanAccountVerifier=createInteractiveAccountVerifier;
