import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBacktestCostAssumptions } from './backtestCostAssumptions.ts';

const valid = {
  spreadPips: 1.2,
  commissionPerLot: 7,
  commissionCurrency: 'USD',
  commissionBasis: 'ROUND_TURN',
  slippagePips: 0.3,
  source: 'Broker account specification',
  observedAtUtc: '2027-01-01T12:00:00.000Z',
  approvedByOwner: true
};

test('accepts complete explicit owner-approved cost assumptions', () => {
  const result = validateBacktestCostAssumptions(valid);
  assert.equal(result.ready, true);
  assert.equal(result.assumptions?.commissionBasis, 'ROUND_TURN');
  assert.equal(result.executionEnabled, false);
  assert.equal(result.backtestingEnabled, false);
});
test('does not silently fill missing costs with zero', () => {
  const result = validateBacktestCostAssumptions({ approvedByOwner: true });
  assert.equal(result.ready, false);
  assert.ok(result.missing.includes('spreadPips'));
  assert.ok(result.missing.includes('commissionPerLot'));
  assert.ok(result.missing.includes('slippagePips'));
  assert.equal(result.assumptions, null);
});
test('rejects negative and non-finite cost values', () => {
  const result = validateBacktestCostAssumptions({
    ...valid, spreadPips: -1, commissionPerLot: Infinity, slippagePips: NaN
  });
  assert.equal(result.ready, false);
});
test('requires an explicit commission basis and ISO currency code', () => {
  const result = validateBacktestCostAssumptions({
    ...valid, commissionBasis: 'UNKNOWN', commissionCurrency: 'US'
  });
  assert.equal(result.ready, false);
  assert.ok(result.missing.includes('commissionBasis'));
  assert.ok(result.missing.includes('commissionCurrency'));
});
test('requires an owner approval and timestamped source', () => {
  const result = validateBacktestCostAssumptions({
    ...valid, approvedByOwner: false, source: '', observedAtUtc: 'yesterday'
  });
  assert.equal(result.ready, false);
  assert.ok(result.missing.includes('approvedByOwner'));
  assert.ok(result.missing.includes('source'));
  assert.ok(result.missing.includes('observedAtUtc'));
});
test('accepts explicitly verified zero costs but never invents them', () => {
  const result = validateBacktestCostAssumptions({
    ...valid, spreadPips: 0, commissionPerLot: 0, slippagePips: 0
  });
  assert.equal(result.ready, true);
});
