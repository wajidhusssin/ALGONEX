import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStrategySourceEvidence, MAX_STRATEGY_SOURCE_EVIDENCE_RECORDS } from './strategySourceEvidence.ts';

test('preserves every valid evidence record and exact source text', () => {
  const evidence = [
    { rule: 'Entry trigger', quote: 'Enter after the candle closes above resistance.', locator: '00:04:21' },
    { rule: 'Stop loss', quote: 'Place the stop below the prior swing low.', locator: 'Page 12, paragraph 3' }
  ];
  const result = buildStrategySourceEvidence(evidence);
  assert.equal(result.length, 2);
  assert.equal(result[0].id, 'source-evidence-1');
  assert.equal(result[1].id, 'source-evidence-2');
  assert.deepEqual(result.map(item => item.quote), evidence.map(item => item.quote));
  assert.deepEqual(result.map(item => item.locator), evidence.map(item => item.locator));
});

test('rejects more than the supported evidence count instead of silently truncating', () => {
  const evidence = Array.from({ length: MAX_STRATEGY_SOURCE_EVIDENCE_RECORDS + 1 }, (_, index) => ({
    rule: 'Rule ' + index,
    quote: 'Exact source quote ' + index,
    locator: 'Page ' + (index + 1)
  }));
  assert.throws(() => buildStrategySourceEvidence(evidence), /No evidence was discarded/);
});

test('rejects incomplete evidence records instead of silently saving partial citations', () => {
  assert.throws(() => buildStrategySourceEvidence([{ rule: 'Entry', quote: 'Quote', locator: '' }]), /record 1 is incomplete/);
});

test('allows an absent evidence list for sources that contain no extractable citations', () => {
  assert.deepEqual(buildStrategySourceEvidence(undefined), []);
});
