import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCTraderBotOrderLabel, resolveCTraderBotAttribution } from './ctraderPositionAttribution.ts';

test('builds a stable broker-safe bot label without exposing the strategy ID', () => {
  const label = buildCTraderBotOrderLabel('strategy-1');
  assert.ok(label);
  assert.equal(label, buildCTraderBotOrderLabel('strategy-1'));
  assert.equal(label?.length, 32);
  assert.ok(label?.startsWith('ALG-BOT-'));
  assert.equal(label?.includes('strategy-1'), false);
});

test('rejects malformed strategy IDs when building broker labels', () => {
  assert.equal(buildCTraderBotOrderLabel(''), null);
  assert.equal(buildCTraderBotOrderLabel('contains spaces'), null);
  assert.equal(buildCTraderBotOrderLabel('x'.repeat(101)), null);
});

test('attributes only an exact generated broker label to a registered strategy ID', () => {
  const label = buildCTraderBotOrderLabel('strategy-1')!;
  assert.deepEqual(resolveCTraderBotAttribution(label, ['strategy-1', 'strategy-2']), {
    strategyId: 'strategy-1',
    status: 'MATCHED'
  });
  assert.deepEqual(resolveCTraderBotAttribution('ALG-BOT-strategy-1', ['strategy-1']), {
    strategyId: null,
    status: 'UNATTRIBUTED'
  });
  assert.deepEqual(resolveCTraderBotAttribution(label, ['strategy-2']), {
    strategyId: null,
    status: 'UNATTRIBUTED'
  });
});

test('does not infer attribution from a comment or an absent label', () => {
  assert.deepEqual(resolveCTraderBotAttribution(null, ['strategy-1']), {
    strategyId: null,
    status: 'UNATTRIBUTED'
  });
});


test('fails closed for malformed attribution labels or strategy registries', () => {
  const label = buildCTraderBotOrderLabel('strategy-1')!;
  assert.deepEqual(resolveCTraderBotAttribution({ value: label }, ['strategy-1']), {
    strategyId: null,
    status: 'UNATTRIBUTED'
  });
  assert.deepEqual(resolveCTraderBotAttribution(label, null), {
    strategyId: null,
    status: 'UNATTRIBUTED'
  });
  assert.deepEqual(resolveCTraderBotAttribution(label, { strategyId: 'strategy-1' }), {
    strategyId: null,
    status: 'UNATTRIBUTED'
  });
  assert.deepEqual(resolveCTraderBotAttribution('ALG-BOT-not-a-digest', ['strategy-1']), {
    strategyId: null,
    status: 'UNATTRIBUTED'
  });
});
