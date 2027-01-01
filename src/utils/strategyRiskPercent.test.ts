import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStrategyRiskPercent } from './strategyRiskPercent.ts';

test('accepts risk ceilings within the explicit supported range', () => {
  assert.equal(parseStrategyRiskPercent('0.1'), 0.1);
  assert.equal(parseStrategyRiskPercent('1'), 1);
  assert.equal(parseStrategyRiskPercent('2'), 2);
});

test('rejects blank, malformed, non-finite and out-of-range risk values', () => {
  for (const value of ['', ' ', 'abc', '0', '0.09', '2.01', '-1', 'Infinity', 'NaN']) {
    assert.throws(() => parseStrategyRiskPercent(value), /0.1% to 2%/);
  }
});
