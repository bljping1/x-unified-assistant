// Session-local estimate from completed read batches, not reserved in-flight reads.
// Reopening a UI measures again; no cross-account or prior-session benchmark reuse.
export function createScanEstimate(){
 let identity=null,last=null,firstAt=null,samples=[];
 return {
  observe(task){
   if(task?.status!=='running'){identity=null;last=null;firstAt=null;samples=[];return}
   const key=JSON.stringify([task.accountId,task.id,task.generation??0]);
   if(identity!==key){identity=key;last=null;firstAt=null;samples=[]}
   if(task.lease!=null||!Number.isSafeInteger(task.updatedAt)||!Number.isSafeInteger(task.attempted)||task.attempted<0)return;
   const next={at:task.updatedAt,count:task.attempted};
   if(last&&(next.at<last.at||next.count<last.count)){last=next;firstAt=next.at;samples=[];return}
   if(last&&next.count>last.count){
    const ms=next.at-last.at;
    if(ms<=0){last=next;firstAt=next.at;samples=[];return}
    samples.push({ms,count:next.count-last.count});samples=samples.slice(-5);last=next;
   }else if(!last){last=next;firstAt=next.at}
  },
  read(task,now=Date.now()){
   if(task?.status!=='running')return null;
   if(task.mode==='full'&&last&&now-last.at>15000){samples=[];return {state:'waiting'}};
   if(task.mode==='full')return {state:'full',perMinute:samples.length>=3?Math.max(1,Math.round(samples.reduce((n,s)=>n+s.count,0)/samples.reduce((n,s)=>n+s.ms,0)*60000)):null};
   if(!last||now<last.at)return {state:'measuring'};
   if(now-last.at>15000){samples=[];firstAt=last.at;return {state:'waiting'}};
   const count=samples.reduce((n,s)=>n+s.count,0);
   const budget=task.readBudget??task.limit,remaining=budget-last.count;
   if(!Number.isSafeInteger(budget)||remaining<=0||samples.length<3||count<20||last.at-firstAt<3000)return {state:'measuring'};
   const rates=samples.map(s=>s.count/s.ms),lowSeconds=Math.max(1,Math.ceil(remaining/Math.max(...rates)/1000)),highSeconds=Math.max(lowSeconds,Math.ceil(remaining/Math.min(...rates)/1000));
   if(!Number.isSafeInteger(highSeconds))return {state:'measuring'};
   return {state:'estimated',lowSeconds,highSeconds};
  }
 };
}
export function scanEstimateText(estimate){
 if(!estimate)return '';
 if(estimate.state==='full')return (estimate.perMinute?`当前约 ${estimate.perMinute} 人/分钟。`:'正在测量读取速度。')+'总数尚未确认，将检测到列表结束，可随时暂停。';
 if(estimate.state==='waiting')return '正在等待新的读取进度，暂时无法估算剩余时间。';
 if(estimate.state!=='estimated')return '正在测量读取速度，稍后显示预计剩余时间。';
 const {lowSeconds:low,highSeconds:high}=estimate;
 const range=high<60?(low===high?`${high} 秒`:`${low}–${high} 秒`):`${Math.max(1,Math.ceil(low/60))===Math.ceil(high/60)?Math.ceil(high/60):Math.max(1,Math.ceil(low/60))+'–'+Math.ceil(high/60)} 分钟`;
 return `按当前速度，读取本次剩余范围约需 ${range}；实际随页面加载变化，可能提前结束。`;
}
