import {mountAI} from './ai-ui.js';
import {mountInteractionRanking} from './interaction-ranking-ui.js';
import {mountReader} from './reader-ui.js';
import {mountCreator} from './creator.js';
import {mountStudio} from './studio.js';
import {mountRewrite} from './rewrite.js';
import {mountViral} from './viral.js';
import {mountToolbox} from './toolbox.js';
import {mountGrowth} from './growth.js';
import {mountHotspots} from './hotspots-ui.js';
import {mountXHotspots} from './x-hotspots-ui.js';
import {openDatabase} from '../src/storage/database.js';
import {relationshipStatistics} from '../src/core/statistics.js';
import {paintAvatar} from '../ui/avatar.js';
import {cachedDisplayProfile} from '../ui/account-display.js';

const api=globalThis.chrome,root=document.querySelector('#workspace'),status=document.querySelector('#global-status');
const titles={overview:'工作台',relations:'关系管理',history:'关系历史',library:'素材收藏',hotspots:'国内热点',xhotspots:'X 中文榜',interactions:'互动排名',growth:'成长看板',circle:'圈内榜',insights:'内容与账号分析',filters:'信息流过滤',studio:'发帖助手',rewrite:'AI 改写',viral:'爆文',toolbox:'工具箱',fans:'粉丝体检',following:'关注体检',creator:'创作与卡片',share:'关系分享卡',publish:'发布中心',ai:'AI / API 设置',backup:'关系备份与恢复',settings:'设置与功能状态'};
let mounted=null,ticket=0;
const elem=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const message=t=>status.textContent=t;
async function openX(){await api.tabs.create({url:'https://x.com/home'})}
document.querySelector('#open-x').onclick=()=>openX().catch(e=>message(e.message));
// 右上角显示当前 X 账号：先用上次识别的缓存，再向后台确认一次（只读识别，不触发检测）。
const accountChip=document.querySelector('#x-account'),connectButton=document.querySelector('#connect-x');let accountIdentified=false,accountBusy=false,lastAccountCheck=0;
function showAccount(profile,text){if(!profile){accountChip.hidden=true;return}accountChip.hidden=false;accountChip.querySelector('[data-account-name]').textContent=profile.name||profile.handle;accountChip.querySelector('[data-account-detail]').textContent=text;accountChip.title='@'+profile.handle;paintAvatar(accountChip.querySelector('[data-account-avatar]'),profile)}
async function refreshAccount(manual=false){if(accountBusy||!api?.runtime?.sendMessage)return;accountBusy=true;lastAccountCheck=Date.now();
 let cached=null;try{cached=cachedDisplayProfile(await api.storage.local.get('blue-friends:last-profile'))}catch{}
 if(cached&&!accountIdentified)showAccount(cached,'@'+cached.handle+' · 正在确认…');
 try{const r=await api.runtime.sendMessage({type:'blue-friends:account-refresh'}),account=r?.account;
  if(r?.status==='ok'&&account?.status==='identified'){accountIdentified=true;showAccount(account.profile,'@'+account.profile.handle+(manual?' · 已重新识别':' · 已登录'));connectButton.textContent='重新识别'}
  else{accountIdentified=false;const why=account?.reason||r?.reason;if(cached)showAccount(cached,'@'+cached.handle+(why==='OPEN_X_REQUIRED'?' · 打开 X 后确认':' · 上次识别'));else showAccount(null);connectButton.textContent=cached?'重新识别':'连接 X 账号';if(manual&&!cached)message(why==='OPEN_X_REQUIRED'?'请先在 Chrome 打开并登录 x.com，再点重新识别。':'暂时没识别到 X 账号，请确认 x.com 已登录后重试。')}
 }catch{if(cached)showAccount(cached,'@'+cached.handle+' · 上次识别')}
 finally{accountBusy=false}}
connectButton.onclick=async()=>{if(accountIdentified||!accountChip.hidden){message('正在识别 X 账号…');await refreshAccount(true);if(accountIdentified)message('');return}
 try{const r=await api.runtime.sendMessage({type:'blue-friends:connection-open'});if(r?.status==='failed')throw Error(r.reason);message('已打开账号连接页，登录 X 后回到这里会自动识别。')}catch(e){message('打开连接失败：'+e.message)}};
window.addEventListener('focus',()=>{if(Date.now()-lastAccountCheck>15000)void refreshAccount()});
void refreshAccount();
document.querySelector('#version').textContent='v'+(api?.runtime?.getManifest?.().version??'开发版');
// 新版本提醒：文件夹里的扩展已经更新、但 Chrome 还在跑旧版时，顶上出一条横幅，一键重新加载（不用去 chrome://extensions）。
async function checkUpdate(){try{const running=api.runtime.getManifest().version,disk=(await (await fetch(api.runtime.getURL('manifest.json'),{cache:'no-store'})).json()).version;
 if(!disk||disk===running||document.querySelector('#update-banner'))return;
 const bar=elem('div',null,'notice');bar.id='update-banner';bar.style.cssText='margin:0;border-radius:0;display:flex;gap:12px;align-items:center;flex-wrap:wrap;background:#fff7e6';
 const go=elem('button','重新加载扩展');go.onclick=async()=>{go.disabled=true;go.textContent='正在重新加载…';try{await api.storage.local.set({'x-suite:reopen-after-reload':{at:Date.now(),hash:location.hash}})}catch{}api.runtime.reload()};
 bar.append(elem('b',`X 统一助手有新版本 v${disk}（正在运行 v${running}）`),elem('span','点右边按钮让新功能生效；之后已经打开的 X 页面要刷新一下。'),go);status.before(bar)}catch{}}
void checkUpdate();window.addEventListener('focus',()=>void checkUpdate());
const query=new URLSearchParams(location.search);if(!location.hash&&titles[query.get('view')])history.replaceState(null,'',location.pathname+location.search+'#'+query.get('view'));
function feature(name,text,route,label){const c=elem('section',null,'feature-card');if(label)c.append(elem('span',label,'badge'));c.append(elem('h3',name),elem('p',text));const a=elem('a','进入 →');a.href='#'+route;c.append(a);return c}
async function overview(current){
 root.innerHTML='<section class="hero"><h2>常用操作</h2><div class="actions"><a class="button" href="#relations">整理关注关系</a><a class="button secondary" href="#following">体检我的关注</a><a class="button secondary" href="#studio">写帖子</a></div></section><div class="stats" id="stats"></div><div class="section-heading"><h2>功能导航</h2></div><div class="grid" id="features"></div><div class="notice">初次使用：在 X 页面识别当前账号。素材采集按当前页面登录账号隔离；关系历史从首次记录开始。AI / API 设置中可填写地址、模型与密钥。</div>';
 const stats=root.querySelector('#stats');for(const [label,value,detail]of [['关系账号','—','本机已保存'],['互关记录','—','根据已取得的证据'],['素材记录','—','手动采集与收藏']]){const n=elem('div',null,'stat');n.append(elem('span',label),elem('b',value),elem('span',detail));stats.append(n)}
 root.querySelector('#features').append(feature('我的成长看板','今日 / 7 天 / 30 天的粉丝、浏览、互动和发帖，附 30 天趋势。','growth','本机统计'),feature('圈内榜','你刷到的账号里谁发得多、流速快、互动多、涨粉快，看自己排第几。','circle','本机样本'),feature('关系管理','检查关注和粉丝，查看互关、保护名单与批量取关任务。','relations'),feature('素材与阅读','收藏当前页面内容，关键词过滤，保留来源与时间。','library'),feature('国内热点','微博、知乎、百度、抖音榜单，显示来源与获取时间。','hotspots'),feature('X 中文榜','X 右侧栏和工作台同步展示，每 3 分钟检查来源更新。','xhotspots','第三方来源'),feature('互动排名','按我给对方、对方给我及双向已见互动排序，支持时间筛选。','interactions','本机观察'),feature('内容与账号分析','基于本机样本查看内容表现、资料变化与 AI 画像。','insights'),feature('卡片与长图','编辑正文、生成内容卡片，或使用 X 页内高级卡片编辑器。','creator'),feature('多平台分发','抖音、小红书、即刻图文与视频；按任务确认发布。','publish'),feature('自己的 AI','自定义模型 API，以及可配置的本机 Codex / Claude。','ai','需要连接'));
 let db;try{db=await openDatabase();const accounts=await db.list();const stored=await api.storage.local.get(['xSuite.reader.v1']);if(ticket!==current)return;const all=await Promise.all(accounts.map(a=>db.get(a.accountId)));let mutual=0;for(const a of all)mutual+=relationshipStatistics(a).recorded.mutual??0;const reader=stored['xSuite.reader.v1'];let postCount=0;for(const a of Object.values(reader?.accounts??{}))postCount+=Array.isArray(a.posts)?a.posts.length:Object.keys(a.posts??{}).length;stats.children[0].querySelector('b').textContent=String(accounts.length);stats.children[1].querySelector('b').textContent=String(mutual);stats.children[2].querySelector('b').textContent=String(postCount)}catch(e){if(ticket===current)message('部分本机统计暂时不可读：'+e.message)}finally{db?.close()}
}
function embedded(view,section=''){
 root.replaceChildren();
 const frame=document.createElement('iframe');
 frame.className='embedded';frame.title=titles[view];
 frame.src=api.runtime.getURL('ui/index.html#'+view+(section?'?tab='+section:''));
 if(view==='relations')frame.onload=()=>{
  const inner=frame.contentWindow;
  function syncSection(){
   if(!frame.isConnected || inner.location.hash.split('?')[0]!=='#relations')return;
   const tab=new URLSearchParams(inner.location.hash.split('?')[1]).get('tab');
   const hash='#relations'+(['audit','fans'].includes(tab)?'?tab='+tab:'');
   if(location.hash!==hash)history.replaceState(null,'',hash);
  }
  inner.addEventListener('hashchange',syncSection);syncSection();
 };
 root.append(frame);
 return {dispose(){frame.onload=null;frame.remove();}};
}
function settings(){
 root.innerHTML='<section class="panel"><h2>功能状态</h2><p class="muted">已整合表示代码与入口已接入；真实账号、平台页面与模型服务需要分别验证。</p><div class="table-wrap"><table><thead><tr><th>能力</th><th>状态</th><th>说明</th></tr></thead><tbody id="coverage"></tbody></table></div></section><section class="panel"><h2>数据与来源</h2><p>关系数据使用本机 IndexedDB；素材、过滤和备注保存在当前插件的本机存储。需要迁移时，在「关系备份与恢复」中导出、导入。</p><p>素材库备份在「素材收藏」中导入导出。模型凭证由本机连接器保存，扩展备份不包含模型密钥。</p><p>关系检测与整理保留完整性判断、24 小时保护、账号核验和执行确认；不连接任何第三方插件的服务器。</p><p>热点数据来自 NewsNow 与 X 中文榜的公开榜单；AI 只在你主动点击时调用你配置的接口。</p><div class="actions"><a class="button secondary" href="../ui/index.html#settings" target="_blank" rel="noopener">关系模块设置</a><a class="button secondary" href="#filters">阅读过滤设置</a><a class="button" href="#ai">AI 连接设置</a></div></section>';
 const rows=[['关系检测 / 单个与批量操作','已整合','保留完整性判断、24 小时保护、停止与恢复；真实 X 账号待验证'],['双向关系标签','已整合','只展示已取得的关系字段，缺失标为未知'],['双向互动次数','本机观察','首页与列表流显示四类已见互动；对方点赞/历史不完整，未知不记为 0'],['互动排名','本机观察','按双向合计、我给他、他给我排序；按首次本机记录筛选时间，支持分页'],['卡片 / 长文拆图 / 分发','已整合','原高级编辑器保留在 X 帖子旁；目标平台页面待验证'],['内容分析 / 账号画像 / 资料问答','需 AI 连接','只依据输入与本机样本，回答不是账号本人观点'],['关键词过滤 / 白名单 / 备注','已整合','默认关闭，按本机观察账号隔离'],['国内热点 / NewsNow','已接入','微博、知乎、百度、抖音；进入页面按需获取，带缓存，不是 X 中文热榜'],['X 中文榜','X榜单 / 蓝不住','侧栏可见时每 3 分钟检查。X榜单不可用时切换到蓝不住，并显示实际来源和原排名。'],['热门内容 / 互动机会','本机样本','只对本机取得的内容排序，不是全站榜单或曝光预测'],['低活跃复查 / 资料变化','样本受限','支持 1/2/3/6/12 个月；无样本仍未知，历史从观察开始'],['X 屏蔽辅助','已整合','核对账号后打开原生确认，由你在 X 完成最后一步'],['全站影响力 / 社区评价','待数据源','缺少公开后端，不显示虚构评分'],['twscrape 数据采集','未接入','本版使用 X 页面与本机已有数据，没有安装或登录采集器'],['Web3','已排除','不提供代币、链上、币价、投资与 Web3 榜单']];
 for(const values of rows){const row=elem('tr');for(const value of values)row.append(elem('td',value));root.querySelector('#coverage').append(row)}
}
const picker = document.querySelector('#view-picker');
let navGroup = picker;
for (const node of document.querySelector('.navigation nav').children) {
 if (node.classList.contains('nav-label')) {
  navGroup = document.createElement('optgroup'); navGroup.label = node.textContent; picker.append(navGroup);
 } else if (node.dataset.view) navGroup.append(new Option(titles[node.dataset.view], node.dataset.view));
}
picker.onchange = () => { location.hash = picker.value; };
async function render(){const current=++ticket;mounted?.dispose?.();mounted=null;const route=location.hash.slice(1).split('?')[0];const legacy=route==='following'?'audit':route==='fans'?'fans':'';
 const requested=new URLSearchParams(location.hash.split('?')[1]).get('tab');
 const section=legacy || (route==='relations' && ['audit','fans'].includes(requested)?requested:'');
 const view=section?'relations':titles[route]?route:'overview';
 if(legacy)history.replaceState(null,'','#relations?tab='+section);
 picker.value=view;document.querySelector('#page-title').textContent=titles[view];document.querySelectorAll('[data-view]').forEach(n=>{const active=n.dataset.view===view;n.classList.toggle('active',active);if(active)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current')});root.replaceChildren();message('');try{if(['relations','history','backup','share'].includes(view))mounted=embedded(view,section);else if(['library','insights','filters'].includes(view))mounted=mountReader(root,{view});else if(['creator','publish'].includes(view))mounted=mountCreator(root,{view});else if(view==='studio')mounted=mountStudio(root);else if(view==='rewrite')mounted=mountRewrite(root);else if(view==='viral')mounted=mountViral(root);else if(view==='toolbox')mounted=mountToolbox(root);else if(view==='growth'||view==='circle')mounted=mountGrowth(root,{initial:view==='circle'?'circle':'mine'});else if(view==='hotspots')mounted=mountHotspots(root);else if(view==='xhotspots')mounted=mountXHotspots(root);else if(view==='ai')mounted=mountAI(root);else if(view==='interactions')mounted=mountInteractionRanking(root);else if(view==='settings')settings();else await overview(current)}catch(e){if(ticket!==current)return;root.replaceChildren(elem('h2','页面暂时无法打开'),elem('p',e.message,'error'));message('请重新加载插件后重试。')}}
window.addEventListener('hashchange',render);window.addEventListener('pagehide',()=>mounted?.dispose?.(),{once:true});void render();
