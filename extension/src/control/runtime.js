import {validateFeed} from '../announcements/client.js';
import {CONTROL_KEY,UPSTREAM_VERSION,policyState,validatePolicy,operationReason} from './policy.js';
const PRIVATE_KEY='blue-friends:preview-proof:v1',BASE='https://x.bktao.com';
export function createControlRuntime(api,{fetcher=(...args)=>fetch(...args),now=()=>Date.now()}={}){
 let cache={},pending=null,previewPending=null;
 const DAY=86400000,RETRY=900000,MANUAL=30000;
 const recent=(at,span)=>Number.isSafeInteger(at)&&now()>=at&&now()-at<span;
 const ready=api.storage.local.get(CONTROL_KEY).then(v=>{cache=v[CONTROL_KEY]??{}});
 const state=()=>policyState(cache,UPSTREAM_VERSION,now());
 async function request(path,data){const r=await fetcher(BASE+'/api/'+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},...(data?{body:JSON.stringify(data)}:{}),credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('CONTROL_UNAVAILABLE');return r.json()}
 async function refresh(force=false){await ready;if(pending)return pending;
  if(recent(cache.publicAttemptAt,force?MANUAL:cache.offline?RETRY:DAY))return state();
  pending=(async()=>{cache.publicAttemptAt=now();cache.offline=true;await api.storage.local.set({[CONTROL_KEY]:cache});
   try{const value=await request('client-state?version='+encodeURIComponent(UPSTREAM_VERSION));const valid=validatePolicy(value.policy),feed=validateFeed({serverTime:value.serverTime,announcements:value.announcements});if(valid.revision>=(cache.policy?.revision??-1))cache.policy=valid;cache.announcements={feed,receivedAt:now()};cache.offline=false;cache.updatedAt=now()}
   catch{cache.offline=true}
   await api.storage.local.set({[CONTROL_KEY]:cache});return state();
  })().finally(()=>pending=null);return pending;
 }
 async function refreshPreview(notified=false){await ready;if(previewPending)return previewPending;
  const saved=(await api.storage.local.get(PRIVATE_KEY))[PRIVATE_KEY];if(!saved)return state();
  if(!notified&&recent(cache.previewAttemptAt,cache.previewOffline?RETRY:MANUAL))return state();
  previewPending=(async()=>{cache.previewAttemptAt=now();await api.storage.local.set({[CONTROL_KEY]:cache});
   try{const p=await request('preview/status',{id:saved.id,proof:saved.proof});if(!Number.isSafeInteger(p.checkedAt)||!Number.isSafeInteger(p.validUntil))throw Error('INVALID_PREVIEW');const duration=Math.max(0,Math.min(DAY,p.validUntil-p.checkedAt));cache.preview={active:p.active===true,checkedAt:now(),validUntil:now()+duration,expiresAt:p.expiresAt,pending:p.pending===true};cache.previewOffline=false}catch{cache.previewOffline=true}
   await api.storage.local.set({[CONTROL_KEY]:cache});return state();
  })().finally(()=>previewPending=null);return previewPending;
 }
 async function opened(force=false){await refresh(force);await refreshPreview();return state()}
 async function authorize(kind){await ready;const reason=operationReason(state(),kind);if(reason)throw Error(reason)}
 async function begin(){await ready;const bytes=crypto.getRandomValues(new Uint8Array(32)),proof=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof));const proofHash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');const application=await request('preview/request',{proofHash,label:'蓝朋友 '+UPSTREAM_VERSION+' · X统一助手 '+api.runtime.getManifest().version+' · 本机浏览器'});cache.preview={active:false,pending:true,requestUntil:application.requestUntil};cache.previewAttemptAt=null;await api.storage.local.set({[PRIVATE_KEY]:{id:application.id,proof},[CONTROL_KEY]:cache});return {code:application.code,requestUntil:application.requestUntil}}
 api.runtime.onMessage.addListener((m,s,reply)=>{
  if(!['blue-friends:control-status','blue-friends:control-open','blue-friends:control-refresh','blue-friends:preview-request','blue-friends:preview-sync'].includes(m?.type))return false;
  const own=api.runtime.getURL('');let admin=false;try{const u=new URL(s.url);admin=u.origin===BASE&&u.pathname.startsWith('/admin/')&&Number.isInteger(s.tab?.id)&&s.frameId===0}catch{}const permitted=['blue-friends:preview-request','blue-friends:preview-sync'].includes(m.type)?admin:s.url?.startsWith(own);if(s.id!==api.runtime.id||!permitted){reply({error:'UNAUTHORIZED'});return false}
  (async()=>{await ready;if(m.type==='blue-friends:preview-sync'){if(previewPending)await previewPending;return refreshPreview(true)}return m.type==='blue-friends:preview-request'?begin():m.type==='blue-friends:control-refresh'?opened(true):m.type==='blue-friends:control-open'?opened():state()})().then(reply,()=>reply({error:'CONTROL_UNAVAILABLE'}));return true;
 });
 return {ready,state,refresh,refreshPreview,opened,authorize};
}
