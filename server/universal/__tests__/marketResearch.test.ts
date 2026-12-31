import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMarketStructure, type ResearchCandle } from '../marketResearch.ts';

function sampleCandles(): ResearchCandle[] {
  const closes = [10, 11, 12, 11, 10, 11, 13, 12, 11, 12, 14, 13, 12, 13, 15, 14];
  return closes.map((close, index) => ({
    time: index + 1,
    open: close - 0.25,
    high: close + (index % 3 === 0 ? 0.8 : 0.35),
    low: close - (index % 4 === 0 ? 0.8 : 0.35),
    close,
    volume: 100 + index * 5
  }));
}

describe('ALGONEX market research engine', () => {
  it('returns market structure, SMC gaps and candle-volume profile from supplied candles', () => {
    const report = analyzeMarketStructure(sampleCandles());
    assert.equal(report.candleCount, 16);
    assert.equal(report.dataQuality.hasVolume, true);
    assert.equal(report.dataQuality.orderFlowDelta, 'UNAVAILABLE_REQUIRES_BID_ASK_TICKS');
    assert.ok(report.volumeProfile.pointOfControl !== null);
    assert.ok(Array.isArray(report.swings));
    assert.ok(Array.isArray(report.structure));
    assert.ok(Array.isArray(report.fairValueGaps));
  });

  it('does not invent volume when candles omit it', () => {
    const candles = sampleCandles().map(({ volume: _volume, ...candle }) => candle);
    const report = analyzeMarketStructure(candles);
    assert.equal(report.dataQuality.hasVolume, false);
    assert.equal(report.volumeProfile.pointOfControl, null);
  });

  it('rejects malformed and unordered candle input', () => {
    assert.throws(() => analyzeMarketStructure(sampleCandles().slice(0, 5)), /between 12 and 10,000/);
    const candles = sampleCandles();
    candles[4].time = candles[3].time;
    assert.throws(() => analyzeMarketStructure(candles), /Invalid or unordered/);
  });
});
