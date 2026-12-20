import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { MT5GatewayService, GatewayError } from '../../mt5/gateway.ts';
import { redactSensitive, redactString } from '../../mt5/crypto.ts';
import { PROTOCOL_VERSION } from '../../mt5/types.ts';

let tmpDir: string;
let fakeNowMs = Date.UTC(2026, 11, 20, 14, 0, 0);

describe('MT4 Connector Authentication Security Parity', () => {
  let mt4Gw: MT5GatewayService;

  const createUser = (id: string, role: 'TRADER' | 'OWNER' = 'TRADER') => {
    const issued = mt4Gw.issueWorkspaceSession({ userId: id, role });
    return mt4Gw.verifyWorkspaceToken(issued.sessionToken);
  };

  const registerMt4Demo = (user: ReturnType<typeof createUser>, label: string, login: string) => {
    const pairing = mt4Gw.createPairingCode(user, label);
    const reg = mt4Gw.registerTerminal({
      pairingCode: pairing.pairingCode,
      broker: 'MT4 Security Test Broker',
      server: 'MT4SecTest-Demo',
      login,
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 1420,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });
    return { pairing, reg };
  };

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabnexa-mt4-toksec-'));
    mt4Gw = new MT5GatewayService({
      dataDir: tmpDir,
      now: () => fakeNowMs,
      accessTokenTtlSec: 60,
      enableSweepTimer: false
    });
  });

  after(() => {
    mt4Gw.destroy();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rotates MT4 tokens and revokes the entire session family when a rotated refresh token is reused', () => {
    const user = createUser('usr_mt4_rot');
    const { reg } = registerMt4Demo(user, 'MT4 Rotation Demo', '40001001');

    const rotated = mt4Gw.refreshTerminalSession({
      terminalId: reg.terminalId,
      refreshToken: reg.refreshToken
    });
    assert.notEqual(rotated.accessToken, reg.accessToken);
    assert.notEqual(rotated.refreshToken, reg.refreshToken);

    // Old access token must be rejected immediately
    assert.throws(
      () => mt4Gw.verifyTerminalAccessToken(reg.accessToken),
      (err: unknown) => err instanceof GatewayError && err.status === 401
    );

    // Reusing old refresh token triggers REFRESH_TOKEN_REUSED and invalidates full family
    assert.throws(
      () => mt4Gw.refreshTerminalSession({ terminalId: reg.terminalId, refreshToken: reg.refreshToken }),
      (err: unknown) => err instanceof GatewayError && err.code === 'REFRESH_TOKEN_REUSED'
    );

    // Even the newest access and refresh tokens must now be rejected
    assert.throws(
      () => mt4Gw.verifyTerminalAccessToken(rotated.accessToken),
      (err: unknown) => err instanceof GatewayError && err.status === 401
    );
    assert.throws(
      () => mt4Gw.refreshTerminalSession({ terminalId: reg.terminalId, refreshToken: rotated.refreshToken }),
      (err: unknown) => err instanceof GatewayError && err.code === 'REFRESH_TOKEN_REUSED'
    );

    const conn = mt4Gw.getConnection(user, reg.terminalId);
    assert.equal(conn.status, 'DISCONNECTED');
    assert.equal(conn.terminalConnected, false);
  });

  it('rejects expired MT4 access tokens and invalid refresh tokens while marking terminal DISCONNECTED', () => {
    const user = createUser('usr_mt4_exp');
    const { reg } = registerMt4Demo(user, 'MT4 Expiry Demo', '40001002');

    fakeNowMs += 65_000;
    assert.throws(
      () => mt4Gw.verifyTerminalAccessToken(reg.accessToken),
      (err: unknown) => err instanceof GatewayError && err.code === 'ACCESS_TOKEN_EXPIRED'
    );

    assert.throws(
      () => mt4Gw.refreshTerminalSession({ terminalId: reg.terminalId, refreshToken: 'invalid-mt4-refresh-token-123456' }),
      (err: unknown) => err instanceof GatewayError && err.code === 'INVALID_REFRESH_TOKEN'
    );

    const conn = mt4Gw.getConnection(user, reg.terminalId);
    assert.equal(conn.status, 'DISCONNECTED');
    assert.equal(conn.terminalConnected, false);
  });

  it('revokes MT4 sessions immediately on explicit logout', () => {
    const user = createUser('usr_mt4_logout');
    const { reg } = registerMt4Demo(user, 'MT4 Logout Demo', '40001003');
    const auth = mt4Gw.verifyTerminalAccessToken(reg.accessToken);

    const out = mt4Gw.logoutTerminal(auth);
    assert.equal(out.ok, true);
    assert.equal(out.status, 'DISCONNECTED');
    assert.ok(out.revokedSessions >= 1);

    assert.throws(
      () => mt4Gw.verifyTerminalAccessToken(reg.accessToken),
      (err: unknown) => err instanceof GatewayError && err.status === 401
    );
    assert.throws(
      () => mt4Gw.refreshTerminalSession({ terminalId: reg.terminalId, refreshToken: reg.refreshToken }),
      (err: unknown) => err instanceof GatewayError && err.code === 'REFRESH_TOKEN_REUSED'
    );
  });

  it('marks MT4 terminals DISCONNECTED and keeps REAL locked across gateway restart', () => {
    const owner = createUser('usr_mt4_restart', 'OWNER');
    const { reg } = registerMt4Demo(owner, 'MT4 Restart Demo', '40001004');
    assert.equal(mt4Gw.getConnection(owner, reg.terminalId).status, 'CONNECTED');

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

  it('preserves tenant isolation between MT4 traders', () => {
    const traderA = createUser('usr_mt4_a');
    const traderB = createUser('usr_mt4_b');
    const { reg } = registerMt4Demo(traderA, 'MT4 Tenant A', '40001005');

    assert.throws(
      () => mt4Gw.getConnection(traderB, reg.terminalId),
      (err: unknown) => err instanceof GatewayError && (err.status === 403 || err.status === 404)
    );
  });

  it('redacts MT4 tokens, pairing codes, and Authorization headers and stores hashes only on disk', () => {
    const user = createUser('usr_mt4_redact');
    const { pairing, reg } = registerMt4Demo(user, 'MT4 Disk Demo', '40001006');

    const sessionsRaw = fs.readFileSync(path.join(tmpDir, 'sessions.json'), 'utf8');
    const pairingsRaw = fs.readFileSync(path.join(tmpDir, 'pairings.json'), 'utf8');
    assert.equal(sessionsRaw.includes(reg.accessToken), false);
    assert.equal(sessionsRaw.includes(reg.refreshToken), false);
    assert.equal(pairingsRaw.includes(pairing.pairingCode), false);

    const scrubbed = redactString('Authorization: Bearer mt4SecretTok123 pairingCode=CABX-MT44-9999 refreshToken="mt4RefSecret"');
    assert.equal(scrubbed.includes('mt4SecretTok123'), false);
    assert.equal(scrubbed.includes('CABX-MT44-9999'), false);
    assert.equal(scrubbed.includes('mt4RefSecret'), false);
    assert.ok(scrubbed.includes('[REDACTED]'));

    const meta = redactSensitive({
      accessToken: 'mt4-access-raw',
      items: [{ refreshToken: 'mt4-refresh-raw', hdr: 'Bearer mt4-hdr-raw' }]
    });
    const serialized = JSON.stringify(meta);
    assert.equal(serialized.includes('mt4-access-raw'), false);
    assert.equal(serialized.includes('mt4-refresh-raw'), false);
    assert.equal(serialized.includes('mt4-hdr-raw'), false);

    mt4Gw.audit('WARN', 'MT4_SEC_TEST', 'Header Bearer mt4auditsecret77 CABX-TEST-1234', {
      userId: user.userId,
      meta: { authorization: 'Bearer mt4meta88', pairingCode: 'CABX-TEST-1234' }
    });
    const entry = mt4Gw.listAudit(user, 10).find((l) => l.event === 'MT4_SEC_TEST');
    assert.ok(entry);
    assert.equal(entry.message.includes('mt4auditsecret77'), false);
    assert.equal(entry.message.includes('CABX-TEST-1234'), false);
    assert.equal(JSON.stringify(entry.meta).includes('mt4meta88'), false);
  });

  it('verifies CABNEXA_MT4_Connector.mq4 enforces memory-only tokens, headers overload, logout, wipe, and strict-mode safety', () => {
    const mql4Path = path.resolve(process.cwd(), 'mql4', 'CABNEXA_MT4_Connector.mq4');
    const mql4 = fs.readFileSync(mql4Path, 'utf8');

    // Memory-only token lifecycle & cleanup
    assert.equal(mql4.includes('SaveTerminalState'), false);
    assert.equal(mql4.includes('LoadTerminalState'), false);
    assert.equal(mql4.includes('WipeLegacyTokenFile'), true);
    assert.equal(mql4.includes('ClearSessionMemory'), true);
    assert.equal(mql4.includes('LogoutSession'), true);
    assert.equal(mql4.includes('/api/universal/mt4/logout'), true);
    assert.equal(mql4.includes('g_pairingAttempted'), true);
    assert.equal(mql4.includes('TOKEN_REFRESH_LEAD'), true);

    // Only FileOpen permitted is inside WipeLegacyTokenFile to overwrite and delete legacy .dat files
    const fileOpenMatches = mql4.match(/FileOpen\(/g) || [];
    assert.equal(fileOpenMatches.length, 1);

    // Critical WebRequest headers overload fix (must NOT drop Authorization header with NULL, NULL)
    assert.equal(mql4.includes('WebRequest("POST", url, NULL, NULL'), false);
    assert.equal(mql4.includes('WebRequest("POST", url, headers, InpRequestTimeoutMs, postData, result, respHeaders)'), true);

    // Ticket string/int parsing & SL guard
    assert.equal(mql4.includes('JsonGetInt('), true);
    assert.equal(mql4.includes('int    ticket = JsonGetInt(cmd, "ticket", 0);'), true);
    assert.equal(mql4.includes('Stop Loss cannot be removed.'), true);

    // MQL4 strict-mode: StringTrimLeft/Right return int, never assign result to string
    assert.equal(/=\s*StringTrim(Left|Right)\(/.test(mql4), false);

    // Secret-free registration and refresh error logs
    assert.equal(/PrintFormat\([^;]*Registration rejected[^;]*resp\)/.test(mql4), false);
    assert.equal(/PrintFormat\([^;]*Token refresh failed[^;]*resp\)/.test(mql4), false);

    // Verify route registration for POST /mt4/logout guarded by requireMt4Terminal
    const routesPath = path.resolve(process.cwd(), 'server', 'universal', 'routes.ts');
    const routes = fs.readFileSync(routesPath, 'utf8');
    assert.equal(routes.includes("router.post('/mt4/logout', requireMt4Terminal"), true);
    assert.equal(routes.includes('mt4Gateway.logoutTerminal(auth)'), true);
  });
});
