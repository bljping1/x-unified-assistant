const READ_ONLY_ACTIONS=new Set(['status','recheck-status']);

export async function requestCleanup(api,action,args={}){
 const send=()=>api.runtime.sendMessage({type:'blue-friends:cleanup-'+action,...args});
 for(let attempt=0;;attempt++){
  let response;
  try{response=await send()}
  catch(error){
   const detail=error?.message||'';
   if(/extension context invalidated/i.test(detail))throw Error('CLEANUP_CONTEXT_INVALIDATED');
   if(!/message (?:port|channel) closed|receiving end does not exist|could not establish connection/i.test(detail))throw error;
   if(attempt===0&&READ_ONLY_ACTIONS.has(action))continue;
   throw Error('CLEANUP_CHANNEL_CLOSED');
  }
  if(response?.status!=='ok')throw Error(response?.reason||'REQUEST_FAILED');
  return response.result;
 }
}
