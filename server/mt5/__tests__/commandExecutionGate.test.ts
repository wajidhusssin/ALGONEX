import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MT5GatewayService } from '../gateway.ts';
import { PROTOCOL_VERSION } from '../types.ts';

const makeEnvelope = (type: string, messageId: string, payload: unknown) => ({
  protocolVersion: PROTOCOL_VERSION,
  messageId,
  type,
  sessionId: '',
  terminalId: '',
  accountId: '',
  timestampUtc: new Date().toISOString(),
  payload
});

const baseSyncPayload = () => ({
  account: {
    login: '12345678', broker: 'Test Broker', server: 'Test-Demo',
    accountMode: 'DEMO', currency: 'USD', leverage: 100,
    balance: 10000, equity: 10000, margin: 0, freeMargin: 10000,
    marginLevel: 0, profit: 0, tradeAllowed: true, brokerOffsetSec: 0
  },
  symbols: [{
    symbol: 'EURUSD', digits: 5, point: 0.00001, tickSize: 0.00001,
    tickValue: 1, contractSize: 100000, volumeMin: 0.01, volumeMax: 100,
    volumeStep: 0.01, stopsLevel: 10, spread: 1,
    bid: 1.08500, ask: 1.08512, last: 1.08506,
    tickTimeUtc: new Date().toISOString()
  }],
  positions: [], orders: [], deals: [], candleSeries: []
});

test('production gateway rejects all broker commands and cancels stale authorized commands', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-command-lock-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  try {
    const issued = gateway.issueWorkspaceSession({
      userId: 'usr_command_lock_test',
      role: 'TRADER',
      ipAddress: '127.0.0.1'
    });
    const user = gateway.verifyWorkspaceToken(issued.sessionToken, '127.0.0.1');
    const pairing = gateway.createPairingCode(user, 'Execution lock test');
    const registered = gateway.registerTerminal({
      pairingCode: pairing.pairingCode,
      broker: 'Test Broker',
      server: 'Test-Demo',
      login: '12345678',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 100,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });
    const terminal = gateway.verifyTerminalAccessToken(registered.accessToken);
    gateway.handleStateSync(terminal, makeEnvelope('account.snapshot', 'execution-lock-sync', baseSyncPayload()));

    const entry = gateway.createCommand(user, {
      accountId: registered.accountId,
      idempotencyKey: 'entry-blocked',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      side: 'BUY',
      volume: 0.1,
      stopLoss: 1.08412
    });
    assert.equal(entry.state, 'REJECTED');
    assert.match(entry.brokerMessage || '', /execution is disabled/i);

    const close = gateway.createCommand(user, {
      accountId: registered.accountId,
      idempotencyKey: 'close-blocked',
      requestedEnvironment: 'DEMO',
      action: 'CLOSE_POSITION',
      symbol: 'EURUSD',
      ticket: '70001'
    });
    assert.equal(close.state, 'REJECTED');
    assert.match(close.brokerMessage || '', /execution is disabled/i);

    const staleAuthorized = {
      commandId: 'cmd_stale_authorized',
      idempotencyKey: 'legacy-authorized',
      userId: user.userId,
      terminalId: registered.terminalId,
      accountId: registered.accountId,
      expectedAccountMode: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      symbol: 'EURUSD',
      state: 'AUTHORIZED',
      history: [],
      brokerMessage: null,
      updatedAtUtc: new Date().toISOString()
    };
    gateway.store.saveCommands([staleAuthorized] as any);
    const polled = gateway.pollAuthorizedCommands(
      terminal,
      makeEnvelope('command.poll', 'execution-lock-poll', {})
    );
    assert.equal(polled.commands.length, 0);
    assert.equal(gateway.store.getCommands()[0].state, 'CANCELLED');
    assert.match(gateway.store.getCommands()[0].brokerMessage || '', /execution is disabled/i);
  } finally {
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});
