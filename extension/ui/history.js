import {createFeedback} from './feedback.js';
import {changedAccountIds} from './account-change.js';
import {markCopy} from './copy-preferences.js';
import {profileMarkup,mountProfileCards} from './profile-card.js';
import {setFavorite} from '../src/core/relations.js';
import {committedScan} from './scan-evidence-change.js';
import {historyPage} from '../src/core/history.js';
const el=(tag,text,cls)=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node};
const time=t=>t==null?'未知':new Date(t).toLocaleString();
export function mountHistory(root,account,{db,api=globalThis.chrome,message=()=>{}}={}){
 const feedback=createFeedback(root);
 let page=0,active=true,ticket=0,disposeCards=()=>{},scanTicket=0;
 const accountId=account.accountId;
 async function sync(){
  if(!active||!db)return;
  const request=++ticket;
  try{
   const latest=await db.get(accountId);
   if(!active||request!==ticket||!latest||latest.accountId!==accountId)return;
   if(latest.instanceId===account.instanceId&&latest.revision<=account.revision)return;
   account=latest;render();
  }catch{if(active&&request===ticket)message('历史记录更新失败，已显示的记录仍保留。',true)}
 }
 const changed=(changes,area)=>{
  if(area!=='local')return;
  const scan=committedScan(changes);
  if(scan?.accountId===accountId)void loadScans();
  if(changedAccountIds(changes).has(accountId))void sync();
 };

 root.innerHTML='<section class="panel"><div class="section-heading"><div><h2 data-copy="每一次相遇，都有迹可循">每一次相遇，都有迹可循</h2><p class="muted">这里记录本机检测到的关系变化和处理结果。</p></div><span class="tag" id="history-count"></span></div><div class="toolbar history-filters"><label>查找朋友<input id="history-query" type="search" maxlength="200" placeholder="昵称、现在或曾用的 @用户名"></label><label>记录类型<select id="history-kind"><option value="changes">关系变化与处理结果</option><option value="removed">移除历史</option><option value="all">全部原始记录</option><option value="relations">关系变化</option><option value="renamed">用户名变更</option><option value="observations">原始检测记录</option></select></label></div><p class="notice">时间表示检测时刻。两次明确观察之间的具体操作时间及先后未知，不能据此认定是谁先取关。</p><div id="history-list"></div><div class="history-pagination"><button id="history-prev">上一页</button><span id="history-page" role="status"></span><button id="history-next">下一页</button></div></section><section class="panel scan-history"><div class="section-heading"><div><h2>检测历史</h2><p class="muted">按次查看已保存结果；读取人数不代表任务已完成。</p></div></div><div id="saved-scans" role="status">正在读取本机检测记录…</div></section>';
 const q=s=>root.querySelector(s);
 function render(){disposeCards();const result=historyPage(account,{query:q('#history-query').value,kind:q('#history-kind').value,page});page=result.page;q('#history-count').textContent=result.total+' 条记录';q('#history-page').textContent=`第 ${page+1} / ${result.pages} 页`;q('#history-prev').disabled=page===0;q('#history-next').disabled=page+1>=result.pages;
  const list=q('#history-list');list.replaceChildren();
  if(!result.items.length){const empty=el('div','','empty');empty.append(el('h3','没有匹配的历史记录'),el('p','首次完整快照只建立基线，不会生成虚构的关注或互关事件。没有变化的重复检测不会在这里逐人展示，可在下方检测历史查看。','muted'));list.append(empty)}
  for(const item of result.items){const row=el('article','','history-entry '+(item.category==='observation'?'observation':''));const heading=el('div','','history-heading');heading.append(markCopy(el('h3',item.title),item.title),el('time',time(item.observedAt),'muted'));row.append(heading);
   if(item.category==='cleanup'){
    row.append(el('p',item.name+(item.handle?' · @'+item.handle:''),'history-person'));
    if(item.recheck)row.append(el('p',`后续只读核验（${time(item.recheck.observedAt)}）：${item.recheck.following?'目前仍在关注':'目前未关注'}。上次操作结果仍为待核实，不倒推成功或失败。`));
    row.append(el('p',item.status==='uncertain'?'这是本机记录结果待核实的时刻，不代表操作成功；不会自动重试。':item.status==='cancelled'?'这是本机记录任务取消的时刻，不代表执行过关注或取关。':'这是本机结果记录时间；不证明对方的关注状态或取关先后。','muted'));
   }else if(item.category==='list-observation'){
    row.append(el('p',item.name+(item.handle?' · @'+item.handle:''),'history-person'));
    row.append(el('p',item.confirmed?'当次已确认互关。':item.relation==='outgoing'?'当次检测：我关注对方，对方未回关我。':item.relation==='incoming'?'当次检测：对方关注我，我未回关对方。':'当次关系待核实；没有回关标记不等于未回关。'));
    row.append(el('small','局部列表观察，不代表完整检测或新发生的关注。','muted'));
   }else if(item.category==='event'){row.append(el('p',item.name+(item.handle?' · @'+item.handle:''),'history-person'));row.append(el('small','稳定账号 ID：'+item.personId,'muted'));
    if(item.type==='renamed')row.append(el('p',`@${item.before} → @${item.after}`));
    else if(item.intervalStart!=null)row.append(el('p',`变化所在检测区间：${time(item.intervalStart)} 至 ${time(item.observedAt)}`,'muted'));
    if(item.type==='mutual_lost')row.append(el('p','当次检测发现互关状态改变；这份观察不证明取关先后，也不自动授予负面评分资格。','muted'));
   }else{row.append(el('p',`关注列表：${item.following} 人（${item.followingComplete?'完整':'不完整'}） · 粉丝列表：${item.followers} 人（${item.followersComplete?'完整':'不完整'}）`));if(item.type==='baseline')row.append(el('p','这是首次完整基线，已有关注的起点未知。','muted'));if(item.type==='partial')row.append(el('p','列表缺失不代表关系消失，本次不作负面推断。','muted'))}
   if(item.personId&&account.people[item.personId]){
    const person=account.people[item.personId],identity=el('div','','history-profile');identity.innerHTML=profileMarkup(person);row.querySelector('.history-person')?.remove();row.append(identity);
    if(item.category==='cleanup'&&item.status==='succeeded'&&db){const favorite=el('button',account.favorites.includes(person.id)?'已特别关注':'加入特别关注','btn secondary');favorite.disabled=account.favorites.includes(person.id);favorite.onclick=async()=>{favorite.disabled=true;favorite.textContent='保存中…';try{const saved=await db.mutate(accountId,a=>setFavorite(a,person.id,true));if(active){account=saved;render()}if(api?.storage?.local?.set)void api.storage.local.set({'blue-friends:favorites-changed':{accountId:saved.accountId,revision:saved.revision,nonce:crypto.randomUUID()}}).catch(()=>{})}catch{if(active){favorite.disabled=false;favorite.textContent='重试加入特别关注';feedback.show('特别关注保存失败，请重试。',true,{anchor:favorite})}}};identity.append(favorite);if(item.action!=='follow-back')identity.append(el('small','可打开主页自行重新关注；加入特别关注不会自动关注。','muted'))}
   }
   row.append(el('small',item.source==='cleanup-local'?'本机关系操作记录 · 非独立关系证明':item.source==='list-dom'?'本机列表检测记录':item.source==='fixture'?'虚构测试数据':item.source==='user-import'?'本机导入记录 · 未独立核验':'本机适配器记录 · 未独立核验','history-source'));list.append(row);
  }
  disposeCards=mountProfileCards(root,account.people);
 }
 async function loadScans(){
  const request=++scanTicket,node=q('#saved-scans');
  if(!db?.scanEvidence){node.textContent='当前没有可读取的检测批次。';return}
  try{
   const batches=await db.scanEvidence(accountId);if(!active||request!==scanTicket)return;
   const groups=new Map();
   for(const batch of batches){if(batch.accountId!==accountId||!batch.taskId)continue;let g=groups.get(batch.taskId);if(!g){g={id:batch.taskId,ids:new Set(),at:0,end:false};groups.set(batch.taskId,g)}for(const row of batch.rows){g.ids.add(row.id);g.at=Math.max(g.at,row.observedAt??0)}g.end ||= batch.endOfList===true}
   node.replaceChildren();
   for(const g of [...groups.values()].sort((a,b)=>b.at-a.at)){const row=el('article','','history-entry');row.append(el('strong',time(g.at)),el('p',`已保存 ${g.ids.size} 人${g.end?' · 已读到列表末尾':' · 仅表示已有覆盖'}`,'muted'));const link=el('a','查看这次检测结果 →','text-link');link.href='#relations?account='+encodeURIComponent(accountId)+'&scan='+encodeURIComponent(g.id);row.append(link);node.append(row)}
   if(!groups.size)node.textContent='完成一次检测读取后，这里会保留结果入口。';
  }catch{if(active&&request===scanTicket)node.textContent='检测历史读取失败，请重新进入此页重试。'}
 }
 q('#history-query').oninput=()=>{page=0;render()};q('#history-kind').onchange=()=>{page=0;render()};q('#history-prev').onclick=()=>{page--;render()};q('#history-next').onclick=()=>{page++;render()};render();
 if(db){api?.storage?.onChanged?.addListener(changed);window.addEventListener('focus',sync);void sync();void loadScans()}
 return {sync,dispose(){feedback.dispose();active=false;ticket++;scanTicket++;disposeCards();api?.storage?.onChanged?.removeListener(changed);window.removeEventListener('focus',sync)}};
}
