import {mountTooltips} from './tooltips.js';
const disposeTooltips=mountTooltips(document);window.addEventListener('pagehide',disposeTooltips,{once:true});
import {mountControlUI} from './control.js';
const controlUI=mountControlUI({popup:true});
window.addEventListener('pagehide',()=>controlUI.dispose(),{once:true});
import {mountPopupTasks} from './popup-tasks.js';
import './product-credit.js';
import {changedAccountIds} from './account-change.js';
import {mountCopyPreferences,markCopy} from './copy-preferences.js';
const copyPreferences=mountCopyPreferences(document.body);
window.addEventListener('pagehide',()=>copyPreferences.dispose(),{once:true});
import {relationshipStatistics,metricRoute} from '../src/core/statistics.js';
import {mountScanPanel} from './scan-panel.js';
import {mountCurrentAccount} from './current-account.js';
import {mountAnnouncements} from './announcements.js';
import {openDatabase} from '../src/storage/database.js';
void mountAnnouncements(document.querySelector('#announcements'),{compact:true});
globalThis.lucide?.createIcons();
let tasksView=null;
let recordTicket=0,currentProfile=null,scan=null;
async function showRecords(profile){
 const summary=document.querySelector('#summary'),sameAccount=!!profile?.accountId&&profile.accountId===currentProfile?.accountId;
 const ticket=++recordTicket;currentProfile=profile;void tasksView?.refresh();
 if(!sameAccount){
  delete summary.dataset.copy;
  document.querySelectorAll('[data-record-scope]').forEach(e=>e.textContent=profile?'正在读取记录…':'等待检测记录');
  document.querySelectorAll('[data-metric]').forEach(node=>{node.removeAttribute('href');node.classList.remove('metric-link');node.setAttribute('aria-disabled','true')});
  for(const id of ['mutual','waiting','lost'])document.querySelector('#'+id).textContent='—';
  summary.textContent=profile?'正在读取当前账号的本机记录…':'识别账号后显示对应的本机记录。';
 }
 if(!profile)return;
 if(!profile.accountId){document.querySelector('#summary').textContent='账号资料已识别，历史记录归属仍待核验。';return}
 let db;try{
  db=await openDatabase();const account=await db.get(profile.accountId);
  if(ticket!==recordTicket)return;
  document.querySelector('#summary').textContent=account?'你的蓝友故事，在这里慢慢积攒。':'这个账号还没有本机记录。';
  markCopy(document.querySelector('#summary'),document.querySelector('#summary').textContent);
  const counts=relationshipStatistics(account);
  document.querySelectorAll('[data-metric]').forEach(node=>{node.removeAttribute('href');node.classList.remove('metric-link');node.setAttribute('aria-disabled','true')});
  if(account)document.querySelectorAll('[data-metric]').forEach(node=>{if(counts.recorded[node.dataset.metric]==null)return;const route=metricRoute(account.accountId,node.dataset.metric);node.href=globalThis.chrome?.runtime?.getURL?chrome.runtime.getURL('ui/index.html#'+route):'index.html#'+route;node.classList.add('metric-link');node.removeAttribute('aria-disabled');node.setAttribute('aria-label',node.querySelector('[data-copy]').textContent+'，查看名单')});
  for(const id of ['mutual','waiting','lost'])document.querySelector('#'+id).textContent=counts.recorded[id]??'—';
  document.querySelectorAll('[data-record-scope]').forEach(e=>e.textContent=counts.recorded.scope==='partial'?'已检测记录 · 非账号总量':counts.known?'本机上次完整观察':'等待检测记录');
 }catch{if(ticket===recordTicket)document.querySelector('#summary').textContent='读取失败，请打开空间检查。'}finally{db?.close()}
}
const identity=mountCurrentAccount(document.querySelector('#current-account'),{onDisplayProfile:profile=>{void showRecords(profile)},onProfile:()=>{void scan?.refresh()}});
window.addEventListener('pagehide',()=>identity.dispose(),{once:true});
function openSpace(view){const path='ui/index.html#'+view;if(globalThis.chrome?.runtime?.getURL)chrome.tabs.create({url:chrome.runtime.getURL(path)});else location.href='index.html#'+view}
document.querySelector('#open').onclick=()=>openSpace('home');
document.querySelector('#share').onclick=()=>openSpace('share');

scan=mountScanPanel(document.querySelector('#scan-panel'),{compact:true,hideIdentity:true,onResults:task=>openSpace('relations?account='+encodeURIComponent(task.accountId)+'&scan='+encodeURIComponent(task.id))});
tasksView=mountPopupTasks(document.querySelector('#popup-task-area'),{getAccount:()=>currentProfile,openSpace,refreshScan:()=>scan.refresh()});
window.addEventListener('pagehide',()=>{scan.dispose();tasksView.dispose()},{once:true});

const onScanSaved=(changes,area)=>{if(area==='local'&&changedAccountIds(changes).has(currentProfile?.accountId))void showRecords(currentProfile)};
globalThis.chrome?.storage?.onChanged?.addListener(onScanSaved);
window.addEventListener('pagehide',()=>{recordTicket++;globalThis.chrome?.storage?.onChanged?.removeListener(onScanSaved)},{once:true});

const refreshRecords=()=>{if(currentProfile)void showRecords(currentProfile)};window.addEventListener('focus',refreshRecords);window.addEventListener('pagehide',()=>window.removeEventListener('focus',refreshRecords),{once:true});

document.querySelectorAll('[data-metric]').forEach(node=>node.addEventListener('click',e=>{if(!node.hasAttribute('href')){e.preventDefault();return}if(globalThis.chrome?.tabs?.create){e.preventDefault();chrome.tabs.create({url:node.href})}}));
