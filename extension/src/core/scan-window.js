import {isConfirmedUnfollowed} from './cleanup-results.js';
import {DAY} from './relations.js';
import {firstRecordedAt,firstRecordedIndex} from './journal.js';
/** Freeze background-selected local IDs; the UI cannot inject a target list. */
export function planScanWindow(account,window,now){
 if(!account||!window||!Number.isSafeInteger(now))throw Error('INVALID_SCAN_WINDOW');
 if(window.days==='pending'){
  // Same two categories as the journal, without date/search/blue filters.
  // Favorites remain eligible for read-only refresh; cleanup protection is separate.
  const targetIds=Object.values(account.people).filter(p=>!isConfirmedUnfollowed(p)&&(
   (['outgoing','unknown'].includes(p.relation)&&!p.everMutual)||
   (p.lostAt!=null&&p.relation!=='mutual')
  )).map(p=>p.id).sort();
  if(!targetIds.length)throw Error('EMPTY_PENDING_SCAN');
  return {targetIds,window:{days:'pending'}};
 }
 let from,to=now;
 if([1,3,7].includes(window.days))from=Math.max(0,now-window.days*DAY);
 else if(window.days==='custom'){from=window.from;to=window.to}
 else throw Error('INVALID_SCAN_WINDOW');
 if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||from>to||to>now)throw Error('INVALID_SCAN_WINDOW');
 let recorded;
 const targetIds=Object.values(account.people).filter(person=>{
  const timestamps=[person.firstObservedFollowingAt??firstRecordedAt(account,person,recorded??=firstRecordedIndex(account)),person.lostAt,person.returnedAt];
  return timestamps.some(at=>at!=null&&at>=from&&at<=to);
 }).map(p=>p.id).sort();
 if(!targetIds.length)throw Error('EMPTY_SCAN_WINDOW');
 return {targetIds,window:{days:window.days,from,to}};
}
