export const CONTROL_KEY='blue-friends:control:v1';
// x.bktao.com 下发的是原「蓝朋友」扩展的版本策略，只能拿原模块的基线版本比较；
// 统一助手自身的 manifest 版本（0.8.x）与之不在同一版本线上。合并上游新版后同步更新此值。
export const UPSTREAM_VERSION='0.2.35';
export const FEATURE_KEYS=['discovery','scan','cleanup','recheck'];
export const FEATURE_LABELS={discovery:'发现蓝朋友',scan:'关系检测',cleanup:'取关与回关',recheck:'结果补查'};
export const DEFAULT_POLICY=Object.freeze({revision:0,latestVersion:'0.0.0',minimumVersion:'0.0.0',reason:'',download:null,features:{discovery:'hidden',scan:'open',cleanup:'open',recheck:'open'}});
export function compareVersion(a,b){const parse=v=>{if(typeof v!=='string'||!/^\d{1,5}(\.\d{1,5}){2,3}$/.test(v))throw Error('INVALID_VERSION');const n=v.split('.').map(Number);if(n.some(x=>x>65535))throw Error('INVALID_VERSION');return [...n,...Array(4-n.length).fill(0)]};const x=parse(a),y=parse(b);for(let i=0;i<4;i++)if(x[i]!==y[i])return Math.sign(x[i]-y[i]);return 0}
export function validatePolicy(p){
 if(!p||!Number.isSafeInteger(p.revision)||p.revision<0)throw Error('INVALID_POLICY');
 if(compareVersion(p.minimumVersion,p.latestVersion)>0)throw Error('INVALID_VERSION_RANGE');
 if(typeof p.reason!=='string'||p.reason.length>1000)throw Error('INVALID_REASON');
 if(!p.features||Object.keys(p.features).length!==FEATURE_KEYS.length||FEATURE_KEYS.some(k=>!['open','hidden','disabled'].includes(p.features[k])))throw Error('INVALID_FEATURES');
 if(compareVersion(p.latestVersion,'0.0.0')>0||p.download){const d=p.download;if(!d||typeof d.primary!=='string'||!d.primary||d.version!==p.latestVersion||!/^[a-f0-9]{64}$/.test(d.sha256))throw Error('INVALID_DOWNLOAD');for(const url of [d.primary,d.backup].filter(Boolean)){const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)throw Error('INVALID_DOWNLOAD')}}
 if(compareVersion(p.minimumVersion,'0.0.0')>0&&(!p.reason.trim()||!p.download?.backup))throw Error('FORCED_UPDATE_NOT_READY');
 return structuredClone(p);
}
export function policyState(cache,version,now=Date.now()){
 let p;try{p=validatePolicy(cache?.policy??DEFAULT_POLICY)}catch{p=structuredClone(DEFAULT_POLICY)}
 const preview=cache?.preview?.active===true&&Number.isSafeInteger(cache.preview.checkedAt)&&Number.isSafeInteger(cache.preview.validUntil)&&now>=cache.preview.checkedAt&&now<cache.preview.validUntil;
 const required=compareVersion(version,p.minimumVersion)<0,available=compareVersion(version,p.latestVersion)<0;
 return {policy:p,version,required,available,preview,offline:cache?.offline===true,updatedAt:cache?.updatedAt??null};
}
export function featureAllowed(state,feature){return FEATURE_KEYS.includes(feature)&&state.policy.features[feature]!=='disabled'&&(state.policy.features[feature]==='open'||state.preview)}
export function operationReason(state,kind){if(state.required)return 'UPDATE_REQUIRED';if(!featureAllowed(state,kind))return state.policy.features[kind]==='disabled'?'FEATURE_EMERGENCY_DISABLED':'FEATURE_NOT_OPEN';return null}
