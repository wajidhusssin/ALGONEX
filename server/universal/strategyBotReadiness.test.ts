import test from 'node:test';
import assert from 'node:assert/strict';
import { createApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';
import { assessStrategyReadiness } from './strategyReadiness.ts';
import { assessStrategyBotReadiness } from './strategyBotReadiness.ts';

const settings = {
  riskMode: 'MANUAL',
  manualRiskPerTradePercent: 0.5,
  maxRiskPerTradePercent: 1,
  dailyLossLimitPercent: 2,
  maxDrawdownPercent: 5,
  maxOpenPositions: 1,
  executionTimeframe: 'M15',
  takeProfitMode: 'AUTO',
  autoRiskRewardRatio: 2,
  manualStopLossPips: 20,
  manualTakeProfitPips: null
};

const strategy = {
  id: 'strategy-ready-1',
  name: 'EURUSD breakout',
  state: 'Draft',
  instrument: 'EURUSD',
  timeframe: 'M15',
  description: [
    'STOP LOSS: 20 pips below entry',
    'TAKE PROFIT: 40 pips from entry',
    'POSITION SIZING: Fixed fractional risk using stop distance',
    'RISK CONTROLS: 0.5% risk per trade; 2% daily loss; 5% drawdown'
  ].join('\n'),
  rules: {
    entry: [{ indicator: 'Close above previous high' }],
    exit: [{ indicator: 'Close below previous low' }],
    riskPercent: 0.5
  },
  botSettings: settings,
  executionSpec: {
    entryConditions: [{ kind: 'CLOSE_ABOVE_PREVIOUS_HIGH', side: 'LONG', provenance: 'MANUAL' }],
    exitConditions: [{ kind: 'CLOSE_BELOW_PREVIOUS_LOW', side: 'LONG', provenance: 'MANUAL' }],
    entryMatchMode: 'ALL',
    exitMatchMode: 'ALL'
  }
};

const broker = {
  accountConnected: true,
  accountFresh: true,
  symbolMapped: true,
  symbolMetadataFresh: true,
  quoteFresh: true,
  historyReady: true,
  portfolioRiskReady: true
};

function approvedSnapshot() {
  const readiness = assessStrategyReadiness(strategy);
  assert.equal(readiness.status, 'RULES_REVIEW_REQUIRED');
  const result = createApprovedStrategySnapshot({
    strategy,
    ownerUserId: 'owner-1',
    approvedByOwner: true,
    approvedAtUtc: '2027-01-02T12:00:00.000Z',
    readinessStatus: readiness.status
  });
  assert.equal(result.ready, true);
  if (!result.ready) throw new Error('Test fixture approval failed');
  return result.snapshot;
}

test('integrates strategy, owner approval and broker checks into a read-only preflight', () => {
  const snapshot = approvedSnapshot();
  const result = assessStrategyBotReadiness({
    strategy,
    ownerUserId: 'owner-1',
    snapshotId: snapshot.snapshotId,
    approvedSnapshot: snapshot,
    broker,
    worker: { workerEnabled: false, nowMs: 1_000_000 }
  });
  assert.equal(result.status, 'PREFLIGHT_READY');
  assert.equal(result.preflightReady, true);
  assert.equal(result.checks.approvedSnapshotBound, true);
  assert.equal(result.checks.workerHealth, 'DORMANT');
  assert.equal(result.jobStagingEnabled, false);
  assert.equal(result.schedulerEnabled, false);
  assert.equal(result.backtestingEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('missing broker freshness and symbol checks produce specific blockers', () => {
  const snapshot = approvedSnapshot();
  const result = assessStrategyBotReadiness({
    strategy,
    ownerUserId: 'owner-1',
    snapshotId: snapshot.snapshotId,
    approvedSnapshot: snapshot,
    broker: { ...broker, accountFresh: false, symbolMetadataFresh: false, quoteFresh: false }
  });
  assert.equal(result.preflightReady, false);
  assert.ok(result.blockers.includes('Broker account state is missing or stale.'));
  assert.ok(result.blockers.includes('Broker symbol metadata is missing or stale.'));
  assert.ok(result.blockers.includes('A fresh broker quote is unavailable.'));
});

test('tampered or cross-owner approval blocks preflight', () => {
  const snapshot = structuredClone(approvedSnapshot());
  snapshot.strategy.name = 'Tampered';
  const result = assessStrategyBotReadiness({
    strategy,
    ownerUserId: 'other-owner',
    snapshotId: snapshot.snapshotId,
    approvedSnapshot: snapshot,
    broker
  });
  assert.equal(result.preflightReady, false);
  assert.ok(result.blockers.some(message => message.includes('Approved snapshot integrity failed')));
  assert.equal(result.executionEnabled, false);
});

test('unapproved strategy and incomplete rules remain blocked even with healthy broker data', () => {
  const snapshot = approvedSnapshot();
  const incomplete = { ...strategy, state: 'REAL Running', rules: { riskPercent: 0.5 } };
  const result = assessStrategyBotReadiness({
    strategy: incomplete,
    ownerUserId: 'owner-1',
    snapshotId: snapshot.snapshotId,
    approvedSnapshot: snapshot,
    broker
  });
  assert.equal(result.preflightReady, false);
  assert.ok(result.blockers.some(message => message.includes('not eligible for a bot runtime')));
  assert.equal(result.jobStagingEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('malformed preflight requests fail closed without throwing', () => {
  const result = assessStrategyBotReadiness(null as never);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.preflightReady, false);
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.jobStagingEnabled, false);
  assert.equal(result.executionEnabled, false);
});

test('active or stale worker metadata blocks preflight while execution remains disabled', () => {
  const snapshot = approvedSnapshot();
  const active = assessStrategyBotReadiness({
    strategy,
    ownerUserId: 'owner-1',
    snapshotId: snapshot.snapshotId,
    approvedSnapshot: snapshot,
    broker,
    worker: { workerEnabled: true, heartbeatAt: '2027-01-02T12:00:00.000Z', nowMs: Date.parse('2027-01-02T12:00:10.000Z') }
  });
  assert.equal(active.preflightReady, false);
  assert.equal(active.checks.workerHealth, 'HEALTHY');
  assert.ok(active.blockers.some(message => message.includes('Worker runtime must remain dormant')));
  assert.equal(active.workerRuntimeEnabled, false);
  assert.equal(active.executionEnabled, false);

  const stale = assessStrategyBotReadiness({
    strategy,
    ownerUserId: 'owner-1',
    snapshotId: snapshot.snapshotId,
    approvedSnapshot: snapshot,
    broker,
    worker: { workerEnabled: true, heartbeatAt: '2027-01-02T11:00:00.000Z', nowMs: Date.parse('2027-01-02T12:00:10.000Z') }
  });
  assert.equal(stale.preflightReady, false);
  assert.equal(stale.checks.workerHealth, 'STALE');
  assert.ok(stale.blockers.some(message => message.includes('Worker runtime must remain dormant')));
});


test('portfolio risk verification is a mandatory preflight gate', () => {
  const snapshot = approvedSnapshot();
  const result = assessStrategyBotReadiness({
    strategy,
    ownerUserId: 'owner-1',
    snapshotId: snapshot.snapshotId,
    approvedSnapshot: snapshot,
    broker: { ...broker, portfolioRiskReady: false }
  });
  assert.equal(result.preflightReady, false);
  assert.equal(result.checks.portfolioRiskReady, false);
  assert.ok(result.blockers.includes('Account capital or existing-position portfolio risk could not be verified within the strategy risk limits.'));
  assert.equal(result.executionEnabled, false);
});

test('unverified broker evidence always blocks server preflight while preserving all runtime safety gates', () => {
  const snapshot = approvedSnapshot();
  const result = assessStrategyBotReadiness({
    strategy,
    ownerUserId: 'owner-1',
    snapshotId: snapshot.snapshotId,
    approvedSnapshot: snapshot,
    broker: {
      accountConnected: false,
      accountFresh: false,
      symbolMapped: false,
      symbolMetadataFresh: false,
      quoteFresh: false,
      historyReady: false,
      portfolioRiskReady: false
    },
    worker: { workerEnabled: false, pauseRequested: false, nowMs: 1_000_000 }
  });
  assert.equal(result.preflightReady, false);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.checks.brokerAccountConnected, false);
  assert.equal(result.checks.quoteFresh, false);
  assert.equal(result.checks.portfolioRiskReady, false);
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.jobStagingEnabled, false);
  assert.equal(result.schedulerEnabled, false);
  assert.equal(result.backtestingEnabled, false);
  assert.equal(result.executionEnabled, false);
});
