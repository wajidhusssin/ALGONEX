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
  ].join('\n'),
  rules: { entry: [{ indicator: 'Close above previous high' }], exit: [{ indicator: 'Close below previous low' }], riskPercent: 1 },
  botSettings: { riskMode: 'MANUAL', manualRiskPerTradePercent: 1, maxRiskPerTradePercent: 1, dailyLossLimitPercent: 2, maxDrawdownPercent: 5, maxOpenPositions: 1, executionTimeframe: 'M15', takeProfitMode: 'AUTO', autoRiskRewardRatio: 2, manualStopLossPips: 20, manualTakeProfitPips: null }
};

test('incomplete strategy lists missing essential rules and controls', () => {
  const report = assessStrategyReadiness({ instrument: 'Not specified', timeframe: 'Not specified', description: '', rules: { entry: [], exit: [], riskPercent: 1 } });
  assert.equal(report.status, 'INCOMPLETE');
  assert.ok(report.missingRequirements.length >= 8);
  assert.equal(report.eligibleForBacktest, false);
  assert.equal(report.executionEnabled, false);
});

test('strategy without executable structured entry and exit conditions remains incomplete', () => {
  const report = assessStrategyReadiness(completeLooking);
  assert.equal(report.status, 'INCOMPLETE');
  assert.ok(report.missingRequirements.some(x => x.includes('structured entry condition')));
  assert.ok(report.missingRequirements.some(x => x.includes('structured exit condition')));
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
  assert.ok(report.missingRequirements.some(x => x.includes('valid source evidence record')));
});

test('unknown structured condition is explicitly flagged', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'MAGIC_SIGNAL', provenance: 'MANUAL' }], exitConditions: [] }
  });
  assert.ok(report.unsupportedRules.some(x => x.includes('MAGIC_SIGNAL')));
  assert.equal(report.executionEnabled, false);
});

test('placeholder rules and sections do not count as explicit requirements', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    rules: {
      entry: [{ indicator: 'TBD' }],
      exit: [{ indicator: 'Not specified' }],
      riskPercent: 1
    },
    description: [
      'STOP LOSS: To be defined',
      'TAKE PROFIT: N/A',
      'POSITION SIZING: Pending',
      'RISK CONTROLS: -'
    ].join('\n')
  });
  assert.equal(report.status, 'INCOMPLETE');
  assert.ok(report.missingRequirements.some(x => x.includes('entry rule')));
  assert.ok(report.missingRequirements.some(x => x.includes('exit rule')));
  assert.ok(report.missingRequirements.some(x => x.includes('stop-loss')));
  assert.ok(report.missingRequirements.some(x => x.includes('take-profit')));
  assert.ok(report.missingRequirements.some(x => x.includes('position-sizing')));
  assert.ok(report.missingRequirements.some(x => x.includes('risk controls')));
});

test('malformed null structured conditions are reported instead of throwing', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [null, { kind: 'BOS_UP', provenance: 'SOURCE' }], exitConditions: [null] }
  });
  assert.equal(report.status, 'INCOMPLETE');
  assert.equal(report.unsupportedRules.filter(x => x === 'Malformed structured condition').length, 1);
  assert.ok(report.missingRequirements.some(x => x.includes('valid source evidence record')));
  assert.equal(report.executionEnabled, false);
  assert.equal(report.eligibleForBacktest, false);
});


test('SOURCE conditions require a matching non-empty evidence record', () => {
  const base = {
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BOS_UP', provenance: 'SOURCE', sourceEvidenceRef: 'ev-1' }], exitConditions: [] }
  };
  const missing = assessStrategyReadiness(base);
  assert.equal(missing.status, 'INCOMPLETE');
  assert.ok(missing.missingRequirements.some(x => x.includes('valid source evidence record')));

  const mismatched = assessStrategyReadiness({
    ...base,
    sourceEvidence: [{ id: 'ev-2', rule: 'Break of structure', quote: 'Price breaks prior high', locator: 'Page 4' }]
  });
  assert.ok(mismatched.missingRequirements.some(x => x.includes('valid source evidence record')));

  const matched = assessStrategyReadiness({
    ...base,
    sourceEvidence: [{ id: 'ev-1', rule: 'Break of structure', quote: 'Price breaks prior high', locator: 'Page 4' }]
  });
  assert.ok(!matched.missingRequirements.some(x => x.includes('valid source evidence record')));
  assert.equal(matched.executionEnabled, false);
  assert.equal(matched.eligibleForBacktest, false);
});

test('empty evidence fields cannot satisfy a SOURCE condition', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BOS_UP', provenance: 'SOURCE', sourceEvidenceRef: 'ev-1' }], exitConditions: [] },
    sourceEvidence: [{ id: 'ev-1', rule: ' ', quote: '', locator: 'Page 1' }]
  });
  assert.ok(report.missingRequirements.some(x => x.includes('valid source evidence record')));
});

test('invalid provenance, manual evidence claims and invalid directions are rejected', () => {
  const unknownProvenance = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BOS_UP', side: 'LONG', provenance: 'GUESSED' }], exitConditions: [] }
  });
  assert.ok(unknownProvenance.unsupportedRules.some(x => x.includes('MANUAL or SOURCE')));

  const manualWithEvidence = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BOS_UP', side: 'LONG', provenance: 'MANUAL', sourceEvidenceRef: 'ev-1' }], exitConditions: [] }
  });
  assert.ok(manualWithEvidence.unsupportedRules.some(x => x.includes('MANUAL condition cannot claim')));

  const invalidSide = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BOS_UP', side: 'BOTH', provenance: 'MANUAL' }], exitConditions: [] }
  });
  assert.ok(invalidSide.unsupportedRules.some(x => x.includes('Invalid direction')));
  assert.equal(unknownProvenance.executionEnabled, false);
  assert.equal(manualWithEvidence.eligibleForBacktest, false);
});

test('SOURCE evidence matching recognizes shared words inside longer quotes', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BOS_UP', side: 'LONG', provenance: 'SOURCE', sourceEvidenceRef: 'ev-1' }], exitConditions: [] },
    sourceEvidence: [{ id: 'ev-1', rule: 'Break of structure', quote: 'A candle closes beyond the prior swing high after structure breaks', locator: 'Page 6' }]
  });
  assert.ok(!report.unsupportedRules.some(x => x.includes('matching descriptive terms')));
  assert.equal(report.executionEnabled, false);
  assert.equal(report.eligibleForBacktest, false);
});

test('SOURCE evidence rule and quote must share descriptive terms', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BOS_UP', side: 'LONG', provenance: 'SOURCE', sourceEvidenceRef: 'ev-1' }], exitConditions: [] },
    sourceEvidence: [{ id: 'ev-1', rule: 'Break of structure', quote: 'A candle closes beyond the previous swing high', locator: 'Page 7' }]
  });
  assert.ok(report.unsupportedRules.some(x => x.includes('matching descriptive terms')));
  assert.equal(report.executionEnabled, false);
  assert.equal(report.eligibleForBacktest, false);
});


test('structured entry and exit groups require explicit ALL or ANY semantics', () => {
  const conditions = {
    entryConditions: [{ kind: 'CLOSE_ABOVE_PREVIOUS_HIGH', side: 'LONG', provenance: 'MANUAL' }],
    exitConditions: [{ kind: 'CLOSE_BELOW_PREVIOUS_LOW', side: 'SHORT', provenance: 'MANUAL' }]
  };
  const missing = assessStrategyReadiness({ ...completeLooking, executionSpec: conditions });
  assert.ok(missing.unsupportedRules.some(x => x.includes('Entry conditions must explicitly declare ALL or ANY')));
  assert.ok(missing.unsupportedRules.some(x => x.includes('Exit conditions must explicitly declare ALL or ANY')));
  assert.equal(missing.eligibleForBacktest, false);

  const explicit = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { ...conditions, entryMatchMode: 'ALL', exitMatchMode: 'ANY' }
  });
  assert.equal(explicit.status, 'RULES_REVIEW_REQUIRED');
  assert.ok(!explicit.unsupportedRules.some(x => x.includes('matching semantics')));
  assert.equal(explicit.eligibleForBacktest, false);
  assert.equal(explicit.executionEnabled, false);
});

test('invalid condition group match modes are rejected', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: {
      entryConditions: [{ kind: 'CLOSE_ABOVE_PREVIOUS_HIGH', side: 'LONG', provenance: 'MANUAL' }],
      exitConditions: [],
      entryMatchMode: 'MAYBE'
    }
  });
  assert.ok(report.unsupportedRules.some(x => x.includes('Entry conditions must explicitly declare ALL or ANY')));
  assert.equal(report.eligibleForBacktest, false);
});


test('BOS requires explicit swing confirmation strength and passes completeness when configured', () => {
  for (const kind of ['BOS_UP', 'BOS_DOWN']) {
    const report = assessStrategyReadiness({
      ...completeLooking,
      executionSpec: {
        entryConditions: [{ kind, side: kind === 'BOS_UP' ? 'LONG' : 'SHORT', provenance: 'MANUAL' }],
        exitConditions: [{ kind: 'CLOSE_BELOW_PREVIOUS_LOW', side: 'SHORT', provenance: 'MANUAL' }],
        entryMatchMode: 'ALL',
        exitMatchMode: 'ALL'
      }
    });
    assert.ok(report.unsupportedRules.some(item => item.includes('BOS/CHoCH conditions require an explicit confirmed swing strength')));
    assert.equal(report.eligibleForBacktest, false);
  }
});

test('BOS conditions with swing strength from 2 to 8 pass supported-condition validation',()=>{
  for (const kind of ['BOS_UP','BOS_DOWN']) {
    const report=assessStrategyReadiness({
      ...completeLooking,
      executionSpec:{
        entryConditions:[{kind,side:kind==='BOS_UP'?'LONG':'SHORT',provenance:'MANUAL',swingStrength:3}],
        exitConditions:[{kind:'CLOSE_BELOW_PREVIOUS_LOW',side:'SHORT',provenance:'MANUAL'}],
        entryMatchMode:'ALL',exitMatchMode:'ALL'
      }
    });
    assert.equal(report.status,'RULES_REVIEW_REQUIRED');
    assert.ok(!report.unsupportedRules.some(item=>item.includes('BOS conditions require')));
    assert.equal(report.eligibleForBacktest,false);
    assert.equal(report.executionEnabled,false);
  }
});

test('CHOCH conditions require explicit swing strength and remain non-executable',()=>{
  const missing=assessStrategyReadiness({
    ...completeLooking,
    executionSpec:{
      entryConditions:[{kind:'CHOCH_UP',side:'LONG',provenance:'MANUAL'}],
      exitConditions:[{kind:'CHOCH_DOWN',side:'SHORT',provenance:'MANUAL'}],
      entryMatchMode:'ALL',exitMatchMode:'ALL'
    }
  });
  assert.ok(missing.unsupportedRules.some(item=>item.includes('BOS/CHoCH conditions require')));
  const valid=assessStrategyReadiness({
    ...completeLooking,
    executionSpec:{
      entryConditions:[{kind:'CHOCH_UP',side:'LONG',provenance:'MANUAL',swingStrength:2}],
      exitConditions:[{kind:'CHOCH_DOWN',side:'SHORT',provenance:'MANUAL',swingStrength:3}],
      entryMatchMode:'ALL',exitMatchMode:'ALL'
    }
  });
  assert.equal(valid.status,'RULES_REVIEW_REQUIRED');
  assert.equal(valid.eligibleForBacktest,false);
  assert.equal(valid.executionEnabled,false);
});

test('EMA and RSI readiness requires explicit valid indicator parameters',()=>{
  const missing=assessStrategyReadiness({
    ...completeLooking,
    executionSpec:{entryConditions:[{kind:'EMA_CROSS_ABOVE',side:'LONG',provenance:'MANUAL'}],
      exitConditions:[{kind:'RSI_BELOW',side:'SHORT',provenance:'MANUAL'}],entryMatchMode:'ALL',exitMatchMode:'ALL'}
  });
  assert.ok(missing.unsupportedRules.some(item=>item.includes('EMA crossover requires')));
  assert.ok(missing.unsupportedRules.some(item=>item.includes('RSI rules require')));
  const valid=assessStrategyReadiness({
    ...completeLooking,
    executionSpec:{entryConditions:[{kind:'EMA_CROSS_ABOVE',side:'LONG',provenance:'MANUAL',fastPeriod:9,slowPeriod:21}],
      exitConditions:[{kind:'RSI_BELOW',side:'SHORT',provenance:'MANUAL',indicatorPeriod:14,threshold:30}],
      entryMatchMode:'ALL',exitMatchMode:'ALL'}
  });
  assert.equal(valid.status,'RULES_REVIEW_REQUIRED');
  assert.equal(valid.eligibleForBacktest,false);
  assert.equal(valid.executionEnabled,false);
});

test('MACD readiness requires explicit fast, slow and signal periods',()=>{
  const missing=assessStrategyReadiness({
    ...completeLooking,
    executionSpec:{entryConditions:[{kind:'MACD_CROSS_ABOVE',side:'LONG',provenance:'MANUAL'}],
      exitConditions:[{kind:'MACD_CROSS_BELOW',side:'SHORT',provenance:'MANUAL'}],entryMatchMode:'ALL',exitMatchMode:'ALL'}
  });
  assert.ok(missing.unsupportedRules.some(item=>item.includes('MACD crossover requires')));
  const valid=assessStrategyReadiness({
    ...completeLooking,
    executionSpec:{entryConditions:[{kind:'MACD_CROSS_ABOVE',side:'LONG',provenance:'MANUAL',fastPeriod:12,slowPeriod:26,signalPeriod:9}],
      exitConditions:[{kind:'MACD_CROSS_BELOW',side:'SHORT',provenance:'MANUAL',fastPeriod:12,slowPeriod:26,signalPeriod:9}],
      entryMatchMode:'ALL',exitMatchMode:'ALL'}
  });
  assert.equal(valid.status,'RULES_REVIEW_REQUIRED');
  assert.equal(valid.eligibleForBacktest,false);
  assert.equal(valid.executionEnabled,false);
});

test('three-candle FVG conditions pass supported-condition validation without enabling execution', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: {
      entryConditions: [{ kind: 'BULLISH_FVG', side: 'LONG', provenance: 'MANUAL' }],
      exitConditions: [{ kind: 'BEARISH_FVG', side: 'SHORT', provenance: 'MANUAL' }],
      entryMatchMode: 'ALL',
      exitMatchMode: 'ANY'
    }
  });
  assert.equal(report.status, 'RULES_REVIEW_REQUIRED');
  assert.ok(!report.unsupportedRules.some(item => item.includes('Unsupported structured condition')));
  assert.equal(report.eligibleForBacktest, false);
  assert.equal(report.executionEnabled, false);
});

test('structured condition groups above the evaluator limit are rejected', () => {
  const tooMany = Array.from({ length: 51 }, () => ({ kind: 'CLOSE_ABOVE_PREVIOUS_HIGH', side: 'LONG', provenance: 'MANUAL' }));
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: {
      entryConditions: tooMany,
      exitConditions: [{ kind: 'CLOSE_BELOW_PREVIOUS_LOW', side: 'SHORT', provenance: 'MANUAL' }],
      entryMatchMode: 'ALL',
      exitMatchMode: 'ALL'
    }
  });
  assert.ok(report.unsupportedRules.some(item => item.includes('limited to 50')));
});


test('strategy readiness requires structured risk settings with a numeric stop distance', () => {
  const missing = assessStrategyReadiness({ ...completeLooking, botSettings: undefined });
  assert.ok(missing.missingRequirements.some(x => x.includes('numeric stop-loss distance')));
  const invalid = assessStrategyReadiness({ ...completeLooking, botSettings: { ...completeLooking.botSettings, manualStopLossPips: null } });
  assert.ok(invalid.missingRequirements.some(x => x.includes('numeric stop-loss distance')));
});


test('SOURCE evidence requires multiple meaningful matching terms rather than one generic word', () => {
  const oneWord = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BULLISH_ENGULFING', side: 'LONG', provenance: 'SOURCE', sourceEvidenceRef: 'ev-1' }], exitConditions: [] },
    sourceEvidence: [{ id: 'ev-1', rule: 'Price', quote: 'Price moves above resistance', locator: 'Page 2' }]
  });
  assert.ok(oneWord.unsupportedRules.some(x => x.includes('at least two matching descriptive terms')));

  const weakOverlap = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BULLISH_ENGULFING', side: 'LONG', provenance: 'SOURCE', sourceEvidenceRef: 'ev-1' }], exitConditions: [] },
    sourceEvidence: [{ id: 'ev-1', rule: 'Close above previous swing high', quote: 'A close above resistance confirms momentum', locator: 'Page 3' }]
  });
  assert.ok(weakOverlap.unsupportedRules.some(x => x.includes('at least two matching descriptive terms')));

  const strongOverlap = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'BULLISH_ENGULFING', side: 'LONG', provenance: 'SOURCE', sourceEvidenceRef: 'ev-1' }], exitConditions: [] },
    sourceEvidence: [{ id: 'ev-1', rule: 'Close above previous swing high', quote: 'The candle must close above the previous swing high', locator: 'Page 3' }]
  });
  assert.ok(!strongOverlap.unsupportedRules.some(x => x.includes('at least two matching descriptive terms')));
});


test('duplicate source evidence identifiers are rejected as ambiguous', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'CLOSE_ABOVE_PREVIOUS_HIGH', side: 'LONG', provenance: 'SOURCE', sourceEvidenceRef: 'ev-1' }], exitConditions: [] },
    sourceEvidence: [
      { id: 'ev-1', rule: 'Close above previous high', quote: 'The candle closes above the previous high', locator: 'Page 4' },
      { id: 'ev-1', rule: 'Unrelated rule', quote: 'Completely unrelated wording', locator: 'Page 9' }
    ]
  });
  assert.ok(report.unsupportedRules.some(x => x.includes('Duplicate source evidence identifiers')));
  assert.equal(report.eligibleForBacktest, false);
  assert.equal(report.executionEnabled, false);
});


test('malformed source evidence records still participate in duplicate-ID detection', () => {
  const report = assessStrategyReadiness({
    ...completeLooking,
    executionSpec: { entryConditions: [{ kind: 'CLOSE_ABOVE_PREVIOUS_HIGH', side: 'LONG', provenance: 'SOURCE', sourceEvidenceRef: 'ev-1' }], exitConditions: [] },
    sourceEvidence: [
      { id: ' ev-1 ', rule: 'Close above previous high', quote: 'The candle closes above the previous high', locator: 'Page 4' },
      { id: 'ev-1', rule: '', quote: '', locator: '' }
    ]
  });
  assert.ok(report.unsupportedRules.some(x => x.includes('Duplicate source evidence identifiers')));
  assert.equal(report.eligibleForBacktest, false);
  assert.equal(report.executionEnabled, false);
});


test('top-level strategy risk must match the effective structured bot risk setting', () => {
  const mismatch = assessStrategyReadiness({
    ...completeLooking,
    rules: { ...completeLooking.rules, riskPercent: 2 },
    botSettings: { ...completeLooking.botSettings, manualRiskPerTradePercent: 0.5, maxRiskPerTradePercent: 1 }
  });
  assert.ok(mismatch.unsupportedRules.some(x => x.includes('must match the effective structured bot risk setting')));
  assert.equal(mismatch.eligibleForBacktest, false);
  assert.equal(mismatch.executionEnabled, false);

  const botManagedMismatch = assessStrategyReadiness({
    ...completeLooking,
    rules: { ...completeLooking.rules, riskPercent: 0.5 },
    botSettings: { ...completeLooking.botSettings, riskMode: 'BOT_MANAGED', manualRiskPerTradePercent: 0.5, maxRiskPerTradePercent: 1 }
  });
  assert.ok(botManagedMismatch.unsupportedRules.some(x => x.includes('must match the effective structured bot risk setting')));
});


test('malformed readiness containers fail closed without throwing', () => {
  for (const input of [null, undefined, [], 'strategy', 42]) {
    const report = assessStrategyReadiness(input as never);
    assert.equal(report.status, 'INCOMPLETE');
    assert.equal(report.eligibleForBacktest, false);
    assert.equal(report.executionEnabled, false);
  }
});

test('accessor-backed readiness fields are rejected without invoking getters', () => {
  let invoked = false;
  const input = Object.defineProperty({}, 'instrument', {
    enumerable: true,
    get() { invoked = true; return 'EURUSD'; }
  });
  const report = assessStrategyReadiness(input as never);
  assert.equal(invoked, false);
  assert.equal(report.status, 'INCOMPLETE');
  assert.equal(report.executionEnabled, false);
});

test('sparse and cyclic readiness arrays fail closed', () => {
  const sparse: unknown[] = [];
  sparse.length = 1;
  const sparseReport = assessStrategyReadiness({ ...completeLooking, sourceEvidence: sparse as never });
  assert.equal(sparseReport.status, 'INCOMPLETE');
  assert.equal(sparseReport.eligibleForBacktest, false);

  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  const cyclicReport = assessStrategyReadiness(cyclic as never);
  assert.equal(cyclicReport.status, 'INCOMPLETE');
  assert.equal(cyclicReport.executionEnabled, false);
});
