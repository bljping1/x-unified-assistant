import {profileMarkup,mountProfileCards} from './profile-card.js';
const homeDisposers=new WeakMap();
export function disposeHome(root){homeDisposers.get(root)?.();homeDisposers.delete(root)}
import {copyMarkup,helpMarkup} from './copy-preferences.js';
import {paintAvatar,clearAvatar} from './avatar.js';
import {relationshipStatistics,metricRoute} from '../src/core/statistics.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const metric=(label,value,note,icon,route)=>`<${route?'a':'article'} class="metric${route?' metric-link':''}" ${route?`href="#${route}" aria-label="${esc(label)}：${value}，查看名单"`:``}><div class="metric-top">${["当前等待回蓝","遭遇渣蓝"].includes(label)?helpMarkup(label==="遭遇渣蓝"?"曾互关，后检测到对方取消关注的蓝 V 账号；你已取关的账号仍保留记录。":"当前记录为你关注对方、对方未回关，且未记录过互关的账号；曾互关变化另见“遭遇渣蓝”。",label):copyMarkup(label)}<i data-lucide="${icon}"></i></div><div class="metric-num">${value}</div><small>${note}</small></${route?'a':'article'}>`;
export const pageHeading=(eyebrow,title,subtitle)=>`<div class="page-head"><div><div class="eyebrow">${eyebrow}</div><h1>${copyMarkup(title)}</h1><p class="sub">${copyMarkup(subtitle)}</p></div></div>`;
function todayEvents(account,now){
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}),today=date.format(now);
 const labels={mutual_observed:['牵蓝成功','一份关注，收到了回应。'],mutual_returned:['浪子回蓝','走散过，也可以重新认识。'],mutual_lost:['先别冤枉 ta','检测到关系变化，具体先后仍待核实。']};
 const events=(account?.events??[]).filter(e=>labels[e.type]&&date.format(e.observedAt)===today).slice(-3).reverse();
 return events.length?events.map(e=>{const person=account.people[e.personId],text=labels[e.type];return `<div class="event"><div class="home-event-person">${profileMarkup(person??{id:e.personId})}</div><div class="home-event-outcome"><b><span class="pill ${e.type==='mutual_lost'?'orange':'blue'}">${copyMarkup(text[0])}</span></b><p>${copyMarkup(text[1])}</p></div><time>${new Date(e.observedAt).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'})}</time></div>`}).join(''):'<div class="empty-state">今天还没有可展示的关系变化。检测到的新相遇会记在这里。</div>';
}
function newMutualAvatars(account,stats){
 const ids=[...new Set((account?.events??[]).filter(e=>e.type==='mutual_observed'&&e.observedAt>=stats.from&&e.observedAt<=stats.to&&account.people?.[e.personId]?.relation==='mutual').map(e=>e.personId))].slice(-3);
 if(!ids.length)return '';
 return `<div class="mini-avatars">${ids.map((id,i)=>`<span class="avatar ${['peach','rose','mint'][i]}" data-home-avatar="${esc(id)}" title="${esc(account.people[id].name||account.people[id].handle||id)}">${esc(Array.from(account.people[id].name||account.people[id].handle||'?')[0])}</span>`).join('')}<span><span data-copy="聊得来，比数字更重要。">聊得来，比数字更重要。</span></span></div>`;
}
export function mountHome(root,account){
 disposeHome(root);
 root.querySelectorAll('[data-profile-avatar]').forEach(clearAvatar);
 root.innerHTML=homeMarkup(account);
 homeDisposers.set(root,mountProfileCards(root,account?.people??{}));
 root.querySelectorAll('[data-home-avatar]').forEach(node=>paintAvatar(node,account?.people?.[node.dataset.homeAvatar]));
 globalThis.lucide?.createIcons();
}
export function homeMarkup(account,now=Date.now()){
 const stats=relationshipStatistics(account,now),count=value=>value??'—';
 const route=key=>(['newMutual','returned'].includes(key)?stats[key]:stats.recorded[key])==null?null:metricRoute(account?.accountId,key);
 const scopeNote=stats.recorded.scope==='partial'?'已检测记录 · 非账号总量':stats.known?'本机上次完整观察':'等待检测记录';
 return pageHeading('GOOD COMPANY, EVERY DAY','今天，又多了一点蓝。','欢迎回来。你的蓝友故事，在这里慢慢积攒。').replace('</div></div>','</div><button class="btn" data-view="share"><i data-lucide="image"></i><span data-copy="晒晒今日蓝况">晒晒今日蓝况</span></button></div>')+`<section class="hero"><div><div class="eyebrow">TODAY’S GOOD COMPANY</div><h2><span data-copy="有来有往，">有来有往，</span><br>才是<em><span data-copy="刚刚好的蓝朋友。">刚刚好的蓝朋友。</span></em></h2><p>${account?'本机记录已保存，当前 X 关系仍需重新核验。':'第一次相遇，从一份真实的关系记录开始。'}</p><div class="state-actions"><button class="btn secondary" data-view="relations"><i data-lucide="arrow-right"></i><span data-copy="翻开关系手账">翻开关系手账</span></button></div></div><div class="hero-side"><div class="hero-number">${route('newMutual')?`<a class="metric-value-link" href="#${route('newMutual')}" aria-label="今日新牵蓝，查看名单">${count(stats.newMutual)}</a>`:count(stats.newMutual)}<small>位 · <span data-copy="今日新牵蓝">今日新牵蓝</span></small></div>${newMutualAvatars(account,stats)}<p>${stats.todayObserved?(stats.dailyScope==='partial'?'今日检测到的新互关 · 仅已检测范围':'今日检测到的新互关 · 本机记录'):'等待今日检测记录'}</p></div></section><div class="metrics home-metrics">${metric('当前蓝朋友',count(stats.recorded.mutual),scopeNote,'users-round',route('mutual'))}${metric('今日收到蓝宝石','—','社区评分暂未开放','gem')}${metric('当前等待回蓝',count(stats.recorded.waiting),scopeNote+' · 对方未回关，未曾互关','clock-3',route('waiting'))}${metric('遭遇渣蓝',count(stats.recorded.lost),scopeNote+' · 曾互关，现对方未关注（蓝 V）','user-minus',route('lost'))}${metric('今日浪子回蓝',count(stats.returned),stats.todayObserved?(stats.dailyScope==='partial'?'今日重新互关 · 仅已检测范围':'今日检测到重新互关 · 按人去重'):'等待今日检测记录','sparkles',route('returned'))}</div><div class="split"><section class="panel"><div class="panel-head"><h2>关系手账 · 今天</h2><button class="text-link" data-view="history">查看全部 <i data-lucide="arrow-up-right"></i></button></div>${todayEvents(account,now)}</section><section class="panel home-protection"><div class="panel-head"><h2>特别关注</h2><span class="pill">本机保护名单</span></div><div class="profile-line"><span class="avatar mint"><i data-lucide="shield-check"></i></span><span><b>${account?.favorites?.length??0} 位已加入保护</b><small>批量清理时自动排除，放心保留在蓝友圈</small></span></div><p class="discover-quote">把想留下的人，先加入特别关注。</p><p class="muted">在 X 昵称旁点击蓝朋友图标，或在关系名单中点击星标即可加入。仅设置本机保护，不会向对方发送通知。</p><a class="text-link" href="#relations?scope=favorite">管理特别关注 <i data-lucide="arrow-right"></i></a></section></div>`;
}
export function discoveryMarkup(period='today',size='small'){
 return pageHeading('GOOD PEOPLE, FRESH STORIES','好朋友，值得被看见。','发现与排行榜暂未开放。当前可使用关系检测、整理和今日蓝况图片分享。').replace('</div></div>','</div><button class="btn secondary" data-view="share"><i data-lucide="image"></i>制作今日蓝况卡</button></div>')+`<div class="toolbar"><div class="segments">${[['today','今日人缘榜'],['week','近 7 天']].map(([key,title])=>`<button data-period="${key}" disabled title="排行榜暂未开放" class="${period===key?'active':''}" aria-pressed="${period===key}">${copyMarkup(title)}</button>`).join('')}</div><label class="search">账号规模 <select id="discovery-size" disabled title="排行榜暂未开放" aria-label="账号规模">${[['small','千粉以内'],['all','全部账号'],['large','千粉以上']].map(([key,title])=>`<option value="${key}" ${size===key?'selected':''}>${title}</option>`).join('')}</select></label></div><div class="rank-grid"><section class="panel"><div class="panel-head"><h2>${copyMarkup(period==='today'?'今天的双向认可':'最近 7 天的双向认可')}</h2><span class="pill">暂未开放</span></div><div class="empty-state" role="status">${{small:'千粉以内',all:'全部账号',large:'千粉以上'}[size]} · 排行榜将在后续版本开放</div><p class="help">${period==='today'?'北京时间当天，零点换新。':'滚动 7 天，每次显示统计窗口。'}<br>以上为计划采用的统计窗口；当前尚未开放排行和评分。</p></section><section class="panel"><div class="panel-head"><h2><span data-copy="还没被很多人发现">还没被很多人发现</span></h2><span class="pill green">3 个轮换位</span></div>${[1,2,3].map(n=>`<div class="spotlight"><div class="profile-line"><span class="avatar mint"><i data-lucide="user-round"></i></span><span><b>发现位 ${String(n).padStart(2,'0')}</b><small>等待真实的蓝朋友</small></span></div><p>功能开放后，这里将展示蓝朋友的介绍。</p><button class="text-link" disabled>看看 ta 的名片 <i data-lucide="arrow-up-right"></i></button></div>`).join('')}</section></div><div class="notice"><i data-lucide="sprout"></i><span>活跃展示与成长权益正在定规则。人缘榜不由分享次数或积分决定。</span></div>`;
}
export function mountDiscovery(root){
 let period='today',size='small';
 const render=()=>{root.innerHTML=discoveryMarkup(period,size);globalThis.lucide?.createIcons();root.querySelectorAll('[data-period]').forEach(button=>button.onclick=()=>{period=button.dataset.period;render()});root.querySelector('#discovery-size').onchange=e=>{size=e.target.value;render()}};
 render();
}
