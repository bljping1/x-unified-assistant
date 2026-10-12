import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCurrentAccount } from '../extension/src/collection/current-account.js';
import { resolveAccountIdentity } from '../extension/src/collection/account-identity.js';
const link = href => ({getAttribute:()=>href});
const root = href => ({ querySelectorAll(selector) {
  if(selector.includes('Profile_Link'))return [link(href)];
  if(selector.includes('AccountSwitcher'))return [{querySelectorAll:selector=>selector==='span'?[{textContent:'@alice',querySelector:()=>null,parentElement:{closest:()=>null}}]:[]}];
  return [];
}});
test('fresh account navigation accepts relative and same-origin absolute links without weakening region checks',()=>{
 for(const href of ['/alice','/alice/','https://x.com/alice','https://x.com/alice/'])assert.equal(readCurrentAccount(root(href)).profile?.handle,'alice',href);
 for(const href of ['https://evil.test/alice','https://x.com.evil.test/alice','https://a@x.com/alice','/alice?x=1','/alice#x','/alice/status/1','/carol',''])assert.equal(readCurrentAccount(root(href)).status,'unavailable',href);
});
test('stable ID resolver accepts same-origin URL variants and still rejects switched or spoofed identity',()=>{
 const before=globalThis.document;
 try{
  for(const href of ['/alice','/alice/','https://x.com/alice/','https://evil.test/alice','/carol','/alice?x=1','']){
   globalThis.document={querySelector:()=>link(href),querySelectorAll:()=>[{textContent:'window.__INITIAL_STATE__={"user":{"screen_name":"alice","id_str":"123"}};'}]};
   const result=resolveAccountIdentity(null,'alice');
   if(['/alice','/alice/','https://x.com/alice/'].includes(href))assert.equal(result.accountId,'123',href);
   else assert.equal(result.status,'unavailable',href);
  }
 }finally{if(before===undefined)delete globalThis.document;else globalThis.document=before}
});
