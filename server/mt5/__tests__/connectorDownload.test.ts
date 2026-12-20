import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MT5GatewayService } from '../gateway.ts';
import { createMT5Router } from '../routes.ts';
import { createDefaultAdapterManager } from '../../universal/adapterManager.ts';
import { createUniversalRouter } from '../../universal/routes.ts';

describe('MT5 & MT4 Connector Authenticated Download', () => {
  let tmpDir: string;
  let mt4Dir: string;
  let gw: MT5GatewayService;
  let server: http.Server;
  let baseUrl: string;
  let destroyManager: () => void;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabnexa-dl-mt5-'));
    mt4Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabnexa-dl-mt4-'));
    gw = new MT5GatewayService({ dataDir: tmpDir, enableSweepTimer: false });
    const { manager, mt4Gateway } = createDefaultAdapterManager(gw, {
      mt4DataDir: mt4Dir,
      enableMt4Sweep: false
    });
    destroyManager = () => manager.destroy();

    const app = express();
    app.use(express.json());
    app.use('/api/mt5', createMT5Router(gw));
    app.use('/api/universal', createUniversalRouter(manager, gw, mt4Gateway));

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    destroyManager();
    gw.destroy();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(mt4Dir, { recursive: true, force: true });
  });

  it('rejects unauthenticated and invalid-token downloads with HTTP 401', async () => {
    const resNoAuth = await fetch(`${baseUrl}/api/mt5/connector/download`);
    assert.equal(resNoAuth.status, 401);
    const bodyNoAuth = await resNoAuth.json();
    assert.equal(bodyNoAuth.code, 'AUTH_REQUIRED');

    const resBad = await fetch(`${baseUrl}/api/mt5/connector/download`, {
      headers: { Authorization: 'Bearer invalid.token.value' }
    });
    assert.equal(resBad.status, 401);

    const resMt4NoAuth = await fetch(`${baseUrl}/api/universal/mt4/download`);
    assert.equal(resMt4NoAuth.status, 401);
  });

  it('streams the genuine CABNEXA_Connector.mq5 file to an authenticated OWNER with safe headers and audit log', async () => {
    const session = gw.issueWorkspaceSession({ userId: 'usr_owner_dl', role: 'OWNER' });
    const expected = fs.readFileSync(path.resolve(process.cwd(), 'mql5', 'CABNEXA_Connector.mq5'), 'utf8');

    const res = await fetch(`${baseUrl}/api/mt5/connector/download`, {
      headers: { Authorization: `Bearer ${session.sessionToken}` }
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="CABNEXA_Connector.mq5"');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('cache-control') || '', /private/i);
    assert.match(res.headers.get('cache-control') || '', /no-store/i);
    assert.match(res.headers.get('vary') || '', /Authorization/i);

    const text = await res.text();
    const head = text.trimStart().toLowerCase();
    assert.equal(head.startsWith('<!doctype html'), false);
    assert.equal(head.startsWith('<html'), false);
    assert.equal(text.includes('#include <Trade\\Trade.mqh>'), true);
    assert.equal(text.includes('CABNEXA_Connector.mq5'), true);
    assert.equal(text, expected);

    const ownerUser = gw.verifyWorkspaceToken(session.sessionToken);
    const logs = gw.listAudit(ownerUser, 20);
    const entry = logs.find((l) => l.event === 'CONNECTOR_DOWNLOADED');
    assert.ok(entry);
    assert.equal(entry.userId, 'usr_owner_dl');
    assert.equal(entry.message.includes(session.sessionToken), false);
  });

  it('allows an authenticated TRADER session to download MT5 and MT4 connectors', async () => {
    const trader = gw.issueWorkspaceSession({ userId: 'usr_trader_dl', role: 'TRADER' });

    const resMt5 = await fetch(`${baseUrl}/api/mt5/connector/download`, {
      headers: { Authorization: `Bearer ${trader.sessionToken}` }
    });
    assert.equal(resMt5.status, 200);
    assert.equal(resMt5.headers.get('content-disposition'), 'attachment; filename="CABNEXA_Connector.mq5"');

    const resMt4 = await fetch(`${baseUrl}/api/universal/mt4/download`, {
      headers: { Authorization: `Bearer ${trader.sessionToken}` }
    });
    assert.equal(resMt4.status, 200);
    assert.equal(resMt4.headers.get('content-disposition'), 'attachment; filename="CABNEXA_MT4_Connector.mq4"');
    const mt4Expected = fs.readFileSync(path.resolve(process.cwd(), 'mql4', 'CABNEXA_MT4_Connector.mq4'), 'utf8');
    assert.equal(await resMt4.text(), mt4Expected);
  });
});
