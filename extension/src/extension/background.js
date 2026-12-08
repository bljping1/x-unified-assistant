import '../../suite/background.js';
import '../../translation/background.js';
import {createControlRuntime} from '../control/runtime.js';
import {createInlineFavorites,installInlineRegistration,INLINE_MESSAGES} from './inline-favorites.js';
import {createConnectionPages} from './connection-page.js';
import {installScanNotice} from './scan-notice.js';
import {releaseFeatures} from './release-features.js';
import {createAutoCheckRuntime,AUTO_CHECK_MESSAGES} from './auto-check-runtime.js';
import {createCleanupRuntime,CLEANUP_RUNTIME_MESSAGES} from './cleanup-runtime.js';
import {createOperationGate} from './operation-gate.js';
import {openDatabase} from '../storage/database.js';
import {createScanTasks} from './scan-tasks.js';
import {createScanTab} from './scan-tab.js';
import {createFollowingRunner} from '../collection/following-runner.js';
import {createFollowingTransport} from '../collection/following-transport.js';
import {createFollowingPageSetup} from './following-page-setup.js';
import {createScanController} from './scan-controller.js';
import {createScanMessageHandler,SCAN_MESSAGES} from './scan-messages.js';
import {createShareBroker} from './share-broker.js';
import {createAccountProbe,createAccountMessageHandler} from './account-probe.js';
import {createAccountSession} from './account-session.js';
import {createAccountVerifier,createScanAccountVerifier,createInteractiveAccountVerifier} from './verify-account.js';
const control=createControlRuntime(chrome);
const accountProbe=createAccountProbe(chrome);
const accountSession=createAccountSession(accountProbe);
const accountMessage=createAccountMessageHandler(chrome,accountSession);
chrome.runtime.onMessage.addListener((request,sender,sendResponse)=>{
 if(request?.type!=='blue-friends:account-refresh')return false;
 accountMessage(request,sender).then(sendResponse,error=>sendResponse({status:'failed',reason:error.message}));
 return true;
});
chrome.permissions.onRemoved.addListener(()=>accountSession.clear('PERMISSION_CHANGED'));
const handle=createShareBroker(chrome);
chrome.runtime.onMessage.addListener((request,sender,sendResponse)=>{
 if(request?.type!=='blue-friends:attach')return false;
 handle(request,sender).then(sendResponse);
 return true;
});

// Every start/resume requires a fresh resolved account identity.
const scanTasks=createScanTasks(chrome.storage.local,{storageEvents:chrome.storage.onChanged,persistScope:async task=>{const db=await openDatabase();try{return await db.recordScanScope(task)}finally{db.close()}},persistEvidence:async batch=>{const db=await openDatabase();let result;try{result=await db.recordScanEvidence(batch)}finally{db.close()}try{const recheck=await cleanupRuntime.acceptCommittedEvidence(batch);if(recheck.errors.length)console.warn('Cleanup recheck pending:',recheck.errors.join(','))}catch{console.warn('Cleanup recheck unavailable; scan evidence remains saved')}return result}});
scanTasks.ready.catch(error=>console.warn('Scan initialization failed:',error.message));
const scanTab=createScanTab(chrome,scanTasks,{pageSetup:createFollowingPageSetup(chrome,scanTasks),notice:(tabId,url)=>chrome.scripting.executeScript({target:{tabId},world:'ISOLATED',func:installScanNotice,args:[url]})});
chrome.runtime.onMessage.addListener((request,sender,sendResponse)=>{
 if(request?.type!=='blue-friends:scan-page')return false;
 scanTab.message(request,sender).then(async result=>{
  if(request.action==='resume'&&result.resumeTaskId){await scanController.resume({id:result.resumeTaskId});return scanTab.message({action:'status'},sender)}
  return result;
 }).then(sendResponse,()=>sendResponse({status:'unavailable'}));return true;
});
const scanTransport=createFollowingTransport({api:chrome,tabs:scanTab,tasks:scanTasks});
const guard=promise=>promise.catch(error=>{console.warn('Scan lifecycle update failed:',error.message)});
chrome.tabs.onActivated.addListener(info=>guard(scanTab.onActivated(info)));
chrome.tabs.onRemoved.addListener(id=>guard(scanTab.onRemoved(id)));
chrome.tabs.onUpdated.addListener((id,change)=>guard(scanTab.onUpdated(id,change)));
const databaseCall=async(method,...args)=>{const db=await openDatabase();try{return await db[method](...args)}finally{db.close()}};
let cleanupRuntime;
const operationGate=createOperationGate({authorize:kind=>control.authorize(kind),readScan:()=>scanTasks.status(),readCleanup:()=>cleanupRuntime.tasks.history(),scanBusy:()=>scanController.isExecuting(),cleanupBusy:()=>cleanupRuntime.isExecuting(),ready:()=>cleanupRuntime.ready,recheckBusy:()=>cleanupRuntime?.isRechecking()??true});
cleanupRuntime=createCleanupRuntime({authorize:kind=>control.authorize(kind),api:chrome,loadAccount:id=>databaseCall('reconcileScanAccount',id),verifyAccount:createInteractiveAccountVerifier(chrome,accountProbe),db:{scanEvidence:id=>databaseCall('scanEvidence',id),recordCleanupResults:(...args)=>databaseCall('recordCleanupResults',...args)},operationGate,onError:error=>console.warn('Cleanup execution failed:',error.message)});
cleanupRuntime.ready.catch(error=>console.warn('Cleanup recovery failed:',error.message));
chrome.tabs.onActivated.addListener(info=>guard(cleanupRuntime.pages.onActivated(info)));
chrome.tabs.onRemoved.addListener(id=>guard(cleanupRuntime.pages.onRemoved(id)));
chrome.tabs.onUpdated.addListener((id,change)=>guard(cleanupRuntime.pages.onUpdated(id,change)));
chrome.runtime.onMessage.addListener((request,sender,sendResponse)=>{
 if(!CLEANUP_RUNTIME_MESSAGES.has(request?.type))return false;
 cleanupRuntime.message(request,sender).then(sendResponse,()=>{
  sendResponse({status:'failed',reason:'CLEANUP_BACKGROUND_FAILED'});
 });
 return true;
});
const scanController=createScanController({authorize:kind=>control.authorize(kind),operationGate,tasks:scanTasks,tabs:scanTab,loadAccount:async id=>{const db=await openDatabase();try{return await db.reconcileScanAccount(id)}finally{db.close()}},verifyAccount:createScanAccountVerifier(chrome,accountProbe),runner:createFollowingRunner({authorize:kind=>control.authorize(kind),tasks:scanTasks,transport:scanTransport}),onError:error=>console.warn('Scan execution failed:',error.message)});
const scanMessage=createScanMessageHandler(chrome,scanController);
chrome.runtime.onMessage.addListener((request,sender,sendResponse)=>{
 if(!SCAN_MESSAGES.has(request?.type))return false;
 scanMessage(request,sender).then(sendResponse);
 return true;
});

const autoCheck=releaseFeatures.automaticChecks?createAutoCheckRuntime({api:chrome,controller:scanController,verifyAccount:createAccountVerifier(accountProbe),onError:error=>console.warn('Automatic check unavailable:',error.message)}):null;
chrome.runtime.onMessage.addListener((request,sender,sendResponse)=>{
 if(!AUTO_CHECK_MESSAGES.has(request?.type))return false;
 if(!autoCheck){sendResponse({status:'failed',reason:'FEATURE_NOT_AVAILABLE'});return false;}
 autoCheck.message(request,sender).then(sendResponse);return true;
});

const connectionPages=createConnectionPages(chrome);
chrome.runtime.onMessage.addListener((request,sender,sendResponse)=>{
 if(!['blue-friends:connection-open','blue-friends:connection-return'].includes(request?.type))return false;
 connectionPages.message(request,sender).then(sendResponse,error=>sendResponse({status:'failed',reason:error.message}));return true;
});
chrome.tabs.onUpdated.addListener((id,change)=>connectionPages.onUpdated(id,change).catch(()=>{}));
chrome.tabs.onRemoved.addListener(id=>connectionPages.onRemoved(id).catch(()=>{}));

const inlineFavorites=createInlineFavorites({api:chrome,probe:accountProbe,db:{get:id=>databaseCall('get',id),mutate:(...args)=>databaseCall('mutate',...args)}});
chrome.runtime.onMessage.addListener((request,sender,sendResponse)=>{if(!INLINE_MESSAGES.has(request?.type))return false;inlineFavorites.message(request,sender).then(sendResponse);return true});
installInlineRegistration(chrome);
