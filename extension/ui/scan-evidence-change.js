// Progress/lease writes do not change account evidence. Keep legacy events working.
export function committedScan(changes){
 const change=changes?.['blue-friends:scan-task:v1'],task=change?.newValue;
 if(!task||task.pendingCommit)return null;
 if(!Number.isSafeInteger(task.evidenceRevision))return task;
 if(task.evidenceRevision<1)return null;
 const old=change.oldValue;
 return old?.id===task.id&&old?.accountId===task.accountId&&old.evidenceRevision===task.evidenceRevision?null:task;
}
