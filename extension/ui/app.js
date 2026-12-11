import {mountTooltips} from './tooltips.js';
const disposeTooltips=mountTooltips(document);window.addEventListener('pagehide',disposeTooltips,{once:true});
import {mountSettings} from './settings.js';
let settingsView=null;
import {mountControlUI} from './control.js';
import {mountCleanupToast} from './cleanup-toast.js';
const cleanupToast=mountCleanupToast();
window.addEventListener('pagehide',()=>cleanupToast.dispose(),{once:true});
import './product-credit.js';
import {createFeedback} from './feedback.js';
import {changedAccountIds} from './account-change.js';
import {cachedDisplayProfile} from './account-display.js';
import {mountCopyPreferences,markCopy} from './copy-preferences.js';
const copyPreferences=mountCopyPreferences(document.body);
window.addEventListener('pagehide',()=>copyPreferences.dispose(),{once:true});
import {paintAvatar,clearAvatar} from './avatar.js';
import {paintVerification} from './x-verification.js';
import {mountScanResults} from './scan-results.js';
import {mountScanPanel} from './scan-panel.js';
import {mountHome,disposeHome,mountDiscovery,pageHeading} from './home.js';
import {mountShare} from './share.js';
const announcementRoot=document.querySelector('#announcements');
const announcementVisibility=()=>{announcementRoot.hidden=true};
announcementVisibility(location.hash.slice(1).split('?')[0]||'home');
announcementRoot.hidden=true;
import {openDatabase} from '../src/storage/database.js';
import {mountFans} from '../suite/fans.js';
import {mountFollowing} from '../suite/following-ui.js';
import {mountRelations} from './relations.js';
import {mountBackup} from './backup.js';
import {mountHistory} from './history.js';
import {chinaTime} from '../src/sharing/cards.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let scan=null,history=null,resultsView=null,audit=null,auditDraft=null;
let db,current=null,view='home',selected='',epoch=0,share=null,relations=null,backup=null;
const controlUI=mountControlUI({onChange:state=>{if(db&&view==='rank'&&!controlUI.allowed('discovery')){view='home';location.hash='home';render()}}});
window.addEventListener('pagehide',()=>controlUI.dispose(),{once:true});
const feedback=createFeedback();
const message=(text,error=false)=>feedback.show(text,error);
window.addEventListener('pagehide',()=>feedback.dispose(),{once:true});
let accountLabelsTicket=0;
async function paintAccountLabels(){
 const ticket=++accountLabelsTicket,options=[...$('#account').options].filter(o=>o.value);let cache={};
 try{cache=await globalThis.chrome?.storage?.local?.get([...options.map(o=>'blue-friends:profile:'+o.value),'blue-friends:last-profile'])??{}}catch{}
 if(ticket!==accountLabelsTicket)return;
 for(const [i,option] of options.entries()){const p=cachedDisplayProfile(cache,option.value);option.textContent=p?.handle?(p.name||p.handle)+' · @'+p.handle:'本机账号 '+(i+1);option.title='数字 ID：'+option.value}
 const profile=cachedDisplayProfile(cache,selected||null),node=document.querySelector('.sidebar .account .avatar');
 const accountName=document.querySelector('[data-local-account-name]'),accountHandle=document.querySelector('[data-local-account-handle]');
 if(accountName){accountName.textContent=profile?.name||profile?.handle||'本机账号记录';accountHandle.textContent=profile?.handle?'@'+profile.handle:'账号与本机工具'}
 paintVerification(document.querySelector('[data-local-account-badge]'),profile,{stale:true});
 if(node){paintAvatar(node,profile??{name:'账'});node.title=profile?.handle?'上次识别：@'+profile.handle:'本机账号资料待识别'}
}
async function refresh(){const ticket=++epoch;const list=await db.list();if(ticket!==epoch)return;$('#account').innerHTML=list.length?list.map((a,i)=>`<option value="${a.accountId}">本机账号 ${i+1}</option>`).join(''):'<option value="">尚无记录</option>';const requested=new URLSearchParams(location.hash.split('?')[1]||'').get('account');if(list.some(a=>a.accountId===requested))selected=requested;if(!list.some(a=>a.accountId===selected))selected=list[0]?.accountId??'';$('#account').value=selected;void paintAccountLabels();const value=selected?await db.get(selected):null;if(ticket!==epoch)return;if(relations){relations.dispose();relations=null}current=value;render()}
function render(){audit?.dispose();audit=null;
 const tabParams=new URLSearchParams(location.hash.split('?')[1]);
 const section=view==='relations' && ['audit','fans'].includes(tabParams.get('tab')) ? tabParams.get('tab') : '';
 const sectionNav=$('#relation-sections');
 sectionNav.hidden=view!=='relations';
 for(const a of sectionNav.children){
  const tab=a.dataset.tab;
  const params=new URLSearchParams();
  if(tab)params.set('tab',tab);
  if(selected)params.set('account',selected);
  a.href='#relations'+(params.size?'?'+params:'');
  if(tab===section)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
 }
 settingsView?.dispose();settingsView=null;if(view==='rank'&&!controlUI.allowed('discovery')){view='home';location.hash='home'}disposeHome($('#content'));resultsView?.dispose();resultsView=null;document.querySelectorAll('#content [data-profile-avatar]').forEach(clearAvatar);announcementVisibility(view);history?.dispose();history=null;const scanVisible=['home','relations'].includes(view)&&!section;const scanContext={visible:scanVisible,compact:view==='home',viewingTaskId:new URLSearchParams(location.hash.split('?')[1]||'').get('scan')};if(!scan&&scanVisible){const host=document.createElement('div');host.id='workspace-scan';$('#content').before(host);scan=mountScanPanel(host,{...scanContext,onResults:task=>{location.hash='relations?account='+encodeURIComponent(task.accountId)+'&scan='+encodeURIComponent(task.id)}})}else scan?.setContext(scanContext);share?.dispose();share=null;backup?.dispose();backup=null;if(relations){current=relations.getAccount();relations.dispose();relations=null}document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));document.documentElement.dataset.motion=current?.preferences.motion?'on':'off';const pane=$('#content');$('#crumb').textContent={home:'今日概览',relations:'关系管理',rank:'发现账号',share:'图片分享',history:'关系历史',backup:'备份与恢复',settings:'设置'}[view];markCopy($('#crumb'),$('#crumb').textContent);
 const params=new URLSearchParams(location.hash.split('?')[1]||'');
 if(section==='fans'){
  audit=mountFans(pane,{initialAccountId:selected || null});return;
 }
 if(section==='audit'){
  audit=mountFollowing(pane,{initialAccountId:selected || null,onPreview:draft=>{
   auditDraft=draft;location.hash='relations?account='+encodeURIComponent(draft.accountId)+'&preview=audit';
  }});
  return;
 }
 if(view==='relations'&&params.has('scan')){const accountId=params.get('account'),taskId=params.get('scan'),ticket=epoch;pane.textContent='正在读取已保存的检测结果…';if(!/^\d+$/.test(accountId||'')||! /^[\w-]{1,100}$/.test(taskId||'')){pane.textContent='检测结果链接无效。';return}void mountScanResults(pane,{db,accountId,taskId,isCurrent:()=>epoch===ticket&&view==='relations'&&location.hash.includes('scan='+encodeURIComponent(taskId))}).then(ui=>{if(epoch===ticket&&view==='relations')resultsView=ui;else ui?.dispose()}).catch(()=>{if(epoch===ticket)pane.textContent='读取检测结果失败，请重试。'});return}
 if(view==='home'){mountHome(pane,current);return}
 if(view==='rank'){mountDiscovery(pane);return}
 if(view==='settings'){settingsView=mountSettings(pane);return}
 if(view==='backup'){backup=mountBackup(pane,{db,accountId:selected,message,onRestored:async account=>{selected=account.accountId;await refresh()}});return}
 if(!current&&view==='relations'){relations=mountRelations(pane,{account:null,db,message});return}
 if(!current&&view==='share'){share=mountShare(pane,{account:null,message});return}
 if(!current){pane.innerHTML=pageHeading('RELATIONSHIPS',$('#crumb').textContent,'把每一次相遇，好好记下来。')+'<section class="panel empty"><h2>还没有本机账号记录</h2><p>连接 X 并完成首次检测后，这里会显示本机记录。已有备份也可以通过<a href="#backup">「备份与恢复」</a>导入。</p><p class="muted">如果升级后这里变空，请在 Chrome 扩展管理页核对原扩展的 ID 和浏览器个人资料。<br>当前扩展 ID <code>'+esc(chrome.runtime.id)+'</code>。首次检测只能从现在开始记录。</p></section>';return}
 if(view==='history'){history=mountHistory(pane,current,{db,message});return}
 if(view==='relations'){relations=mountRelations(pane,{account:current,db,message,initialScope:params.get('scope')==='favorite'?'favorite':'candidates',metricKey:params.get('metric'),cleanupId:params.get('cleanup'),continueCleanup:params.get('continue')==='1'});
  const draft=auditDraft;auditDraft=null;
  if(params.get('preview')==='audit' && draft){
   if(current && draft.accountId===current.accountId && draft.instanceId===current.instanceId)void relations.previewAudit(draft);
   else message('账号或关系库已切换，请返回关注体检重新选择。',true);
  }
  return}
 if(view==='share'){share=mountShare(pane,{account:current,message});return}
}
$('#account').onchange=()=>{const params=new URLSearchParams(location.hash.split('?')[1]||'');params.set('account',$('#account').value);params.delete('scan');location.hash=view+'?'+params};document.addEventListener('click',e=>{
 const b=e.target.closest('[data-view]');if(!b)return;e.preventDefault();
 const target=b.dataset.view,params=new URLSearchParams(location.hash.split('?')[1]||'');
 // Clicking the current section preserves its DOM, editors and selection.
 if(target===view&&!['scan','scope','metric','tab','preview'].some(key=>params.has(key)))return;
 // hashchange owns navigation; do not dispose/render a second time here.
 location.hash=target;
});
window.addEventListener('hashchange',()=>{document.querySelector('.account-menu')?.removeAttribute('open');audit?.dispose();audit=null;const next=location.hash.slice(1).split('?')[0];if(!['home','relations','rank','share','history','backup','settings'].includes(next))return;view=next;announcementVisibility(view);history?.dispose();history=null;message('');share?.dispose();share=null;backup?.dispose();backup=null;relations?.dispose();relations=null;epoch++;refresh().catch(e=>message(e.message,true))});
$('#popupBtn').onclick=async()=>{
 const button=$('#popupBtn');if(button.disabled)return;button.disabled=true;
 try{
  if(typeof globalThis.chrome?.action?.openPopup!=='function')throw Error('POPUP_UNAVAILABLE');
  await globalThis.chrome.action.openPopup();
 }catch{message('暂时无法打开弹窗，请点击 Chrome 工具栏中的 X 统一助手图标。',true)}
 finally{button.disabled=false}
};
if($('#noticeBtn'))$('#noticeBtn').hidden=true;
globalThis.lucide?.createIcons();
const initial=location.hash.slice(1).split('?')[0];if(['home','relations','rank','share','history','backup','settings'].includes(initial))view=initial;

await controlUI.ready;
try{db=await openDatabase();await refresh()}catch(e){message('本机存储不可用：'+e.message,true)}

// Account writes notify after IndexedDB commits; refresh data without remounting editors.
let dataTicket=0;
async function refreshCurrentData(){
 const ticket=++dataTicket,routeEpoch=epoch,id=selected||(view==='share'?share?.getAccountId():null);
 if(!db||!id||!['home','share'].includes(view))return;
 try{const value=await db.get(id);if(ticket!==dataTicket||routeEpoch!==epoch||(selected&&selected!==id)||!value)return;
 current=value;if(view==='home')mountHome($('#content'),current);else if(view==='share')share?.updateAccount(value);
 }catch{message('本机记录刷新失败，已有内容仍保留。',true)}
}
const onScanSaved=(changes,area)=>{
 if(area!=='local')return;
 if(Object.keys(changes).some(k=>k.startsWith('blue-friends:profile:')))void paintAccountLabels();
 if(!db)return;const ids=changedAccountIds(changes);
 if(!selected&&ids.size&&['home','relations'].includes(view)&&!location.hash.includes('scan='))void refresh().catch(e=>message(e.message,true));
 else if(ids.has(selected)||(view==='share'&&ids.has(share?.getAccountId())))void refreshCurrentData();
};
globalThis.chrome?.storage?.onChanged?.addListener(onScanSaved);
window.addEventListener('focus',refreshCurrentData);
window.addEventListener('pagehide',()=>{audit?.dispose();scan?.dispose();dataTicket++;globalThis.chrome?.storage?.onChanged?.removeListener(onScanSaved);window.removeEventListener('focus',refreshCurrentData)},{once:true});
