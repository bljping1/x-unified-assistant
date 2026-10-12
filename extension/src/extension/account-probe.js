import {readCurrentAccount} from '../collection/current-account.js';
import {resolveAccountIdentity} from '../collection/account-identity.js';
const unavailable=reason=>({status:'unavailable',reason,profile:null});
const isX=url=>{try{return new URL(url).origin==='https://x.com'}catch{return false}};

// Display-only probe. Never opens, activates, navigates or modifies a tab.
export function createAccountProbe(api){
 return async({tabId}={})=>{
  if(!await api.permissions.contains({origins:['https://x.com/*']}))return unavailable('PERMISSION_REQUIRED');
  const tabs=(tabId!==undefined?[await api.tabs.get(tabId)] : await api.tabs.query({url:['https://x.com/*']})).filter(t=>isX(t.url)&&!t.incognito&&!t.discarded);
  if(!tabs.length)return unavailable('OPEN_X_REQUIRED');
  // The active X page is the best evidence of the user's current context.
  const focused=await api.tabs.query({active:true,lastFocusedWindow:true});
  const active=tabs.filter(t=>focused.some(f=>f.id===t.id));
  // Bound the work, not the user's number of open tabs. The workspace itself
  // is usually foreground; prefer recently used X pages for fresh sidebar evidence.
  const selected=active.length?[active[0]]:[...tabs].sort((a,b)=>(b.lastAccessed??0)-(a.lastAccessed??0)).slice(0,3);
  const profiles=[];let incompleteReason=null;
  for(const tab of selected){
   try{
    const results=await api.scripting.executeScript({target:{tabId:tab.id},world:'ISOLATED',injectImmediately:true,func:readCurrentAccount});
    const current=await api.tabs.get(tab.id);
    if(current.url!==tab.url||current.pendingUrl||current.discarded)return unavailable('PAGE_CHANGED');
    const result=results.find(r=>r.frameId===0)?.result;
    if(result?.status!=='identified'||!result.profile){
     const reason=result?.reason||'ACCOUNT_NOT_READY';
     // An incomplete background sidebar is not account evidence. Still inspect
     // every other bounded candidate and reject conflicting complete identities.
     if(!active.length&&['ACCOUNT_NAVIGATION_UNAVAILABLE','ACCOUNT_REGION_UNAVAILABLE','ACCOUNT_REGION_MISMATCH','ACCOUNT_NOT_READY'].includes(reason)){incompleteReason??=reason;continue;}
     return unavailable(reason);
    }
    const identityResults=await api.scripting.executeScript({target:{tabId:tab.id},world:'ISOLATED',injectImmediately:true,func:resolveAccountIdentity,args:[null,result.profile.handle,{includeDisplay:true}]});
    const identity=identityResults.find(r=>r.frameId===0)?.result;
    const after=await api.tabs.get(tab.id);
    if(after.url!==tab.url||after.pendingUrl||after.discarded)return unavailable('PAGE_CHANGED');
    if(identity?.reason==='ACCOUNT_CHANGED'||identity?.reason==='IDENTITY_CONFLICT')return unavailable(identity.reason);
    if(result.profile.source==='collapsed-account-navigation'){
     // Do not authorize from the profile link alone or from a cached account.
     if(identity?.status!=='resolved')return unavailable('ACCOUNT_REGION_UNAVAILABLE');
     const fresh=(await api.scripting.executeScript({target:{tabId:tab.id},world:'ISOLATED',injectImmediately:true,func:readCurrentAccount})).find(r=>r.frameId===0)?.result;
     const stable=await api.tabs.get(tab.id);
     if(stable.url!==tab.url||stable.pendingUrl||stable.discarded)return unavailable('PAGE_CHANGED');
     if(fresh?.status!=='identified')return unavailable(fresh?.reason||'ACCOUNT_NOT_READY');
     if(fresh.profile?.handle?.toLowerCase()!==result.profile.handle.toLowerCase())return unavailable('ACCOUNT_CHANGED');
    }

    profiles.push({...result.profile,name:result.profile.name||identity?.name||null,verification:result.profile.verification&&result.profile.verification!=='unknown'?result.profile.verification:identity?.verification||'unknown',avatar:result.profile.avatar??identity?.avatar??null,accountId:identity?.status==='resolved'?identity.accountId:null,identityStatus:identity?.reason||identity?.status||'IDENTITY_NOT_FOUND'});
   }catch{return unavailable('ACCOUNT_READ_FAILED')}
  }
  if(!profiles.length)return unavailable(incompleteReason||'ACCOUNT_NOT_READY');
  if(new Set(profiles.map(p=>p.handle.toLowerCase())).size!==1)return unavailable('ACCOUNT_CONFLICT');
  if(new Set(profiles.map(p=>p.accountId).filter(Boolean)).size>1)return unavailable('IDENTITY_CONFLICT');
  return {status:'identified',profile:profiles.find(p=>p.accountId&&p.identityStatus==='resolved')??profiles[0]};
 };
}

export function createAccountMessageHandler(api,session){
 return async(request,sender)=>{
  const trusted=sender?.id===api.runtime.id&&['ui/index.html','ui/popup.html','suite/index.html','suite/popup.html'].some(p=>sender.url?.split('#')[0]===api.runtime.getURL(p));
  if(!trusted)return {status:'failed',reason:'UNTRUSTED_SENDER'};
  if(request?.type!=='blue-friends:account-refresh')return {status:'failed',reason:'UNKNOWN_MESSAGE'};
  const account=await session.refresh();
  if(account?.status==='identified'&&account.profile?.accountId&&api.storage?.local){
   // A partial navigation render must not erase a same-account display image.
   if(!account.profile.avatar&&api.storage.local.get){try{const key='blue-friends:profile:'+account.profile.accountId,old=(await api.storage.local.get(key))?.[key]?.profile;
    if(old?.accountId===account.profile.accountId&&old.handle?.toLowerCase()===account.profile.handle.toLowerCase()&&old.avatar){const url=new URL(old.avatar);if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&url.hostname==='pbs.twimg.com'&&url.pathname.startsWith('/profile_images/'))account.profile.avatar=url.href}
   }catch{}}
   const value={profile:account.profile,observedAt:Date.now()};
   try{await api.storage.local.set({['blue-friends:profile:'+account.profile.accountId]:value,'blue-friends:last-profile':value})}catch{/* Display cache failure must not invalidate a fresh read. */}
  }
  return {status:'ok',account};
 };
}
