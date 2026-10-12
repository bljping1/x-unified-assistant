import {accountReadDeadline} from '../src/extension/account-session.js';
const codes=new Set(['ACCOUNT_NAVIGATION_UNAVAILABLE','PERMISSION_REQUIRED','OPEN_X_REQUIRED','ACCOUNT_CONFLICT','PAGE_CHANGED','ACCOUNT_REGION_UNAVAILABLE','ACCOUNT_REGION_MISMATCH','ACCOUNT_READ_TIMEOUT','ACCOUNT_READ_FAILED','ACCOUNT_NOT_READY','ACCOUNT_CHANGED','IDENTITY_CONFLICT','IDENTITY_NOT_FOUND']);
// Strict allowlist: never serialize API responses, profile fields or error messages.
export function connectionDiagnostic({reason,version,permission}={}){
 return ['X 统一助手连接诊断 v1',`插件版本：${/^\d+(\.\d+){1,3}$/.test(version)?version:'未知'}`,`失败代码：${codes.has(reason)?reason:'UNKNOWN'}`,`X 网站权限：${permission===true?'已授权':permission===false?'未授权':'未能读取'}`,'不含账号资料、页面地址或登录凭据。'].join('\n');
}
export function mountConnectionDiagnostic(host,{api=globalThis.chrome}={}){
 const node=document.createElement('div');node.hidden=true;node.dataset.connectionDiagnostic='';
 const button=document.createElement('button');button.type='button';button.className='text-link';button.textContent='复制连接诊断';
 const status=document.createElement('small');status.setAttribute('role','status');
 const fallback=document.createElement('textarea');fallback.hidden=true;fallback.readOnly=true;fallback.setAttribute('aria-label','连接诊断，可手动复制');fallback.style.cssText='width:100%;min-height:110px;margin-top:8px';
 node.append(button,status,fallback);host.append(node);let reason=null,disposed=false,generation=0;
 button.onclick=async()=>{
  const ticket=++generation,currentReason=reason;button.disabled=true;status.textContent='';
  let permission;try{permission=await accountReadDeadline(api?.permissions?.contains({origins:['https://x.com/*']}),2000)}catch{}
  let version;try{version=api?.runtime?.getManifest?.().version}catch{}
  if(disposed||ticket!==generation)return;
  const text=connectionDiagnostic({reason:currentReason,version,permission});
  try{await accountReadDeadline(navigator.clipboard.writeText(text),2000);if(!disposed&&ticket===generation)status.textContent=' 已复制，可发给开发者排查。'}catch{if(!disposed&&ticket===generation){fallback.value=text;fallback.hidden=false;fallback.focus();fallback.select();status.textContent=' 请复制下方诊断内容。'}}
  finally{if(!disposed&&ticket===generation)button.disabled=false}
 };
 return {update(next){if(next===reason)return;reason=next;generation++;button.disabled=false;status.textContent='';fallback.hidden=true;fallback.value='';node.hidden=!next||['NOT_CHECKED','EXTENSION_REQUIRED'].includes(next)},dispose(){disposed=true;generation++;button.onclick=null;node.remove()}};
}
