import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectBrokerCandles } from './candleIntegrity.ts';
import { decodeTrendbars } from './ctraderOpenApi.ts';
const now = Date.UTC(2027,0,1,12,0,0);
const valid = [
 {time:now/1000-600,open:10,high:12,low:9,close:11,volume:100},
 {time:now/1000-300,open:11,high:13,low:10,close:12,volume:120}
];
test('passes structural checks for complete closed candles',()=>{const r=inspectBrokerCandles(valid,'M5',true,now);assert.equal(r.status,'CANDLE_CHECKS_PASSED');assert.equal(r.completedCandles,2);assert.equal(r.backtestReady,false);assert.equal(r.volumeMeaning,'BROKER_TICK_VOLUME');});
test('fails when broker pagination is incomplete',()=>{assert.equal(inspectBrokerCandles(valid,'M5',false,now).status,'CANDLE_CHECKS_NOT_PASSED');});
test('detects duplicate timestamps and invalid OHLC',()=>{const r=inspectBrokerCandles([...valid,{...valid[1],high:8}],'M5',true,now);assert.equal(r.duplicateTimestamps,1);assert.equal(r.invalidOhlc,1);assert.equal(r.status,'CANDLE_CHECKS_NOT_PASSED');});
test('does not count a forming candle as completed',()=>{const c={time:now/1000-30,open:10,high:11,low:9,close:10,volume:1};assert.equal(inspectBrokerCandles([c],'M1',true,now).completedCandles,0);});
test('rejects unsupported timeframes',()=>{assert.throws(()=>inspectBrokerCandles(valid,'TICK',true,now));});
test('flags invalid, fractional, and non-positive timestamps',()=>{const candles=[...valid,{...valid[0],time:0},{...valid[0],time:-60},{...valid[0],time:now/1000-1.5}];const r=inspectBrokerCandles(candles,'M5',true,now);assert.equal(r.invalidTimestamps,3);assert.equal(r.status,'CANDLE_CHECKS_NOT_PASSED');});
test('flags negative and non-finite broker volume',()=>{const candles=[{...valid[0],volume:-1},{...valid[1],volume:Number.NaN}];const r=inspectBrokerCandles(candles,'M5',true,now);assert.equal(r.invalidVolumes,2);assert.equal(r.status,'CANDLE_CHECKS_NOT_PASSED');});
test('detects out-of-order input without silently sorting it',()=>{const r=inspectBrokerCandles([...valid].reverse(),'M5',true,now);assert.equal(r.outOfOrder,1);assert.equal(r.status,'CANDLE_CHECKS_NOT_PASSED');});
test('detects every candle that falls behind the highest earlier timestamp',()=>{const latest={...valid[1]};const oldest={...valid[0]};const middle={...valid[0],time:valid[0].time+120};const r=inspectBrokerCandles([latest,oldest,middle],'M5',true,now);assert.equal(r.outOfOrder,2);assert.equal(r.status,'CANDLE_CHECKS_NOT_PASSED');});
test('reports large time gaps as suspected without treating market closures as structural failure',()=>{const first={...valid[0],time:now/1000-3*86400};const second={...valid[1],time:now/1000-86400};const r=inspectBrokerCandles([first,second],'M5',true,now);assert.equal(r.suspectedGaps,1);assert.equal(r.status,'CANDLE_CHECKS_PASSED');});

test('cTrader decoder preserves source ordering and invalid broker volume for diagnostics',()=>{
 const rows=[
  {low:1000000,deltaOpen:100000,deltaClose:200000,deltaHigh:300000,utcTimestampInMinutes:2,volume:-7},
  {low:1000000,deltaOpen:100000,deltaClose:200000,deltaHigh:300000,utcTimestampInMinutes:1,volume:12},
 ];
 const decoded=decodeTrendbars(rows,2);
 assert.deepEqual(decoded.map(c=>c.time),[120,60]);
 assert.equal(decoded[0].volume,-7);
 const report=inspectBrokerCandles(decoded,'M1',true,now);
 assert.equal(report.outOfOrder,1);
 assert.equal(report.invalidVolumes,1);
 assert.equal(report.status,'CANDLE_CHECKS_NOT_PASSED');
});
test('cTrader decoder preserves malformed timestamp and missing volume as invalid values',()=>{
 const decoded=decodeTrendbars([{low:1000000,deltaOpen:100000,deltaClose:200000,deltaHigh:300000,utcTimestampInMinutes:'bad'}],2);
 assert.equal(Number.isNaN(decoded[0].time),true);
 assert.equal(Number.isNaN(decoded[0].volume),true);
 const report=inspectBrokerCandles(decoded,'M1',true,now);
 assert.equal(report.invalidTimestamps,1);
 assert.equal(report.invalidVolumes,1);
});


test('fails closed on malformed containers, sparse rows, and null candle records', () => {
  const malformed = inspectBrokerCandles(null as unknown as BrokerCandle[], 'M5', true, now);
  assert.equal(malformed.status, 'CANDLE_CHECKS_NOT_PASSED');
  assert.equal(malformed.invalidInput, true);
  const sparse = new Array(2) as BrokerCandle[];
  const sparseResult = inspectBrokerCandles(sparse, 'M5', true, now);
  assert.equal(sparseResult.invalidInput, true);
  assert.equal(sparseResult.invalidTimestamps, 2);
  const nullRow = inspectBrokerCandles([null as unknown as BrokerCandle], 'M5', true, now);
  assert.equal(nullRow.invalidOhlc, 1);
  assert.equal(nullRow.status, 'CANDLE_CHECKS_NOT_PASSED');
});

test('rejects invalid clock and history-completeness runtime values', () => {
  const invalidClock = inspectBrokerCandles(valid, 'M5', true, Number.NaN);
  assert.equal(invalidClock.invalidInput, true);
  assert.equal(invalidClock.completedCandles, 0);
  assert.equal(invalidClock.status, 'CANDLE_CHECKS_NOT_PASSED');
  const invalidCompleteness = inspectBrokerCandles(valid, 'M5', 'yes' as unknown as boolean, now);
  assert.equal(invalidCompleteness.historyComplete, false);
  assert.equal(invalidCompleteness.status, 'CANDLE_CHECKS_NOT_PASSED');
});

test('does not invoke accessor-backed candle fields', () => {
  let invoked = false;
  const row = { ...valid[0] } as BrokerCandle;
  Object.defineProperty(row, 'open', { enumerable: true, get() { invoked = true; return 10; } });
  const result = inspectBrokerCandles([row], 'M5', true, now);
  assert.equal(invoked, false);
  assert.equal(result.invalidOhlc, 1);
  assert.equal(result.status, 'CANDLE_CHECKS_NOT_PASSED');
});

test('does not accept inherited timeframe property names', () => {
  assert.throws(() => inspectBrokerCandles(valid, 'toString', true, now));
});
