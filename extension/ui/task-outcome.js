// A bare rate-limit code cannot identify the endpoint or the action outcome.
export function cleanupFailureMessage(task){
 const verifiedErrors={VERIFIED_ROUTE_UNAVAILABLE:'认证关注者页连续三个目标无法确认，已停止本次任务。剩余名单已保留，请稍后重新预览。',CONSECUTIVE_TARGET_FAILURES:'连续三个账号无法核实，已停止本次任务。剩余名单已保留，请稍后查看并处理。',VERIFIED_TARGET_NOT_BLUE:'目标账号当前未能确认是蓝 V，已停止本次回关，请查看处理结果。',VERIFIED_RELATION_UNCONFIRMED:'认证关注者页未能提供明确的关系信息，已停止本次回关，请查看处理结果。',VERIFIED_PAGE_LOST:'认证关注者执行页已不可用，剩余名单已保留。'};
 if(verifiedErrors[task?.errorCode])return verifiedErrors[task.errorCode];
 if(task?.verifiedFallback&&['TARGET_LOCATION_TIMEOUT','TARGET_LOCATION_STALLED','TARGET_LOCATION_LIMIT','VIRTUALIZER_UNCONFIRMED','VIRTUALIZER_CHANGED'].includes(task.errorCode))return '未能在认证关注者页定位剩余账号，本次已停止。名单已保留，可稍后重新预览；这不表示对方已取关。';
 if(task?.errorCode!=='RATE_LIMITED')return null;
 const unresolved=(task.items??[]).some(i=>i.status==='uncertain'&&!i.recheck);
 return 'X 返回了频率限制。'+(unresolved?'有操作结果尚未确认，请先补查；未执行的名单已保留。':'未执行的名单已保留，请稍后重新预览。')+'不会自动重试。';
}
// Shared presentation only. This model never authorizes or starts an action.
export function taskOutcome(task){
 const counts={};for(const item of task.items??[])counts[item.status]=(counts[item.status]||0)+1;
 const rechecked=(task.items??[]).filter(i=>i.status==='uncertain'&&i.recheck).length;
 const remaining=(counts.queued||0)+(counts.cancelled||0),uncertain=(counts.uncertain||0)-rechecked;
 const mutualSkipped=(task.items??[]).filter(i=>i.status==='skipped'&&i.relationCheck?.following===true&&i.relationCheck?.followedBy===true).length;
 const action=task.preview?.action==='follow-back'?'回关':'整理',running=task.status==='running';
 const title=running?'正在后台'+action:action+({completed:'已结束',stopped:'已停止',interrupted:'已中断'}[task.status]||'结果');
 const stats=[['成功',counts.succeeded||0,'success'],['待核实',uncertain,'warning'],['未执行',remaining,'neutral'],['跳过',counts.skipped||0,'neutral'],['未完成',counts.failed||0,'warning'],['后续已核实',rechecked,'success']].filter((x,i)=>i===0||x[1]>0);
 return {title,running,counts,remaining,uncertain,rechecked,stats,total:task.items?.length||0,processed:(counts.succeeded||0)+(counts.skipped||0)+(counts.failed||0)+(counts.uncertain||0),hint:cleanupFailureMessage(task)??(uncertain?'有结果尚未确认，点击查看并核实。':remaining?'剩余名单已保留，可查看后继续处理。':counts.failed?'部分操作未完成，点击查看详情。':mutualSkipped?`${mutualSkipped} 人当前已互关，已跳过操作；点击查看。`:'本次结果已保存，点击查看。')};
}
export function taskResultRoute(task){return 'relations?account='+encodeURIComponent(task.accountId??'')+'&cleanup='+encodeURIComponent(task.id)}
export function paintTaskStats(root,stats){
 const doc=root.ownerDocument;root.replaceChildren();
 for(const [label,count,tone]of stats){const item=doc.createElement('div');item.className='task-stat '+tone;const n=doc.createElement('strong'),l=doc.createElement('span');n.textContent=String(count);l.textContent=label;item.append(n,l);root.append(item)}
}

export function relationSkipLabel(item){
 if(item.status!=='skipped'||!item.relationCheck)return null;
 const r=item.relationCheck;
 return r.following&&r.followedBy?'已跳过 · 当前双方互关':!r.following?'已跳过 · 你已不再关注该账号':'已跳过 · 当前对方未关注你';
}
