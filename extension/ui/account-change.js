import {committedScan} from './scan-evidence-change.js';
// Only metadata invalidates views. Each view rereads its own account after commit.
export function changedAccountIds(changes){
 const ids=new Set(),add=id=>{if(typeof id==='string'&&/^\d{1,25}$/.test(id))ids.add(id)};
 for(const [key,change] of Object.entries(changes??{}))if(key.startsWith('blue-friends:account-changed:')&&key===`blue-friends:account-changed:${change?.newValue?.accountId}`)add(change.newValue.accountId);
 add(committedScan(changes)?.accountId);add(changes?.['blue-friends:favorites-changed']?.newValue?.accountId);
 const change=changes?.['blue-friends:cleanup-tasks:v1'];
 for(const task of change?.newValue?.tasks??[])if(task.resultsRecorded&&!change.oldValue?.tasks?.some(t=>t.id===task.id&&t.resultsRecorded))add(task.accountId);
 return ids;
}
