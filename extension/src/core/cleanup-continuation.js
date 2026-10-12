// A continuation is a new confirmed task, never a replay of dispatched items.
export function remainingCleanupIds(task,tasks=[]){
 if(!task||!['interrupted','stopped'].includes(task.status)||task.continuationDismissed)return [];
 const delegated=new Set(tasks.filter(t=>t.accountId===task.accountId&&t.preview?.instanceId===task.preview?.instanceId&&t.preview?.sourceTaskId===task.id).flatMap(t=>t.items.map(i=>i.personId)));
 return task.items.filter(i=>i.status==='cancelled'&&!delegated.has(i.personId)).map(i=>i.personId);
}
