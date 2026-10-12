export const RECHECK_MESSAGES=new Set(['start','stop','status'].map(action=>`blue-friends:cleanup-recheck-${action}`));
export function createCleanupRecheckMessageHandler(api,controller){
 return async(request,sender)=>{
  if(sender?.id!==api.runtime.id||!(sender.url?.split('#')[0]===api.runtime.getURL('ui/index.html')||sender.url?.split('#')[0]===api.runtime.getURL('ui/popup.html')&&['blue-friends:cleanup-recheck-status','blue-friends:cleanup-recheck-stop'].includes(request?.type))||typeof sender.documentId!=='string'||!sender.documentId)return {status:'failed',reason:'UNTRUSTED_SENDER'};
  if(!RECHECK_MESSAGES.has(request?.type))return {status:'failed',reason:'UNKNOWN_MESSAGE'};
  const action=request.type.slice('blue-friends:cleanup-recheck-'.length);
  const fields=action==='start'?['type','accountId','maxTargets','durationMs']:action==='stop'?['type','id']:['type'];
  if(Object.keys(request).some(k=>!fields.includes(k))||action==='stop'&&(typeof request.id!=='string'||!/^[-\w]{1,100}$/.test(request.id)))return {status:'failed',reason:'INVALID_REQUEST'};
  try{return {status:'ok',result:await controller[action](action==='start'?{accountId:request.accountId,maxTargets:request.maxTargets,durationMs:request.durationMs}:action==='stop'?{id:request.id}:undefined)}}
  catch(error){return {status:'failed',reason:/^[A-Z_]{1,80}$/.test(error?.message)?error.message:'RECHECK_FAILED'}};
 };
}
