import {profileMarkup,mountProfileCards} from './profile-card.js';
import {mountRelations} from './relations.js';
import {createFeedback} from './feedback.js';
import {projectScanResults,projectCoverage} from '../src/core/scan-results.js';
export async function mountScanResults(root,{db,accountId,taskId,isCurrent=()=>true}){
 const model=projectScanResults(await db.scanEvidence(accountId),{accountId,taskId});
 const scope=db.scanScope?await db.scanScope(accountId,taskId):null;
 const coverage=projectCoverage(model,scope);
 const account=db.get?await db.get(accountId):null;
 if(!isCurrent())return;
 root.innerHTML='<div class="page-head"><div><div class="eyebrow">YOUR RELATIONSHIP JOURNAL</div><h1>本次检测结果</h1><p class="sub" data-coverage></p></div><a class="btn" href="#relations"><span data-copy="返回关系管理">返回关系管理</span></a></div><p class="help">仅管理本次已检测的账号，使用最新本机关系；操作前会再次核验。时间为检测记录时间，不是真实关注时间。</p><div data-uncovered></div><div data-management></div>';
 root.querySelector('[data-coverage]').textContent=`${model.fullRequested?(model.listEndObserved?(model.listKind==='followers'?'粉丝列表已读完 · ':'关注列表已读完 · '):'全量检测尚未完成 · '):''}本次已保存 ${model.people.length} 人 · ${model.latestAt?new Date(model.latestAt).toLocaleString('zh-CN'):'暂无已保存结果'}`;
 if(coverage){
  root.querySelector('[data-coverage]').textContent=`目标 ${coverage.total} 人 · 已覆盖 ${coverage.covered} 人 · 未覆盖 ${coverage.missingIds.length} 人`;
  const box=root.querySelector('[data-uncovered]');
  if(coverage.missingIds.length){
   const details=document.createElement('details'),summary=document.createElement('summary'),note=document.createElement('p'),list=document.createElement('ul');
   summary.textContent=`查看未覆盖的 ${coverage.missingIds.length} 人`;
   note.textContent='本次尚未取得这些账号的新证据，不代表未回关或已取关。以下名称来自本机旧记录。';
   for(const id of coverage.missingIds){const li=document.createElement('li'),person=account?.people?.[id];if(person){li.innerHTML=profileMarkup(person);const status=document.createElement('small');status.textContent='本次未覆盖';li.append(status)}else li.textContent=`账号 ${id} · 本次未覆盖`;list.append(li)}
   details.append(summary,note,list);box.append(details);
  }
 }
 const disposeUncovered=mountProfileCards(root.querySelector('[data-uncovered]'),account?.people??{});
 const holder=root.querySelector('[data-management]');
 const feedback=createFeedback(root);
 const management=mountRelations(holder,{account,db,embedded:true,initialScope:'all',targetIds:model.people.map(p=>p.id),message:feedback.show});
 return {dispose(){management.dispose();disposeUncovered();feedback.dispose()}};
}
