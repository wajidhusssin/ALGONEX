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
  const result = validateBacktestCostAssumptions(valid, { nowMs: Date.parse('2027-01-01T13:00:00.000Z') });
  assert.equal(result.ready, true);
  assert.equal(result.assumptions?.commissionBasis, 'ROUND_TURN');
  assert.equal(result.assumptions?.provenance, 'OWNER_ATTESTED_NOT_INDEPENDENTLY_VERIFIED');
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
  }, { nowMs: Date.parse('2027-01-01T13:00:00.000Z') });
  assert.equal(result.ready, true);
});


test('rejects future and stale cost assumptions using a deterministic clock', () => {
  const nowMs = Date.parse('2027-01-01T13:00:00.000Z');
  const future = validateBacktestCostAssumptions({ ...valid, observedAtUtc: '2027-01-01T13:01:00.000Z' }, { nowMs });
  assert.equal(future.ready, false);
  assert.ok(future.missing.some(item => item.includes('future')));
  const stale = validateBacktestCostAssumptions({ ...valid, observedAtUtc: '2026-12-30T12:00:00.000Z' }, { nowMs });
  assert.equal(stale.ready, false);
  assert.ok(stale.missing.some(item => item.includes('stale')));
});

test('requires commission currency to match the account currency when supplied', () => {
  const mismatch = validateBacktestCostAssumptions(valid, { nowMs: Date.parse('2027-01-01T13:00:00.000Z'), accountCurrency: 'EUR' });
  assert.equal(mismatch.ready, false);
  assert.ok(mismatch.missing.includes('commissionCurrency must match the account currency'));
  const match = validateBacktestCostAssumptions(valid, { nowMs: Date.parse('2027-01-01T13:00:00.000Z'), accountCurrency: 'USD' });
  assert.equal(match.ready, true);
});


test('rejects non-canonical UTC timestamps and impossible calendar dates', () => {
  for (const observedAtUtc of [
    '2027-01-01T12:00:00Z',
    '2027-01-01T12:00:00+00:00',
    '2027-02-30T12:00:00.000Z',
    'January 1, 2027 12:00:00Z'
  ]) {
    const result = validateBacktestCostAssumptions({ ...valid, observedAtUtc });
    assert.equal(result.ready, false, observedAtUtc);
    assert.ok(result.missing.includes('observedAtUtc'));
  }
});


test('rejects malformed runtime options without throwing', () => {
  const nullOptions = validateBacktestCostAssumptions(valid, null as any);
  assert.equal(nullOptions.ready, false);
  assert.ok(nullOptions.missing.includes('validation options must be an object'));
  const arrayOptions = validateBacktestCostAssumptions(valid, [] as any);
  assert.equal(arrayOptions.ready, false);
  assert.ok(arrayOptions.missing.includes('validation options must be an object'));
});

test('rejects malformed account currency types and invalid clock values', () => {
  const invalidCurrency = validateBacktestCostAssumptions(valid, { accountCurrency: 123 as any });
  assert.equal(invalidCurrency.ready, false);
  assert.ok(invalidCurrency.missing.includes('commissionCurrency must match the account currency'));
  const invalidClock = validateBacktestCostAssumptions(valid, { nowMs: Number.POSITIVE_INFINITY });
  assert.equal(invalidClock.ready, false);
  assert.ok(invalidClock.missing.some(item => item.includes('clock and age limit')));
  const fractionalClock = validateBacktestCostAssumptions(valid, { nowMs: 1.5 });
  assert.equal(fractionalClock.ready, false);
});

test('rejects array-shaped cost assumptions', () => {
  const result = validateBacktestCostAssumptions([] as any);
  assert.equal(result.ready, false);
  assert.ok(result.missing.includes('cost assumptions must be an object'));
});
