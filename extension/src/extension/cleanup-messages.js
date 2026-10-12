export const CLEANUP_MESSAGES=new Set(['status','start','stop','confirm-start','dismiss'].map(action=>`blue-friends:cleanup-${action}`));
export function createCleanupMessageHandler(api,controller){
 return async(request,sender)=>{
  const trusted=sender?.id===api.runtime.id&&(sender.url?.split('#')[0]===api.runtime.getURL('ui/index.html')||sender.url?.split('#')[0]===api.runtime.getURL('ui/popup.html')&&['blue-friends:cleanup-status','blue-friends:cleanup-stop'].includes(request?.type))&&typeof sender.documentId==='string'&&!!sender.documentId;
  if(!trusted)return {status:'failed',reason:'UNTRUSTED_SENDER'};
  if(!CLEANUP_MESSAGES.has(request?.type))return {status:'failed',reason:'UNKNOWN_MESSAGE'};
  try{
   const requested=request.type.slice('blue-friends:cleanup-'.length),action=requested==='confirm-start'?'confirmAndStart':requested;
   const args=['start','confirmAndStart'].includes(action)?{previewId:request.previewId,owner:sender.documentId}:action==='stop'?{id:request.id}:action==='dismiss'?{id:request.id,accountId:request.accountId}:undefined;
   return {status:'ok',result:await controller[action](args)};
  }catch(error){return {status:'failed',reason:error.message}}
 };
}
