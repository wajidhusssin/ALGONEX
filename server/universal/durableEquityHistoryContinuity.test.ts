import test from 'node:test';
import assert from 'node:assert/strict';
import { assessDurableEquityHistoryContinuity } from './durableEquityHistoryContinuity.ts';

const head = { rowCount: 4, latestCapturedAt: '2027-01-03T10:00:00.000Z', latestRecordHash: 'a'.repeat(64) };
const base = { initial: { mt5: head, ctrader: head }, current: { mt5: { ...head }, ctrader: { ...head } } };
test('accepts unchanged durable equity-history heads for both brokers', () => {
  assert.equal(assessDurableEquityHistoryContinuity(base).ready, true);
});
for (const broker of ['mt5', 'ctrader'] as const) {
  for (const [key, value] of [
    ['rowCount', 5],
    ['latestCapturedAt', '2027-01-03T10:01:00.000Z'],
    ['latestRecordHash', 'b'.repeat(64)]
  ] as const) {
    test('rejects ' + broker + ' durable history drift in ' + key, () => {
      const current = { ...base.current, [broker]: { ...base.current[broker], [key]: value } };
      assert.equal(assessDurableEquityHistoryContinuity({ initial: base.initial, current }).ready, false);
    });
  }
}
test('fails closed for malformed heads', () => {
  const current = { ...base.current, ctrader: { ...head, latestRecordHash: 'bad' } };
  assert.equal(assessDurableEquityHistoryContinuity({ initial: base.initial, current }).ready, false);
});
