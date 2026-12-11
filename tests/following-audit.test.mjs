import test from 'node:test';
import assert from 'node:assert/strict';
import {auditFollowing, readFollowingAudit} from '../extension/suite/following-audit.js';
import {createAccount} from '../extension/src/core/relations.js';

const G = globalThis.XSuiteGrowthCore, now = Date.now(), day = G.DAY;
const ago = n => now - n * day;
const profile = (id, following, bio = '') => ({__typename:'User', rest_id:id, core:{screen_name:'user'+id, created_at:new Date(ago(200)).toISOString()},
  profile_bio:{description:bio}, relationship_perspectives:{following, followed_by:true}, legacy:{followers_count:20, statuses_count:10}});
const batch = (s, payload, at = now) => G.apply(s, 'me', G.extract(payload), at);
const audit = (s, opts = {}, relation) => auditFollowing(s.accounts.me, relation, opts, now);

test('adult evidence is explicit, scoped to outgoing relationships and cleared by newer evidence', () => {
  const s = G.emptyState();
  const u = profile('1', true, '原创黄推'), b = profile('2', false, '原创黄推');
  const c = profile('3', true, '18+ · 拒绝色情视频'), d = profile('4', true, '记者');
  function media(id, author, flag) {
    return {rest_id:id, core:{user_results:{result:author}}, legacy:{created_at:new Date(ago(5)).toISOString(), possibly_sensitive:true,
      extended_entities:{media:[{type:'photo',ext_sensitive_media_warning:flag}]}}};
  }
  batch(s, [u, b, media('10', c, {graphic_violence:true}), media('11', d, {adult_content:true})]);
  assert.equal(audit(s).counts.all, 3);
  assert.deepEqual(audit(s).rows.map(x=>x.id), ['1','4']);
  assert.equal(audit(s).rows[1].adultId,'11');
  batch(s, [profile('1', true, '画画'), profile('4', false)], now + 10);
  assert.equal(audit(s).counts.review, 0);
  assert.equal(audit(s).counts.all, 2);
});

test('separates confirmed old zero counts, unchanged counts and only old post samples from missing data', () => {
  const s = G.emptyState();
  const zero = profile('1', true); zero.legacy.statuses_count = 0;
  const stable = profile('2', true), old = profile('3', true), unknown = profile('4', true);
  batch(s, [stable], ago(100));
  batch(s, [zero, stable, unknown, {rest_id:'20',core:{user_results:{result:old}},legacy:{created_at:new Date(ago(100)).toISOString()}}]);
  assert.deepEqual(audit(s).rows.map(x=>x.id),['1','2']);
  assert.deepEqual(audit(s,{group:'old'}).rows.map(x=>x.id),['3']);
  assert.deepEqual(audit(s,{group:'unknown'}).rows.map(x=>x.id),['4']);
  assert.equal(audit(s,{days:180}).counts.inactive,1);
  assert.equal(auditFollowing(s.accounts.me, null, {}, now+8*day).counts.inactive,0);
  const newerWrapper = {rest_id:'21',core:{user_results:{result:stable}},legacy:{created_at:new Date(ago(1)).toISOString(),retweeted_status_result:{}}};
  batch(s,[newerWrapper]); assert.equal(audit(s).counts.inactive,1);
});

test('profile checks require an author-matched first page, exclude pins and invalidate on a newer count', () => {
  const s = G.emptyState(), u = profile('1',true);
  function entry(id, days, author=u) {
    return {entryId:'tweet-'+id,content:{itemContent:{tweet_results:{result:{rest_id:id,core:{user_results:{result:author}},legacy:{created_at:new Date(ago(days)).toISOString()}}}}}};
  }
  const payload = {data:{user:{result:{rest_id:'1',timeline_v2:{timeline:{instructions:[
    {type:'TimelinePinEntry',entry:entry('31',200)}, {type:'TimelineAddEntries',entries:[entry('32',120),entry('33',5,profile('2',false))]}]}}}}}};
  G.apply(s, 'me', G.extract(payload), now);
  assert.equal(audit(s).counts.inactive,0);
  G.apply(s,'me',G.extract(payload,'2'),now); assert.equal(audit(s).counts.inactive,0);
  G.apply(s,'me',G.extract(payload,'1'),now); assert.equal(audit(s).counts.inactive,1);
  u.legacy.statuses_count++; batch(s,[u]); assert.equal(audit(s).counts.inactive,0);
});

test('newer relationship evidence wins, protected rows stay out of review, missing fields from older stores stay unknown', () => {
  const relation=createAccount('99'), s=G.emptyState();
  relation.preferences.protectRecent=false;
  batch(s,[profile('1',true,'原创黄推'),profile('2',true,'原创黄推'),profile('3',true,'原创黄推')],ago(1));
  relation.favorites=['1'];
  relation.people['2']={id:'2',relation:'none',relationObservedAt:now};
  relation.people['4']={id:'4',handle:'prior',relation:'mutual',relationObservedAt:now};
  assert.deepEqual(audit(s,{},relation).rows.map(x=>x.id),['3']);
  assert.equal(audit(s,{group:'all'},relation).counts.all,3);
  assert.equal(audit(s,{group:'unknown'},relation).rows.some(x=>x.id==='4'),true);
  // No account or viewer fallback on an unknown account.
  const api={storage:{local:{get:async()=>({})}}};
  s.accounts.other={users:{},posts:{}};
  return Promise.all([
    readFollowingAudit(api,s,{},now).then(r=>assert.equal(r.viewer,null)),
    readFollowingAudit(api,s,{viewer:'other'},now).then(r=>assert.equal(r.counts.all,0)),
    assert.rejects(readFollowingAudit(api,s,{viewer:'absent'},now))
  ]);
});

test('a delayed list response cannot restore an older follow after a newer explicit unfollow', () => {
  const s=G.emptyState();
  G.apply(s,'me',G.extract([profile('1',false)],null,now-10),now);
  G.apply(s,'me',G.extract([profile('1',true)],null,now-20),now+1);
  assert.equal(audit(s).counts.all,0);
  assert.equal(s.accounts.me.users['1'].followAt,now-10);
});

test('bio reasons preserve a specific matched term and avoid generic or negated wording', () => {
  for (const [bio,term] of [['原创 · 黄推','原创黄推'],['成人 視頻','成人視頻'],['ＮＳＦＷ ＣＲＥＡＴＯＲ','nsfw creator'],['18+ 摄影师',''],['不含成人 影片',''],['研究成人内容传播','']]) {
    assert.equal(G.matchAdultBio(bio), term);
  }
  assert.throws(()=>G.validate({posts:[],users:[{id:'1',handle:'test',followers:0,adultTerm:'任意个人资料'}]}));
});

test('an account selected by stable ID cannot inherit growth samples after its handle is reused', async () => {
  const state = G.emptyState();
  batch(state, [profile('1',true,'原创黄推')]);
  state.accounts.me.meId = '99';
  const cache = {'blue-friends:profile:42': {profile:{accountId:'42',handle:'me'}}};
  const api = {storage:{local:{get:async()=>cache}}};
  const audit = await readFollowingAudit(api,state,{initialAccountId:'42'},now);
  assert.equal(audit.accountId,'42');
  assert.equal(audit.counts.all,0);
});
