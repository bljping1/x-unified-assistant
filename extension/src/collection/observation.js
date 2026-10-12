export function normalizeListObservation(row){
 const fail=()=>{throw Error('INVALID_OBSERVATION')};
 if(!row||typeof row.id!=='string'||!/^\d{1,25}$/.test(row.id)||typeof row.handle!=='string'||!/^[A-Za-z0-9_]{1,15}$/.test(row.handle)||!['yes','no','unknown'].includes(row.incoming)||!['yes','no','unknown'].includes(row.outgoing))fail();
 if(row.accountStatus!==undefined&&!['restricted','unavailable'].includes(row.accountStatus))fail();
 if(row.unverifiedListKind!==undefined&&(!['following','followers'].includes(row.unverifiedListKind)||!row.accountStatus||row.incoming!=='unknown'||row.outgoing!=='unknown'||row.relationEvidence))fail();
 let relationEvidence;
 if(row.relationEvidence!=null){
  const e=row.relationEvidence;
  if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).some(k=>!['kind','following','followedBy','observedAt','blue','verification'].includes(k))||!['component-fields-v1','following-response-v1','followers-response-v1'].includes(e.kind)||(e.kind==='followers-response-v1'?typeof e.following!=='boolean'||e.followedBy!==true:e.following!==true)||typeof e.followedBy!=='boolean'||!Number.isSafeInteger(e.observedAt)||e.observedAt!==row.observedAt||e.observedAt<0||row.outgoing!==(e.following?'yes':'no')||row.incoming!==(e.followedBy?'yes':'no'))fail();
  if(e.blue!=null&&(typeof e.blue!=='boolean'||row.blue!==e.blue))fail();
  if(e.verification!=null&&(!['blue','gold','grey'].includes(e.verification)||row.verification!==e.verification))fail();
  relationEvidence={...(e.verification?{verification:e.verification}:{}),...(typeof e.blue==='boolean'?{blue:e.blue}:{}),kind:e.kind,following:e.following,followedBy:e.followedBy,observedAt:e.observedAt};
 }
 // This is a local provenance schema, not cryptographic proof or public eligibility.
 if((row.incoming==='no'||row.outgoing==='no')&&!relationEvidence)fail();
 if(row.blue!=null&&(typeof row.blue!=='boolean'||relationEvidence?.blue!==row.blue))fail();
 if(row.verification!=null&&(!['blue','gold','grey'].includes(row.verification)||relationEvidence?.verification!==row.verification||(row.verification==='blue'?row.blue!==true:row.blue!==false)))fail();
 const text=(value,max)=>{if(value==null)return null;if(typeof value!=='string'||value.length>max)fail();return value};
 const avatar=text(row.avatar,2048);if(avatar){let u;try{u=new URL(avatar)}catch{fail()}if(u.protocol!=='https:'||u.username||u.password)fail()}
 if(row.observedAt!=null&&(!Number.isSafeInteger(row.observedAt)||row.observedAt<0))fail();
 if(row.bioCoverage!=null&&!['visible-text','response-text','unavailable'].includes(row.bioCoverage))fail();
 if(row.bioCoverage==='response-text'&&(!['following-response-v1','followers-response-v1'].includes(relationEvidence?.kind)||row.bio==null))fail();
 const counts={};for(const key of ['followingCount','followersCount'])if(row[key]!=null){if(!Number.isSafeInteger(row[key])||row[key]<0)fail();counts[key]=row[key]}
 return {...counts,...(row.accountStatus?{accountStatus:row.accountStatus}:{}),...(row.unverifiedListKind?{unverifiedListKind:row.unverifiedListKind}:{}),id:row.id,handle:row.handle,...(row.verification?{verification:row.verification}:{}),...(row.blue!=null?{blue:row.blue}:{}),name:text(row.name,200),avatar,bio:text(row.bio,2000),bioCoverage:row.bioCoverage??'unavailable',incoming:row.incoming,outgoing:row.outgoing,...(relationEvidence?{relationEvidence}:{}),...(row.observedAt!=null?{observedAt:row.observedAt}:{})};
}

// Absence from any bounded list never supplies a negative relationship field.
export function observedListRelation(row){if(row.accountStatus)return 'unknown';return row.outgoing==='yes'?(row.incoming==='yes'?'mutual':row.incoming==='no'?'outgoing':'unknown'):row.outgoing==='no'&&row.incoming==='yes'&&row.relationEvidence?.kind==='followers-response-v1'?'incoming':'unknown';}
