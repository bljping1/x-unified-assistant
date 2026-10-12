import {refreshListTransitions} from './list-transitions.js';
import {normalizeListObservation,observedListRelation} from '../collection/observation.js';
// Per-person explicit evidence never implies anything about uncovered people.
export function mergeListObservations(current,rows,{owned=false}={}){
 const clean=rows.map(normalizeListObservation);
 if(clean.some(r=>!Number.isSafeInteger(r.observedAt)||r.id===current.accountId))throw Error('INVALID_LIST_OBSERVATION');
 // IndexedDB reads already return a private clone inside the write transaction.
 const next=owned?current:structuredClone(current);next.listObservations??=[];
 for(let row of clean){
  const prior=next.people[row.id];
  // An unflagged negative list field cannot resolve a known profile restriction.
  if(prior?.accountStatus==='restricted'&&observedListRelation(row)==='outgoing'){
   row={...row,accountStatus:'restricted',incoming:'unknown',outgoing:'unknown',bioCoverage:'unavailable'};delete row.relationEvidence;delete row.blue;delete row.verification;
  }
  next.listObservations.push(row);
  const old=next.people[row.id];
  if(old)old.firstRecordedAt=Math.min(old.firstRecordedAt??row.observedAt,row.observedAt);
  if(old&&Math.max(old.profileObservedAt??0,old.relationObservedAt??0)>row.observedAt)continue;
  const person=old??{id:row.id,name:null,handle:null,blue:null,firstObservedFollowingAt:null,baselineFollowing:true,everMutual:false,lostAt:null,returnedAt:null,orderEvidence:'unknown'};
  const sameTime=old?.relationObservedAt===row.observedAt;
  const observedRelation=observedListRelation(row);
  if(observedRelation==='unknown'&&old&&old.relation!=='unknown')person.lastKnownRelation={relation:old.relation,observedAt:old.relationObservedAt};
  if(row.accountStatus)person.accountStatus=row.accountStatus;else delete person.accountStatus;
  if(observedRelation!=='unknown')delete person.lastKnownRelation;
  delete person.cleanupUnfollowedAt;delete person.profileOnly;
  person.relation=sameTime&&old.relation!==observedRelation?'unknown':observedRelation;
  if(row.relationEvidence&&person.relation===observedRelation)person.relationEvidence=structuredClone(row.relationEvidence);else delete person.relationEvidence;
  for(const key of ['followingCount','followersCount'])if(row[key]!==undefined)person[key]=row[key];
  person.name=row.name??person.name;person.handle=row.handle;person.avatar=row.avatar??person.avatar??null;person.bio=row.bio??person.bio??null;
  person.blue=row.blue??null;person.verification=row.verification??(row.blue===true?'blue':'unknown');
  person.profileObservedAt=row.observedAt;person.relationObservedAt=row.observedAt;
  person.firstRecordedAt=Math.min(person.firstRecordedAt??row.observedAt,row.observedAt);
  person.everMutual ||= person.relation==='mutual';
  next.people[row.id]=person;
 }
 refreshListTransitions(next,clean.map(row=>row.id));
 if(clean.length){const at=clean.reduce((latest,row)=>Math.max(latest,row.observedAt),0);if(at>=(next.lastObservationAt??0)){next.lastObservationAt=at;next.latestComplete=false}next.revision++}
 return next;
}
