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

  it('keeps an older confirmed swing active until a newer pivot is confirmed', () => {
    const highs = [11, 12, 15, 13, 14, 17, 16, 16, 15, 14, 15, 14, 13, 12, 13, 12];
    const closes = [10, 11, 14, 12, 13, 14.8, 15.5, 15.2, 14.5, 13.8, 14.2, 13.5, 12.8, 11.8, 12.5, 11.5];
    const candles = highs.map((high, index) => ({
      time: index + 1,
      open: closes[index] - 0.1,
      high,
      low: closes[index] - 1,
      close: closes[index],
      volume: 100
    }));
    const report = analyzeMarketStructure(candles, { pivotStrength: 2 });
    // The pivot at index 5 is not confirmed until index 7. The close at
    // index 6 therefore still breaks the previous confirmed high at index 2.
    assert.ok(report.swings.some((swing) => swing.index === 2 && swing.kind === 'HIGH'));
    assert.ok(report.swings.some((swing) => swing.index === 5 && swing.kind === 'HIGH'));
    assert.ok(report.structure.some((event) => event.index === 6 && event.type === 'BOS' && event.level === 15));
  });
});
