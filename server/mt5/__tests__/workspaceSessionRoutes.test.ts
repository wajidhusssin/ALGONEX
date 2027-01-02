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


test('UI WebSocket authenticates with a first frame and never places the bearer token in its URL', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-ui-ws-auth-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const app = express();
  const server = app.listen(0, '127.0.0.1');
  gateway.attachWebSockets(server);
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const session = gateway.issueWorkspaceSession({ userId: 'usr_ws_test', ipAddress: '127.0.0.1' });
    const socketUrl = 'ws://127.0.0.1:' + address.port + '/ws/ui';
    assert.equal(new URL(socketUrl).search, '');

    const ws = new (await import('ws')).WebSocket(socketUrl);
    const snapshotPromise = new Promise<any>((resolve, reject) => {
      ws.once('error', reject);
      ws.once('message', (data) => resolve(JSON.parse(data.toString('utf8'))));
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    ws.send(JSON.stringify({ type: 'auth', accessToken: session.sessionToken }));
    const snapshot = await snapshotPromise;
    assert.equal(snapshot.type, 'gateway.snapshot');
    assert.ok(snapshot.data);
    const socketClosed = new Promise<void>((resolve) => ws.once('close', () => resolve()));
    ws.close();
    await socketClosed;
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('UI WebSocket rejects malformed first-frame authentication', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-ui-ws-invalid-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const app = express();
  const server = app.listen(0, '127.0.0.1');
  gateway.attachWebSockets(server);
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const { WebSocket } = await import('ws');
    const ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/ui');
    await new Promise<void>((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)));
    ws.send(JSON.stringify({ type: 'snapshot.request' }));
    assert.equal(await closed, 4001);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});
