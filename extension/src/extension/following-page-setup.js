// Setup for the future response runner. Not enabled for the existing DOM runner.
export function createFollowingPageSetup(api,tasks,{now=Date.now,uuid=()=>crypto.randomUUID()}={}){
 return {
  async prepare(task){
   const marker=uuid().replaceAll('-','');if(!/^[a-f0-9]{32}$/.test(marker))throw Error('INVALID_PAGE_MARKER');
   const claimed=await tasks.claim({id:task.id,accountId:task.accountId,size:50,retainOnPause:true});
   const setup={registrationId:`bf-following-${marker}`,marker,key:`__blueFriendsFollowing_${marker}`,accountId:task.accountId,token:claimed.lease.token,budget:claimed.lease.budget,expiresAt:now()+300000};
   const query=new URLSearchParams({bf_scan:'1',bf_task:marker,bf_account:setup.accountId,bf_token:setup.token,bf_until:String(setup.expiresAt)});
   setup.url=`https://x.com/${task.handle}/${task.listKind==='followers'?'followers':'following'}?${query}`;
   try{await api.scripting.registerContentScripts([{id:setup.registrationId,matches:[setup.url],js:['src/collection/following-bootstrap.js'],runAt:'document_start',world:'MAIN',persistAcrossSessions:false}]);}
   catch(error){await api.scripting.unregisterContentScripts({ids:[setup.registrationId]});throw error;}
   return setup;
  },
  async cleanup(setup){
   if(!/^bf-following-[a-f0-9]{32}$/.test(setup?.registrationId||''))throw Error('INVALID_REGISTRATION');
   const found=await api.scripting.getRegisteredContentScripts({ids:[setup.registrationId]});
   if(found.length)await api.scripting.unregisterContentScripts({ids:[setup.registrationId]});
  }
 };
}
