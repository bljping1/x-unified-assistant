import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/suite/reader-core.js';
const C = globalThis.XSuiteReaderCore;
const now = Date.now() - 10000;
const sample = (id = '101', patch = {}) => ({ url: `https://x.com/Writer/status/${id}`, text: 'a useful post', time: now - 3600000, metrics: { likes: 2, replies: 0, reposts: 1, views: null }, ...patch });

test('page samples never claim completeness or infer unfollows, even when caller claims complete', () => {
  const s = C.emptyState();
  C.capture(s, 'alice', { posts: [sample()], complete: true }, now);
  C.capture(s, 'alice', { posts: [], complete: true }, now + 1);
  assert.equal(s.accounts.alice.posts.length, 1);
  assert.equal(s.accounts.alice.captures.every(x => x.complete === false), true);
  assert.equal('unfollowed' in s.accounts.alice, false);
  assert.equal('relations' in s.accounts.alice, false);
});
test('profile baseline, missing fields and real changes are distinct', () => {
  const s = C.emptyState();
  C.capture(s, 'alice', { posts: [], profile: { handle: 'Writer', name: 'Old', bio: 'Known', followers: 12 } }, now);
  assert.deepEqual(s.accounts.alice.profiles.writer.history, []);
  C.capture(s, 'alice', { posts: [], profile: { handle: 'writer', name: 'New', followers: null } }, now + 1000);
  const p = s.accounts.alice.profiles.writer;
  assert.deepEqual(Object.keys(p.history[0].changes), ['name']);
  assert.equal(p.current.bio, 'Known'); assert.equal(p.current.followers, 12);
  assert.equal(p.fieldsAt.followers, now);
});
test('accounts isolate posts, notes and ignore state', () => {
  const s = C.emptyState();
  C.capture(s, 'alice', { posts: [sample('1')] }, now);
  C.capture(s, 'bob', { posts: [sample('2')] }, now);
  s.accounts.alice.notes.writer = { text: 'private', ignored: true };
  assert.equal(s.accounts.bob.notes.writer, undefined);
  assert.deepEqual(s.accounts.bob.posts.map(p => p.id), ['2']);
  assert.equal(C.insights(s.accounts.alice).popular.length, 0);
  assert.equal(C.insights(s.accounts.bob).popular.length, 1);
});
test('filters default off and whitelist/ignored take precedence', () => {
  const p = { handle: 'writer', text: 'A Spam phrase' };
  assert.equal(C.filterMatch(p, { keywords: ['spam'] }), null);
  assert.deepEqual(C.filterMatch(p, { enabled: true, mode: 'hide', keywords: ['spam'] }), { mode: 'hide', keyword: 'spam' });
  assert.equal(C.filterMatch(p, { enabled: true, keywords: ['spam'], whitelist: ['@WRITER'] }), null);
  assert.equal(C.filterMatch(p, { enabled: true, keywords: ['spam'] }, { writer: { ignored: true } }), null);
});
test('unknown and old activity never become ghost labels', () => {
  const s = C.emptyState();
  C.capture(s, 'alice', { posts: [sample('1', { time: null, metrics: {} }), sample('2', { time: now - 400 * 86400000 })] }, now);
  const r = C.insights(s.accounts.alice, now);
  assert.equal(r.activity[0].status, 'insufficient');
  assert.equal(r.opportunities.length, 0);
  assert.equal(r.popular.length, 1);
  assert.equal(JSON.stringify(r).includes('ghost'), false);
});
test('unknown reply counts cannot manufacture an interaction opportunity', () => {
  const s = C.emptyState(); C.capture(s, 'alice', { posts: [sample('1', { metrics: { likes: 300, reposts: 20, replies: null } })] }, now);
  assert.equal(C.insights(s.accounts.alice, now).popular.length, 1);
  assert.equal(C.insights(s.accounts.alice, now).opportunities.length, 0);
});
test('DOM extraction uses timestamp permalink rather than unrelated quoted links', () => {
  const selectors = {
    'time[datetime]': { getAttribute: () => '2026-01-01T12:00:00Z', closest: () => ({ getAttribute: () => '/Actual/status/555' }) },
    '[data-testid="tweetText"]': { textContent: '<script>literal plain text</script>' },
    '[data-testid="reply"]': { textContent: '3' }, '[data-testid="like"]': { textContent: '1.2K' },
    '[data-testid="retweet"]': { textContent: '' }, 'a[href$="/analytics"]': { textContent: '2万' },
  };
  const fixture = { querySelector: s => selectors[s] || null, querySelectorAll: () => [{ getAttribute: () => 'https://pbs.twimg.com/media/test.jpg' }, { getAttribute: () => 'https://evil.invalid/image.jpg' }] };
  const p = C.extractArticle(fixture);
  assert.equal(p.handle, 'actual'); assert.equal(p.id, '555');
  assert.equal(p.metrics.likes, 1200); assert.equal(p.metrics.views, 20000); assert.equal(p.metrics.reposts, null);
  assert.equal(p.text, '<script>literal plain text</script>'); assert.equal(p.images.length, 1);
});
test('invalid URLs, identities, giant text and prototype pollution are rejected', () => {
  for (const url of ['javascript:alert(1)', 'http://x.com/a/status/1', 'https://x.com.evil/a/status/1', 'https://user@x.com/a/status/1']) assert.throws(() => C.post({ url }));
  assert.throws(() => C.post(sample('1', { handle: 'someone_else' })));
  assert.throws(() => C.post(sample('1', { text: 'x'.repeat(12001) })));
  assert.throws(() => C.handle('__proto__'));
  assert.throws(() => C.validateBackup('{"format":"x-suite-reader","version":1,"account":"alice","data":{"__proto__":{"polluted":true}}}'));
  assert.equal({}.polluted, undefined);
});
test('validated backup round trips scoped notes and observed history; imported completeness is dropped', () => {
  const s = C.emptyState();
  C.capture(s, 'alice', { posts: [sample('1')], profile: { handle: 'writer', name: 'One' } }, now);
  C.capture(s, 'alice', { posts: [], profile: { handle: 'writer', name: 'Two' } }, now + 1);
  s.accounts.alice.notes.writer = { text: '<img onerror=alert(1)>', ignored: false, updatedAt: now };
  const backup = { format: 'x-suite-reader', version: 1, account: 'alice', data: s.accounts.alice };
  const result = C.validateBackup(JSON.stringify(backup), 'alice');
  assert.equal(result.data.notes.writer.text, '<img onerror=alert(1)>');
  assert.equal(result.data.profiles.writer.history[0].changes.name.after, 'Two');
  assert.throws(() => C.validateBackup(backup, 'bob'), /所属账号/);
});
test('bookmarks cannot silently evict older bookmarks at capacity', () => {
  const s = C.emptyState(); C.ensureAccount(s, 'alice');
  s.accounts.alice.posts = Array.from({ length: C.LIMITS.posts }, (_, n) => C.post(sample(String(n + 1), { bookmarked: true }), now));
  assert.throws(() => C.capture(s, 'alice', { posts: [sample('999', { bookmarked: true })] }, now), /收藏已满/);
});
