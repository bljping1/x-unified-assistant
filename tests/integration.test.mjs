import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createAccount,applyObservation,setPreferences,setFavorite,selectManagedUnfollowCandidates} from '../extension/src/core/relations.js';
import {createCleanupRecheckMessageHandler} from '../extension/src/extension/cleanup-recheck-messages.js';
import {createConnectionPages} from '../extension/src/extension/connection-page.js';
const root=fileURLToPath(new URL('../extension/',import.meta.url));
test('unified manifest resources exist and one worker loads all modules',()=>{
 const m=JSON.parse(fs.readFileSync(path.join(root,'manifest.json')));
 assert.equal(m.manifest_version,3);assert.equal(m.name,'X 统一助手');assert.equal(m.background.type,'module');
 const files=[m.background.service_worker,m.options_page,m.action.default_popup,...Object.values(m.icons),...m.content_scripts.flatMap(s=>[...(s.js??[]),...(s.css??[])])];
 for(const file of files)assert.ok(fs.existsSync(path.join(root,file)),file);
 assert.ok(!m.host_permissions.includes('https://*/*'));
 assert.ok(!m.permissions.includes('cookies'));
 assert.match(fs.readFileSync(path.join(root,m.background.service_worker),'utf8'),/suite\/background\.js/);
});
test('partial observation does not fabricate a lost mutual relationship',()=>{
 const p={id:'2',handle:'alice',name:'Alice',blue:true};
 const first=applyObservation(createAccount('1'),{accountId:'1',observedAt:1000,source:'fixture',following:[p],followers:[p],followingComplete:true,followersComplete:true});
 const partial=applyObservation(first,{accountId:'1',observedAt:2000,source:'fixture',following:[],followers:[],followingComplete:false,followersComplete:false});
 assert.equal(partial.people['2'].relation,'mutual');assert.equal(partial.events.filter(e=>e.type==='mutual_lost').length,0);assert.equal(partial.latestComplete,false);
});
test('protected users stay excluded from cleanup candidates',()=>{
 const p={id:'2',handle:'alice',name:'Alice',blue:true};
 let a=applyObservation(createAccount('1'),{accountId:'1',observedAt:1000,source:'fixture',following:[p],followers:[],followingComplete:true,followersComplete:true});
 a=setPreferences(a,{protectRecent:false},999999999);assert.deepEqual(selectManagedUnfollowCandidates(a,999999999),['2']);
 a=setFavorite(a,'2',true);assert.equal(selectManagedUnfollowCandidates(a,999999999).length,0);
});
const id='a'.repeat(32),url=p=>'chrome-extension://'+id+'/'+p;
test('embedded own relation UI can recheck; X and other extensions cannot',async()=>{
 const handle=createCleanupRecheckMessageHandler({runtime:{id,getURL:url}},{status:async()=>({ready:true})});
 const trusted={id,url:url('ui/index.html#relations'),frameId:2,documentId:'fixture-doc'};
 assert.equal((await handle({type:'blue-friends:cleanup-recheck-status'},trusted)).status,'ok');
 for(const sender of [{...trusted,url:'https://x.com/home'},{...trusted,id:'b'.repeat(32)},{...trusted,documentId:null}])assert.equal((await handle({type:'blue-friends:cleanup-recheck-status'},sender)).reason,'UNTRUSTED_SENDER');
});
test('suite connection opener accepts its exact extension page and rejects outside senders',async()=>{
 const store={};let created=0;const fake={runtime:{id,getURL:url},storage:{session:{get:async k=>({[k]:store[k]}),set:async v=>Object.assign(store,v)}},permissions:{contains:async()=>true},tabs:{create:async opts=>({id:++created,url:opts.url}),get:async()=>({url:'https://x.com/home',status:'loading'})},scripting:{executeScript:async()=>[]}};
 const c=createConnectionPages(fake);await c.message({type:'blue-friends:connection-open'},{id,url:url('suite/index.html?view=insights#overview'),tab:{id:9},frameId:0});assert.equal(created,1);
 await assert.rejects(c.message({type:'blue-friends:connection-open'},{id,url:'https://x.com/home',frameId:0}),/UNTRUSTED_SENDER/);assert.equal(created,1);
});
