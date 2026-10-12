import {reconcileCleanupResults} from './cleanup-recovery.js';
export {reconcileCleanupResults} from './cleanup-recovery.js';

export function createCleanupWorkflow({tasks,runner,db,operationGate}){
 let executing=0;
 const reconcile=()=>reconcileCleanupResults({tasks,db});
 return {
  isExecuting:()=>executing>0,
  recover:()=>operationGate?operationGate.exclusive(reconcile):reconcile(),
  start(args,{beforeAdmission}={}){
   if(!operationGate)throw Error('OPERATION_GATE_REQUIRED');
   return operationGate.start('cleanup',async()=>{await beforeAdmission?.();return tasks.start(args)});
  },
  async run(args){
   let task=null,executionError=null;
   executing++;
   try{
    try{task=await runner.run(args)}catch(error){executionError=error.message}
    const sync=await reconcile();
    return {task,executionError,sync};
   }finally{executing--}
  },
  async stop({id}){const task=await tasks.stop({id});return {task,sync:await reconcile()}}
 };
}
