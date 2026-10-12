import {createFeedback} from './feedback.js';
import {mountCopyPreferences} from './copy-preferences.js';
export function mountSettings(root,{api=globalThis.chrome,storage=globalThis.localStorage}={}){
 const key='blue-friends:inline-settings:v1';let disposed=false;
 root.innerHTML='<div class="page-head"><div><div class="eyebrow">PREFERENCES</div><h1>设置</h1><p class="sub">按你的习惯调整，修改自动保存到本机。</p></div></div><section class="panel settings-panel"><div class="panel-head"><h2>X 页面显示</h2></div><label class="settings-toggle"><span><strong>显示“未互关的蓝 V”</strong><small class="help">为双方均未关注的蓝 V 显示薄荷青标签。关闭后，关系标签、特别关注和曾互关标记仍然保留。</small></span><input type="checkbox" role="switch" data-unconnected disabled></label></section><section class="panel settings-panel"><details class="copy-settings" data-copy-settings open></details></section>';
 const input=root.querySelector('[data-unconnected]'),feedback=createFeedback(root);
 const notify=(text,error=false,pending=false)=>feedback.show(text,error,{anchor:input,pending});
 const copy=mountCopyPreferences(root,{api,storage});let state={showUnconnected:true},busy=false;
 const paint=()=>{if(!disposed){input.checked=state.showUnconnected!==false;input.disabled=busy}};
 const changed=(c,area)=>{if(area==='local'&&c[key]&&!busy){state=c[key].newValue??{showUnconnected:true};paint()}};
 api?.storage?.onChanged?.addListener(changed);
 const ready=(async()=>{try{state=(api?.storage?.local?(await api.storage.local.get(key))[key]:JSON.parse(storage.getItem(key)||'null'))??state;if(!disposed)paint()}catch{if(!disposed)notify('设置读取失败，请重新打开设置页。',true)}})();
 input.onchange=async()=>{if(busy)return;const next={showUnconnected:input.checked};busy=true;input.disabled=true;notify('保存中…',false,true);try{if(api?.storage?.local)await api.storage.local.set({[key]:next});else storage.setItem(key,JSON.stringify(next));state=next;if(!disposed)notify('✓ 已保存')}catch{if(!disposed)notify('保存失败，请重试。',true)}finally{busy=false;paint()}};
 return {ready,dispose(){disposed=true;feedback.dispose();copy.dispose();api?.storage?.onChanged?.removeListener(changed)}};
}
