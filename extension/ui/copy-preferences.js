import {createFeedback} from './feedback.js';
const key='blue-friends:copy-preferences:v1';
// 界面文字已统一为常规说明，不再有可切换的趣味文案。
export const COPY=Object.freeze({});
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const helpMarkup=(text,label)=>label===undefined?`<span class="help-trigger" tabindex="0" role="img" aria-label="说明" data-tooltip="${esc(text)}">ⓘ</span>`:`<span class="help-label" data-tooltip="${esc(text)}">${copyMarkup(label)}<span class="help-trigger" tabindex="0" role="img" aria-label="说明">ⓘ</span></span>`;
export const copyMarkup=text=>COPY[text]?`<span data-copy="${esc(text)}">${esc(text)}</span>`:esc(text);
export function markCopy(node,text){if(COPY[text])node.dataset.copy=text;else delete node.dataset.copy;return node}
export function normalizeCopyPreferences(value){return {language:'zh-CN',chineseStyle:'plain'}}
// Only explicitly marked product labels are translated. Names, bios, drafts and
// user-authored announcements must never be rewritten by a text replacement pass.
export function mountCopyPreferences(root,{api=globalThis.chrome,storage=globalThis.localStorage}={}){
 let state=normalizeCopyPreferences(),disposed=false,ready=false,saving=false;
 const feedback=createFeedback(root);
 const settings=root.querySelector('[data-copy-settings]');
 if(settings)settings.innerHTML='<summary>语言与文案</summary><label>界面语言<select data-language disabled><option value="zh-CN">简体中文</option></select></label><small>界面使用常规说明文字。</small><p data-copy-status role="status"></p>';
 const control=settings?.querySelector('[data-copy-style]'),status=settings?.querySelector('[data-copy-status]');
 function paint(){
  if(disposed)return;
  for(const node of root.querySelectorAll('[data-copy]')){const source=node.dataset.copy;if(!COPY[source])continue;const value=state.chineseStyle==='plain'?COPY[source]:source;if(node.textContent!==value)node.textContent=value;node.removeAttribute('title');delete node.dataset.tooltip}

  if(control){control.value=state.chineseStyle;control.disabled=!ready||saving}
 }
 const observer=new MutationObserver(paint);observer.observe(root,{childList:true,subtree:true});
 const changed=(changes,area)=>{if(area==='local'&&changes[key]&&!saving){state=normalizeCopyPreferences(changes[key].newValue);paint()}};
 const localChange=e=>{if(e.key===key&&!saving){try{state=normalizeCopyPreferences(JSON.parse(e.newValue));paint()}catch{}}};
 api?.storage?.onChanged?.addListener(changed);window.addEventListener('storage',localChange);
 const loaded=(async()=>{try{state=normalizeCopyPreferences(api?.storage?.local? (await api.storage.local.get(key))[key]:JSON.parse(storage?.getItem(key)||'null'))}catch{if(status)status.textContent='设置读取失败。'}finally{ready=true;paint()}})();
 if(control)control.onchange=async()=>{if(!ready||saving)return;const next={...state,chineseStyle:control.value};saving=true;status.textContent='';feedback.show('保存中…',false,{anchor:control,pending:true});paint();try{if(api?.storage?.local)await api.storage.local.set({[key]:next});else storage.setItem(key,JSON.stringify(next));if(disposed)return;state=next;feedback.show('✓ 已保存',false,{anchor:control})}catch{if(!disposed)feedback.show('未能保存，请重试。',true,{anchor:control})}finally{saving=false;paint()}};
 paint();return {ready:loaded,dispose(){feedback.dispose();disposed=true;observer.disconnect();api?.storage?.onChanged?.removeListener(changed);window.removeEventListener('storage',localChange)}};
}
