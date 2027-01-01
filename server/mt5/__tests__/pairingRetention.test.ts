import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MT5GatewayService } from '../gateway.ts';

test('pairing creation prunes expired used and unused codes after the diagnostic retention window', () => {
  let now = Date.UTC(2027, 0, 2, 12, 0, 0);
  const dataDirPromise = mkdtemp(path.join(tmpdir(), 'algonex-pairing-retention-'));
  return dataDirPromise.then(async (dataDir) => {
    const gateway = new MT5GatewayService({ dataDir, now: () => now, enableSweepTimer: false });
    try {
      const issued = gateway.issueWorkspaceSession({ userId: 'usr_pairing_retention', role: 'TRADER', ipAddress: '127.0.0.1' });
      const user = gateway.verifyWorkspaceToken(issued.sessionToken, '127.0.0.1');
      gateway.createPairingCode(user, 'Expired unused code');
      assert.equal(gateway.store.getPairings().length, 1);

      // Move beyond the five-minute pairing lifetime plus the one-hour diagnostic retention.
      now += 2 * 60 * 60 * 1000;
      gateway.createPairingCode(user, 'Current code');

      const retained = gateway.store.getPairings();
      assert.equal(retained.length, 1);
      assert.equal(retained[0].label, 'Current code');
      assert.ok(Date.parse(retained[0].expiresAtUtc) > now);
    } finally {
      gateway.destroy();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});
