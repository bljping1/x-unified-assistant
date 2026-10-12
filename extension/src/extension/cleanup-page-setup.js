// Install the existing bounded observer before the cleanup page's first request.
// This reserves no scan task and exposes no action entry point.
export function createCleanupPageSetup(api,{now=Date.now,uuid=()=>crypto.randomUUID()}={}){
 return {
  async prepare({id,accountId,handle,listKind='following'}){
   if(typeof id!=='string'||!id||!/^\d{1,25}$/.test(accountId||'')||!/^[A-Za-z0-9_]{1,15}$/.test(handle||''))throw Error('INVALID_CLEANUP_SETUP');
   if(!['following','followers'].includes(listKind))throw Error('INVALID_CLEANUP_SETUP');
   const marker=uuid().replaceAll('-','');if(!/^[a-f0-9]{32}$/.test(marker))throw Error('INVALID_PAGE_MARKER');
   const setup={listKind,registrationId:`bf-cleanup-${marker}`,key:`__blueFriendsFollowing_${marker}`,accountId,token:uuid(),expiresAt:now()+300000};
   if(!setup.token||setup.token.length>100)throw Error('INVALID_PAGE_TOKEN');
   setup.url=`https://x.com/${handle}/${listKind}?${new URLSearchParams({bf_cleanup_visible:'1',bf_cleanup:id,bf_task:marker,bf_account:accountId,bf_token:setup.token,bf_until:String(setup.expiresAt)})}`;
   try{await api.scripting.registerContentScripts([{id:setup.registrationId,matches:[setup.url],js:['src/collection/following-bootstrap.js'],world:'MAIN',runAt:'document_start',persistAcrossSessions:false}]);}
   catch(error){await api.scripting.unregisterContentScripts({ids:[setup.registrationId]}).catch(()=>{});throw error}
   return setup;
  },
  async cleanup(setup){
   if(!/^bf-cleanup-[a-f0-9]{32}$/.test(setup?.registrationId||''))throw Error('INVALID_REGISTRATION');
   await api.scripting.unregisterContentScripts({ids:[setup.registrationId]});
  }
 };
}
