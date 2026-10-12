const DEFAULT_CAPTION='今天的真诚，有人接住了。欢迎互关交流。';
export function defaultSharePreferences(){return {name:'',handle:'',caption:DEFAULT_CAPTION}}
function key(accountId){if(!/^\d{1,25}$/.test(accountId))throw new Error('INVALID_ACCOUNT');return `blue-friends:share:v1:${accountId}`}
export function validateSharePreferences(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['caption','handle','name','headline1','headline2','signature'].includes(k)))throw new Error('INVALID_SHARE_PREFERENCES');
 for(const [field,max] of [['name',200],['handle',15],['caption',2000]])if(typeof value[field]!=='string'||value[field].length>max)throw new Error('INVALID_SHARE_PREFERENCES');
 const extra={};for(const field of ['headline1','headline2','signature'])if(value[field]!==undefined){if(typeof value[field]!=='string'||value[field].length>18||/[\r\n]/.test(value[field]))throw new Error('INVALID_SHARE_PREFERENCES');extra[field]=value[field]}
 return {name:value.name,handle:value.handle,caption:value.caption,...extra};
}
export function loadSharePreferences(storage,accountId){
 const target=key(accountId),raw=storage.getItem(target);let value=defaultSharePreferences();
 if(raw!==null){if(raw.length>15000)throw new Error('INVALID_SHARE_PREFERENCES');const parsed=JSON.parse(raw);if(parsed.version!==1)throw new Error('UNSUPPORTED_SHARE_PREFERENCES');value=validateSharePreferences(parsed.value)}
 // Independent field keys prevent stale tabs from replacing unrelated fields.
 // The original v1 record remains a read-only migration baseline for the UI.
 for(const field of ['name','handle','caption','headline1','headline2','signature']){const stored=storage.getItem(target+':'+field);if(stored!==null){if(stored.length>15000)throw new Error('INVALID_SHARE_PREFERENCES');const parsed=JSON.parse(stored);if(parsed.version!==1)throw new Error('UNSUPPORTED_SHARE_PREFERENCES');value=validateSharePreferences({...value,[field]:parsed.value})}}
 return value;
}
export function saveSharePreferenceField(storage,accountId,field,value){
 if(!['name','handle','caption','headline1','headline2','signature'].includes(field))throw new Error('INVALID_SHARE_PREFERENCES');
 const target=key(accountId),clean=validateSharePreferences({...defaultSharePreferences(),[field]:value});
 storage.setItem(target+':'+field,JSON.stringify({version:1,value:clean[field]}));
}
export function saveSharePreferences(storage,accountId,value){const target=key(accountId),clean=validateSharePreferences(value);storage.setItem(target,JSON.stringify({version:1,value:clean}));return clean}

/** Fill only never-saved identity fields; explicit empty edits remain user choices. */
export function seedShareIdentity(storage,accountId,profile){
 const current=loadSharePreferences(storage,accountId);
 if(profile?.accountId!==accountId||typeof profile.name!=='string'||profile.name.length>200||typeof profile.handle!=='string'||!/^\w{1,15}$/.test(profile.handle))return current;
 const target=key(accountId);
 if(storage.getItem(target)!==null)return current;
 for(const field of ['name','handle'])if(storage.getItem(target+':'+field)===null)saveSharePreferenceField(storage,accountId,field,profile[field]);
 return loadSharePreferences(storage,accountId);
}
