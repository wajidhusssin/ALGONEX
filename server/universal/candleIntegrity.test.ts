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
test('does not count a forming candle as completed',()=>{const c={time:now/1000-60,open:10,high:11,low:9,close:10,volume:1};assert.equal(inspectBrokerCandles([c],'M1',true,now).completedCandles,0);});
test('rejects unsupported timeframes',()=>{assert.throws(()=>inspectBrokerCandles(valid,'TICK',true,now));});
