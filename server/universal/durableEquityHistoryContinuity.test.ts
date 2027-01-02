import test from 'node:test';
import assert from 'node:assert/strict';
import { assessDurableEquityHistoryContinuity } from './durableEquityHistoryContinuity.ts';

const head = { rowCount: 4, latestCapturedAt: '2027-01-03T10:00:00.000Z', latestRecordHash: 'a'.repeat(64) };
test('accepts unchanged durable equity-history heads', () => {
  assert.equal(assessDurableEquityHistoryContinuity({ initial: head, current: { ...head } }).ready, true);
});
for (const [key, value] of [
  ['rowCount', 5],
  ['latestCapturedAt', '2027-01-03T10:01:00.000Z'],
  ['latestRecordHash', 'b'.repeat(64)]
] as const) {
  test('rejects durable history drift in ' + key, () => {
    assert.equal(assessDurableEquityHistoryContinuity({
      initial: head, current: { ...head, [key]: value }
    }).ready, false);
  });
}
test('fails closed for malformed heads', () => {
  assert.equal(assessDurableEquityHistoryContinuity({
    initial: head, current: { ...head, latestRecordHash: 'bad' }
  }).ready, false);
});
