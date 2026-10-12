// Location hints only. They never prove a relationship or complete list coverage.
const id=v=>typeof v==='string'&&/^\d{1,25}$/.test(v);
export function cursorEntry(value){
 if(!value||value.type!=='timelineCursor'||typeof value.entryId!=='string'||!value.entryId||value.entryId.length>512||typeof value.sortIndex!=='string'||!/^\d{1,30}$/.test(value.sortIndex)||value.content?.cursorType!=='Bottom'||typeof value.content.value!=='string'||!value.content.value||value.content.value.length>4096)return null;
 return {type:'timelineCursor',entryId:value.entryId,sortIndex:value.sortIndex,itemMetadata:{},content:{cursorType:'Bottom',value:value.content.value}};
}
export function paginationHint(value){
 if(value?.version!==1||!['following','followers'].includes(value.listKind)||!Number.isSafeInteger(value.ordinal)||value.ordinal<1||!Number.isSafeInteger(value.observedAt)||value.observedAt<1)return null;
 const requestEntry=value.requestEntry===null?null:cursorEntry(value.requestEntry);
 if(value.requestEntry!==null&&!requestEntry)return null;
 return {version:1,listKind:value.listKind,ordinal:value.ordinal,observedAt:value.observedAt,requestEntry};
}
export function planFollowingLocations(account,items,batches,now=Date.now(),listKind='following'){
 if(!['following','followers'].includes(listKind))throw Error('INVALID_LIST_DIRECTION');
 const keys=new Set(account.scanBatchKeys??[]),selected=new Set(items.map(i=>i.personId)),latest=new Map();
 for(const b of batches??[]){
  if(b.accountId!==account.accountId||!keys.has(b.key)||(b.listKind??'following')!==listKind)continue;
  const hint=paginationHint(b.pagination);if(!hint||hint.listKind!==listKind||hint.observedAt>now||now-hint.observedAt>7*86400000)continue;
  for(const row of b.rows??[]){if(!id(row.id)||!selected.has(row.id)||row.relationEvidence?.kind!==`${listKind}-response-v1`)continue;const old=latest.get(row.id);if(!old||old.bookmark.observedAt<hint.observedAt)latest.set(row.id,{key:b.key,bookmark:hint})}
 }
 const buckets=new Map(),profiles=[];
 for(const item of items){const pos=latest.get(item.personId);if(!pos){profiles.push(item.personId);continue}let group=buckets.get(pos.key);if(!group)buckets.set(pos.key,group={key:pos.key,kind:'bookmark',bookmark:pos.bookmark,personIds:[]});group.personIds.push(item.personId)}
 const groups=[];
 // Two targets sharing one fetch amortize list setup; lone/dispersed targets use profiles.
 for(const g of buckets.values())if(g.personIds.length>1)groups.push(g);else profiles.push(...g.personIds);
 groups.sort((a,b)=>b.bookmark.observedAt-a.bookmark.observedAt||a.bookmark.ordinal-b.bookmark.ordinal);
 if(profiles.length)groups.push({key:'profiles',kind:'profile',personIds:profiles});
 return groups;
}
