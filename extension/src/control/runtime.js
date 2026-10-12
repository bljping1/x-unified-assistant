// 关系模块的本地运行时：不连接任何远端服务器，没有远程开关、公告或强制升级。
// 功能开关固定为本地默认值（发现榜单关闭，检测/整理/补查开放），旧缓存里的远端策略一律忽略。
import {LOCAL_VERSION,policyState,operationReason} from './policy.js';
export function createControlRuntime(api,{now=()=>Date.now()}={}){
 const ready=Promise.resolve();
 const state=()=>policyState({},LOCAL_VERSION,now());
 const refresh=async()=>state(),refreshPreview=async()=>state(),opened=async()=>state();
 async function authorize(kind){const reason=operationReason(state(),kind);if(reason)throw Error(reason)}
 api.runtime.onMessage.addListener((m,s,reply)=>{
  if(!['blue-friends:control-status','blue-friends:control-open','blue-friends:control-refresh','blue-friends:preview-request','blue-friends:preview-sync'].includes(m?.type))return false;
  const own=api.runtime.getURL('');if(s.id!==api.runtime.id||!s.url?.startsWith(own)||m.type.startsWith('blue-friends:preview-')){reply({error:'UNAUTHORIZED'});return false}
  reply(state());return false;
 });
 return {ready,state,refresh,refreshPreview,opened,authorize};
}
