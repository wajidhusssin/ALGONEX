import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { once } from 'node:events';
import { MT5GatewayService } from '../mt5/gateway.ts';
import { createCTraderOAuthRouter } from './ctraderOAuthRoutes.ts';

test('cross-broker mapping and assessment APIs reject trader sessions before database initialization', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-cross-broker-route-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const session = gateway.issueWorkspaceSession({
    userId: 'usr_trader_cross_broker_test',
    role: 'TRADER',
    ipAddress: '127.0.0.1'
  });
  const app = express();
  app.use(express.json());
  app.use('/api/ctrader', createCTraderOAuthRouter(gateway));
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const base = 'http://127.0.0.1:' + address.port + '/api/ctrader';
    const headers = { Authorization: 'Bearer ' + session.sessionToken, 'Content-Type': 'application/json' };
    const requests: Array<[string, string, Record<string, unknown>?]> = [
      ['GET', '/portfolio/cross-broker-mappings'],
      ['POST', '/portfolio/cross-broker-mappings', {}],
      ['DELETE', '/portfolio/cross-broker-mappings/primary'],
      ['POST', '/portfolio/cross-broker-risk', { portfolioRef: 'primary', strategyId: 'strategy_1' }]
    ];
    for (const [method, pathName, body] of requests) {
      const response = await fetch(base + pathName, {
        method, headers, body: body ? JSON.stringify(body) : undefined
      });
      assert.equal(response.status, 403, method + ' ' + pathName + ' must reject TRADER role');
    }
    const unauthenticated = await fetch(base + '/portfolio/cross-broker-mappings');
    assert.equal(unauthenticated.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});


test('owner cross-broker risk assessment fails closed when durable database access is unavailable', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-cross-broker-db-failure-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const session = gateway.issueWorkspaceSession({
    userId: 'usr_owner_cross_broker_failure_test',
    role: 'OWNER',
    ipAddress: '127.0.0.1'
  });
  const previousDatabaseUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  const app = express();
  app.use(express.json());
  app.use('/api/ctrader', createCTraderOAuthRouter(gateway));
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const response = await fetch('http://127.0.0.1:' + address.port + '/api/ctrader/portfolio/cross-broker-risk', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + session.sessionToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ portfolioRef: 'primary', strategyId: 'strategy_1' })
    });
    assert.equal(response.status, 503);
    const payload = await response.json() as Record<string, unknown>;
    assert.equal(payload.code, 'CROSS_BROKER_RISK_ASSESSMENT_FAILED');
    assert.equal(payload.readOnly, true);
    assert.equal(payload.tradingEnabled, false);
    assert.equal(payload.executionEnabled, false);
    assert.equal(payload.ready, undefined);
  } finally {
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});
