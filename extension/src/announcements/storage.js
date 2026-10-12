/** Separate from account records, so bulletin failures never migrate or block relation storage. */
export function openAnnouncementStore(name='blue-friends-announcements',factory=globalThis.indexedDB){
 return new Promise((resolve,reject)=>{if(!factory){reject(Error('STORAGE_UNAVAILABLE'));return}const request=factory.open(name,1);let blocked=false;
 request.onupgradeneeded=()=>request.result.createObjectStore('state');request.onerror=()=>reject(request.error);request.onblocked=()=>{blocked=true;reject(Error('STORAGE_BLOCKED'))};
 request.onsuccess=()=>{const db=request.result;if(blocked){db.close();return}db.onversionchange=()=>db.close();
 const transaction=mutator=>new Promise((ok,no)=>{let result,failure;const tx=db.transaction('state',mutator?'readwrite':'readonly'),store=tx.objectStore('state'),read=store.get('bulletins');read.onsuccess=()=>{try{const current=read.result??{cache:null,read:{}};result=mutator?mutator(current):current;if(mutator){if(!result||typeof result.then==='function')throw Error('INVALID_MUTATOR');store.put(result,'bulletins')}}catch(e){failure=e;tx.abort()}};tx.oncomplete=()=>ok(result);tx.onabort=()=>no(failure??tx.error);tx.onerror=()=>{failure??=tx.error}});
 resolve({read:()=>transaction(),update:fn=>transaction(fn),close:()=>db.close()});
 };
 });
}
