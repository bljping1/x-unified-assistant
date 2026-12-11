export const activity30Key = (viewer,id) => 'xSuite.activity30.v1.'+(id || '@'+viewer);
const DAY=86400000;
export function scanSummary(report) {
  if (!report) return null;
  const counts={quiet:0,recent:0,unknown:0};
  for(const r of Object.values(report.results)) counts[r.status]++;
  return {...counts,done:report.next,total:report.targets.length,startedAt:report.startedAt};
}

function probe(api, target, signal) {
  return new Promise((resolve,reject)=>{
    const port=api.runtime.connect({name:'x-suite:activity30'});
    const stop=()=>{port.disconnect();reject(Error('检测已暂停'));};
    signal.addEventListener('abort',stop,{once:true});
    port.onDisconnect.addListener(()=>{signal.removeEventListener('abort',stop);reject(Error('检测已中断，可以继续检测'));});
    port.onMessage.addListener(result=>{signal.removeEventListener('abort',stop);resolve(result);port.disconnect();});
    if (signal.aborted) stop(); else port.postMessage(target);
  });
}
const pauseReason={login:'请登录 X 后继续检测', rate:'X 已限制读取频率，请稍后继续检测',account:'当前 X 登录账号已切换，请切回所选账号后继续检测',stopped:'检测标签页已关闭或被接管，检测已暂停'};

export async function scanActivity30(api, {viewer,accountId,initialAccountId,signal,onProgress}) {
  return navigator.locks.request('x-suite-activity30',{ifAvailable:true},async lock=>{
    if (!lock) throw Error('另一个工作台正在检测');
    const roster=await api.runtime.sendMessage({type:'X_SUITE_ACTIVITY30_TARGETS', viewer:initialAccountId?undefined:viewer,initialAccountId});
    if (!roster?.ok || roster.viewer!==viewer || roster.accountId!==accountId) throw Error('观察账号已变化，请刷新后再检测');
    const key=activity30Key(viewer,accountId);
    let report=(await api.storage.local.get(key))[key];
    if (!report || report.viewer!==viewer || report.accountId!==accountId || report.next>=report.targets.length || Date.now()-report.startedAt>DAY) {
      report={viewer,accountId,startedAt:Date.now(),targets:roster.targets,next:0,results:{}};
    }
    const members=new Map(roster.targets.map(t=>[t.id,t.handle]));
    if (!members.size) throw Error('尚无关注记录，请先检测关注关系');
    if (signal.aborted) return;
    await api.storage.local.set({[key]:report});onProgress(scanSummary(report));
    let timeouts=0;
    while (report.next<report.targets.length && !signal.aborted) {
      const {id}=report.targets[report.next],handle=members.get(id);
      const r=handle ? await probe(api,{id,handle,viewer},signal) : {status:'unknown',reason:'identity',checkedAt:Date.now()};
      if (signal.aborted) return;
      if (pauseReason[r.status]) throw Error(pauseReason[r.status]);
      if (!['recent','quiet','unknown'].includes(r.status)) throw Error('检测中断，可以继续检测');
      report.results[id]=r;report.next++;
      await api.storage.local.set({[key]:report});onProgress(scanSummary(report));
      timeouts=r.reason==='timeout'?timeouts+1:0;
      if (timeouts>=3 && report.next<report.targets.length) throw Error('连续三个主页未能读取，请检查 X 后继续检测');
      if (report.next<report.targets.length) await new Promise(resolve=>setTimeout(resolve,900));
    }
  });
}
