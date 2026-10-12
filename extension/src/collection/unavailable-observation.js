import {normalizeListObservation} from './observation.js';
// An identifiable but unreadable account is a saved unknown, not negative evidence.
export function unavailableObservation(row,{accountId,listKind,seen}){
 if(row.id===accountId||seen.has(row.id)||!['restricted','unavailable'].includes(row.accountStatus)||!Number.isSafeInteger(row.observedAt)||row.observedAt<1)throw Error('INVALID_UNAVAILABLE_ROW');
 return normalizeListObservation({id:row.id,handle:row.handle,name:row.name,avatar:row.avatar,bio:row.bio,bioCoverage:'unavailable',incoming:'unknown',outgoing:'unknown',observedAt:row.observedAt,accountStatus:row.accountStatus,unverifiedListKind:listKind});
}
