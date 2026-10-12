// Check persisted read-only continuity before changing task state or opening a page.
export function scanResumeBlockReason(task,now=Date.now()){
 if(!['paused','interrupted'].includes(task?.status))return null;
 if(task.lastFailure?.code==='PAGINATION_CONFLICT')return 'PAGINATION_CONFLICT';
 const saved=task.responseCheckpoint;
 const pending=['USER_PAUSED','USER_INTERACTION','RATE_LIMITED','WORKER_RESTARTED','TAB_FOREGROUND'].includes(task.reason)?task.pausedLease:null;
 if(saved&&saved.attempted+(pending?.budget??0)!==task.attempted)return 'RESPONSE_CHECKPOINT_MISMATCH';
 // A persisted renewal intent may already have been accepted by the page.
 // Let the runner reconcile it against the original document rather than deny it.
 const expiresAt=task.pendingRenewal?.nextExpiresAt??pending?.response?.expiresAt??saved?.session?.expiresAt;
 if(Number.isFinite(expiresAt)&&expiresAt<=now)return 'SESSION_EXPIRED';
 return null;
}
