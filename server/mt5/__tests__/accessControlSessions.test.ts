import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AccessControlError, AccessControlStore, type AccessSessionRecord } from '../accessControl.ts';

const makeSession = (sessionId: string, overrides: Partial<AccessSessionRecord> = {}): AccessSessionRecord => ({
  sessionId,
  tokenHash: 'a'.repeat(64),
  userId: 'usr_test',
  displayName: 'Test trader',
  role: 'TRADER',
  ipAddress: '127.0.0.1',
  userAgent: 'test',
  createdAtUtc: new Date().toISOString(),
  lastSeenAtUtc: new Date().toISOString(),
  expiresAtUtc: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  revokedAtUtc: null,
  revokedReason: null,
  ...overrides
});

test('registerSession prunes expired and revoked metadata while preserving active sessions', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-session-prune-'));
  try {
    const activeStore = new AccessControlStore(dir, 10);
    activeStore.registerSession(makeSession('active'));
    activeStore.registerSession(makeSession('new-active'));
    const activePersisted = JSON.parse(await readFile(path.join(dir, 'access-control.json'), 'utf8'));
    assert.deepEqual(activePersisted.sessions.map((item: AccessSessionRecord) => item.sessionId), ['active', 'new-active']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('expired and revoked persisted session metadata is pruned on the next registration', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-session-prune-old-'));
  try {
    const expired = makeSession('expired', { expiresAtUtc: new Date(Date.now() - 1000).toISOString() });
    const revoked = makeSession('revoked', { revokedAtUtc: new Date().toISOString(), revokedReason: 'test revoke' });
    await writeFile(path.join(dir, 'access-control.json'), JSON.stringify({
      blockedIps: [], trustedIps: [], trustedIpEnforcement: false, sessions: [expired, revoked]
    }));
    const store = new AccessControlStore(dir, 10);
    store.registerSession(makeSession('new-active'));
    const persisted = JSON.parse(await readFile(path.join(dir, 'access-control.json'), 'utf8'));
    assert.deepEqual(persisted.sessions.map((item: AccessSessionRecord) => item.sessionId), ['new-active']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('active workspace session metadata is capped and capacity failure is fail-closed', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-session-cap-'));
  try {
    const store = new AccessControlStore(dir, 1);
    store.registerSession(makeSession('first'));
    assert.throws(
      () => store.registerSession(makeSession('second')),
      (error: unknown) => error instanceof AccessControlError
        && error.status === 429
        && error.code === 'SESSION_CAPACITY_REACHED'
    );
    const persisted = JSON.parse(await readFile(path.join(dir, 'access-control.json'), 'utf8'));
    assert.deepEqual(persisted.sessions.map((item: AccessSessionRecord) => item.sessionId), ['first']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('invalid active session capacity is rejected', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-session-invalid-'));
  try {
    assert.throws(() => new AccessControlStore(dir, 0), /positive integer/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('corrupt access-control JSON fails startup instead of resetting security policy', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-corrupt-json-'));
  try {
    await writeFile(path.join(dir, 'access-control.json'), '{"trustedIpEnforcement":true,"blockedIps":');
    assert.throws(
      () => new AccessControlStore(dir),
      /Unable to load access-control state safely/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('malformed persisted IP rules fail startup instead of dropping blocks or trusted IPs', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-corrupt-rules-'));
  try {
    await writeFile(path.join(dir, 'access-control.json'), JSON.stringify({
      blockedIps: [{ ipAddress: 'not-an-ip', reason: 'blocked', createdAtUtc: new Date().toISOString(), createdBy: 'owner' }],
      trustedIps: [], trustedIpEnforcement: true, sessions: []
    }));
    assert.throws(
      () => new AccessControlStore(dir),
      /Unable to load access-control state safely/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('missing access-control file initializes a fresh default policy', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-new-state-'));
  try {
    const store = new AccessControlStore(dir);
    assert.equal(store.isTrustedIpEnforcementEnabled(), false);
    assert.deepEqual(store.listBlockedIps(), []);
    assert.deepEqual(store.listTrustedIps(), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('access-control persistence leaves no temporary files after successful atomic replacement', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-atomic-save-'));
  try {
    const store = new AccessControlStore(dir);
    store.blockIp('192.0.2.10', 'test block', 'owner');
    store.addTrustedIp('192.0.2.11', 'test trusted', 'owner');
    const files = await readdir(dir);
    assert.deepEqual(files, ['access-control.json']);
    const persisted = JSON.parse(await readFile(path.join(dir, 'access-control.json'), 'utf8'));
    assert.equal(persisted.blockedIps[0].ipAddress, '192.0.2.10');
    assert.equal(persisted.trustedIps[0].ipAddress, '192.0.2.11');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('blocked and trusted IP rule collections enforce a fixed capacity', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-ip-rule-cap-'));
  try {
    const store = new AccessControlStore(dir);
    const ipAt = (index: number) => `10.${Math.floor(index / 65536)}.${Math.floor((index % 65536) / 256)}.${index % 256}`;
    for (let i = 1; i <= 500; i++) store.blockIp(ipAt(i), 'capacity test', 'owner');
    assert.throws(
      () => store.blockIp(ipAt(501), 'capacity test', 'owner'),
      (error: unknown) => error instanceof AccessControlError
        && error.status === 429
        && error.code === 'IP_RULE_CAPACITY_REACHED'
    );
    for (let i = 1; i <= 500; i++) store.addTrustedIp(ipAt(i), 'capacity test', 'owner');
    assert.throws(
      () => store.addTrustedIp(ipAt(501), 'capacity test', 'owner'),
      (error: unknown) => error instanceof AccessControlError
        && error.status === 429
        && error.code === 'IP_RULE_CAPACITY_REACHED'
    );
    assert.equal(store.listBlockedIps().length, 500);
    assert.equal(store.listTrustedIps().length, 500);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('oversized persisted IP rule collections fail startup safely', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'algonex-access-ip-rule-load-cap-'));
  try {
    const rules = Array.from({ length: 501 }, (_, index) => ({
      ipAddress: `10.0.${Math.floor(index / 256)}.${index % 256}`,
      reason: 'test',
      createdAtUtc: new Date().toISOString(),
      createdBy: 'owner'
    }));
    await writeFile(path.join(dir, 'access-control.json'), JSON.stringify({
      blockedIps: rules, trustedIps: [], trustedIpEnforcement: false, sessions: []
    }));
    assert.throws(
      () => new AccessControlStore(dir),
      /Unable to load access-control state safely/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
