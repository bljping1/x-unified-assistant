import {createFeedback} from './feedback.js';
const key='blue-friends:copy-preferences:v1';
export const COPY={
 '你的蓝友故事，在这里慢慢积攒。':'这里显示当前账号的本机关系记录。',
 '今日蓝况':'今日概览','关系手账':'关系管理','相遇记录':'关系历史','晒晒我的蓝':'图片分享',
 '遭遇渣蓝':'曾互关、现对方未关注','当前蓝朋友':'当前互关账号','今日收到蓝宝石':'今日收到正向评分','当前等待回蓝':'对方未回关我','今日浪子回蓝':'今日恢复互关',
 '等待回蓝':'对方未回关我','曾互关，现已取关我':'曾互关，现已取关我','特别关注':'特别关注','等一个回蓝':'对方未回关我','浪子回蓝':'恢复互关','牵蓝成功':'检测到互关',
 '每一次相遇，都有迹可循':'关系变化与处理历史','把真诚留下，去清理我的蓝友圈。':'查看关系并管理关注名单',
 '今天，又多了一点蓝。':'今日关系概览','欢迎回来。你的蓝友故事，在这里慢慢积攒。':'查看本机保存的关系统计与检测记录。',
 '晒晒今日蓝况':'制作今日分享卡','翻开关系手账':'打开关系管理','今日新牵蓝':'今日新增互关','进入蓝友空间':'打开插件空间'
};
Object.assign(COPY,{"发现蓝朋友": "发现账号", "好朋友，值得被看见。": "发现与排行榜", "榜单会换新，机会也会。今天认识一些不一样的蓝朋友。": "查看当前统计周期的榜单与推荐账号。", "今日人缘榜": "今日评分榜", "今天的双向认可": "今日有效评分", "最近 7 天的双向认可": "近7天有效评分", "还没被很多人发现": "推荐账号", "看看 ta 的名片": "查看账号资料", "认识更多蓝朋友": "查看更多账号", "给小账号一个位置": "小账号推荐", "等待一位新朋友": "等待推荐账号", "账号还小，朋友也可以刚刚好。为每一份真诚，留一个被看见的位置。": "这里将展示符合条件的小账号推荐。", "聊得来，比数字更重要。": "今日检测到新增互关的账号。", "有来有往，": "查看互关变化，", "刚刚好的蓝朋友。": "管理关注关系。", "先别冤枉 ta": "关系变化待核实", "一份关注，收到了回应。": "检测到双方互相关注。", "走散过，也可以重新认识。": "检测到双方恢复互关。", "把你的蓝，做成一张好看的卡。": "制作并分享关系图片卡", "每张卡只讲一件值得分享的事。先看图，再决定怎么说。": "选择模板、检查图片并编辑配文，确认后附图到X草稿。", "01 / 选一张属于今天的卡": "01 / 选择图片模板", "02 / 配文，写成自己的语气": "02 / 编辑分享配文", "晒晒今天的双向奔赴": "分享今日关系统计", "蓝宝石名片": "正向评分名片", "让认同，成为你的介绍": "展示已核验的正向评分", "蓝友新星": "新星榜单卡", "今天的小号，也有自己的位置": "展示小账号榜单信息", "返回关系手账": "返回关系管理", "搜索蓝朋友": "搜索账号", "这次准备整理谁": "确认本次清理名单", "确认并开始整理": "确认并开始取消关注"});
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const helpMarkup=(text,label)=>label===undefined?`<span class="help-trigger" tabindex="0" role="img" aria-label="说明" data-tooltip="${esc(text)}">ⓘ</span>`:`<span class="help-label" data-tooltip="${esc(text)}">${copyMarkup(label)}<span class="help-trigger" tabindex="0" role="img" aria-label="说明">ⓘ</span></span>`;
export const copyMarkup=text=>COPY[text]?`<span data-copy="${esc(text)}">${esc(text)}</span>`:esc(text);
export function markCopy(node,text){if(COPY[text])node.dataset.copy=text;else delete node.dataset.copy;return node}
export function normalizeCopyPreferences(value){return {language:'zh-CN',chineseStyle:value?.chineseStyle==='plain'?'plain':'playful'}}
// Only explicitly marked product labels are translated. Names, bios, drafts and
// user-authored announcements must never be rewritten by a text replacement pass.
export function mountCopyPreferences(root,{api=globalThis.chrome,storage=globalThis.localStorage}={}){
 let state=normalizeCopyPreferences(),disposed=false,ready=false,saving=false;
 const feedback=createFeedback(root);
 const settings=root.querySelector('[data-copy-settings]');
 if(settings)settings.innerHTML='<summary>语言与文案</summary><label>界面语言<select data-language disabled><option value="zh-CN">简体中文</option></select></label><label>中文文案<select data-copy-style disabled><option value="playful">趣味版</option><option value="plain">理工蓝 · 常规说明</option></select></label><small>繁体中文、英语、越南语、日语、泰语将在后续提供；外语使用常规文案。</small><p data-copy-status role="status"></p><details class="terms-help"><summary>这些词是什么意思？</summary><p>回蓝：回关；牵蓝：检测到互关；浪子回蓝：曾失去互关后再次检测到互关。特别关注是保护名单，始终排除批量清理。</p><p>所有时间均来自本机检测，不表示真实关注或取关时间，也不能判断是谁先取关。</p></details>';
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
 const loaded=(async()=>{try{state=normalizeCopyPreferences(api?.storage?.local? (await api.storage.local.get(key))[key]:JSON.parse(storage?.getItem(key)||'null'))}catch{if(status)status.textContent='设置读取失败，暂用趣味版。'}finally{ready=true;paint()}})();
 if(control)control.onchange=async()=>{if(!ready||saving)return;const next={...state,chineseStyle:control.value};saving=true;status.textContent='';feedback.show('保存中…',false,{anchor:control,pending:true});paint();try{if(api?.storage?.local)await api.storage.local.set({[key]:next});else storage.setItem(key,JSON.stringify(next));if(disposed)return;state=next;feedback.show('✓ 已保存',false,{anchor:control})}catch{if(!disposed)feedback.show('未能保存，请重试。',true,{anchor:control})}finally{saving=false;paint()}};
 paint();return {ready:loaded,dispose(){feedback.dispose();disposed=true;observer.disconnect();api?.storage?.onChanged?.removeListener(changed);window.removeEventListener('storage',localChange)}};
}
