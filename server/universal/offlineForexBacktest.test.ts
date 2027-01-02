import test from 'node:test';
import assert from 'node:assert/strict';
import { createApprovedStrategySnapshot } from './approvedStrategySnapshot.ts';
import { runOfflineForexBacktest } from './offlineForexBacktest.ts';

const nowMs = Date.parse('2027-01-01T12:00:00.000Z');
const strategy = {
  id: 's1', name: 'Close breakout', state: 'Draft', instrument: 'EURUSD', timeframe: 'M5',
  description: 'STOP LOSS: 2 pips\nTAKE PROFIT: 4 pips\nPOSITION SIZING: Fixed fractional\nRISK CONTROLS: Daily stop 2%, max drawdown 5%',
  rules: { entry: [{ indicator: 'Close above previous high' }], exit: [{ indicator: 'Close below previous low' }], riskPercent: 0.5 },
  botSettings: { riskMode: 'MANUAL', manualRiskPerTradePercent: 0.5, maxRiskPerTradePercent: 1, dailyLossLimitPercent: 2, maxDrawdownPercent: 5, maxOpenPositions: 1, executionTimeframe: 'M5', takeProfitMode: 'AUTO', autoRiskRewardRatio: 2, manualStopLossPips: 2, manualTakeProfitPips: null },
  executionSpec: { version: 1, status: 'INCOMPLETE', entryConditions: [{ id: 'e1', kind: 'CLOSE_ABOVE_PREVIOUS_HIGH', side: 'LONG', provenance: 'MANUAL' }], exitConditions: [{ id: 'x1', kind: 'CLOSE_BELOW_PREVIOUS_LOW', side: 'SHORT', provenance: 'MANUAL' }], entryMatchMode: 'ALL', exitMatchMode: 'ALL' },
  sourceEvidence: []
};
const snapshotResult = createApprovedStrategySnapshot({ strategy, ownerUserId: 'owner-1', approvedByOwner: true, approvedAtUtc: '2027-01-01T10:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED' });
const history = {
  source: 'cTrader Open API', environment: 'DEMO', symbol: 'EURUSD', instrumentType: 'FOREX', timeframe: 'M5',
  historyStart: 1_735_689_600_000, historyEnd: 1_735_691_100_000, historyComplete: true,
  requestedStart: 1_735_689_600_000, requestedEnd: 1_735_691_100_000,
  candles: [
    { time: 1735689600, open: 1.1000, high: 1.1005, low: 1.0995, close: 1.1001 },
    { time: 1735689900, open: 1.1001, high: 1.1008, low: 1.1000, close: 1.1007 },
    { time: 1735690200, open: 1.1007, high: 1.1012, low: 1.1002, close: 1.1006 },
    { time: 1735690500, open: 1.1006, high: 1.1007, low: 1.1000, close: 1.1001 },
    { time: 1735690800, open: 1.1001, high: 1.1002, low: 1.0997, close: 1.0998 },
    { time: 1735691100, open: 1.0998, high: 1.1000, low: 1.0990, close: 1.0994 }
  ]
};
const costs = {
  spreadPips: 0.2, commissionPerLot: 3, commissionCurrency: 'USD',
  commissionBasis: 'ROUND_TURN', slippagePips: 0.1,
  source: 'Owner-confirmed broker cost schedule', observedAtUtc: '2027-01-01T11:00:00.000Z', approvedByOwner: true,
  provenance: 'OWNER_ATTESTED_NOT_INDEPENDENTLY_VERIFIED'
};
const metadata = {
  symbol: 'EURUSD', instrumentType: 'FOREX', accountCurrency: 'USD',
  pipSize: 0.0001, pipValuePerLot: 10,
  volumeLimits: { ready: true, minLots: 0.01, maxLots: 10, stepLots: 0.01, source: 'cTrader Open API symbol metadata', rawCents: { lotSize: 100000000, minVolume: 1000000, maxVolume: 1000000000, stepVolume: 1000000 } },
  observedAtUtc: '2027-01-01T11:00:00.000Z',
  symbolMetadataSource: 'cTrader Open API symbol metadata',
  valuationSource: 'cTrader Open API Forex valuation'
};
const input = () => ({
  snapshot: snapshotResult.ready ? snapshotResult.snapshot : null,
  ownerUserId: 'owner-1', history, costs, instrumentMetadata: metadata,
  initialCapital: 10000, initialCapitalCurrency: 'USD', nowMs
});

test('runs a deterministic Forex simulation only from approved snapshots and verified inputs', () => {
  const first = runOfflineForexBacktest(input());
  const second = runOfflineForexBacktest(input());
  assert.equal(first.ready, true, JSON.stringify(first.errors));
  assert.equal(second.ready, true);
  if (first.ready && second.ready) {
    assert.deepEqual(first.trades, second.trades);
    assert.deepEqual(first.metrics, second.metrics);
    assert.equal(first.trades[0].exitReason, 'STOP_LOSS');
    assert.equal(first.trades[0].entryTime, history.candles[2].time);
    assert.equal(first.trades[0].entryTime, first.trades[0].exitTime);
    assert.equal(first.trades[0].conservativeCollision, true);
    assert.equal(first.trades[0].volumeLots, 1.85);
    assert.ok(Math.abs(first.trades[0].slippageCost - 3.7) < 1e-8);
    assert.ok(first.trades[0].slippageCost > 0);
    assert.ok(Math.abs(first.assumptions.riskSizingDistancePips - 2.7) < 1e-8);
    assert.equal(first.assumptions.costProvenance, 'OWNER_ATTESTED_NOT_INDEPENDENTLY_VERIFIED');
    assert.equal(first.backtestingEnabled, false);
    assert.equal(first.executionEnabled, false);
  }
});

test('evaluates confirmed BOS entry rules in the offline simulator without enabling backtesting',()=>{
  const bosStrategy={
    ...strategy,
    executionSpec:{
      version:1,status:'INCOMPLETE',
      entryConditions:[{id:'bos-entry',kind:'BOS_UP',side:'LONG',provenance:'MANUAL',swingStrength:2}],
      exitConditions:[{id:'exit',kind:'CLOSE_BELOW_PREVIOUS_LOW',side:'SHORT',provenance:'MANUAL'}],
      entryMatchMode:'ALL',exitMatchMode:'ALL'
    }
  };
  const approved=createApprovedStrategySnapshot({strategy:bosStrategy,ownerUserId:'owner-1',approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(approved.ready,true);
  if(!approved.ready) return;
  const highs=[1.1010,1.1020,1.1030,1.1040,1.1050,1.1030,1.1025,1.1030,1.1040,1.1045,1.1042,1.1060,1.1061,1.1058,1.1059];
  const candles=highs.map((high,index)=>({
    time:1735689600+index*300,
    open:index===12?1.1059:high-0.0005,
    high,
    low:index===12?1.1056:high-0.0010,
    close:index===11?1.1058:high-0.0002
  }));
  const startMs=candles[0].time*1000;
  const endMs=candles[candles.length-1].time*1000;
  const base=input();
  const result=runOfflineForexBacktest({
    ...base,
    snapshot:approved.snapshot,
    history:{...history,historyStart:startMs,historyEnd:endMs,requestedStart:startMs,requestedEnd:endMs,candles}
  });
  assert.equal(result.ready,true,JSON.stringify(result.errors));
  if(result.ready){
    assert.equal(result.trades[0].entryTime,candles[12].time);
    assert.equal(result.backtestingEnabled,false);
    assert.equal(result.executionEnabled,false);
  }
});

test('resolves side-directed RSI entries in the offline simulator without enabling backtesting',()=>{
  const rsiStrategy={
    ...strategy,
    executionSpec:{
      version:1,status:'INCOMPLETE',
      entryConditions:[{id:'rsi-entry',kind:'RSI_CROSS_ABOVE',side:'LONG',provenance:'MANUAL',indicatorPeriod:2,threshold:70}],
      exitConditions:[{id:'rsi-exit',kind:'RSI_BELOW',side:'SHORT',provenance:'MANUAL',indicatorPeriod:2,threshold:30}],
      entryMatchMode:'ALL',exitMatchMode:'ALL'
    }
  };
  const approved=createApprovedStrategySnapshot({strategy:rsiStrategy,ownerUserId:'owner-1',approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(approved.ready,true);
  if(!approved.ready) return;
  const closes=[1.1000,1.1001,1.1000,1.1003,1.1002,1.1002,1.1001,1.1002];
  const candles=closes.map((close,index)=>({
    time:1735689600+index*300,
    open:index===4?1.1003:close,
    high:Math.max(close,index===4?1.1004:close+0.0001),
    low:index===4?1.1000:close-0.0001,
    close
  }));
  const startMs=candles[0].time*1000;
  const endMs=candles[candles.length-1].time*1000;
  const result=runOfflineForexBacktest({
    ...input(),snapshot:approved.snapshot,
    history:{...history,historyStart:startMs,historyEnd:endMs,requestedStart:startMs,requestedEnd:endMs,candles}
  });
  assert.equal(result.ready,true,JSON.stringify(result.errors));
  if(result.ready){
    assert.equal(result.trades[0].entryTime,candles[4].time);
    assert.equal(result.backtestingEnabled,false);
    assert.equal(result.executionEnabled,false);
  }
});

test('resolves MACD crossover direction in offline simulation without enabling backtesting',()=>{
  const macdStrategy={
    ...strategy,
    executionSpec:{
      version:1,status:'INCOMPLETE',
      entryConditions:[{id:'macd-entry',kind:'MACD_CROSS_ABOVE',side:'LONG',provenance:'MANUAL',fastPeriod:2,slowPeriod:3,signalPeriod:2}],
      exitConditions:[{id:'rsi-exit',kind:'RSI_BELOW',side:'SHORT',provenance:'MANUAL',indicatorPeriod:2,threshold:20}],
      entryMatchMode:'ALL',exitMatchMode:'ALL'
    }
  };
  const approved=createApprovedStrategySnapshot({strategy:macdStrategy,ownerUserId:'owner-1',approvedByOwner:true,approvedAtUtc:'2027-01-01T10:00:00.000Z',readinessStatus:'RULES_REVIEW_REQUIRED'});
  assert.equal(approved.ready,true);
  if(!approved.ready) return;
  const closes=[1.1005,1.1004,1.1003,1.1004,1.1002,1.1008,1.1010,1.1010,1.1010];
  const candles=closes.map((close,index)=>({
    time:1735689600+index*300,
    open:index===6?1.1010:close,
    high:index===6?1.1011:close+0.0001,
    low:index===6?1.1007:close-0.0001,
    close
  }));
  const startMs=candles[0].time*1000;
  const endMs=candles[candles.length-1].time*1000;
  const result=runOfflineForexBacktest({
    ...input(),snapshot:approved.snapshot,
    history:{...history,historyStart:startMs,historyEnd:endMs,requestedStart:startMs,requestedEnd:endMs,candles}
  });
  assert.equal(result.ready,true,JSON.stringify(result.errors));
  if(result.ready){
    assert.equal(result.trades[0].entryTime,candles[6].time);
    assert.equal(result.backtestingEnabled,false);
    assert.equal(result.executionEnabled,false);
  }
});

test('rejects unapproved, altered, stale and mismatched input before simulation', () => {
  const base = input();
  assert.equal(runOfflineForexBacktest({ ...base, ownerUserId: 'other-owner' }).ready, false);
  assert.equal(runOfflineForexBacktest({ ...base, costs: { ...costs, observedAtUtc: '2026-12-30T00:00:00.000Z' } }).ready, false);
  assert.equal(runOfflineForexBacktest({ ...base, initialCapitalCurrency: 'EUR' }).ready, false);
  assert.equal(runOfflineForexBacktest({ ...base, instrumentMetadata: { ...metadata, instrumentType: 'CFD' } }).ready, false);
  assert.equal(runOfflineForexBacktest({ ...base, instrumentMetadata: { ...metadata, volumeLimits: { ...metadata.volumeLimits, minLots: 1 } } }).ready, false);
});

test('rejects timeframe mismatch, multi-position settings and overnight positions', () => {
  const base = input();
  assert.equal(runOfflineForexBacktest({ ...base, history: { ...history, timeframe: 'M15' } }).ready, false);
  const multi = { ...strategy, botSettings: { ...strategy.botSettings, maxOpenPositions: 2 } };
  const snap = createApprovedStrategySnapshot({ strategy: multi, ownerUserId: 'owner-1', approvedByOwner: true, approvedAtUtc: '2027-01-01T10:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED' });
  assert.equal(runOfflineForexBacktest({ ...base, snapshot: snap.ready ? snap.snapshot : null }).ready, false);
  const overnight = { ...history,
    historyEnd: 1_735_776_000_000, requestedEnd: 1_735_776_000_000,
    candles: [...history.candles,
      { time: 1735691400, open: 1.0994, high: 1.1005, low: 1.0993, close: 1.1004 },
      { time: 1735691700, open: 1.1004, high: 1.1005, low: 1.1003, close: 1.1004 },
      { time: 1735776000, open: 1.1004, high: 1.1005, low: 1.1003, close: 1.1004 }
    ]
  };
  assert.equal(runOfflineForexBacktest({ ...base, history: overnight }).ready, false);
});

test('rejects incomplete data and unsupported or ambiguous entry rules', () => {
  const base = input();
  assert.equal(runOfflineForexBacktest({ ...base, history: { ...history, historyComplete: false } }).ready, false);
  const mixed = { ...strategy, executionSpec: { ...strategy.executionSpec, entryConditions: [...strategy.executionSpec.entryConditions, { id: 'e2', kind: 'BEARISH_ENGULFING', side: 'SHORT', provenance: 'MANUAL' }] } };
  const snap = createApprovedStrategySnapshot({ strategy: mixed, ownerUserId: 'owner-1', approvedByOwner: true, approvedAtUtc: '2027-01-01T10:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED' });
  assert.equal(runOfflineForexBacktest({ ...base, snapshot: snap.ready ? snap.snapshot : null }).ready, false);
});


test('rejects broker candles outside the explicitly requested backtest range', () => {
  const base = input();
  const extra = { ...history, candles: [...history.candles, { time: 1735691400, open: 1.0994, high: 1.1000, low: 1.0990, close: 1.0995 }] };
  assert.equal(runOfflineForexBacktest({ ...base, history: extra }).ready, false);
});


test('executes close-based exit signals at the following candle open, never at the signal close', () => {
  const base = input();
  const candles = [
    { time: 1735689600, open: 1.1000, high: 1.1005, low: 1.0995, close: 1.1001 },
    { time: 1735689900, open: 1.1001, high: 1.1008, low: 1.1000, close: 1.1007 },
    { time: 1735690200, open: 1.1007, high: 1.10095, low: 1.10065, close: 1.1008 },
    { time: 1735690500, open: 1.1008, high: 1.10085, low: 1.10055, close: 1.1006 },
    { time: 1735690800, open: 1.1006, high: 1.1007, low: 1.1005, close: 1.10055 },
    { time: 1735691100, open: 1.10055, high: 1.10065, low: 1.1005, close: 1.1006 }
  ];
  const result = runOfflineForexBacktest({
    ...base, history: { ...history, candles }
  });
  assert.equal(result.ready, true, JSON.stringify(result.errors));
  if (result.ready) {
    assert.equal(result.trades.length, 1);
    assert.equal(result.trades[0].entryTime, candles[2].time);
    assert.equal(result.trades[0].exitTime, candles[4].time);
    assert.equal(result.trades[0].exitReason, 'CONDITION_NEXT_OPEN');
  }
});

test('runs a three-candle FVG entry in the offline simulator without lookahead', () => {
  const fvgStrategy = {
    ...strategy,
    executionSpec: {
      version: 1, status: 'INCOMPLETE',
      entryConditions: [{ id: 'fvg-entry', kind: 'BULLISH_FVG', side: 'LONG', provenance: 'MANUAL' }],
      exitConditions: [{ id: 'engulf-exit', kind: 'BEARISH_ENGULFING', side: 'SHORT', provenance: 'MANUAL' }],
      entryMatchMode: 'ALL', exitMatchMode: 'ALL'
    }
  };
  const approved = createApprovedStrategySnapshot({
    strategy: fvgStrategy, ownerUserId: 'owner-1', approvedByOwner: true,
    approvedAtUtc: '2027-01-01T10:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED'
  });
  assert.equal(approved.ready, true);
  if (!approved.ready) return;
  const candles = [
    { time: 1735689600, open: 1.0995, high: 1.1000, low: 1.0990, close: 1.0998 },
    { time: 1735689900, open: 1.0998, high: 1.1008, low: 1.0997, close: 1.1006 },
    { time: 1735690200, open: 1.1006, high: 1.1012, low: 1.1002, close: 1.1010 },
    { time: 1735690500, open: 1.1010, high: 1.1013, low: 1.1009, close: 1.1011 },
    { time: 1735690800, open: 1.1012, high: 1.1013, low: 1.10088, close: 1.1009 },
    { time: 1735691100, open: 1.1009, high: 1.10095, low: 1.1008, close: 1.10085 }
  ];
  const result = runOfflineForexBacktest({
    ...input(), snapshot: approved.snapshot, history: { ...history, candles }
  });
  assert.equal(result.ready, true, JSON.stringify(result.errors));
  if (result.ready) {
    assert.equal(result.trades.length, 1);
    assert.equal(result.trades[0].entryTime, candles[3].time);
    assert.equal(result.trades[0].exitTime, candles[5].time);
    assert.equal(result.trades[0].exitReason, 'CONDITION_NEXT_OPEN');
  }
});

test('produces identical results for identical fixed-clock historical inputs', () => {
  const base = input();
  const first = runOfflineForexBacktest(base);
  const second = runOfflineForexBacktest(base);
  assert.deepEqual(second, first);
});

test('blocks a stop-gap simulation when adverse OHLC excursion breaches daily loss', () => {
  const base = input();
  const candles = [
    { time: 1735689600, open: 1.1000, high: 1.1005, low: 1.0995, close: 1.1001 },
    { time: 1735689900, open: 1.1001, high: 1.1008, low: 1.1000, close: 1.1007 },
    { time: 1735690200, open: 1.1007, high: 1.1009, low: 1.1006, close: 1.1008 },
    { time: 1735690500, open: 1.0996, high: 1.0999, low: 1.0994, close: 1.0998 },
    { time: 1735690800, open: 1.0998, high: 1.1002, low: 1.0997, close: 1.1001 },
    { time: 1735691100, open: 1.1001, high: 1.1002, low: 1.1000, close: 1.10015 }
  ];
  const result = runOfflineForexBacktest({ ...base, history: { ...history, candles } });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('adverse excursion breaches')));
});

test('blocks a drawdown simulation when adverse OHLC excursion breaches the limit', () => {
  const base = input();
  const adjustedStrategy = {
    ...strategy,
    botSettings: { ...strategy.botSettings, dailyLossLimitPercent: 10, maxDrawdownPercent: 2 }
  };
  const approved = createApprovedStrategySnapshot({
    strategy: adjustedStrategy, ownerUserId: 'owner-1', approvedByOwner: true,
    approvedAtUtc: '2027-01-01T10:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED'
  });
  assert.equal(approved.ready, true);
  if (!approved.ready) return;
  const candles = [
    { time: 1735689600, open: 1.1000, high: 1.1005, low: 1.0995, close: 1.1001 },
    { time: 1735689900, open: 1.1001, high: 1.1008, low: 1.1000, close: 1.1007 },
    { time: 1735690200, open: 1.1007, high: 1.1009, low: 1.1006, close: 1.1008 },
    { time: 1735690500, open: 1.0996, high: 1.0999, low: 1.0994, close: 1.0998 },
    { time: 1735690800, open: 1.0998, high: 1.1002, low: 1.0997, close: 1.1001 },
    { time: 1735691100, open: 1.1001, high: 1.1002, low: 1.1000, close: 1.10015 }
  ];
  const result = runOfflineForexBacktest({
    ...base, snapshot: approved.snapshot, history: { ...history, candles }
  });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('adverse excursion breaches')));
});


test('blocks a result when an open trade adverse excursion breaches daily risk before its stop is hit', () => {
  const base = input();
  const adjustedStrategy = {
    ...strategy,
    botSettings: { ...strategy.botSettings, dailyLossLimitPercent: 0.1, maxDrawdownPercent: 5 }
  };
  const approved = createApprovedStrategySnapshot({
    strategy: adjustedStrategy, ownerUserId: 'owner-1', approvedByOwner: true,
    approvedAtUtc: '2027-01-01T10:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED'
  });
  assert.equal(approved.ready, true);
  if (!approved.ready) return;
  const candles = [
    { time: 1735689600, open: 1.1000, high: 1.1005, low: 1.0995, close: 1.1001 },
    { time: 1735689900, open: 1.1001, high: 1.1008, low: 1.1000, close: 1.1007 },
    { time: 1735690200, open: 1.1007, high: 1.10095, low: 1.10055, close: 1.1008 },
    { time: 1735690500, open: 1.1008, high: 1.1009, low: 1.1007, close: 1.10085 },
    { time: 1735690800, open: 1.10085, high: 1.1009, low: 1.1008, close: 1.10085 },
    { time: 1735691100, open: 1.10085, high: 1.1009, low: 1.1008, close: 1.10085 }
  ];
  const result = runOfflineForexBacktest({
    ...base, snapshot: approved.snapshot, history: { ...history, candles }
  });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('adverse excursion breaches')));
});


test('charges PER_SIDE commission twice while ROUND_TURN commission is charged once', () => {
  const base = input();
  const perSide = runOfflineForexBacktest({
    ...base, costs: { ...costs, commissionBasis: 'PER_SIDE' }
  });
  const roundTurn = runOfflineForexBacktest({
    ...base, costs: { ...costs, commissionBasis: 'ROUND_TURN' }
  });
  assert.equal(perSide.ready, true, JSON.stringify(perSide.errors));
  assert.equal(roundTurn.ready, true, JSON.stringify(roundTurn.errors));
  if (perSide.ready && roundTurn.ready) {
    assert.ok(Math.abs(perSide.trades[0].commissionCost - (6 * perSide.trades[0].volumeLots)) < 1e-8);
    assert.ok(Math.abs(roundTurn.trades[0].commissionCost - (3 * roundTurn.trades[0].volumeLots)) < 1e-8);
  }
});

test('blocks a short trade when adverse intrabar excursion breaches daily risk before its stop is hit', () => {
  const shortStrategy = {
    ...strategy,
    executionSpec: {
      ...strategy.executionSpec,
      entryConditions: [{ id: 'e-short', kind: 'CLOSE_BELOW_PREVIOUS_LOW', side: 'SHORT', provenance: 'MANUAL' }],
      exitConditions: [{ id: 'x-short', kind: 'CLOSE_ABOVE_PREVIOUS_HIGH', side: 'LONG', provenance: 'MANUAL' }]
    },
    botSettings: { ...strategy.botSettings, dailyLossLimitPercent: 0.1, maxDrawdownPercent: 5 }
  };
  const approved = createApprovedStrategySnapshot({
    strategy: shortStrategy, ownerUserId: 'owner-1', approvedByOwner: true,
    approvedAtUtc: '2027-01-01T10:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED'
  });
  assert.equal(approved.ready, true);
  if (!approved.ready) return;
  const candles = [
    { time: 1735689600, open: 1.1000, high: 1.1005, low: 1.0995, close: 1.1001 },
    { time: 1735689900, open: 1.1001, high: 1.1008, low: 1.1000, close: 1.1007 },
    { time: 1735690200, open: 1.1007, high: 1.1009, low: 1.0997, close: 1.0998 },
    { time: 1735690500, open: 1.0998, high: 1.09995, low: 1.0997, close: 1.09985 },
    { time: 1735690800, open: 1.09985, high: 1.0999, low: 1.0997, close: 1.0998 },
    { time: 1735691100, open: 1.0998, high: 1.0999, low: 1.0997, close: 1.0998 }
  ];
  const result = runOfflineForexBacktest({
    ...input(), snapshot: approved.snapshot, history: { ...history, candles }
  });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('adverse excursion breaches')));
});


test('blocks ambiguous intrabar risk breach even when the same OHLC candle hits a bracket', () => {
  const adjustedStrategy = {
    ...strategy,
    botSettings: { ...strategy.botSettings, dailyLossLimitPercent: 0.1, maxDrawdownPercent: 5 }
  };
  const approved = createApprovedStrategySnapshot({
    strategy: adjustedStrategy, ownerUserId: 'owner-1', approvedByOwner: true,
    approvedAtUtc: '2027-01-01T10:00:00.000Z', readinessStatus: 'RULES_REVIEW_REQUIRED'
  });
  assert.equal(approved.ready, true);
  if (!approved.ready) return;
  const result = runOfflineForexBacktest({ ...input(), snapshot: approved.snapshot });
  assert.equal(result.ready, false);
  assert.ok(result.errors.some(error => error.includes('adverse excursion breaches')));
});


test('charges spread once and applies entry plus exit slippage exactly once', () => {
  const result = runOfflineForexBacktest(input());
  assert.equal(result.ready, true, JSON.stringify(result.errors));
  if (result.ready) {
    const trade = result.trades[0];
    assert.ok(Math.abs(trade.spreadCost - costs.spreadPips * metadata.pipValuePerLot * trade.volumeLots) < 1e-8);
    assert.ok(Math.abs(trade.slippageCost - (2 * costs.slippagePips * metadata.pipValuePerLot * trade.volumeLots)) < 1e-8);
  }
});

test('PER_SIDE commission is doubled while ROUND_TURN commission is charged once', () => {
  const roundTurnCosts = { ...costs, commissionPerLot: 0.01, commissionBasis: 'ROUND_TURN' as const };
  const perSideCosts = { ...roundTurnCosts, commissionBasis: 'PER_SIDE' as const };
  const roundTurn = runOfflineForexBacktest({ ...input(), costs: roundTurnCosts });
  const perSide = runOfflineForexBacktest({ ...input(), costs: perSideCosts });
  assert.equal(roundTurn.ready, true, JSON.stringify(roundTurn.errors));
  assert.equal(perSide.ready, true, JSON.stringify(perSide.errors));
  if (roundTurn.ready && perSide.ready) {
    assert.equal(roundTurn.trades[0].volumeLots, perSide.trades[0].volumeLots);
    assert.ok(Math.abs(perSide.trades[0].commissionCost - 2 * roundTurn.trades[0].commissionCost) < 1e-8);
  }
});

test('reports adverse intrabar drawdown separately from closed-trade equity drawdown', () => {
  const result = runOfflineForexBacktest(input());
  assert.equal(result.ready, true, JSON.stringify(result.errors));
  if (result.ready) {
    assert.ok(Number.isFinite(result.maxObservedAdverseIntrabarDrawdownPercent));
    assert.ok(result.maxObservedAdverseIntrabarDrawdownPercent >= 0);
    assert.match(result.drawdownMeasurement, /realized-equity only/);
  }
});


test('rejects non-canonical UTC broker metadata timestamps', () => {
  const base = input();
  const invalid = runOfflineForexBacktest({
    ...base,
    instrumentMetadata: { ...metadata, observedAtUtc: '2027-01-01T11:00:00Z' }
  });
  assert.equal(invalid.ready, false);
  assert.ok(invalid.errors.some(error => error.includes('metadata timestamp is invalid')));
});


test('fails closed on malformed top-level backtest requests without throwing', () => {
  for (const malformed of [null, [], 'request', 42]) {
    const result = runOfflineForexBacktest(malformed as any);
    assert.equal(result.ready, false);
    assert.equal(result.backtestingEnabled, false);
    assert.equal(result.executionEnabled, false);
    assert.deepEqual(result.trades, []);
  }
});

test('fails closed when required history or instrument metadata objects are missing or malformed', () => {
  const valid = input();
  for (const malformed of [
    { ...valid, history: null },
    { ...valid, history: [] },
    { ...valid, instrumentMetadata: null },
    { ...valid, instrumentMetadata: [] },
    { ...valid, ownerUserId: '' }
  ]) {
    const result = runOfflineForexBacktest(malformed as any);
    assert.equal(result.ready, false);
    assert.equal(result.backtestingEnabled, false);
    assert.equal(result.executionEnabled, false);
    assert.deepEqual(result.trades, []);
  }
});
