import test from 'node:test';
import assert from 'node:assert/strict';
import { createOwnerApprovedBacktestCostRecord, verifyOwnerApprovedBacktestCostRecord } from './backtestCostRecord.ts';

const nowMs = Date.parse('2027-01-01T12:00:00.000Z');
const input = {
  ownerUserId: 'owner-1', accountId: '12345', environment: 'DEMO' as const,
  symbol: 'EURUSD', accountCurrency: 'USD', confirmApproval: true, nowMs,
  costs: { spreadPips: 0.2, commissionPerLot: 3, commissionCurrency: 'USD', commissionBasis: 'ROUND_TURN', slippagePips: 0.1, source: 'Broker tariff checked manually', observedAtUtc: '2027-01-01T11:00:00.000Z' }
};
const expected = { ownerUserId: 'owner-1', accountId: '12345', environment: 'DEMO' as const, symbol: 'EURUSD', accountCurrency: 'USD', nowMs };

test('creates an auditable Owner-approved cost record only after explicit confirmation', () => {
  const result = createOwnerApprovedBacktestCostRecord(input);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.record.approvedBy, 'owner-1');
    assert.equal(verifyOwnerApprovedBacktestCostRecord(result.record, expected).valid, true);
  }
});

test('rejects unconfirmed, stale, future-dated and malformed assumptions', () => {
  assert.equal(createOwnerApprovedBacktestCostRecord({ ...input, confirmApproval: false }).ready, false);
  assert.equal(createOwnerApprovedBacktestCostRecord({ ...input, accountCurrency: 'EUR' }).ready, false);
  assert.equal(createOwnerApprovedBacktestCostRecord({ ...input, costs: { ...input.costs, observedAtUtc: '2026-12-30T00:00:00.000Z' } }).ready, false);
  assert.equal(createOwnerApprovedBacktestCostRecord({ ...input, costs: { ...input.costs, observedAtUtc: '2027-01-02T00:00:00.000Z' } }).ready, false);
  assert.equal(createOwnerApprovedBacktestCostRecord({ ...input, costs: { ...input.costs, spreadPips: -1 } }).ready, false);
});

test('rejects owner, account, symbol, environment and account-currency mismatches', () => {
  const result = createOwnerApprovedBacktestCostRecord(input);
  assert.equal(result.ready, true);
  if (!result.ready) return;
  assert.equal(verifyOwnerApprovedBacktestCostRecord(result.record, { ...expected, ownerUserId: 'other' }).valid, false);
  assert.equal(verifyOwnerApprovedBacktestCostRecord(result.record, { ...expected, accountId: '999' }).valid, false);
  assert.equal(verifyOwnerApprovedBacktestCostRecord(result.record, { ...expected, symbol: 'GBPUSD' }).valid, false);
  assert.equal(verifyOwnerApprovedBacktestCostRecord(result.record, { ...expected, environment: 'REAL' }).valid, false);
  assert.equal(verifyOwnerApprovedBacktestCostRecord(result.record, { ...expected, accountCurrency: 'EUR' }).valid, false);
});


test('compares observed median and P90 spread against the owner-approved fixed assumption', () => {
  const result = compareObservedSpreadWithApprovedAssumption({ median: 0.8, p90: 1.4 }, 1);
  assert.equal(result.medianExceedsApproved, false);
  assert.equal(result.p90ExceedsApproved, true);
  assert.equal(result.ownerApprovedSpreadPips, 1);
  assert.equal(result.comparisonBasis, 'HISTORICAL_OBSERVED_QUOTES_VS_OWNER_ATTESTED_FIXED_ASSUMPTION');
});

test('rejects malformed spread comparison values', () => {
  const { compareObservedSpreadWithApprovedAssumption } = require('./backtestCostRecord.ts');
  assert.throws(() => compareObservedSpreadWithApprovedAssumption({ median: -1, p90: 1 }, 1), /values are invalid/);
  assert.throws(() => compareObservedSpreadWithApprovedAssumption({ median: 1, p90: 0.5 }, 1), /values are invalid/);
  assert.throws(() => compareObservedSpreadWithApprovedAssumption({ median: 1, p90: 2 }, -1), /values are invalid/);
});
