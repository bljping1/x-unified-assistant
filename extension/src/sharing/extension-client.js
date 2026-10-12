export function extensionShareAvailable(api=globalThis.chrome){return !!(api?.runtime?.id&&api?.permissions?.request)}
export async function shareToX({blob,getBlob,accountId,handle,caption,operationId},api=globalThis.chrome){
 if(!extensionShareAvailable(api))return {status:'failed',reason:'EXTENSION_REQUIRED'};
 // Must be called directly from the user's click, before asynchronous image encoding.
 let allowed;try{allowed=await api.permissions.request({origins:['https://x.com/*']})}catch{return {status:'failed',reason:'PERMISSION_REQUIRED'}}
 if(!allowed)return {status:'failed',reason:'PERMISSION_REQUIRED'};
 if(!blob&&getBlob){try{blob=await getBlob()}catch{return {status:'failed',reason:'IMAGE_GENERATION_FAILED'}}}
 if(!(blob instanceof Blob)||blob.type!=='image/png'||blob.size>8*1024*1024)return {status:'failed',reason:'INVALID_PNG'};
 const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';
 for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 try{return await api.runtime.sendMessage({type:'blue-friends:attach',operationId,accountId,handle,caption,base64:btoa(binary)})}
 catch{return {status:'needs_review',reason:'BRIDGE_RESPONSE_LOST',published:false}}
}
