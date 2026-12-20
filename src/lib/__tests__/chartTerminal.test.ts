import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSMA,
  computeEMA,
  computeRSI,
  computeBollingerBands,
  analyzeChartSnapshot,
  type ChartBar,
} from '../chartIndicators.ts';
import {
  FIB_DEFAULT_LEVELS,
  computeFibLevels,
  computeMeasure,
  createHistory,
  pushHistory,
  undoHistory,
  redoHistory,
  buildDrawingStorageKey,
  type DrawingObject,
} from '../chartDrawings.ts';

function makeBars(closes: number[], stepMs = 900_000): ChartBar[] {
  const start = Date.UTC(2026, 0, 1, 9, 0, 0);
  return closes.map((c, i) => ({
    timeUtc: new Date(start + i * stepMs).toISOString(),
    timestampMs: start + i * stepMs,
    open: c - 0.5,
    high: c + 1,
    low: c - 1,
    close: c,
    volume: 100 + i * 5,
    volumeKind: 'TICK',
  }));
}

describe('Chart Technical Indicators', () => {
  it('computes SMA with exact warmup nulls and values', () => {
    const bars = makeBars([10, 20, 30, 40, 50]);
    const sma = computeSMA(bars, 3);
    assert.deepEqual(sma, [null, null, 20, 30, 40]);
  });

  it('computes SMA-seeded EMA accurately', () => {
    const bars = makeBars([10, 20, 30, 40, 50]);
    const ema = computeEMA(bars, 3);
    assert.equal(ema[0], null);
    assert.equal(ema[1], null);
    assert.equal(ema[2], 20); // seed SMA(10,20,30)
    assert.equal(ema[3], 30); // k=0.5 => 40*0.5 + 20*0.5
    assert.equal(ema[4], 40); // 50*0.5 + 30*0.5
  });

  it('computes Wilder RSI bounded within [0, 100] and handles monotonic moves', () => {
    const up = makeBars(Array.from({ length: 20 }, (_, i) => 100 + i));
    const rsiUp = computeRSI(up, 14);
    assert.equal(rsiUp[13], null);
    assert.equal(rsiUp[14], 100);
    assert.equal(rsiUp[19], 100);

    const down = makeBars(Array.from({ length: 20 }, (_, i) => 200 - i));
    const rsiDown = computeRSI(down, 14);
    assert.equal(rsiDown[14], 0);

    const mixed = makeBars([100, 102, 101, 103, 102, 104, 103, 105, 104, 106, 105, 107, 106, 108, 107, 109, 108, 110]);
    const rsiMixed = computeRSI(mixed, 14);
    const last = rsiMixed[rsiMixed.length - 1];
    assert.ok(last !== null && last > 0 && last < 100);
  });

  it('computes Bollinger Bands using population standard deviation', () => {
    const bars = makeBars([10, 10, 10, 10]);
    const bb = computeBollingerBands(bars, 3, 2);
    assert.equal(bb[0], null);
    assert.equal(bb[1], null);
    assert.deepEqual(bb[2], { middle: 10, upper: 10, lower: 10 });

    const bars2 = makeBars([2, 4, 6]);
    const bb2 = computeBollingerBands(bars2, 3, 2);
    const pt = bb2[2];
    assert.ok(pt !== null);
    assert.equal(pt.middle, 4);
    // variance = ((4 + 0 + 4)/3) = 8/3
    const expectedSd = Math.sqrt(8 / 3);
    assert.ok(Math.abs(pt.upper - (4 + 2 * expectedSd)) < 1e-9);
    assert.ok(Math.abs(pt.lower - (4 - 2 * expectedSd)) < 1e-9);
  });

  it('has zero future-data leakage (no repainting of past bars)', () => {
    const base = makeBars([10, 12, 11, 13, 15, 14, 16, 18, 17, 19, 21, 20, 22, 24, 23, 25, 24, 26]);
    const altered = base.map((b, i) => (i >= 15 ? { ...b, close: b.close + 500, high: b.high + 500 } : b));

    const smaBase = computeSMA(base, 5);
    const smaAlt = computeSMA(altered, 5);
    const emaBase = computeEMA(base, 5);
    const emaAlt = computeEMA(altered, 5);
    const rsiBase = computeRSI(base, 14);
    const rsiAlt = computeRSI(altered, 14);
    const bbBase = computeBollingerBands(base, 5, 2);
    const bbAlt = computeBollingerBands(altered, 5, 2);

    for (let i = 0; i < 15; i++) {
      assert.equal(smaBase[i], smaAlt[i]);
      assert.equal(emaBase[i], emaAlt[i]);
      assert.equal(rsiBase[i], rsiAlt[i]);
      assert.deepEqual(bbBase[i], bbAlt[i]);
    }
  });

  it('produces timestamped honest data source tag in analyzeChartSnapshot', () => {
    const bars = makeBars(Array.from({ length: 60 }, (_, i) => 1.08 + i * 0.0005));
    const snap = analyzeChartSnapshot(bars, 'EURUSD', 'M15', 5, false);
    assert.ok(snap !== null);
    assert.equal(snap.dataSource, 'PREVIEW_DISCONNECTED');
    assert.equal(snap.trendBias, 'Bullish');
    assert.ok(snap.generatedAtUtc.endsWith('Z'));
  });
});

describe('Chart Drawings, Fibonacci, Measure & Persistence Keys', () => {
  it('computes exact Fibonacci default levels', () => {
    const lines = computeFibLevels(100, 50, FIB_DEFAULT_LEVELS);
    assert.equal(lines.length, 7);
    assert.equal(lines[0].price, 50); // 0%
    assert.equal(lines[3].price, 75); // 50%
    assert.equal(lines[6].price, 100); // 100%
    assert.ok(Math.abs(lines[4].price - (50 + 50 * 0.618)) < 1e-9);
  });

  it('computes Measure price delta, percentage, bars, and elapsed label', () => {
    const t1 = Date.UTC(2026, 0, 1, 9, 0, 0);
    const t2 = t1 + 90 * 60_000;
    const res = computeMeasure({ barIndex: 10, price: 200 }, { barIndex: 16, price: 210 }, t1, t2);
    assert.equal(res.priceDelta, 10);
    assert.equal(res.pctDelta, 5);
    assert.equal(res.barCount, 6);
    assert.equal(res.elapsedLabel, '1h 30m');
    assert.equal(res.direction, 'UP');
  });

  it('supports undo/redo history transitions', () => {
    const d1: DrawingObject = { id: 'h1', tool: 'hline', price: 1.08, color: '#059669' };
    const d2: DrawingObject = { id: 'h2', tool: 'hline', price: 1.09, color: '#059669' };
    let h = createHistory([]);
    h = pushHistory(h, [d1]);
    h = pushHistory(h, [d1, d2]);
    assert.equal(h.present.length, 2);
    h = undoHistory(h);
    assert.equal(h.present.length, 1);
    assert.equal(h.present[0].id, 'h1');
    h = redoHistory(h);
    assert.equal(h.present.length, 2);
  });

  it('isolates drawing persistence keys by user, account, symbol, and timeframe', () => {
    const k1 = buildDrawingStorageKey('u1', 'acc1', 'EURUSD', 'M15');
    const k2 = buildDrawingStorageKey('u1', 'acc1', 'EURUSD', 'H1');
    const k3 = buildDrawingStorageKey('u1', 'acc2', 'EURUSD', 'M15');
    const k4 = buildDrawingStorageKey('u2', 'acc1', 'EURUSD', 'M15');
    assert.notEqual(k1, k2);
    assert.notEqual(k1, k3);
    assert.notEqual(k1, k4);
  });
});
