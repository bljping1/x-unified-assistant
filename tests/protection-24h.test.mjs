import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RECENT_PROTECTION_HOURS, createAccount, applyObservation, setPreferences, setFavorite,
  isRecentProtectionEnabled, isRecentProtected, recentProtectionUntil,
  selectCandidates, selectManagedUnfollowCandidates, createManagedUnfollowPreview,
  checkPreview, checkExecutionPreview,
} from '../extension/src/core/relations.js';
import {mergeListObservations} from '../extension/src/core/merge-list-observations.js';
import {exportBackup, prepareRestore} from '../extension/src/storage/backup.js';
import {createCleanupPreviews} from '../extension/src/extension/cleanup-previews.js';
import {createCleanupTasks} from '../extension/src/extension/cleanup-tasks.js';

const HOUR = 3_600_000;
const RECORDED_AT = Date.UTC(2026, 8, 25, 10);
const EXPIRES_AT = RECORDED_AT + 24 * HOUR;
const OWNER = 'synthetic-relation-document';
function row(at = RECORDED_AT, mutual = false) {
  return {
    id: '2', handle: 'alice', name: 'Alice', blue: true,
    outgoing: 'yes', incoming: mutual ? 'yes' : 'no', observedAt: at,
    relationEvidence: {kind: 'following-response-v1', following: true,
      followedBy: mutual, blue: true, observedAt: at},
  };
}
function observedAccount() {
  return mergeListObservations(createAccount('1'), [row()]);
}
function withMode(account, mode) {
  const copy = structuredClone(account);
  if (mode === 'missing') delete copy.preferences.protectRecent;
  else copy.preferences.protectRecent = mode;
  return copy;
}
function baselineAccount() {
  return applyObservation(createAccount('1'), {
    accountId: '1', observedAt: RECORDED_AT, source: 'fixture',
    following: [{id: '2', handle: 'alice', name: 'Alice', blue: true}], followers: [],
    followingComplete: true, followersComplete: true,
  });
}

// Uses the real preview/task stores with synthetic local state; no browser or X calls.
async function cleanupHarness(account = observedAccount(), time = EXPIRES_AT) {
  let current = account, at = time, sequence = 0;
  const stored = {};
  const storage = {
    get: async key => ({[key]: structuredClone(stored[key])}),
    set: async value => Object.assign(stored, structuredClone(value)),
  };
  const loadAccount = async id => id === current.accountId ? structuredClone(current) : null;
  const now = () => at, uuid = () => `synthetic-${++sequence}`;
  const previews = createCleanupPreviews(storage, {
    loadAccount, verifyAccount: async () => ({accountId: current.accountId}), now, uuid,
  });
  const tasks = createCleanupTasks(storage, {
    loadAccount, loadConfirmedPreview: previews.loadConfirmed,
    loadExecutionConfirmation: previews.loadExecutionConfirmation, now, uuid,
  });
  await tasks.ready;
  return {
    previews, tasks,
    setTime: value => { at = value; },
    setMode: mode => { current = setPreferences(current, {protectRecent: mode}, at); },
    create: () => previews.create({accountId: '1', selectedIds: ['2'], owner: OWNER, action: 'unfollow-selected'}),
    evidence: () => ({accountId: '1', personId: '2', following: true, followedBy: false, observedAt: at}),
  };
}
async function start(harness) {
  const preview = await harness.create();
  await harness.previews.confirm({id: preview.id, owner: OWNER});
  return harness.tasks.start({previewId: preview.id, activeAccountId: '1'});
}

test('new accounts default to enabled 24-hour protection and a 24-hour legacy filter', () => {
  const account = createAccount('1');
  assert.equal(RECENT_PROTECTION_HOURS, 24);
  assert.equal(account.preferences.protectRecent, true);
  assert.equal(account.preferences.waitHours, 24);
  assert.equal(isRecentProtectionEnabled(account), true);
});

test('missing old preference is enabled; saved false opts out without migrating waitHours', () => {
  for (const mode of ['missing', true, false]) {
    const account = withMode(observedAccount(), mode);
    account.preferences.waitHours = 48;
    const before = structuredClone(account);
    assert.equal(isRecentProtectionEnabled(account), mode !== false);
    assert.equal(isRecentProtected(account, account.people['2'], RECORDED_AT + HOUR), mode !== false);
    assert.deepEqual(selectManagedUnfollowCandidates(account, RECORDED_AT + HOUR), mode === false ? ['2'] : []);
    // Managed selection is independent of the old, separately saved filter wait.
    assert.deepEqual(selectManagedUnfollowCandidates(account, EXPIRES_AT), ['2']);
    assert.deepEqual(account, before);
  }
});

test('23:59:59.999 is protected and exactly 24:00 is eligible for both candidate paths', () => {
  const account = observedAccount(), person = account.people['2'];
  assert.equal(recentProtectionUntil(person), EXPIRES_AT);
  assert.equal(isRecentProtected(account, person, EXPIRES_AT - 1), true);
  assert.deepEqual(selectManagedUnfollowCandidates(account, EXPIRES_AT - 1), []);
  assert.deepEqual(selectCandidates(account, account.preferences, EXPIRES_AT - 1), []);
  assert.throws(() => createManagedUnfollowPreview(account, ['2'], EXPIRES_AT - 1, 'boundary-preview'), /INELIGIBLE_SELECTION/);
  assert.equal(isRecentProtected(account, person, EXPIRES_AT), false);
  assert.deepEqual(selectManagedUnfollowCandidates(account, EXPIRES_AT), ['2']);
  assert.deepEqual(selectCandidates(account, account.preferences, EXPIRES_AT), ['2']);
  assert.deepEqual(createManagedUnfollowPreview(account, ['2'], EXPIRES_AT, 'boundary-preview').ids, ['2']);
});

test('the protection clock prefers local first record and falls back to first observed following', () => {
  assert.equal(recentProtectionUntil({everMutual: false, firstRecordedAt: RECORDED_AT,
    firstObservedFollowingAt: RECORDED_AT - 3 * HOUR}), EXPIRES_AT);
  assert.equal(recentProtectionUntil({everMutual: false, firstObservedFollowingAt: RECORDED_AT}), EXPIRES_AT);
  assert.equal(recentProtectionUntil({everMutual: true, lostAt: RECORDED_AT}), EXPIRES_AT);
  assert.equal(recentProtectionUntil({everMutual: true, lostAt: RECORDED_AT - HOUR,
    lostBlueDetectedAt: RECORDED_AT}), EXPIRES_AT);
});

test('unknown recording or mutual-loss time stays protected when enabled', () => {
  for (const mode of ['missing', true]) {
    const baseline = withMode(baselineAccount(), mode);
    assert.equal(recentProtectionUntil(baseline.people['2']), null);
    assert.equal(isRecentProtected(baseline, baseline.people['2'], EXPIRES_AT + 365 * 24 * HOUR), true);
    assert.deepEqual(selectManagedUnfollowCandidates(baseline, EXPIRES_AT + 365 * 24 * HOUR), []);
    const priorMutual = observedAccount();
    Object.assign(priorMutual.people['2'], {everMutual: true, lostAt: null, lostBlueDetectedAt: null});
    assert.equal(recentProtectionUntil(priorMutual.people['2']), null);
    assert.deepEqual(selectManagedUnfollowCandidates(withMode(priorMutual, mode), EXPIRES_AT), []);
  }
  assert.deepEqual(selectManagedUnfollowCandidates(withMode(baselineAccount(), false), EXPIRES_AT), ['2']);
});

test('a newly observed lost mutual relation starts a fresh 24-hour window', () => {
  const lossAt = EXPIRES_AT + 2 * HOUR;
  let account = mergeListObservations(observedAccount(), [row(EXPIRES_AT + HOUR, true), row(lossAt)]);
  assert.equal(account.people['2'].firstRecordedAt, RECORDED_AT);
  assert.equal(account.people['2'].everMutual, true);
  assert.equal(recentProtectionUntil(account.people['2']), lossAt + 24 * HOUR);
  assert.deepEqual(selectManagedUnfollowCandidates(account, lossAt + 24 * HOUR - 1), []);
  assert.deepEqual(selectManagedUnfollowCandidates(account, lossAt + 24 * HOUR), ['2']);
  const secondLossAt = lossAt + 26 * HOUR;
  account = mergeListObservations(account, [row(lossAt + 25 * HOUR, true), row(secondLossAt)]);
  assert.equal(recentProtectionUntil(account.people['2']), secondLossAt + 24 * HOUR);
  assert.deepEqual(selectManagedUnfollowCandidates(account, secondLossAt), []);
});

test('favorites remain excluded after protection expires or the user disables it', () => {
  for (const mode of ['missing', true, false]) {
    const account = setFavorite(withMode(observedAccount(), mode), '2', true);
    assert.deepEqual(selectManagedUnfollowCandidates(account, EXPIRES_AT + HOUR), []);
    assert.throws(() => createManagedUnfollowPreview(account, ['2'], EXPIRES_AT + HOUR, 'favorite-preview'), /INELIGIBLE_SELECTION/);
  }
});

test('preview and admitted execution share eligibility; preference changes revoke both', () => {
  const account = observedAccount();
  const preview = createManagedUnfollowPreview(account, ['2'], EXPIRES_AT, 'execution-preview');
  const task = {status: 'running', accountId: '1', previewId: preview.id,
    createdAt: EXPIRES_AT, preview: structuredClone(preview)};
  assert.equal(checkPreview(account, preview, '1', EXPIRES_AT).ok, true);
  assert.equal(checkPreview(account, preview, '1', preview.expiresAt).reason, 'EXPIRED');
  assert.equal(checkExecutionPreview(account, preview, '1', task, preview.expiresAt).ok, true);
  const changed = setPreferences(account, {protectRecent: false}, EXPIRES_AT + 1);
  assert.equal(checkPreview(changed, preview, '1', EXPIRES_AT + 1).reason, 'STATE_CHANGED');
  assert.equal(checkExecutionPreview(changed, preview, '1', task, EXPIRES_AT + 1).reason, 'STATE_CHANGED');
});

test('background rejects preview before 24 hours and admits claim/authorization at the boundary', async () => {
  const h = await cleanupHarness(observedAccount(), EXPIRES_AT - 1);
  await assert.rejects(h.create(), /INELIGIBLE_SELECTION/);
  h.setTime(EXPIRES_AT);
  const task = await start(h);
  const {claim} = await h.tasks.claim({id: task.id, activeAccountId: '1', evidence: h.evidence()});
  assert.ok(claim);
  assert.equal(await h.tasks.authorize({id: task.id, token: claim.token,
    accountId: '1', personId: '2', evidence: h.evidence()}), true);
});

test('changing the protection switch after preview invalidates confirmation', async () => {
  const h = await cleanupHarness(withMode(observedAccount(), false), RECORDED_AT + HOUR);
  const preview = await h.create();
  h.setMode(true);
  await assert.rejects(h.previews.confirm({id: preview.id, owner: OWNER}), /STATE_CHANGED/);
});

test('changing the protection switch after admission stops the next claim', async () => {
  const h = await cleanupHarness(withMode(observedAccount(), false), RECORDED_AT + HOUR);
  const task = await start(h);
  h.setMode(true);
  const result = await h.tasks.claim({id: task.id, activeAccountId: '1', evidence: h.evidence()});
  assert.equal(result.claim, null);
  assert.equal(result.task.status, 'interrupted');
  assert.equal(result.task.errorCode, 'STATE_CHANGED');
  assert.equal(result.task.items[0].status, 'cancelled');
});

test('changing the protection switch after claim prevents final authorization', async () => {
  const h = await cleanupHarness(withMode(observedAccount(), false), RECORDED_AT + HOUR);
  const task = await start(h);
  const {claim} = await h.tasks.claim({id: task.id, activeAccountId: '1', evidence: h.evidence()});
  assert.ok(claim);
  h.setMode(true);
  assert.equal(await h.tasks.authorize({id: task.id, token: claim.token,
    accountId: '1', personId: '2', evidence: h.evidence()}), false);
  const saved = (await h.tasks.history()).tasks[0];
  assert.equal(saved.status, 'interrupted');
  assert.equal(saved.errorCode, 'STATE_CHANGED');
  assert.equal(saved.items[0].status, 'uncertain');
});

test('backup roundtrip preserves explicit protection choice, old waitHours and the original clock', () => {
  for (const enabled of [true, false]) {
    const account = setPreferences(observedAccount(), {protectRecent: enabled, waitHours: 48}, RECORDED_AT);
    const exported = exportBackup(account, EXPIRES_AT);
    assert.equal(JSON.parse(exported).version, 14);
    const restored = prepareRestore(exported, '1', EXPIRES_AT).account;
    assert.equal(restored.preferences.protectRecent, enabled);
    assert.equal(restored.preferences.waitHours, 48);
    assert.equal(recentProtectionUntil(restored.people['2']), EXPIRES_AT);
    assert.deepEqual(selectManagedUnfollowCandidates(restored, EXPIRES_AT - 1), enabled ? [] : ['2']);
    assert.deepEqual(selectManagedUnfollowCandidates(restored, EXPIRES_AT), ['2']);
    assert.notEqual(restored.instanceId, account.instanceId);
  }
});

test('old snapshot backups without the switch restore enabled without inventing an unknown time', () => {
  const old = withMode(baselineAccount(), 'missing');
  old.preferences.waitHours = 48;
  const exported = exportBackup(old, EXPIRES_AT);
  assert.equal(JSON.parse(exported).version, 1);
  const restored = prepareRestore(exported, '1', EXPIRES_AT).account;
  assert.equal(isRecentProtectionEnabled(restored), true);
  assert.equal(restored.preferences.waitHours, 48);
  assert.equal(recentProtectionUntil(restored.people['2']), null);
  assert.deepEqual(selectManagedUnfollowCandidates(restored, EXPIRES_AT), []);
});

test('old list backups without the switch retain their original 24-hour expiry on restore', () => {
  const old = withMode(observedAccount(), 'missing');
  old.preferences.waitHours = 72;
  const exported = exportBackup(old, EXPIRES_AT + HOUR);
  assert.ok(JSON.parse(exported).version < 14);
  const restored = prepareRestore(exported, '1', EXPIRES_AT + HOUR).account;
  assert.equal(isRecentProtectionEnabled(restored), true);
  assert.equal(restored.preferences.waitHours, 72);
  assert.equal(recentProtectionUntil(restored.people['2']), EXPIRES_AT);
  assert.deepEqual(selectManagedUnfollowCandidates(restored, EXPIRES_AT - 1), []);
  assert.deepEqual(selectManagedUnfollowCandidates(restored, EXPIRES_AT), ['2']);
});
