import {mountConnectionDiagnostic} from './connection-diagnostic.js';
import {accountReadDeadline} from '../src/extension/account-session.js';
import {cachedDisplayProfile,canDisplayCachedProfile} from './account-display.js';
import {openConnectionPage} from './connection.js';
import {paintVerification} from './x-verification.js';
import {paintAvatar,clearAvatar} from './avatar.js';
// Shared display component; detecting an account does not start a scan.
export function mountCurrentAccount(root,{api=globalThis.chrome,onProfile=()=>{},onDisplayProfile=()=>{}}={}){
 let disposed=false,ticket=0,connecting=false,lastProfile=null;
 const avatar=root.querySelector('[data-account-avatar]'),name=root.querySelector('[data-account-name]'),detail=root.querySelector('[data-account-detail]'),badge=root.querySelector('[data-account-badge]'),action=root.querySelector('[data-account-action]');
 const explanations={ACCOUNT_NAVIGATION_UNAVAILABLE:'当前 X 页面未显示账号入口，暂时无法核验登录身份。请等待页面加载完成；若仍未恢复，请回到 X 首页后重试。已有记录保留。',PERMISSION_REQUIRED:'连接 X 后，自动识别你的账号。',OPEN_X_REQUIRED:'无需提前打开 X；开始检测时会自动在后台核验登录账号。',ACCOUNT_CONFLICT:'多个页面的账号不一致，请先确认当前 X 账号。',PAGE_CHANGED:'X 页面正在变化，请稍后重试。',ACCOUNT_REGION_UNAVAILABLE:'X 账号区域尚未就绪，请稍后重试。',ACCOUNT_REGION_MISMATCH:'X 页面中的账号信息不一致，请刷新 X 页面后重新识别。',ACCOUNT_READ_TIMEOUT:'账号识别超时，请确认 X 已登录后重试。',ACCOUNT_READ_FAILED:'暂时无法读取 X 账号，请重试。'};
 const diagnostic=mountConnectionDiagnostic(detail.parentElement,{api});
 let reason='NOT_CHECKED';
 function show(profile,text,stale=false){
  name.textContent=profile.name||profile.handle;detail.textContent=text;detail.removeAttribute('title');paintVerification(badge,profile,{stale});paintAvatar(avatar,profile);root.dataset.identityState=stale?'cached':'identified';onDisplayProfile(profile,{stale});
 }
 function clear(text){
  name.textContent='X 统一助手';detail.textContent=text;detail.removeAttribute('title');badge.hidden=true;root.dataset.identityState='unavailable';
  clearAvatar(avatar);const icon=document.createElement('i');icon.setAttribute('data-lucide','user-round');avatar.append(icon);globalThis.lucide?.createIcons();onProfile(null);onDisplayProfile(null,{stale:false});
 }
 async function refresh({manual=false}={}){
  if(disposed)return;
  const run=++ticket;diagnostic.update(null);
  if(lastProfile){if(root.dataset.identityState==='loading')show(lastProfile,'@'+lastProfile.handle+' · 正在核验',true)}
  else{root.dataset.identityState='loading';detail.textContent='正在识别 X 账号…'}
  action.disabled=true;action.hidden=!lastProfile;if(lastProfile)action.textContent='重新识别';
  try{
   if(!api?.runtime?.sendMessage){reason='EXTENSION_REQUIRED';clear('请在 Chrome 插件中连接 X。');action.hidden=true;return}
   const response=await accountReadDeadline(api.runtime.sendMessage({type:'blue-friends:account-refresh'}),12000);
   if(disposed||run!==ticket)return;
   const account=response?.account;
   if(response?.status!=='ok'||account?.status!=='identified'){
    reason=account?.reason||response?.reason||'ACCOUNT_READ_FAILED';
    if(lastProfile&&canDisplayCachedProfile(reason)){show(lastProfile,'@'+lastProfile.handle+' · 上次识别，当前待核验',true);detail.title=explanations[reason]||'请重新识别当前账号';onProfile(null)}else{lastProfile=null;clear(explanations[reason]||'账号尚未识别，请稍后重试。')}action.textContent=reason==='PERMISSION_REQUIRED'?'连接 X':reason==='OPEN_X_REQUIRED'&&!lastProfile?'打开 X':'重新识别';return;
   }
   const profile=account.profile;lastProfile=profile;reason=null;show(profile,'@'+profile.handle+(manual?' · 已重新识别':' · 已确认'));detail.title='最近确认：'+new Date().toLocaleTimeString('zh-CN');
   action.textContent='重新识别';onProfile(profile);
  }catch(error){if(!disposed&&run===ticket){reason=error.message==='ACCOUNT_READ_TIMEOUT'?'ACCOUNT_READ_TIMEOUT':'ACCOUNT_READ_FAILED';if(lastProfile){show(lastProfile,'@'+lastProfile.handle+' · 上次识别，当前待核验',true);onProfile(null)}else clear(explanations[reason]);action.textContent='重新识别'}}
  finally{if(!disposed&&run===ticket){diagnostic.update(reason);action.disabled=false;action.hidden=reason==='EXTENSION_REQUIRED';action.classList.toggle('account-connect',!lastProfile)}}
 }
 action.onclick=async()=>{
  if(connecting)return;
  if(reason==='OPEN_X_REQUIRED'){try{await openConnectionPage(api);if(!disposed)detail.textContent='已打开 X；确认登录后返回这里，将自动识别。'}catch{if(!disposed)detail.textContent='无法打开 X，请手动打开 x.com 后返回。'}return;}
  if(reason==='PERMISSION_REQUIRED'){
   connecting=true;action.disabled=true;
   try{
    // Request directly in the click handler, preserving Chrome's user gesture.
    const granted=await api.permissions.request({origins:['https://x.com/*']});
    if(disposed)return;
    if(!granted){detail.textContent='未获得 X 访问权限，可随时重新连接。';return}
   }catch{if(!disposed)detail.textContent='连接未完成，请重试。';return}
   finally{connecting=false;if(!disposed)action.disabled=false}
  }
  await refresh({manual:true});
 };
 const onFocus=()=>{if(!connecting)void refresh()};
 window.addEventListener('focus',onFocus);
 const onPermission=()=>{if(!disposed)void refresh()};
 api?.permissions?.onRemoved?.addListener(onPermission);
 api?.permissions?.onAdded?.addListener(onPermission);
 root.dataset.identityState='loading';action.hidden=true;action.disabled=true;
 const ready=(async()=>{
  try{const data=await accountReadDeadline(api?.storage?.local?.get('blue-friends:last-profile'),3000),p=cachedDisplayProfile(data);
   if(!disposed&&ticket===0&&p&&/^[1-9]\d{0,24}$/.test(p.accountId)&&/^[A-Za-z0-9_]{1,15}$/.test(p.handle))lastProfile=p;
  }catch{}
  if(!disposed)return refresh();
 })();
 return {ready,refresh,dispose(){diagnostic.dispose();clearAvatar(avatar);disposed=true;ticket++;window.removeEventListener('focus',onFocus);api?.permissions?.onRemoved?.removeListener(onPermission);api?.permissions?.onAdded?.removeListener(onPermission);action.onclick=null}};
}
