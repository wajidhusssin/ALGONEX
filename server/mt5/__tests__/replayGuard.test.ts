import test from 'node:test';
import assert from 'node:assert/strict';
import { ReplayGuard } from '../crypto.ts';

test('replay guard records unique messages within the configured scope', () => {
  const guard = new ReplayGuard(10, 1000);
  assert.deepEqual(guard.checkAndRecord('terminal-a', 'message-1', new Date(1000).toISOString(), 1000), { ok: true });
  assert.equal(guard.checkAndRecord('terminal-a', 'message-1', new Date(1000).toISOString(), 1000).ok, false);
  assert.deepEqual(guard.checkAndRecord('terminal-b', 'message-1', new Date(1000).toISOString(), 1000), { ok: true });
});

test('replay guard rejects malformed and oversized runtime inputs without recording them', () => {
  const guard = new ReplayGuard(10, 1000);
  const timestamp = new Date(1000).toISOString();
  const invalid: Array<[string, string, string, number]> = [
    ['', 'id', timestamp, 1000],
    ['x'.repeat(257), 'id', timestamp, 1000],
    ['scope', '', timestamp, 1000],
    ['scope', 'x'.repeat(257), timestamp, 1000],
    ['scope', 'id', '', 1000],
    ['scope', 'id', 'x'.repeat(65), 1000],
    ['scope', 'id', timestamp, -1],
    ['scope', 'id', timestamp, 1.5],
    ['scope', 'id', timestamp, Number.POSITIVE_INFINITY],
    ['scope', 'id', timestamp, Number.MAX_SAFE_INTEGER]
  ];
  for (const args of invalid) assert.equal(guard.checkAndRecord(...args).ok, false);
  assert.deepEqual(guard.checkAndRecord('scope', 'id', timestamp, 1000), { ok: true });
});

test('replay guard validates constructor capacity and time window bounds', () => {
  assert.throws(() => new ReplayGuard(0, 1000), /capacity/);
  assert.throws(() => new ReplayGuard(1.5, 1000), /capacity/);
  assert.throws(() => new ReplayGuard(1_000_001, 1000), /capacity/);
  assert.throws(() => new ReplayGuard(10, 0), /window/);
  assert.throws(() => new ReplayGuard(10, 24 * 60 * 60 * 1000 + 1), /window/);
});
