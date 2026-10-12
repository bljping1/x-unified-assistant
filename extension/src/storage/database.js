import {projectLostBlueHistory} from '../core/statistics.js';
import {paginationHint} from '../core/following-locations.js';
import {mergeCleanupResult} from '../core/cleanup-results.js';
import {normalizeListObservation} from '../collection/observation.js';
import {mergeListObservations} from '../core/merge-list-observations.js';
import { createAccount, DomainError } from '../core/relations.js';

/** All modifications read and write inside one transaction, across tabs too. */
export function openDatabase(name = 'blue-friends-next', factory = globalThis.indexedDB) {
  if (!factory) return Promise.reject(new DomainError('STORAGE_UNAVAILABLE'));
  return new Promise((resolve, reject) => {
    const request = factory.open(name, 3);
    let rejected = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('scanRuns')) db.createObjectStore('scanRuns', {keyPath:'key'});
      if (!db.objectStoreNames.contains('scanEvidence')) db.createObjectStore('scanEvidence', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('accounts')) db.createObjectStore('accounts', { keyPath: 'accountId' });
      if (!db.objectStoreNames.contains('recovery')) db.createObjectStore('recovery', { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => { rejected = true; reject(new DomainError('STORAGE_UPGRADE_BLOCKED')); };
    request.onsuccess = () => {
      const db = request.result;
      if (rejected) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(new AccountDatabase(db));
    };
  });
}

class AccountDatabase {
  constructor(db) { this.db = db; }
  close() { this.db.close(); }
  get(accountId) {
    createAccount(accountId); // Validate the key before opening a transaction.
    return this.transaction(['accounts'], 'readonly', (tx, result) => {
      const request = tx.objectStore('accounts').get(accountId);
      request.onsuccess = () => result(projectLostBlueHistory(request.result ?? null));
    });
  }
  list() {
    return this.transaction(['accounts'], 'readonly', (tx, result) => {
      const request = tx.objectStore('accounts').getAll();
      request.onsuccess = () => result(request.result.map(a => ({accountId:a.accountId,revision:a.revision,lastObservationAt:a.lastObservationAt})));
    });
  }
  /** Evidence is separate from legacy full-snapshot relations; never implies negative state. */
  recordScanEvidence({accountId,taskId,batchId,rows,scanMode,endOfList,listKind,pagination}) {
    createAccount(accountId);
    if(!/^[\w-]{1,100}$/.test(taskId||'')||!/^[\w-]{1,100}$/.test(batchId||'')||!Array.isArray(rows))throw new Error('INVALID_EVIDENCE_BATCH');
    if(scanMode!==undefined&&(scanMode!=='full'||typeof endOfList!=='boolean'))throw Error('INVALID_EVIDENCE_SCOPE');
    if(listKind!==undefined&&!['following','followers'].includes(listKind))throw Error('INVALID_EVIDENCE_SCOPE');
    const hint=pagination===undefined?null:paginationHint(pagination);
    if(pagination!==undefined&&(!hint||hint.listKind!==(listKind??'following')))throw Error('INVALID_PAGINATION_HINT');
    const batch={...(hint?{pagination:hint}:{}),...(listKind==='followers'?{listKind}:{}),...(scanMode==='full'?{scanMode,endOfList}:{}),key:JSON.stringify([accountId,taskId,batchId]),accountId,taskId,batchId,source:'list-dom',rows:rows.map(normalizeListObservation)};
    if(batch.rows.some(row=>(listKind==='followers')!==(row.relationEvidence?.kind==='followers-response-v1'||row.unverifiedListKind==='followers')))throw Error('INVALID_LIST_DIRECTION');
    return this.transaction(['scanEvidence','accounts'],'readwrite',(tx,result,abort,changed)=>{
      const store=tx.objectStore('scanEvidence'),r=store.get(batch.key);
      r.onsuccess=()=>{if(r.result){if(JSON.stringify(r.result)!==JSON.stringify(batch)){abort(new Error('EVIDENCE_CONFLICT'));return}result({replayed:true});return}
       const accounts=tx.objectStore('accounts'),request=accounts.get(accountId);
       request.onsuccess=()=>{try{const next=mergeListObservations(request.result??createAccount(accountId),batch.rows,{owned:true});next.scanBatchKeys=[...(next.scanBatchKeys??[]),batch.key];accounts.put(next);changed(next);store.add(batch);result({replayed:false})}catch(error){abort(error)}};
      };
    });
  }
  /** Bring evidence saved by earlier source builds into the long-term account exactly once. */
  reconcileScanAccount(accountId) {
    createAccount(accountId);
    return this.transaction(['scanEvidence','accounts'],'readwrite',(tx,result,abort,changed)=>{
      const accounts=tx.objectStore('accounts'),request=accounts.get(accountId);
      request.onsuccess=()=>{
        const range=IDBKeyRange.bound(JSON.stringify([accountId]).slice(0,-1)+',',JSON.stringify([accountId]).slice(0,-1)+',\uffff');
        const batches=tx.objectStore('scanEvidence').getAll(range);
        batches.onsuccess=()=>{try{
          let account=request.result??null;
          const known=new Set(account?.scanBatchKeys??[]);
          const pending=batches.result.filter(batch=>!known.has(batch.key));
          if(pending.length){
            account=mergeListObservations(account??createAccount(accountId),pending.flatMap(batch=>batch.rows).sort((a,b)=>a.observedAt-b.observedAt));
            account.scanBatchKeys=[...known,...pending.map(batch=>batch.key)];accounts.put(account);changed(account);
          }
          result(account);
        }catch(error){abort(error)}};
      };
    });
  }
  recordScanScope(task) {
    createAccount(task.accountId);
    if(!/^[\w-]{1,100}$/.test(task.id||'')||!Array.isArray(task.targetIds)||task.targetIds.some(id=>typeof id!=='string'||!/^\d+$/.test(id)))throw Error('INVALID_SCAN_SCOPE');
    const scope={key:JSON.stringify([task.accountId,task.id]),accountId:task.accountId,taskId:task.id,targetIds:[...task.targetIds],window:structuredClone(task.window),createdAt:task.createdAt};
    return this.transaction(['scanRuns'],'readwrite',(tx,result,abort)=>{
      const store=tx.objectStore('scanRuns'),r=store.get(scope.key);
      r.onsuccess=()=>{if(r.result&&JSON.stringify(r.result)!==JSON.stringify(scope)){abort(Error('SCAN_SCOPE_CONFLICT'));return}if(!r.result)store.add(scope);result(scope)};
    });
  }
  scanScope(accountId,taskId) {
    createAccount(accountId);
    return this.transaction(['scanRuns'],'readonly',(tx,result)=>{const r=tx.objectStore('scanRuns').get(JSON.stringify([accountId,taskId]));r.onsuccess=()=>result(r.result??null)});
  }
  scanEvidence(accountId) {
    createAccount(accountId);
    return this.transaction(['scanEvidence'],'readonly',(tx,result)=>{
      const range=IDBKeyRange.bound(JSON.stringify([accountId]).slice(0,-1)+',',JSON.stringify([accountId]).slice(0,-1)+',\uffff');
      const r=tx.objectStore('scanEvidence').getAll(range);r.onsuccess=()=>result(r.result);
    });
  }
  /** Read only missing committed batches; return compact ordering fields, not profiles. */
  scanOrderEvidence(accountId,keys) {
    createAccount(accountId);
    if(!Array.isArray(keys)||keys.some(key=>{try{const v=JSON.parse(key);return !Array.isArray(v)||v.length!==3||v[0]!==accountId}catch{return true}}))throw Error('INVALID_EVIDENCE_KEYS');
    return this.transaction(['scanEvidence'],'readonly',(tx,result)=>{
      const out=[];let left=keys.length;if(!left){result(out);return}
      for(const key of keys){const r=tx.objectStore('scanEvidence').get(key);r.onsuccess=()=>{const b=r.result;if(b)out.push({key:b.key,accountId:b.accountId,taskId:b.taskId,batchId:b.batchId,rows:b.rows.map(({id,observedAt})=>({id,observedAt}))});if(--left===0)result(out)};}
    });
  }
  /** Receipt and relation projection commit together, with replay/conflict checks. */
  recordCleanupResult(receipt) { return this.recordCleanupResults([receipt]); }
  recordCleanupResults(receipts,{expectedInstanceId}={}) {
    if(!Array.isArray(receipts)||!receipts.length)throw Error('EMPTY_CLEANUP_RESULTS');
    const accountId=receipts[0].accountId;createAccount(accountId);
    if(receipts.some(r=>r.accountId!==accountId))throw Error('ACCOUNT_MISMATCH');
    return this.transaction(['accounts'],'readwrite',(tx,result,abort,changed)=>{
      const store=tx.objectStore('accounts'),r=store.get(accountId);
      r.onsuccess=()=>{try{
        if(!r.result)throw Error('ACCOUNT_UNAVAILABLE');
        if(expectedInstanceId!==undefined&&r.result.instanceId!==expectedInstanceId)throw Error('RESTORED_ACCOUNT');
        const next=receipts.reduce(mergeCleanupResult,r.result);store.put(next);changed(next);result(next);
      }catch(error){abort(error)}};
    });
  }
  /** Mutator must be synchronous: network or async work goes outside the transaction. */
  mutate(accountId, mutator) {
    createAccount(accountId);
    return this.transaction(['accounts'], 'readwrite', (tx, result, abort, changed) => {
      const store = tx.objectStore('accounts'), request = store.get(accountId);
      request.onsuccess = () => {
        try {
          const current = request.result ?? createAccount(accountId);
          const next = mutator(structuredClone(current));
          if (!next || typeof next.then === 'function') throw new DomainError('ASYNC_MUTATION_NOT_ALLOWED');
          if (next.accountId !== accountId || next.instanceId !== current.instanceId || next.schemaVersion !== 1) throw new DomainError('INVALID_MUTATION_IDENTITY');
          if (!Number.isSafeInteger(next.revision) || next.revision <= current.revision) throw new DomainError('INVALID_MUTATION_REVISION');
          store.put(next);changed(next);
          result(next);
        } catch (e) { abort(e); }
      };
    });
  }
  /** Explicit replacement: keep a recovery copy and reject changes since the preview. */
  restore(prepared, expectedToken) {
    const account = structuredClone(prepared.account);
    createAccount(account.accountId);
    return this.transaction(['accounts', 'recovery'], 'readwrite', (tx, result, abort, changed) => {
      const store = tx.objectStore('accounts'), request = store.get(account.accountId);
      request.onsuccess = () => {
        try {
          const old = request.result;
          const token = old ? `${old.instanceId}:${old.revision}` : null;
          if (token !== expectedToken) throw new DomainError('RESTORE_CONFLICT');
          const recoveryId = old ? crypto.randomUUID() : null;
          if (old) tx.objectStore('recovery').add({id:recoveryId,accountId:old.accountId,createdAt:Date.now(),account:old});
          account.instanceId = crypto.randomUUID();
          account.revision = (old?.revision ?? 0) + 1;
          store.put(account);changed(account);
          result({ account, recoveryId });
        } catch (e) { abort(e); }
      };
    });
  }
  recoveryCopies(accountId) {
    return this.transaction(['recovery'],'readonly',(tx,result) => {
      const req=tx.objectStore('recovery').getAll();
      req.onsuccess=()=>result(req.result.filter(r=>r.accountId===accountId));
    });
  }
  transaction(stores, mode, operation) {
    return new Promise((resolve, reject) => {
      let result, failure;const changedAccounts=new Map();
      const tx = this.db.transaction(stores, mode);
      tx.oncomplete = () => {
        // Notify after commit, never from an aborted transaction. Failure to notify
        // must not turn a successful data write into an apparent failed action.
        for(const a of changedAccounts.values())try{const pending=globalThis.chrome?.storage?.local?.set({['blue-friends:account-changed:'+a.accountId]:a});void pending?.catch(()=>{})}catch{}
        resolve(result);
      };
      tx.onabort = () => reject(failure ?? tx.error ?? new DomainError('STORAGE_ABORTED'));
      tx.onerror = () => { failure ??= tx.error; };
      const abort = e => { failure = e; tx.abort(); };
      try { operation(tx, value => { result = value; }, abort, account=>{if(mode==='readwrite')changedAccounts.set(account.accountId,{accountId:account.accountId,instanceId:account.instanceId,revision:account.revision,nonce:crypto.randomUUID()})}); } catch (e) { abort(e); }
    });
  }
}
