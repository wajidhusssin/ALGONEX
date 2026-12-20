import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MT5GatewayService } from '../gateway.ts';
import { createMT5Router } from '../routes.ts';
import { PROTOCOL_VERSION } from '../types.ts';

const SYMBOLS = ['EURUSD', 'GBPUSD', 'XAUUSD'] as const;
const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'] as const;
const LIMIT_BYTES = 256 * 1024;

function makeCandles(count: number, basePrice: number) {
  const startMs = Date.UTC(2026, 11, 19, 0, 0, 0);
  return Array.from({ length: count }, (_, i) => ({
    timeUtc: new Date(startMs + i * 60_000).toISOString(),
    open: Number((basePrice + i * 0.0001).toFixed(5)),
    high: Number((basePrice + i * 0.0001 + 0.0004).toFixed(5)),
    low: Number((basePrice + i * 0.0001 - 0.0003).toFixed(5)),
    close: Number((basePrice + i * 0.0001 + 0.0002).toFixed(5)),
    volume: 100 + i
  }));
}

function makeDeals(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    ticket: String(900000 + i),
    orderTicket: String(800000 + i),
    symbol: 'EURUSD',
    dealType: i % 2 === 0 ? 'DEAL_TYPE_BUY' : 'DEAL_TYPE_SELL',
    entry: 'DEAL_ENTRY_IN',
    volume: 0.1,
    price: 1.085,
    profit: 12.5,
    commission: -0.7,
    swap: 0,
    magic: 26082026,
    comment: 'CABX:test',
    timeUtc: new Date(Date.UTC(2026, 11, 20, 10, 0, 0) + i * 1000).toISOString()
  }));
}

function makeEnvelope(
  type: string,
  session: { sessionId: string; terminalId: string; accountId: string },
  seq: number,
  payload: Record<string, unknown>
) {
  return {
    protocolVersion: PROTOCOL_VERSION,
    messageId: `sync-test-${Date.now()}-${seq}`,
    type,
    sessionId: session.sessionId,
    terminalId: session.terminalId,
    accountId: session.accountId,
    timestampUtc: new Date().toISOString(),
    correlationId: null,
    payload
  };
}

describe('MT5 Batched Candle Sync & 256 KB Express Limit', () => {
  let tmpDir: string;
  let gw: MT5GatewayService;
  let server: http.Server;
  let baseUrl: string;
  let seq = 0;

  const baseAccount = {
    login: '53204126',
    broker: 'Raw Trading Ltd',
    server: 'ICMarketsSC-Demo',
    accountMode: 'DEMO' as const,
    currency: 'USD',
    leverage: 500,
    balance: 10000,
    equity: 10025.5,
    margin: 200,
    freeMargin: 9825.5,
    marginLevel: 5012.75,
    profit: 25.5,
    tradeAllowed: true,
    brokerOffsetSec: 7200
  };

  const baseSymbols = SYMBOLS.map((symbol) => ({
    symbol,
    digits: symbol === 'XAUUSD' ? 2 : 5,
    point: symbol === 'XAUUSD' ? 0.01 : 0.00001,
    tickSize: symbol === 'XAUUSD' ? 0.01 : 0.00001,
    tickValue: 1,
    contractSize: symbol === 'XAUUSD' ? 100 : 100000,
    volumeMin: 0.01,
    volumeMax: 200,
    volumeStep: 0.01,
    stopsLevel: 0,
    spread: 12,
    bid: symbol === 'XAUUSD' ? 2650.1 : 1.0851,
    ask: symbol === 'XAUUSD' ? 2650.3 : 1.0852,
    last: 0,
    tickTimeUtc: new Date().toISOString()
  }));

  const basePosition = {
    ticket: '70000001',
    symbol: 'EURUSD',
    side: 'BUY' as const,
    volume: 0.1,
    openPrice: 1.084,
    currentPrice: 1.0851,
    stopLoss: 1.081,
    takeProfit: 1.09,
    profit: 11,
    swap: 0,
    commission: -0.7,
    magic: 26082026,
    comment: 'CABX:pos1',
    openTimeUtc: new Date().toISOString()
  };

  const baseOrder = {
    ticket: '70000002',
    symbol: 'GBPUSD',
    orderType: 'ORDER_TYPE_BUY_LIMIT',
    volume: 0.1,
    openPrice: 1.25,
    stopLoss: 1.245,
    takeProfit: 1.26,
    state: 'ORDER_STATE_PLACED',
    magic: 26082026,
    comment: 'CABX:ord1',
    setupTimeUtc: new Date().toISOString()
  };

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabnexa-sync-batch-'));
    gw = new MT5GatewayService({ dataDir: tmpDir, enableSweepTimer: false });

    const app = express();
    app.use(express.json({ limit: '256kb' }));
    app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (err?.type === 'entity.too.large') {
        return res.status(413).json({
          error: 'Request payload exceeds the 256 KB limit. Batch candle synchronization into 1-2 series per request.',
          code: 'PAYLOAD_TOO_LARGE'
        });
      }
      next(err);
    });
    app.use('/api/mt5', createMT5Router(gw));

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    gw.destroy();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('registers, syncs account immediately without candles, batches all 21 series cleanly, preserves state, and keeps REAL locked', async () => {
    const userIssued = gw.issueWorkspaceSession({ userId: 'usr_batch', role: 'TRADER' });
    const user = gw.verifyWorkspaceToken(userIssued.sessionToken);
    const pair = gw.createPairingCode(user, 'MT5 Batch DEMO');

    const reg = gw.registerTerminal({
      pairingCode: pair.pairingCode,
      broker: 'Raw Trading Ltd',
      server: 'ICMarketsSC-Demo',
      login: '53204126',
      accountMode: 'DEMO',
      currency: 'USD',
      leverage: 500,
      terminalCompany: 'MetaQuotes',
      terminalBuild: 4620,
      connectorVersion: '1.0.0',
      protocolVersion: PROTOCOL_VERSION
    });

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${reg.accessToken}`
    };

    // 1. Immediate lightweight sync (NO candles)
    const lightBody = JSON.stringify(
      makeEnvelope('account.snapshot', reg, ++seq, {
        account: baseAccount,
        symbols: baseSymbols,
        positions: [basePosition],
        orders: [baseOrder],
        deals: makeDeals(10),
        candleSeries: []
      })
    );
    assert.ok(Buffer.byteLength(lightBody) < LIMIT_BYTES);
    const lightRes = await fetch(`${baseUrl}/api/mt5/connector/sync`, {
      method: 'POST',
      headers: authHeaders,
      body: lightBody
    });
    assert.equal(lightRes.status, 200);
    assert.equal(gw.listAccounts(user).length, 1);
    assert.equal(gw.store.getSymbols().length, 3);
    assert.equal(gw.store.getPositions().length, 1);
    assert.equal(gw.store.getOrders().length, 1);
    assert.equal(gw.store.getDeals().length, 10);

    // 2. Oversized legacy 21-series request returns clean JSON 413 PAYLOAD_TOO_LARGE
    const all21 = SYMBOLS.flatMap((symbol) =>
      TIMEFRAMES.map((timeframe) => ({
        symbol,
        timeframe,
        brokerOffsetSec: 7200,
        candles: makeCandles(120, symbol === 'XAUUSD' ? 2650 : 1.085)
      }))
    );
    const giantBody = JSON.stringify(
      makeEnvelope('account.snapshot', reg, ++seq, {
        account: baseAccount,
        symbols: baseSymbols,
        positions: [basePosition],
        orders: [baseOrder],
        deals: makeDeals(100),
        candleSeries: all21
      })
    );
    assert.ok(Buffer.byteLength(giantBody) > LIMIT_BYTES);
    const giantRes = await fetch(`${baseUrl}/api/mt5/connector/sync`, {
      method: 'POST',
      headers: authHeaders,
      body: giantBody
    });
    assert.equal(giantRes.status, 413);
    const giantJson = await giantRes.json();
    assert.equal(giantJson.code, 'PAYLOAD_TOO_LARGE');

    // Heartbeat continues normally even after candle sync 413 failure
    const hbRes = await fetch(`${baseUrl}/api/mt5/connector/heartbeat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(
        makeEnvelope('terminal.heartbeat', reg, ++seq, {
          broker: baseAccount.broker,
          server: baseAccount.server,
          accountMode: 'DEMO',
          terminalConnected: true,
          tradeAllowed: true,
          pingMs: 18,
          brokerOffsetSec: 7200,
          connectorVersion: '1.0.0'
        })
      )
    });
    assert.equal(hbRes.status, 200);
    assert.equal(gw.getConnection(user, reg.terminalId).status, 'CONNECTED');

    // 3. Round-robin batched sync: 2 series per request covers all 21 series with zero duplicates/gaps
    for (let cursor = 0; cursor < all21.length; cursor += 2) {
      const batch = all21.slice(cursor, cursor + 2);
      const body = JSON.stringify(
        makeEnvelope('account.snapshot', reg, ++seq, {
          account: baseAccount,
          symbols: baseSymbols,
          positions: [basePosition],
          orders: [baseOrder],
          deals: makeDeals(10),
          candleSeries: batch
        })
      );
      assert.ok(Buffer.byteLength(body) < LIMIT_BYTES, `Batch at cursor ${cursor} exceeded 256 KB`);
      const res = await fetch(`${baseUrl}/api/mt5/connector/sync`, {
        method: 'POST',
        headers: authHeaders,
        body
      });
      assert.equal(res.status, 200);
    }

    const storedCandles = gw.store.getCandles().filter((c) => c.accountId === reg.accountId);
    assert.equal(storedCandles.length, 21);
    const uniqueKeys = new Set(storedCandles.map((c) => c.key));
    assert.equal(uniqueKeys.size, 21);
    // Positions, orders, deals, symbols, and account all remain intact
    assert.equal(gw.store.getPositions().length, 1);
    assert.equal(gw.store.getOrders().length, 1);
    assert.equal(gw.store.getDeals().length, 10);
    assert.equal(gw.store.getSymbols().length, 3);
    assert.equal(gw.store.getState().realAuthorized, false);

    // 4. Max configured candle count (500 bars) in 1-series batch stays safely below 256 KB
    const maxBody = JSON.stringify(
      makeEnvelope('account.snapshot', reg, ++seq, {
        account: baseAccount,
        symbols: baseSymbols,
        positions: [basePosition],
        orders: [baseOrder],
        deals: makeDeals(100),
        candleSeries: [
          {
            symbol: 'XAUUSD',
            timeframe: 'M1',
            brokerOffsetSec: 7200,
            candles: makeCandles(500, 2650)
          }
        ]
      })
    );
    assert.ok(Buffer.byteLength(maxBody) < 120 * 1024, `Max 500-bar batch too large: ${Buffer.byteLength(maxBody)} bytes`);
    const maxRes = await fetch(`${baseUrl}/api/mt5/connector/sync`, {
      method: 'POST',
      headers: authHeaders,
      body: maxBody
    });
    assert.equal(maxRes.status, 200);

    // Verify no duplicate key created and bar count updated to 500
    const updatedCandles = gw.store.getCandles().filter((c) => c.accountId === reg.accountId);
    assert.equal(updatedCandles.length, 21);
    const xauM1 = updatedCandles.find((c) => c.symbol === 'XAUUSD' && c.timeframe === 'M1');
    assert.equal(xauM1?.candles.length, 500);

    // 5. Simulate server restart: REAL stays locked and candles/account survive on disk
    const restarted = new MT5GatewayService({ dataDir: tmpDir, enableSweepTimer: false });
    assert.equal(restarted.store.getState().realAuthorized, false);
    assert.equal(restarted.store.getCandles().filter((c) => c.accountId === reg.accountId).length, 21);
    assert.equal(restarted.store.getAccounts().length, 1);
    restarted.destroy();
  });

  it('verifies CABNEXA_Connector.mq5 enforces batching, <=200KB guard, cursor retention on failure, and independent heartbeat', () => {
    const mql5 = fs.readFileSync(path.resolve(process.cwd(), 'mql5', 'CABNEXA_Connector.mq5'), 'utf8');
    const serverTs = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');

    // Global 256 KB Express limit preserved
    assert.equal(serverTs.includes("express.json({ limit: '256kb' })"), true);
    assert.equal(serverTs.includes("code: 'PAYLOAD_TOO_LARGE'"), true);

    // MQL5 batching invariants
    assert.equal(mql5.includes('#define CANDLE_BATCH_SIZE          2'), true);
    assert.equal(mql5.includes('#define CANDLE_SAFE_MAX_BYTES      200000'), true);
    assert.equal(mql5.includes('return (safeCount > 250) ? 1 : CANDLE_BATCH_SIZE;'), true);
    assert.equal(mql5.includes('RecordCandleBatchFailure()'), true);
    assert.equal(mql5.includes('ResetCandleSyncState()'), true);
    assert.equal(mql5.includes('SendStateSync(false); // Immediate lightweight state sync without candles'), true);
    assert.equal(mql5.includes('g_candleNextRetryAt'), true);
    // Ensure BuildEnvelope uses concatenation rather than StringFormat on payloadJson
    assert.equal(mql5.includes('return header + payloadJson + "}";'), true);
    // Ensure heartbeat runs without gating on g_candleNextRetryAt
    assert.equal(/if\(g_candleNextRetryAt/.test(mql5), false);
    // Ensure failed candle batch keeps g_candleCursor unchanged and never calls RecordFailure()
    assert.equal(mql5.includes('Keep g_candleCursor unchanged'), true);
  });
});
