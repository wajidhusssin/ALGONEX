import test from 'node:test';
import assert from 'node:assert/strict';
import { assessStrategyReadiness } from './strategyReadiness.ts';

const completeLooking = {
  instrument: 'EURUSD',
  timeframe: 'M15',
  description: [
    'STOP LOSS: 20 pips below entry',
    'TAKE PROFIT: 40 pips from entry',
    'POSITION SIZING: Fixed fractional risk, size calculated from stop distance',
    'RISK CONTROLS: 1% max risk per trade; stop after 3% daily loss; 8% max drawdown'
  ].join('\\n'),
  rules: { entry: [{ indicator: 'Close above previous high' }], exit: [{ indicator: 'Close below previous low' }], riskPercent: 1 }
};

test('incomplete strategy lists missing essential rules and controls', () => {
  const report = assessStrategyReadiness({ instrument: 'Not specified', timeframe: 'Not specified', description: '', rules: { entry: [], exit: [], riskPercent: 1 } });
  assert.equal(report.status, 'INCOMPLETE');
  assert.ok(report.missingRequirements.length >= 8);
  assert.equal(report.eligibleForBacktest, false);
  assert.equal(report.executionEnabled, false);
});

test('explicitly defined strategy fields pass completeness screen but remain unapproved', () => {
  const report = assessStrategyReadiness(completeLooking);
  assert.equal(report.status, 'RULES_REVIEW_REQUIRED');
  assert.deepEqual(report.missingRequirements, []);
  assert.equal(report.eligibleForBacktest, false);
  assert.equal(report.executionEnabled, false);
});

test('unsupported timeframe and source condition without evidence are blocked', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    timeframe: 'TICK',
    executionSpec: { entryConditions: [{ kind: 'BOS_UP', provenance: 'SOURCE' }], exitConditions: [] }
  });
  assert.equal(report.status, 'INCOMPLETE');
  assert.ok(report.missingRequirements.some(x => x.includes('timeframe')));
  assert.ok(report.missingRequirements.some(x => x.includes('evidence reference')));
});

test('unknown structured condition is explicitly flagged', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'MAGIC_SIGNAL', provenance: 'MANUAL' }], exitConditions: [] }
  });
  assert.ok(report.unsupportedRules.some(x => x.includes('MAGIC_SIGNAL')));
  assert.equal(report.executionEnabled, false);
});
