import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicTraderUserId } from '../workspaceIdentity.ts';

test('public trader sessions receive distinct tenant identities', () => {
  const first = createPublicTraderUserId();
  const second = createPublicTraderUserId();
  assert.match(first, /^usr_trader_[0-9a-f-]{36}$/i);
  assert.match(second, /^usr_trader_[0-9a-f-]{36}$/i);
  assert.notEqual(first, second);
});
