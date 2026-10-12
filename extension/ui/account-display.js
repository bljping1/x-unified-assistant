// Display-only identity. This never grants permission to scan or write to X.
export function validDisplayProfile(p){return !!p&&/^[1-9]\d{0,24}$/.test(p.accountId)&&/^[A-Za-z0-9_]{1,15}$/.test(p.handle)}
export function cachedDisplayProfile(cache,accountId=null){
 const candidates=accountId?[cache?.['blue-friends:profile:'+accountId]?.profile,cache?.['blue-friends:last-profile']?.profile]:[cache?.['blue-friends:last-profile']?.profile];
 return candidates.find(p=>validDisplayProfile(p)&&(!accountId||p.accountId===accountId))??null;
}
export function canDisplayCachedProfile(reason){return ['NOT_CHECKED','OPEN_X_REQUIRED','PAGE_CHANGED','ACCOUNT_REGION_UNAVAILABLE','ACCOUNT_READ_FAILED','ACCOUNT_NOT_READY'].includes(reason)}
