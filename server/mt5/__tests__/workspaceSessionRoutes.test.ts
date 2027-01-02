import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { once } from 'node:events';
import { MT5GatewayService } from '../gateway.ts';
import { createMT5Router } from '../routes.ts';

test('public workspace session endpoint always issues isolated TRADER identities', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-workspace-session-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const app = express();
  app.use(express.json());
  app.use(createMT5Router(gateway, {
    getOwnerPasswordHash: async () => '',
    setOwnerPasswordHash: async () => undefined
  }));
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const endpoint = 'http://127.0.0.1:' + address.port + '/auth/session';
    const issueSession = async () => {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          displayName: 'Guest trader',
          role: 'OWNER',
          userId: 'usr_owner_primary'
        })
      });
      assert.equal(response.status, 200);
      return response.json() as Promise<{ sessionToken: string; userId: string; role: string }>;
    };

    const [first, second] = await Promise.all([issueSession(), issueSession()]);
    assert.equal(first.role, 'TRADER');
    assert.equal(second.role, 'TRADER');
    assert.match(first.userId, /^usr_trader_[0-9a-f-]{36}$/i);
    assert.match(second.userId, /^usr_trader_[0-9a-f-]{36}$/i);
    assert.notEqual(first.userId, second.userId);

    const firstSession = gateway.verifyWorkspaceToken(first.sessionToken, '127.0.0.1');
    const secondSession = gateway.verifyWorkspaceToken(second.sessionToken, '127.0.0.1');
    assert.equal(firstSession.role, 'TRADER');
    assert.equal(secondSession.role, 'TRADER');
    assert.notEqual(firstSession.userId, secondSession.userId);
    assert.notEqual(firstSession.userId, 'usr_owner_primary');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});


test('MT5 terminal WebSocket closes clients that do not authenticate within the deadline', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-mt5-ws-timeout-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const app = express();
  const server = app.listen(0, '127.0.0.1');
  gateway.attachWebSockets(server);
  let ws: InstanceType<(typeof import('ws'))['WebSocket']> | undefined;
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const { WebSocket } = await import('ws');
    ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/mt5');
    await new Promise<void>((resolve, reject) => {
      ws!.once('open', resolve);
      ws!.once('error', reject);
    });
    const closeCode = new Promise<number>((resolve) => ws!.once('close', (code) => resolve(code)));
    assert.equal(await closeCode, 4001);
  } finally {
    if (ws && ws.readyState !== ws.CLOSED) ws.terminate();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('MT5 terminal WebSocket rejects malformed or invalid first-frame authentication', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-mt5-ws-invalid-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const app = express();
  const server = app.listen(0, '127.0.0.1');
  gateway.attachWebSockets(server);
  let ws: InstanceType<(typeof import('ws'))['WebSocket']> | undefined;
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const { WebSocket } = await import('ws');
    ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/mt5');
    await new Promise<void>((resolve, reject) => {
      ws!.once('open', resolve);
      ws!.once('error', reject);
    });
    const closeCode = new Promise<number>((resolve) => ws!.once('close', (code) => resolve(code)));
    ws.send(JSON.stringify({ type: 'auth', accessToken: 'not-a-valid-token-value' }));
    assert.equal(await closeCode, 4001);
  } finally {
    if (ws && ws.readyState !== ws.CLOSED) ws.terminate();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});
