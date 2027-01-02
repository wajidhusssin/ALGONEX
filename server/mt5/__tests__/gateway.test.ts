import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { MT5GatewayService, GatewayError } from '../gateway.ts';
import { PROTOCOL_VERSION } from '../types.ts';

let tmpDir: string;
let fakeNowMs = Date.UTC(2026, 11, 20, 12, 0, 0);

function makeEnvelope(type: string, messageId: string, payload: unknown, tsOffsetMs = 0) {
  return {
    protocolVersion: PROTOCOL_VERSION,
    messageId,
    type,
    sessionId: '',
    terminalId: '',
    accountId: '',
    timestampUtc: new Date(fakeNowMs + tsOffsetMs).toISOString(),
    payload
  };
}

function makeBaseSyncPayload(accountMode: 'DEMO' | 'REAL', overrides: Record<string, unknown> = {}) {
  return {
    account: {
      login: '12345678',
      broker: 'Generic MT5 Broker Ltd',
      server: accountMode === 'REAL' ? 'Generic-Live01' : 'Generic-Demo01',
      accountMode,
      currency: 'USD',
      leverage: 500,
      balance: 10000,
      equity: 10000,
      margin: 0,
      freeMargin: 10000,
      marginLevel: 0,
      profit: 0,
      tradeAllowed: true,
      brokerOffsetSec: 7200
    },
    symbols: [
      {
        symbol: 'EURUSD',
        digits: 5,
        point: 0.00001,
        tickSize: 0.00001,
        tickValue: 1.0, // $1 per point per 1.0 lot = $10 per pip
        contractSize: 100000,
        volumeMin: 0.01,
        volumeMax: 100,
        volumeStep: 0.01,
        stopsLevel: 10,
        spread: 12,
        bid: 1.08500,
        ask: 1.08512,
        last: 1.08506,
        tickTimeUtc: new Date(fakeNowMs).toISOString()
      }
    ],
    positions: [],
    orders: [],
    deals: [],
    candleSeries: [],
    ...overrides
  };
}

describe('CABNEXA Proprietary MT5 Broker Gateway', () => {
  let gw: MT5GatewayService;
  const createSession = (userId: string, role: 'TRADER' | 'OWNER' = 'TRADER', displayName?: string) => {
    const issued = gw.issueWorkspaceSession({ userId, role, displayName });
    return gw.verifyWorkspaceToken(issued.sessionToken);
  };

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabnexa-mt5-test-'));
    gw = new MT5GatewayService({
      dataDir: tmpDir,
      now: () => fakeNowMs,
      commandTimeoutMs: 10_000,
      accessTokenTtlSec: 60,
      enableSweepTimer: false,
      testOnlyEnableBrokerCommandExecution: true
    });
  });

  after(() => {
    gw.destroy();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('pairs, registers, rotates tokens, rejects reuse and expired tokens', () => {
    const userA = createSession('usr_a', 'TRADER', 'Trader A');
    const pairing = gw.createPairingCode(userA, 'Trader A DEMO');
    assert.match(pairing.pairingCode, /^CABX-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    const reg = gw.registerTerminal({
      pairingCode: pairing.pairingCode,
      broker: 'Generic MT5 Broker Ltd',
      server: 'Generic-Demo01',
      login: '98765432',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 500,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });

    assert.ok(reg.terminalId.startsWith('trm_'));
    assert.ok(reg.accountId.startsWith('acc_'));

    // Pairing code reuse must fail
    assert.throws(
      () =>
        gw.registerTerminal({
          pairingCode: pairing.pairingCode,
          broker: 'Generic MT5 Broker Ltd',
          server: 'Generic-Demo01',
          login: '98765432',
          accountMode: 'DEMO',
          currency: 'USD',
          leverage: 500,
          terminalCompany: 'MetaQuotes',
          terminalBuild: 4620,
          connectorVersion: '1.0.0',
          protocolVersion: PROTOCOL_VERSION
        }),
      (err: unknown) => err instanceof GatewayError && err.code === 'PAIRING_USED'
    );

    // Valid token authenticates
    const auth = gw.verifyTerminalAccessToken(reg.accessToken);
    assert.equal(auth.terminal.terminalId, reg.terminalId);

    // Advance past 60s TTL -> access token expired
    fakeNowMs += 65_000;
    assert.throws(
      () => gw.verifyTerminalAccessToken(reg.accessToken),
      (err: unknown) => err instanceof GatewayError && err.code === 'ACCESS_TOKEN_EXPIRED'
    );

    // Refresh rotates tokens; old refresh fails
    const refreshed = gw.refreshTerminalSession({
      terminalId: reg.terminalId,
      refreshToken: reg.refreshToken
    });
    assert.notEqual(refreshed.accessToken, reg.accessToken);
    assert.notEqual(refreshed.refreshToken, reg.refreshToken);
    assert.throws(
      () => gw.refreshTerminalSession({ terminalId: reg.terminalId, refreshToken: reg.refreshToken }),
      (err: unknown) => err instanceof GatewayError && err.code === 'REFRESH_TOKEN_REUSED'
    );
  });

  it('enforces multi-user tenant isolation across terminals, accounts, and commands', () => {
    const userA = createSession('usr_iso_a', 'TRADER');
    const userB = createSession('usr_iso_b', 'TRADER');
    const pairA = gw.createPairingCode(userA, 'A Term');
    const regA = gw.registerTerminal({
      pairingCode: pairA.pairingCode,
      broker: 'Broker A',
      server: 'A-Demo',
      login: '11112222',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });
    const authA = gw.verifyTerminalAccessToken(regA.accessToken);
    gw.handleStateSync(authA, makeEnvelope('account.snapshot', 'iso-sync-1', makeBaseSyncPayload('DEMO')));

    assert.equal(gw.listConnections(userB).length, 0);
    assert.equal(gw.listAccounts(userB).length, 0);
    assert.throws(
      () => gw.getConnection(userB, regA.terminalId),
      (err: unknown) => err instanceof GatewayError && err.status === 403
    );
    assert.throws(
      () => gw.disconnectTerminal(userB, regA.terminalId),
      (err: unknown) => err instanceof GatewayError && err.status === 403
    );
    assert.throws(
      () =>
        gw.createCommand(userB, {
          accountId: regA.accountId,
          idempotencyKey: 'cross-tenant-1',
          requestedEnvironment: 'DEMO',
          action: 'PLACE_MARKET_ORDER',
          symbol: 'EURUSD',
          side: 'BUY',
          volume: 0.1,
          stopLoss: 1.08400
        }),
      (err: unknown) => err instanceof GatewayError && err.status === 403
    );
  });

  it('rejects replayed messageIds and stale UTC timestamps', () => {
    const user = createSession('usr_replay', 'TRADER');
    const pair = gw.createPairingCode(user, 'Replay Term');
    const reg = gw.registerTerminal({
      pairingCode: pair.pairingCode,
      broker: 'Broker R',
      server: 'R-Demo',
      login: '22223333',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });
    const auth = gw.verifyTerminalAccessToken(reg.accessToken);

    const hb = makeEnvelope('terminal.heartbeat', 'hb-dup-001', {
      broker: 'Broker R',
      server: 'R-Demo',
      accountMode: 'DEMO',
      terminalConnected: true,
      tradeAllowed: true,
      pingMs: 18,
      brokerOffsetSec: 7200,
      connectorVersion: '1.0.0'
    });
    const res1 = gw.handleHeartbeat(auth, hb);
    assert.equal(res1.ok, true);

    // Duplicate messageId rejected
    assert.throws(
      () => gw.handleHeartbeat(auth, hb),
      (err: unknown) => err instanceof GatewayError && err.code === 'REPLAY_REJECTED'
    );

    // Timestamp skewed by 10 minutes rejected
    const stale = makeEnvelope('terminal.heartbeat', 'hb-stale-002', hb.payload, -10 * 60_000);
    assert.throws(
      () => gw.handleHeartbeat(auth, stale),
      (err: unknown) => err instanceof GatewayError && err.code === 'REPLAY_REJECTED'
    );
  });

  it('enforces immutable 2.0% combined risk ceiling, missing SL rejection, and idempotency', () => {
    const user = createSession('usr_risk', 'TRADER');
    const pair = gw.createPairingCode(user, 'Risk Term');
    const reg = gw.registerTerminal({
      pairingCode: pair.pairingCode,
      broker: 'Broker Risk',
      server: 'Risk-Demo',
      login: '33334444',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 500,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });
    const auth = gw.verifyTerminalAccessToken(reg.accessToken);

    // Sync equity=10000 with 1 open position risking $120 (1.2%)
    // 0.00120 price distance = 120 points * $1/point * 1.0 lot = $120
    const syncPayload = makeBaseSyncPayload('DEMO', {
      positions: [
        {
          ticket: '70001',
          symbol: 'EURUSD',
          side: 'BUY',
          volume: 1.0,
          openPrice: 1.08500,
          currentPrice: 1.08500,
          stopLoss: 1.08380,
          takeProfit: 1.08800,
          profit: 0,
          swap: 0,
          commission: 0,
          magic: 26082026,
          comment: 'open-1',
          openTimeUtc: new Date(fakeNowMs).toISOString()
        }
      ],
      // Pending order risking $50 (0.5%) -> total existing = 1.7%
      orders: [
        {
          ticket: '80001',
          symbol: 'EURUSD',
          orderType: 'ORDER_TYPE_BUY_LIMIT',
          volume: 0.5,
          openPrice: 1.08400,
          stopLoss: 1.08300,
          takeProfit: 1.08600,
          state: 'ORDER_STATE_PLACED',
          magic: 26082026,
          comment: 'pend-1',
          setupTimeUtc: new Date(fakeNowMs).toISOString()
        }
      ]
    });
    gw.handleStateSync(auth, makeEnvelope('account.snapshot', 'risk-sync-1', syncPayload));

    // Missing Stop Loss rejected
    const noSl = gw.createCommand(user, {
      accountId: reg.accountId,
      idempotencyKey: 'risk-no-sl',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      side: 'BUY',
      volume: 0.1
    });
    assert.equal(noSl.state, 'REJECTED');
    assert.match(noSl.brokerMessage || '', /Stop Loss/i);

    // Proposed order risking $40 (0.4%) -> projected 2.1% > immutable 2.0% -> REJECTED
    // Ask = 1.08512, SL = 1.08412 (100 points), vol = 0.4 -> $40 = 0.4%
    const tooHigh = gw.createCommand(user, {
      accountId: reg.accountId,
      idempotencyKey: 'risk-over-2pct',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      side: 'BUY',
      volume: 0.4,
      stopLoss: 1.08412
    });
    assert.equal(tooHigh.state, 'REJECTED');
    assert.equal(tooHigh.riskEvaluation?.maxCombinedRiskPct, 2.0);
    assert.ok((tooHigh.riskEvaluation?.projectedCombinedRiskPct || 0) > 2.0);

    // Proposed order risking $25 (0.25%) -> projected 1.95% <= 2.0% -> AUTHORIZED
    const okCmd = gw.createCommand(user, {
      accountId: reg.accountId,
      idempotencyKey: 'risk-under-2pct',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      side: 'BUY',
      volume: 0.25,
      stopLoss: 1.08412
    });
    assert.equal(okCmd.state, 'AUTHORIZED');

    // Duplicate idempotencyKey returns exact same command (never duplicates)
    const dupCmd = gw.createCommand(user, {
      accountId: reg.accountId,
      idempotencyKey: 'risk-under-2pct',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      side: 'BUY',
      volume: 0.25,
      stopLoss: 1.08412
    });
    assert.equal(dupCmd.commandId, okCmd.commandId);
  });

  it('keeps REAL locked by default and rejects environment mismatches', () => {
    const user = createSession('usr_real', 'OWNER');
    const pair = gw.createPairingCode(user, 'REAL Term');
    const reg = gw.registerTerminal({
      pairingCode: pair.pairingCode,
      broker: 'Broker Real',
      server: 'Real-Live',
      login: '55556666',
      accountMode: 'REAL',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });
    const auth = gw.verifyTerminalAccessToken(reg.accessToken);
    gw.handleStateSync(auth, makeEnvelope('account.snapshot', 'real-sync-1', makeBaseSyncPayload('REAL')));

    // Attempting DEMO command on connector-reported REAL account -> REJECTED
    const mismatch = gw.createCommand(user, {
      accountId: reg.accountId,
      idempotencyKey: 'env-mismatch-1',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      side: 'BUY',
      volume: 0.1,
      stopLoss: 1.08412
    });
    assert.equal(mismatch.state, 'REJECTED');
    assert.match(mismatch.brokerMessage || '', /Environment mismatch/i);

    // REAL command while REAL is LOCKED -> REJECTED
    const realLocked = gw.createCommand(user, {
      accountId: reg.accountId,
      idempotencyKey: 'real-locked-1',
      requestedEnvironment: 'REAL',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      side: 'BUY',
      volume: 0.1,
      stopLoss: 1.08412
    });
    assert.equal(realLocked.state, 'REJECTED');
    assert.match(realLocked.brokerMessage || '', /LOCKED/i);
  });

  it('handles timeout -> UNKNOWN, reconciles against MT5 deals, and enforces durable Emergency Stop', () => {
    const user = createSession('usr_rec', 'TRADER');
    const pair = gw.createPairingCode(user, 'Rec Term');
    const reg = gw.registerTerminal({
      pairingCode: pair.pairingCode,
      broker: 'Broker Rec',
      server: 'Rec-Demo',
      login: '77778888',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 500,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });
    const auth = gw.verifyTerminalAccessToken(reg.accessToken);
    gw.handleStateSync(auth, makeEnvelope('account.snapshot', 'rec-sync-1', makeBaseSyncPayload('DEMO')));

    const cmd = gw.createCommand(user, {
      accountId: reg.accountId,
      idempotencyKey: 'rec-cmd-1',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      side: 'BUY',
      volume: 0.1,
      stopLoss: 1.08412
    });
    assert.equal(cmd.state, 'AUTHORIZED');

    // Connector polls it -> DISPATCHED
    const polled = gw.pollAuthorizedCommands(auth, makeEnvelope('command.poll', 'rec-poll-1', {}));
    assert.equal(polled.commands.length, 1);

    // Timeout elapses without ack -> marked UNKNOWN
    fakeNowMs += 15_000;
    gw.sweepStaleAndTimeouts();
    const afterTimeout = gw.getCommand(user, cmd.commandId);
    assert.equal(afterTimeout.state, 'UNKNOWN');

    // Sync arrives showing the matching deal comment -> reconcile resolves to FILLED
    const tag = `CABX:${cmd.commandId.slice(0, 12)}`;
    gw.handleStateSync(
      auth,
      makeEnvelope(
        'account.snapshot',
        'rec-sync-2',
        makeBaseSyncPayload('DEMO', {
          deals: [
            {
              ticket: '991122',
              orderTicket: '881122',
              symbol: 'EURUSD',
              dealType: 'DEAL_TYPE_BUY',
              entry: 'DEAL_ENTRY_IN',
              volume: 0.1,
              price: 1.08512,
              profit: 0,
              commission: -0.7,
              swap: 0,
              magic: 26082026,
              comment: tag,
              timeUtc: new Date(fakeNowMs).toISOString()
            }
          ]
        })
      )
    );

    const report = gw.reconcileTerminal(user, reg.terminalId);
    assert.deepEqual(report.resolvedUnknownCommands, [cmd.commandId]);
    assert.equal(gw.getCommand(user, cmd.commandId).state, 'FILLED');

    // Activate Emergency Stop -> blocks new entry, allows safe close
    gw.setEmergencyStop(user, true, 'Unit test stop');
    const blocked = gw.createCommand(user, {
      accountId: reg.accountId,
      idempotencyKey: 'es-block-1',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      side: 'BUY',
      volume: 0.1,
      stopLoss: 1.08412
    });
    assert.equal(blocked.state, 'REJECTED');
    assert.match(blocked.brokerMessage || '', /Emergency Stop/i);

    const safeClose = gw.createCommand(user, {
      accountId: reg.accountId,
      idempotencyKey: 'es-close-1',
      requestedEnvironment: 'DEMO',
      action: 'CLOSE_POSITION',
      symbol: 'EURUSD',
      ticket: '70001'
    });
    assert.equal(safeClose.state, 'AUTHORIZED');

    // Verify Emergency Stop persists across simulated gateway restart
    const gw2 = new MT5GatewayService({
      dataDir: tmpDir,
      now: () => fakeNowMs,
      enableSweepTimer: false
    });
    assert.equal(gw2.store.getState().emergencyStop, true);
    gw2.destroy();
  });

  it('locks REAL on restart, rejects invalid pairing codes, stringifies tickets, and protects FILLED commands from stale ACKs', () => {
    const owner = createSession('usr_p2_owner', 'OWNER');
    // Reject invalid pairing code
    assert.throws(
      () =>
        gw.registerTerminal({
          pairingCode: 'CABX-FAKE-0000',
          broker: 'Broker P2',
          server: 'P2-Demo',
          login: '99990001',
          accountMode: 'DEMO',
          currency: 'USD',
          leverage: 100,
          terminalCompany: 'MetaQuotes',
          terminalBuild: 4620,
          connectorVersion: '1.0.0',
          protocolVersion: PROTOCOL_VERSION
        }),
      (err: unknown) => err instanceof GatewayError && err.code === 'INVALID_PAIRING_CODE'
    );

    // Temporarily unlock REAL, then simulate gateway restart -> must force REAL back to LOCKED
    gw.setRealLock(owner, true, 'ENABLE REAL TRADING');
    assert.equal(gw.store.getState().realAuthorized, true);
    const restarted = new MT5GatewayService({
      dataDir: tmpDir,
      now: () => fakeNowMs,
      enableSweepTimer: false
    });
    assert.equal(restarted.store.getState().realAuthorized, false);
    restarted.destroy();

    // Clear Emergency Stop left by prior test, pair DEMO terminal, verify stringified 64-bit ticket and ACK immutability
    gw.setEmergencyStop(owner, false);
    const pair = gw.createPairingCode(owner, 'P2 DEMO');
    const reg = gw.registerTerminal({
      pairingCode: pair.pairingCode,
      broker: 'Broker P2',
      server: 'P2-Demo',
      login: '99990002',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });
    const auth = gw.verifyTerminalAccessToken(reg.accessToken);
    gw.handleStateSync(auth, makeEnvelope('account.snapshot', 'p2-sync-1', makeBaseSyncPayload('DEMO')));

    const bigTicket = '9007199254740993'; // Exceeds JS Number.MAX_SAFE_INTEGER (2^53)
    const closeCmd = gw.createCommand(owner, {
      accountId: reg.accountId,
      idempotencyKey: 'p2-big-ticket',
      requestedEnvironment: 'DEMO',
      action: 'CLOSE_POSITION',
      symbol: 'EURUSD',
      ticket: bigTicket
    });
    const polled = gw.pollAuthorizedCommands(auth, makeEnvelope('command.poll', 'p2-poll-1', {}));
    assert.equal(polled.commands.length, 1);
    assert.equal(polled.commands[0].ticket, bigTicket);

    // Mark FILLED via ACK
    gw.handleCommandAck(
      auth,
      makeEnvelope('command.ack', 'p2-ack-fill', {
        commandId: closeCmd.commandId,
        state: 'FILLED',
        brokerRetcode: 10009,
        brokerMessage: 'Request executed',
        orderTicket: '1001',
        dealTicket: '2002',
        fillPrice: 1.08505,
        fillVolume: 0.1,
        accountMode: 'DEMO'
      })
    );
    assert.equal(gw.getCommand(owner, closeCmd.commandId).state, 'FILLED');

    // Late duplicate VALIDATION_FAILED ACK must be ignored and never regress FILLED state
    const dupRes = gw.handleCommandAck(
      auth,
      makeEnvelope('command.ack', 'p2-ack-stale', {
        commandId: closeCmd.commandId,
        state: 'VALIDATION_FAILED',
        brokerRetcode: 0,
        brokerMessage: 'Duplicate suppressed',
        orderTicket: '',
        dealTicket: '',
        fillPrice: 0,
        fillVolume: 0,
        accountMode: 'DEMO'
      })
    ) as { ignored?: boolean; state: string };
    assert.equal(dupRes.ignored, true);
    assert.equal(gw.getCommand(owner, closeCmd.commandId).state, 'FILLED');
  });




  it('rejects an unknown refresh token without disconnecting the legitimate terminal', () => {
    const user = createSession('usr_refresh_guess', 'TRADER');
    const pairing = gw.createPairingCode(user, 'Refresh resilience test');
    const registered = gw.registerTerminal({
      pairingCode: pairing.pairingCode,
      broker: 'Generic MT5 Broker Ltd',
      server: 'Generic-Demo01',
      login: '87654321',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });

    const before = gw.store.getTerminals().find((item) => item.terminalId === registered.terminalId);
    assert.equal(before?.status, 'CONNECTED');

    assert.throws(
      () => gw.refreshTerminalSession({
        terminalId: registered.terminalId,
        refreshToken: 'random-invalid-token'
      }),
      (err: unknown) => err instanceof GatewayError && err.code === 'INVALID_REFRESH_TOKEN'
    );

    const after = gw.store.getTerminals().find((item) => item.terminalId === registered.terminalId);
    assert.equal(after?.status, 'CONNECTED');
    assert.equal(after?.terminalConnected, true);
    assert.ok(after?.lastHeartbeatUtc);
  });

  it('rejects malformed refresh token values before session lookup', () => {
    const user = createSession('usr_refresh_format', 'TRADER');
    const pairing = gw.createPairingCode(user, 'Refresh format test');
    const registered = gw.registerTerminal({
      pairingCode: pairing.pairingCode,
      broker: 'Generic MT5 Broker Ltd',
      server: 'Generic-Demo01',
      login: '76543210',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });

    for (const refreshToken of ['', 'x'.repeat(513)]) {
      assert.throws(
        () => gw.refreshTerminalSession({ terminalId: registered.terminalId, refreshToken }),
        (err: unknown) => err instanceof GatewayError && err.code === 'INVALID_REFRESH_TOKEN_FORMAT'
      );
    }
    const after = gw.store.getTerminals().find((item) => item.terminalId === registered.terminalId);
    assert.equal(after?.status, 'CONNECTED');
  });

  it('does not treat token refresh as proof of broker connectivity', () => {
    const user = createSession('usr_refresh_offline', 'TRADER');
    const pairing = gw.createPairingCode(user, 'Refresh offline test');
    const registered = gw.registerTerminal({
      pairingCode: pairing.pairingCode,
      broker: 'Generic MT5 Broker Ltd',
      server: 'Generic-Demo01',
      login: '65432109',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });

    const terminals = gw.store.getTerminals();
    const terminal = terminals.find((item) => item.terminalId === registered.terminalId);
    assert.ok(terminal);
    terminal.status = 'DISCONNECTED';
    terminal.transport = 'NONE';
    terminal.terminalConnected = false;
    const priorHeartbeat = terminal.lastHeartbeatUtc;
    gw.store.saveTerminals(terminals);

    gw.refreshTerminalSession({
      terminalId: registered.terminalId,
      refreshToken: registered.refreshToken
    });

    const after = gw.store.getTerminals().find((item) => item.terminalId === registered.terminalId);
    assert.equal(after?.status, 'DISCONNECTED');
    assert.equal(after?.terminalConnected, false);
    assert.equal(after?.lastHeartbeatUtc, priorHeartbeat);
  });


  it('fully disconnects an MT5 terminal when its known refresh token expires', () => {
    const user = createSession('usr_refresh_expired', 'TRADER');
    const pairing = gw.createPairingCode(user, 'Expired refresh test');
    const registered = gw.registerTerminal({
      pairingCode: pairing.pairingCode,
      broker: 'Generic MT5 Broker Ltd',
      server: 'Generic-Demo01',
      login: '54321098',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });

    const sessions = gw.store.getSessions();
    const session = sessions.find((item) => item.terminalId === registered.terminalId);
    assert.ok(session);
    session.refreshExpiresAtUtc = new Date(fakeNowMs - 1).toISOString();
    gw.store.saveSessions(sessions);

    assert.throws(
      () => gw.refreshTerminalSession({
        terminalId: registered.terminalId,
        refreshToken: registered.refreshToken
      }),
      (err: unknown) => err instanceof GatewayError && err.code === 'REFRESH_EXPIRED'
    );

    const terminal = gw.store.getTerminals().find((item) => item.terminalId === registered.terminalId);
    assert.equal(terminal?.status, 'DISCONNECTED');
    assert.equal(terminal?.transport, 'NONE');
    assert.equal(terminal?.terminalConnected, false);
    assert.ok(terminal?.disconnectedAtUtc);
    const persistedSession = gw.store.getSessions().find((item) => item.terminalId === registered.terminalId);
    assert.ok(persistedSession?.revokedAtUtc);
  });

  it('rejects invalid account mode values during refresh', () => {
    const user = createSession('usr_refresh_bad_mode', 'TRADER');
    const pairing = gw.createPairingCode(user, 'Invalid account mode test');
    const registered = gw.registerTerminal({
      pairingCode: pairing.pairingCode,
      broker: 'Generic MT5 Broker Ltd',
      server: 'Generic-Demo01',
      login: '43210987',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });

    assert.throws(
      () => gw.refreshTerminalSession({
        terminalId: registered.terminalId,
        refreshToken: registered.refreshToken,
        accountMode: 'UNKNOWN' as never
      }),
      (err: unknown) => err instanceof GatewayError && err.code === 'INVALID_ACCOUNT_MODE'
    );
    const terminal = gw.store.getTerminals().find((item) => item.terminalId === registered.terminalId);
    assert.equal(terminal?.status, 'CONNECTED');
    assert.equal(terminal?.accountMode, 'DEMO');
  });

});
