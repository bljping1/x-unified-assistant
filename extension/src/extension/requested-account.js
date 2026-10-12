// Saved identity supplies navigation scope only. The execution page must still
// resolve the live numeric account before every relationship action.
export function createRequestedAccountResolver(api,verifyAccount){
 return async accountId=>{
  if(typeof accountId!=='string'||!/^\d{1,25}$/.test(accountId))throw Error('ACCOUNT_ID_UNVERIFIED');
  const key='blue-friends:profile:'+accountId;
  const profile=(await api.storage.local.get(key))?.[key]?.profile;
  if(profile?.accountId===accountId&&profile.identityStatus==='resolved'&&/^[A-Za-z0-9_]{1,15}$/.test(profile.handle||''))return {accountId,handle:profile.handle};
  // First connection/missing verified cache still needs a fresh identity read.
  const actual=await verifyAccount();if(actual?.accountId!==accountId)throw Error('ACCOUNT_MISMATCH');return actual;
 };
}
