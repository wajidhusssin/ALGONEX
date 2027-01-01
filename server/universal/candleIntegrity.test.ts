import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectBrokerCandles } from './candleIntegrity.ts';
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
test('reports large time gaps as suspected without treating market closures as structural failure',()=>{const first={...valid[0],time:now/1000-3*86400};const second={...valid[1],time:now/1000-86400};const r=inspectBrokerCandles([first,second],'M5',true,now);assert.equal(r.suspectedGaps,1);assert.equal(r.status,'CANDLE_CHECKS_PASSED');});
