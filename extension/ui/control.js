import {createProductCredit} from './product-credit.js';
import {LOCAL_VERSION,policyState,featureAllowed,operationReason} from '../src/control/policy.js';
// 版本与数据：纯本地，不检查远端更新、不显示公告或外部链接。
export function mountControlUI({popup=false,onChange=()=>{}}={}){
 const api=globalThis.chrome,version=api?.runtime?.getManifest?.().version??'0.0.0';let state=policyState({},LOCAL_VERSION),disposed=false;
 const host=document.createElement('div');host.className='product-control';host.hidden=true;
 const target=popup?document.querySelector('.popup-content'):document.querySelector('.content');target?.prepend(host);
 const entry=document.createElement('button');entry.className='text-link control-entry';entry.setAttribute('aria-label','版本与数据');if(popup){document.querySelector('.popup>.product-credit [data-product-version]')?.replaceWith(entry)}else document.querySelector('.local-tools')?.append(entry);
 const dialog=document.createElement('dialog');dialog.className='control-dialog';dialog.innerHTML=`<div class="panel-head control-heading"><div><span class="control-eyebrow">X 统一助手</span><h2>版本与数据</h2></div><button class="btn secondary" data-close aria-label="关闭版本与数据">关闭</button></div><div data-credit></div><section class="control-version-card"><span class="control-status">当前版本 v${version}</span><p>所有记录保存在本机浏览器。升级时在 chrome://extensions 对本扩展点「重新加载」即可，记录会保留。</p></section><div class="actions control-downloads"><button class="btn secondary" data-export>导出数据备份</button></div><p data-result role="status"></p>`;
 dialog.querySelector('[data-credit]').append(createProductCredit(version));document.body.append(dialog);const q=s=>dialog.querySelector(s);
 function paint(){if(disposed)return;if(popup)entry.textContent='v'+version;else entry.innerHTML='<span>版本与数据</span>';document.querySelectorAll('[data-view="rank"],[href="#rank"]').forEach(n=>n.hidden=!featureAllowed(state,'discovery'));onChange(state)}
 function open(){paint();if(!dialog.open)dialog.showModal()}
 entry.onclick=open;q('[data-close]').onclick=()=>dialog.close();q('[data-export]').onclick=()=>{dialog.close();if(popup)void api?.tabs?.create({url:api.runtime.getURL('ui/index.html#backup')});else location.hash='backup'};
 const blockedClick=e=>{
  const b=e.target.closest('button');if(!b||dialog.contains(b))return;
  const scan=b.matches('[data-scan-action="start"],[data-scan-action="resume"],[data-scan-action="restart"],[data-window-start],[data-shortcuts] button');
  const cleanup=b.matches('[data-single],#preview,[data-preview-selected],[data-preview-all],#execute-cleanup,#continue-cleanup');
  const recheck=b.matches('#start-recheck');const kind=scan?'scan':cleanup?'cleanup':recheck?'recheck':null;if(!kind)return;
  const reason=operationReason(state,kind);if(!reason)return;e.preventDefault();e.stopImmediatePropagation();open();q('[data-result]').textContent='此功能当前未开放。';
 };
 document.addEventListener('click',blockedClick,true);
 paint();const ready=Promise.resolve();
 return {ready,state:()=>state,allowed:feature=>featureAllowed(state,feature),dispose(){disposed=true;document.removeEventListener('click',blockedClick,true);dialog.remove();host.remove();entry.remove()}};
}
