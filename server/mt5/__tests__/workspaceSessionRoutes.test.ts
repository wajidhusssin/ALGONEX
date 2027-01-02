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


test('UI WebSocket rejects cross-origin upgrades before completing the handshake', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-ui-ws-origin-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const server = express().listen(0, '127.0.0.1');
  gateway.attachWebSockets(server);
  let ws: import('ws').WebSocket | undefined;
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const { WebSocket } = await import('ws');
    ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/ui', {
      headers: { Origin: 'https://attacker.example' }
    });
    const status = await new Promise<number>((resolve, reject) => {
      ws!.once('unexpected-response', (_request, response) => resolve(response.statusCode ?? 0));
      ws!.once('error', reject);
    });
    assert.equal(status, 403);
  } finally {
    if (ws && ws.readyState !== 3) ws.terminate();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('UI WebSocket rejects malformed Origin headers before completing the handshake', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-ui-ws-origin-invalid-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const server = express().listen(0, '127.0.0.1');
  gateway.attachWebSockets(server);
  let ws: import('ws').WebSocket | undefined;
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const { WebSocket } = await import('ws');
    ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/ui', {
      headers: { Origin: 'not-a-valid-origin' }
    });
    const status = await new Promise<number>((resolve, reject) => {
      ws!.once('unexpected-response', (_request, response) => resolve(response.statusCode ?? 0));
      ws!.once('error', reject);
    });
    assert.equal(status, 403);
  } finally {
    if (ws && ws.readyState !== 3) ws.terminate();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});


test('UI WebSocket accepts a matching browser Origin', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-ui-ws-same-origin-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const server = express().listen(0, '127.0.0.1');
  gateway.attachWebSockets(server);
  let ws: import('ws').WebSocket | undefined;
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const session = gateway.issueWorkspaceSession({ userId: 'usr_same_origin', ipAddress: '127.0.0.1' });
    const { WebSocket } = await import('ws');
    ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/ui', {
      headers: { Origin: 'http://127.0.0.1:' + address.port }
    });
    await new Promise<void>((resolve, reject) => {
      ws!.once('open', resolve);
      ws!.once('error', reject);
    });
    const snapshotPromise = new Promise<any>((resolve, reject) => {
      ws!.once('message', (data) => resolve(JSON.parse(data.toString('utf8'))));
      ws!.once('error', reject);
    });
    ws.send(JSON.stringify({ type: 'auth', accessToken: session.sessionToken }));
    const snapshot = await snapshotPromise;
    assert.equal(snapshot.type, 'gateway.snapshot');
  } finally {
    if (ws && ws.readyState !== 3) ws.terminate();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});


test('UI WebSocket rejects Origin values containing URL paths or query strings', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'algonex-ui-ws-origin-url-'));
  const gateway = new MT5GatewayService({ dataDir, enableSweepTimer: false });
  const server = express().listen(0, '127.0.0.1');
  gateway.attachWebSockets(server);
  let ws: import('ws').WebSocket | undefined;
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const { WebSocket } = await import('ws');
    ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/ui', {
      headers: { Origin: 'http://127.0.0.1:' + address.port + '/unexpected?x=1' }
    });
    const status = await new Promise<number>((resolve, reject) => {
      ws!.once('unexpected-response', (_request, response) => resolve(response.statusCode ?? 0));
      ws!.once('error', reject);
    });
    assert.equal(status, 403);
  } finally {
    if (ws && ws.readyState !== 3) ws.terminate();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    gateway.destroy();
    await rm(dataDir, { recursive: true, force: true });
  }
});
