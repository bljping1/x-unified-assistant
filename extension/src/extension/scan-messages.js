export const SCAN_MESSAGES=new Set(['status','start','resume','pause','stop'].map(action=>`blue-friends:scan-${action}`));
export function createScanMessageHandler(api,controller){
 return async(request,sender)=>{
  const trusted=sender?.id===api.runtime.id&&['ui/index.html','ui/popup.html'].some(path=>sender.url?.split('#')[0]===api.runtime.getURL(path));
  if(!trusted)return {status:'failed',reason:'UNTRUSTED_SENDER'};
  if(!SCAN_MESSAGES.has(request?.type))return {status:'failed',reason:'UNKNOWN_MESSAGE'};
  try{
   const action=request.type.slice('blue-friends:scan-'.length);
   // Public callers cannot select internal retry/read budgets or inject verifiers.
   const args=action==='start'?{accountId:request.accountId,handle:request.handle,limit:request.limit,...(request.listKind!==undefined?{listKind:request.listKind}:{}),...(request.mode!==undefined?{mode:request.mode}:{}),...(request.window?{window:{days:request.window.days,from:request.window.from,to:request.window.to}}:{})}:{id:request.id};
   return {status:'ok',task:await controller[action](args)};
  }catch(error){return {status:'failed',reason:error.message}}
 };
}
