import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { MT5GatewayService, GatewayError } from '../gateway.ts';
import { redactSensitive, redactString } from '../crypto.ts';
import { PROTOCOL_VERSION } from '../types.ts';

let tmpDir: string;
let fakeNowMs = Date.UTC(2026, 11, 20, 12, 0, 0);

describe('MT5 Connector Token Security Remediation', () => {
  let gw: MT5GatewayService;
  const createUser = (id: string, role: 'TRADER' | 'OWNER' = 'TRADER') => {
    const issued = gw.issueWorkspaceSession({ userId: id, role });
    return gw.verifyWorkspaceToken(issued.sessionToken);
  };

  const registerDemo = (user: ReturnType<typeof createUser>, label: string, login: string) => {
    const pairing = gw.createPairingCode(user, label);
    const reg = gw.registerTerminal({
      pairingCode: pairing.pairingCode,
      broker: 'Security Test Broker',
      server: 'SecTest-Demo',
      login,
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });
    return { pairing, reg };
  };

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabnexa-toksec-'));
    gw = new MT5GatewayService({
      dataDir: tmpDir,
      now: () => fakeNowMs,
      accessTokenTtlSec: 60,
      enableSweepTimer: false
    });
  });

  after(() => {
    gw.destroy();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rotates tokens and detects reuse of a revoked refresh token by invalidating the entire session family', () => {
    const user = createUser('usr_sec_rot');
    const { reg } = registerDemo(user, 'Rotation Demo', '10001001');

    // First legitimate rotation
    const rotated = gw.refreshTerminalSession({
      terminalId: reg.terminalId,
      refreshToken: reg.refreshToken
    });
    assert.notEqual(rotated.accessToken, reg.accessToken);
    assert.notEqual(rotated.refreshToken, reg.refreshToken);

    // Old access token must be rejected immediately
    assert.throws(
      () => gw.verifyTerminalAccessToken(reg.accessToken),
      (err: unknown) => err instanceof GatewayError && err.status === 401
    );

    // Reusing OLD rotated refresh token triggers family revocation & disconnects terminal
    assert.throws(
      () => gw.refreshTerminalSession({ terminalId: reg.terminalId, refreshToken: reg.refreshToken }),
      (err: unknown) => err instanceof GatewayError && err.code === 'REFRESH_TOKEN_REUSED'
    );

    // Even the NEW active access token and refresh token must now be revoked!
    assert.throws(
      () => gw.verifyTerminalAccessToken(rotated.accessToken),
      (err: unknown) => err instanceof GatewayError && err.status === 401
    );
    assert.throws(
      () => gw.refreshTerminalSession({ terminalId: reg.terminalId, refreshToken: rotated.refreshToken }),
      (err: unknown) => err instanceof GatewayError && err.code === 'REFRESH_TOKEN_REUSED'
    );

    // Terminal must be DISCONNECTED (never silently left CONNECTED)
    const conn = gw.getConnection(user, reg.terminalId);
    assert.equal(conn.status, 'DISCONNECTED');
    assert.equal(conn.terminalConnected, false);
  });

  it('rejects expired access tokens and invalid refresh tokens while marking terminal DISCONNECTED', () => {
    const user = createUser('usr_sec_exp');
    const { reg } = registerDemo(user, 'Expiry Demo', '10001002');

    // Advance past 60s access TTL
    fakeNowMs += 65_000;
    assert.throws(
      () => gw.verifyTerminalAccessToken(reg.accessToken),
      (err: unknown) => err instanceof GatewayError && err.code === 'ACCESS_TOKEN_EXPIRED'
    );

    // Submitting a completely invalid refresh token fails closed and disconnects terminal
    assert.throws(
      () => gw.refreshTerminalSession({ terminalId: reg.terminalId, refreshToken: 'invalid-refresh-token-value-123456' }),
      (err: unknown) => err instanceof GatewayError && err.code === 'INVALID_REFRESH_TOKEN'
    );

    const conn = gw.getConnection(user, reg.terminalId);
    assert.equal(conn.status, 'DISCONNECTED');
    assert.equal(conn.terminalConnected, false);
  });

  it('revokes sessions immediately on explicit connector logout', () => {
    const user = createUser('usr_sec_logout');
    const { reg } = registerDemo(user, 'Logout Demo', '10001003');
    const auth = gw.verifyTerminalAccessToken(reg.accessToken);

    const out = gw.logoutTerminal(auth);
    assert.equal(out.ok, true);
    assert.equal(out.status, 'DISCONNECTED');
    assert.ok(out.revokedSessions >= 1);

    assert.throws(
      () => gw.verifyTerminalAccessToken(reg.accessToken),
      (err: unknown) => err instanceof GatewayError && err.status === 401
    );
    assert.throws(
      () => gw.refreshTerminalSession({ terminalId: reg.terminalId, refreshToken: reg.refreshToken }),
      (err: unknown) => err instanceof GatewayError && err.code === 'REFRESH_TOKEN_REUSED'
    );
  });

  it('marks terminals DISCONNECTED and keeps REAL locked across gateway restart', () => {
    const user = createUser('usr_sec_restart', 'OWNER');
    const { reg } = registerDemo(user, 'Restart Demo', '10001004');
    assert.equal(gw.getConnection(user, reg.terminalId).status, 'CONNECTED');

    const restarted = new MT5GatewayService({
      dataDir: tmpDir,
      now: () => fakeNowMs,
      enableSweepTimer: false
    });
    const afterBoot = restarted.store.getTerminals().find((t) => t.terminalId === reg.terminalId);
    assert.equal(afterBoot?.status, 'DISCONNECTED');
    assert.equal(afterBoot?.transport, 'NONE');
    assert.equal(restarted.store.getState().realAuthorized, false);
    restarted.destroy();
  });

  it('never stores plaintext tokens or pairing codes on disk and removes plaintext writes from CABNEXA_Connector.mq5', () => {
    const user = createUser('usr_sec_disk');
    const { pairing, reg } = registerDemo(user, 'Disk Check Demo', '10001005');

    // Verify gateway persistence stores only hashes, zero plaintext secrets
    const sessionsRaw = fs.readFileSync(path.join(tmpDir, 'sessions.json'), 'utf8');
    const pairingsRaw = fs.readFileSync(path.join(tmpDir, 'pairings.json'), 'utf8');
    assert.equal(sessionsRaw.includes(reg.accessToken), false);
    assert.equal(sessionsRaw.includes(reg.refreshToken), false);
    assert.equal(pairingsRaw.includes(pairing.pairingCode), false);

    // Verify MQL5 connector source has no plaintext token persistence and includes wipe + logout + clear helpers
    const mql5Path = path.resolve(process.cwd(), 'mql5', 'CABNEXA_Connector.mq5');
    const mql5 = fs.readFileSync(mql5Path, 'utf8');
    assert.equal(mql5.includes('SaveTerminalState'), false);
    assert.equal(mql5.includes('LoadTerminalState'), false);
    assert.equal(mql5.includes('WipeLegacyTokenFile'), true);
    assert.equal(mql5.includes('ClearSessionMemory'), true);
    assert.equal(mql5.includes('LogoutSession'), true);
    assert.equal(mql5.includes('/api/mt5/connect/logout'), true);
    // Must not log raw response bodies containing possible secrets on registration/refresh failures
    assert.equal(/PrintFormat\([^;]*Registration rejected[^;]*resp\)/.test(mql5), false);
    assert.equal(/PrintFormat\([^;]*Token refresh failed[^;]*resp\)/.test(mql5), false);
  });

  it('redacts Bearer tokens, pairing codes, refresh/access tokens, and Authorization headers in logs and audits', () => {
    const sample = 'Authorization: Bearer abc123XYZ.tok pairingCode=CABX-ABCD-2345 refreshToken="secret-ref-999"';
    const scrubbed = redactString(sample);
    assert.equal(scrubbed.includes('abc123XYZ'), false);
    assert.equal(scrubbed.includes('CABX-ABCD-2345'), false);
    assert.equal(scrubbed.includes('secret-ref-999'), false);
    assert.ok(scrubbed.includes('[REDACTED]'));

    const meta = redactSensitive({
      accessToken: 'raw-access-123',
      nested: [{ refreshToken: 'raw-refresh-456', note: 'Header Bearer xyz789' }]
    });
    const serialized = JSON.stringify(meta);
    assert.equal(serialized.includes('raw-access-123'), false);
    assert.equal(serialized.includes('raw-refresh-456'), false);
    assert.equal(serialized.includes('xyz789'), false);

    // Ensure gateway.audit() redacts both message and meta
    const user = createUser('usr_sec_audit');
    gw.audit('WARN', 'SEC_TEST', 'Leak check Bearer supersecret99 CABX-WXYZ-6789', {
      userId: user.userId,
      meta: { authorization: 'Bearer hidden888', pairingCode: 'CABX-WXYZ-6789' }
    });
    const logs = gw.listAudit(user, 10);
    const entry = logs.find((l) => l.event === 'SEC_TEST');
    assert.ok(entry);
    assert.equal(entry.message.includes('supersecret99'), false);
    assert.equal(entry.message.includes('CABX-WXYZ-6789'), false);
    assert.equal(JSON.stringify(entry.meta).includes('hidden888'), false);
  });
});
