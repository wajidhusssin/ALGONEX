import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { MT5GatewayService } from '../../mt5/gateway.ts';
import { PROTOCOL_VERSION } from '../../mt5/types.ts';
import { createDefaultAdapterManager, type BrokerAdapterManager } from '../adapterManager.ts';
import { UniversalGatewayError } from '../types.ts';

let mt5Dir: string;
let mt4Dir: string;
const nowMs = Date.UTC(2026, 11, 20, 12, 0, 0);

function env(type: string, id: string, payload: unknown) {
  return {
    protocolVersion: PROTOCOL_VERSION,
    messageId: id,
    type,
    sessionId: '',
    terminalId: '',
    accountId: '',
    timestampUtc: new Date(nowMs).toISOString(),
    payload
  };
}

describe('CABNEXA Universal Multi-Broker Gateway', () => {
  let mt5Gw: MT5GatewayService;
  let mt4Gw: MT5GatewayService;
  let manager: BrokerAdapterManager;

  before(() => {
    mt5Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabnexa-u-mt5-'));
    mt4Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabnexa-u-mt4-'));
    mt5Gw = new MT5GatewayService({ dataDir: mt5Dir, now: () => nowMs, enableSweepTimer: false });
    const built = createDefaultAdapterManager(mt5Gw, {
      mt4DataDir: mt4Dir,
      enableMt4Sweep: false,
      now: () => nowMs
    });
    manager = built.manager;
    mt4Gw = built.mt4Gateway;
  });

  after(() => {
    manager.destroy();
    mt5Gw.destroy();
    fs.rmSync(mt5Dir, { recursive: true, force: true });
    fs.rmSync(mt4Dir, { recursive: true, force: true });
  });

  it('registers independent adapters with honest status labels and capability discovery', () => {
    const list = manager.listDescriptors();
    const ids = list.map((d) => d.adapterId);
    assert.deepEqual(ids, ['mt5', 'mt4', 'ctrader', 'fix', 'official_api']);

    const mt5 = manager.getAdapter('mt5').descriptor;
    const mt4 = manager.getAdapter('mt4').descriptor;
    const ctrader = manager.getAdapter('ctrader').descriptor;
    const fix = manager.getAdapter('fix').descriptor;

    assert.equal(mt5.capabilities.stopLimitOrders, true);
    assert.equal(mt5.capabilities.streamingWebSocket, true);
    assert.equal(mt4.capabilities.stopLimitOrders, false);
    assert.equal(mt4.capabilities.streamingWebSocket, false);
    assert.equal(ctrader.integrationStatus, 'REQUIRES_CREDENTIALS');
    assert.equal(fix.integrationStatus, 'IN_DEVELOPMENT');
  });

  it('operates independent MT5 and MT4 adapters simultaneously with isolated broker symbol specs', async () => {
    const user = { userId: 'usr_multi', role: 'TRADER' as const, displayName: 'Multi Trader' };
    const otherUser = { userId: 'usr_other', role: 'TRADER' as const, displayName: 'Other Trader' };

    // Pair & register MT5 account using EURUSD.a (5 digits, 100k contract)
    const p5 = (await manager.getAdapter('mt5').connect(user, { label: 'MT5 Broker A' })) as { pairingCode: string };
    const r5 = (await manager.getAdapter('mt5').authenticate({
      pairingCode: p5.pairingCode,
      broker: 'Alpha Broker',
      server: 'Alpha-MT5Demo',
      login: '11223344',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 500,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    })) as { accessToken: string; accountId: string };

    mt5Gw.handleStateSync(
      mt5Gw.verifyTerminalAccessToken(r5.accessToken),
      env('account.snapshot', 'u-mt5-sync-1', {
        account: {
          login: '11223344', broker: 'Alpha Broker', server: 'Alpha-MT5Demo', accountMode: 'DEMO',
          currency: 'USD', leverage: 500, balance: 10000, equity: 10000, margin: 0, freeMargin: 10000,
          marginLevel: 0, profit: 0, tradeAllowed: true, brokerOffsetSec: 7200
        },
        symbols: [{
          symbol: 'EURUSD.a', digits: 5, point: 0.00001, tickSize: 0.00001, tickValue: 1.0,
          contractSize: 100000, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01,
          stopsLevel: 10, spread: 10, bid: 1.08500, ask: 1.08510, last: 1.08505,
          tickTimeUtc: new Date(nowMs).toISOString()
        }],
        positions: [], orders: [], deals: [], candleSeries: []
      })
    );

    // Pair & register MT4 account using EURUSDm (micro 10k contract, different tickValue!)
    const p4 = (await manager.getAdapter('mt4').connect(user, { label: 'MT4 Broker B' })) as { pairingCode: string };
    const r4 = (await manager.getAdapter('mt4').authenticate({
      pairingCode: p4.pairingCode,
      broker: 'Beta Broker',
      server: 'Beta-MT4Demo',
      login: '99887766',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 200,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 1420,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    })) as { accessToken: string; accountId: string };

    mt4Gw.handleStateSync(
      mt4Gw.verifyTerminalAccessToken(r4.accessToken),
      env('account.snapshot', 'u-mt4-sync-1', {
        account: {
          login: '99887766', broker: 'Beta Broker', server: 'Beta-MT4Demo', accountMode: 'DEMO',
          currency: 'USD', leverage: 200, balance: 5000, equity: 5000, margin: 0, freeMargin: 5000,
          marginLevel: 0, profit: 0, tradeAllowed: true, brokerOffsetSec: 7200
        },
        symbols: [{
          symbol: 'EURUSDm', digits: 5, point: 0.00001, tickSize: 0.00001, tickValue: 0.1,
          contractSize: 10000, volumeMin: 0.01, volumeMax: 50, volumeStep: 0.01,
          stopsLevel: 15, spread: 18, bid: 1.08498, ask: 1.08516, last: 0,
          tickTimeUtc: new Date(nowMs).toISOString()
        }],
        positions: [], orders: [], deals: [], candleSeries: []
      })
    );

    // Unified normalized accounts show both brokers; portfolio aggregates both
    const accounts = await manager.listAllAccounts(user);
    assert.equal(accounts.length, 2);
    assert.deepEqual(accounts.map((a) => a.adapterId).sort(), ['mt4', 'mt5']);

    const portfolio = await manager.getPortfolioSummary(user);
    assert.equal(portfolio.accountCount, 2);
    assert.equal(portfolio.totalEquity, 15000);
    assert.equal(portfolio.perAccountRiskCeilingPct, 2.0);

    // Tenant isolation: another user sees zero accounts across all adapters
    assert.equal((await manager.listAllAccounts(otherUser)).length, 0);

    // Symbol mapping canonicalizes both to EURUSD while keeping DIFFERENT contract specs isolated
    const eurSpecs = await manager.listAllSymbols(user, { canonicalSymbol: 'EURUSD' });
    assert.equal(eurSpecs.length, 2);
    const alphaSpec = eurSpecs.find((s) => s.nativeSymbol === 'EURUSD.a')!;
    const betaSpec = eurSpecs.find((s) => s.nativeSymbol === 'EURUSDm')!;
    assert.equal(alphaSpec.contractSize, 100000);
    assert.equal(betaSpec.contractSize, 10000);
    assert.equal(alphaSpec.tickValue, 1.0);
    assert.equal(betaSpec.tickValue, 0.1);

    // Capability discovery blocks unsupported Stop-Limit on MT4 honestly
    await assert.rejects(
      () =>
        manager.routeCommand(user, {
          adapterId: 'mt4',
          accountId: r4.accountId,
          idempotencyKey: 'mt4-stoplimit-reject',
          requestedEnvironment: 'DEMO',
          action: 'PLACE_PENDING_ORDER',
          nativeSymbol: 'EURUSDm',
          side: 'BUY_STOP',
          volume: 0.1,
          price: 1.08600,
          stopLoss: 1.08500,
          isStopLimit: true
        }),
      (err: unknown) => err instanceof UniversalGatewayError && err.code === 'CAPABILITY_UNSUPPORTED'
    );

    // Unconfigured cTrader adapter honestly rejects instead of simulating
    await assert.rejects(
      () => manager.getAdapter('ctrader').connect(user),
      (err: unknown) => err instanceof UniversalGatewayError && err.code === 'CREDENTIALS_REQUIRED'
    );

    // Global Emergency Stop applies across BOTH MT5 and MT4 adapters simultaneously
    await manager.broadcastEmergencyStop(user, true, 'Universal test stop');
    const mt5Blocked = await manager.routeCommand(user, {
      adapterId: 'mt5',
      accountId: r5.accountId,
      idempotencyKey: 'es-u-mt5',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      nativeSymbol: 'EURUSD.a',
      side: 'BUY',
      volume: 0.1,
      stopLoss: 1.08410
    });
    const mt4Blocked = await manager.routeCommand(user, {
      adapterId: 'mt4',
      accountId: r4.accountId,
      idempotencyKey: 'es-u-mt4',
      requestedEnvironment: 'DEMO',
      action: 'PLACE_MARKET_ORDER',
      nativeSymbol: 'EURUSDm',
      side: 'BUY',
      volume: 0.1,
      stopLoss: 1.08416
    });
    assert.equal(mt5Blocked.state, 'REJECTED');
    assert.equal(mt4Blocked.state, 'REJECTED');
    assert.match(mt5Blocked.brokerMessage || '', /Emergency Stop/i);
    assert.match(mt4Blocked.brokerMessage || '', /Emergency Stop/i);
  });
});
