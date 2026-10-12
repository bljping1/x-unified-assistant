import {createAutoCheck,autoCheckSettings,AUTO_CHECK_ALARM} from './auto-check.js';
export const AUTO_CHECK_MESSAGES=new Set(['blue-friends:auto-check-status','blue-friends:auto-check-configure']);
export function createAutoCheckRuntime({api,controller,verifyAccount,onError=()=>{}}){
 let revision=0;
 const scheduler=createAutoCheck({storage:api.storage.local,alarms:api.alarms,start:(scope,options)=>controller.start(scope,options)});
 scheduler.ready.catch(onError);
 const alarm=value=>{if(value.name===AUTO_CHECK_ALARM)void scheduler.onAlarm(value).catch(onError)};
 const startup=()=>{void scheduler.recoverBrowser().catch(onError)};
 api.alarms.onAlarm.addListener(alarm);api.runtime.onStartup.addListener(startup);
 return {ready:scheduler.ready,async message(request,sender){
  if(sender?.id!==api.runtime.id||sender.url?.split('#')[0]!==api.runtime.getURL('ui/index.html'))return {status:'failed',reason:'UNTRUSTED_SENDER'};
  if(!AUTO_CHECK_MESSAGES.has(request?.type))return {status:'failed',reason:'UNKNOWN_MESSAGE'};
  try{
   if(request.type==='blue-friends:auto-check-status')return {status:'ok',state:await scheduler.status()};
   const value=autoCheckSettings(request.settings),ticket=++revision;
   if(value.enabled){const actual=await verifyAccount();if(actual.accountId!==value.accountId||actual.handle.toLowerCase()!==value.handle.toLowerCase())throw Error('ACCOUNT_MISMATCH')}
   if(ticket!==revision)throw Error('AUTO_CHECK_CANCELLED');
   return {status:'ok',state:await scheduler.configure(value)};
  }catch(e){return {status:'failed',reason:e.message}}
 },dispose(){api.alarms.onAlarm.removeListener(alarm);api.runtime.onStartup.removeListener(startup)}};
}
