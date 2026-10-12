// Bounded display reads only; timeout never grants account authority.
export async function accountReadDeadline(promise,timeoutMs=10000){
 let timer;
 try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('ACCOUNT_READ_TIMEOUT')),timeoutMs)})])}
 finally{clearTimeout(timer)}
}
// Ephemeral display state only. It cannot authorize scans or merge account history.
// Each refresh clears the old display and supersedes older in-flight responses.
export function createAccountSession(probe,{timeoutMs=10000}={}){
 let inflight=null;
 let generation=0,state={status:'unavailable',reason:'NOT_CHECKED',profile:null};
 const snapshot=()=>structuredClone(state);
 return {
  snapshot,
  clear(reason='ACCOUNT_CHANGED'){generation++;state={status:'unavailable',reason,profile:null};return snapshot()},
  async refresh(){
   const ticket=++generation;let expired=false;
   state={status:'checking',profile:null};
   const read=(async()=>{
    try{
     const result=await accountReadDeadline(probe(),timeoutMs);
     if(!expired&&ticket===generation)state=structuredClone(result);
    }catch(error){
     expired=true;
     if(ticket===generation)state={status:'unavailable',reason:error.message==='ACCOUNT_READ_TIMEOUT'?'ACCOUNT_READ_TIMEOUT':'ACCOUNT_READ_FAILED',profile:null};
    }
   })();
   inflight=read;
   await read;
   // Multiple mounted views can refresh together. An older caller must wait
   // for the newer read, not receive the intermediate "checking" snapshot.
   try{await accountReadDeadline((async()=>{while(ticket!==generation&&state.status==='checking'&&inflight)await inflight})(),timeoutMs)}catch{return {status:'unavailable',reason:'ACCOUNT_READ_TIMEOUT',profile:null}};
   return snapshot();
  }
 };
}
