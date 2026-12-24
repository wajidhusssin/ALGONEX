import React, { useMemo, useRef, useState } from 'react';
import {
  computeBollingerBands,
  computeEMA,
  computeRSI,
  computeSMA,
  type ChartBar,
  type IndicatorConfig,
} from '../../lib/chartIndicators';
import {
  FIB_DEFAULT_LEVELS,
  computeFibLevels,
  computeMeasure,
  makeDrawingId,
  type DrawingObject,
  type DrawingPoint,
  type DrawingTool,
} from '../../lib/chartDrawings';

export type ChartType = 'candlestick' | 'hollow' | 'heikinashi' | 'line' | 'area' | 'baseline' | 'bars';
export type TimezoneDisplay = 'UTC' | 'LOCAL' | 'NEW_YORK';

interface ChartCanvasProps {
  bars: ChartBar[];
  symbol: string;
  timeframe: string;
  decimals: number;
  currentBid: number;
  currentAsk: number;
  chartType: ChartType;
  indicators: IndicatorConfig[];
  isDark: boolean;
  timezone: TimezoneDisplay;
  visibleCount: number;
  scrollOffset: number;
  chartShift: boolean;
  activeTool: DrawingTool;
  drawings: DrawingObject[];
  selectedDrawingId: string | null;
  onSelectDrawing: (id: string | null) => void;
  onCommitDrawings: (next: DrawingObject[]) => void;
  onZoom: (delta: number) => void;
  onPan: (deltaBars: number) => void;
}

function formatAxisTime(bar: ChartBar, timezone: TimezoneDisplay): string {
  const dt = new Date(bar.timestampMs);
  if (Number.isNaN(dt.getTime())) return bar.timeUtc;
  if (timezone === 'NEW_YORK') {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(dt);
    const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
    const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
    return `${hour}:${minute}`;
  }
  const h = timezone === 'UTC' ? dt.getUTCHours() : dt.getHours();
  const m = timezone === 'UTC' ? dt.getUTCMinutes() : dt.getMinutes();
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const ChartCanvas: React.FC<ChartCanvasProps> = ({
  bars,
  symbol,
  timeframe,
  decimals,
  currentBid,
  currentAsk,
  chartType,
  indicators,
  isDark,
  timezone,
  visibleCount,
  scrollOffset,
  chartShift,
  activeTool,
  drawings,
  selectedDrawingId,
  onSelectDrawing,
  onCommitDrawings,
  onZoom,
  onPan,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverPrice, setHoverPrice] = useState<number | null>(null);
  const [draftStart, setDraftStart] = useState<DrawingPoint | null>(null);
  const [draftEnd, setDraftEnd] = useState<DrawingPoint | null>(null);
  const [panStart, setPanStart] = useState<{ x: number; acc: number } | null>(null);
  const [draggingDrawing, setDraggingDrawing] = useState<{
    id: string;
    startBar: number;
    startPrice: number;
    orig: DrawingObject;
  } | null>(null);
  const [textModal, setTextModal] = useState<{ point: DrawingPoint; value: string; editId?: string } | null>(null);

  const shiftBars = chartShift ? 6 : 1;
  const totalBars = bars.length;
  const clampedVisible = Math.max(12, Math.min(totalBars || 12, visibleCount));
  const maxOffset = Math.max(0, totalBars - clampedVisible);
  const safeOffset = Math.max(0, Math.min(maxOffset, scrollOffset));
  const startIdx = Math.max(0, totalBars - clampedVisible - safeOffset);
  const endIdx = Math.min(totalBars, startIdx + clampedVisible);
  const visibleBars = bars.slice(startIdx, endIdx);

  const heikinAshiBars = useMemo(() => {
    let previousOpen = 0;
    let previousClose = 0;
    return visibleBars.map((bar, index) => {
      const close = (bar.open + bar.high + bar.low + bar.close) / 4;
      const open = index === 0 ? (bar.open + bar.close) / 2 : (previousOpen + previousClose) / 2;
      const high = Math.max(bar.high, open, close);
      const low = Math.min(bar.low, open, close);
      previousOpen = open;
      previousClose = close;
      return { ...bar, open, high, low, close };
    });
  }, [visibleBars]);

  // Compute all indicators across full bars array (no lookahead, preserves warmup)
  const computedOverlays = useMemo(() => {
    return indicators
      .filter((i) => i.enabled && (i.kind === 'ema' || i.kind === 'sma' || i.kind === 'bb'))
      .map((ind) => {
        if (ind.kind === 'ema') return { ind, line: computeEMA(bars, ind.period, ind.source) };
        if (ind.kind === 'sma') return { ind, line: computeSMA(bars, ind.period, ind.source) };
        return {
          ind,
          bb: computeBollingerBands(bars, ind.period, ind.stdDev ?? 2, ind.source),
        };
      });
  }, [bars, indicators]);

  const volConfig = indicators.find((i) => i.kind === 'volume' && i.enabled);
  const rsiConfig = indicators.find((i) => i.kind === 'rsi' && i.enabled);

  const rsiSeries = useMemo(
    () => (rsiConfig ? computeRSI(bars, rsiConfig.period, rsiConfig.source) : []),
    [bars, rsiConfig]
  );

  // Price scale
  const { priceMin, priceMax } = useMemo(() => {
    if (visibleBars.length === 0) return { priceMin: 0, priceMax: 1 };
    let min = Math.min(...visibleBars.map((b) => b.low), currentBid);
    let max = Math.max(...visibleBars.map((b) => b.high), currentAsk);
    for (const ov of computedOverlays) {
      if (ov.line) {
        for (let i = startIdx; i < endIdx; i++) {
          const v = ov.line[i];
          if (v !== null) {
            if (v < min) min = v;
            if (v > max) max = v;
          }
        }
      }
      if (ov.bb) {
        for (let i = startIdx; i < endIdx; i++) {
          const pt = ov.bb[i];
          if (pt) {
            if (pt.lower < min) min = pt.lower;
            if (pt.upper > max) max = pt.upper;
          }
        }
      }
    }
    const pad = (max - min) * 0.1 || Math.abs(max) * 0.001 || 0.001;
    return { priceMin: min - pad, priceMax: max + pad };
  }, [visibleBars, currentBid, currentAsk, computedOverlays, startIdx, endIdx]);

  const priceRange = priceMax - priceMin || 1;

  // Dimensions (logical SVG viewBox coordinates)
  const chartW = 1000;
  const chartH = 420;
  const padLeft = 10;
  const padRight = 76;
  const padTop = 18;
  const padBottom = 26;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const slotCount = Math.max(1, visibleBars.length + shiftBars);
  const slotW = plotW / slotCount;
  const candleW = Math.max(3, Math.min(14, slotW * 0.64));

  const xForAbsBar = (absIdx: number) => padLeft + (absIdx - startIdx + 0.5) * slotW;
  const indexForTime = (timeUtc?: string, fallback: number = 0) => {
    const target = timeUtc ? Date.parse(timeUtc) : NaN;
    if (!Number.isFinite(target) || bars.length === 0) return fallback;
    let nearest = Math.max(0, Math.min(bars.length - 1, fallback));
    let distance = Infinity;
    for (let i = 0; i < bars.length; i++) {
      const delta = Math.abs(bars[i].timestampMs - target);
      if (delta < distance) { distance = delta; nearest = i; }
    }
    return nearest;
  };
  const indexForPoint = (point: DrawingPoint) => indexForTime(point.timeUtc, point.barIndex);
  const yForPrice = (price: number) => padTop + ((priceMax - price) / priceRange) * plotH;

  const clientToChart = (clientX: number, clientY: number): DrawingPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * chartW;
    const sy = ((clientY - rect.top) / rect.height) * chartH;
    const clampedX = Math.max(padLeft, Math.min(chartW - padRight, sx));
    const clampedY = Math.max(padTop, Math.min(chartH - padBottom, sy));
    const barIndex = Math.round(startIdx + (clampedX - padLeft) / slotW - 0.5);
    const clampedBar = Math.max(0, Math.min(totalBars - 1, barIndex));
    const price = priceMax - ((clampedY - padTop) / plotH) * priceRange;
    return {
      barIndex: clampedBar,
      price,
      timeUtc: bars[clampedBar]?.timeUtc,
    };
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const pt = clientToChart(e.clientX, e.clientY);
    if (!pt) return;

    if (activeTool === 'crosshair') {
      onSelectDrawing(null);
      setPanStart({ x: e.clientX, acc: 0 });
      return;
    }

    if (activeTool === 'hline') {
      const next: DrawingObject = {
        id: makeDrawingId('hline'),
        tool: 'hline',
        price: pt.price,
        color: '#059669',
      };
      onCommitDrawings([...drawings, next]);
      onSelectDrawing(next.id);
      return;
    }

    if (activeTool === 'vline') {
      const next: DrawingObject = {
        id: makeDrawingId('vline'),
        tool: 'vline',
        barIndex: pt.barIndex,
        timeUtc: pt.timeUtc,
        color: '#64748B',
      };
      onCommitDrawings([...drawings, next]);
      onSelectDrawing(next.id);
      return;
    }

    if (activeTool === 'text') {
      setTextModal({ point: pt, value: '' });
      return;
    }

    // Two-point tools: trendline, rect, fib, measure
    setDraftStart(pt);
    setDraftEnd(pt);
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const pt = clientToChart(e.clientX, e.clientY);
    if (!pt) return;
    setHoverIdx(pt.barIndex);
    setHoverPrice(pt.price);

    if (draggingDrawing) {
      const dBar = pt.barIndex - draggingDrawing.startBar;
      const dPrice = pt.price - draggingDrawing.startPrice;
      const o = draggingDrawing.orig;
      let updated: DrawingObject = o;
      if (o.tool === 'hline') {
        updated = { ...o, price: o.price + dPrice };
      } else if (o.tool === 'vline') {
        const nb = Math.max(0, Math.min(totalBars - 1, o.barIndex + dBar));
        updated = { ...o, barIndex: nb, timeUtc: bars[nb]?.timeUtc };
      } else if (o.tool === 'text') {
        updated = {
          ...o,
          p1: {
            barIndex: Math.max(0, Math.min(totalBars - 1, o.p1.barIndex + dBar)),
            price: o.p1.price + dPrice,
            timeUtc: bars[Math.max(0, Math.min(totalBars - 1, o.p1.barIndex + dBar))]?.timeUtc,
          },
        };
      } else {
        updated = {
          ...o,
          p1: { barIndex: Math.max(0, Math.min(totalBars - 1, o.p1.barIndex + dBar)), price: o.p1.price + dPrice, timeUtc: bars[Math.max(0, Math.min(totalBars - 1, o.p1.barIndex + dBar))]?.timeUtc },
          p2: { barIndex: Math.max(0, Math.min(totalBars - 1, o.p2.barIndex + dBar)), price: o.p2.price + dPrice, timeUtc: bars[Math.max(0, Math.min(totalBars - 1, o.p2.barIndex + dBar))]?.timeUtc },
        };
      }
      onCommitDrawings(drawings.map((d) => (d.id === o.id ? updated : d)));
      return;
    }

    if (draftStart) {
      setDraftEnd(pt);
      return;
    }

    if (panStart) {
      const dx = e.clientX - panStart.x;
      const stepPx = Math.max(6, ((svgRef.current?.getBoundingClientRect().width || 800) / chartW) * slotW);
      const barsDelta = Math.trunc((dx + panStart.acc) / stepPx);
      if (barsDelta !== 0) {
        onPan(barsDelta);
        setPanStart({ x: e.clientX, acc: 0 });
      }
    }
  };

  const handleMouseUp = () => {
    if (draggingDrawing) {
      setDraggingDrawing(null);
      return;
    }
    if (panStart) {
      setPanStart(null);
      return;
    }
    if (draftStart && draftEnd) {
      if (activeTool === 'trendline') {
        const next: DrawingObject = {
          id: makeDrawingId('trend'),
          tool: 'trendline',
          p1: draftStart,
          p2: draftEnd,
          color: '#2563EB',
        };
        onCommitDrawings([...drawings, next]);
        onSelectDrawing(next.id);
      } else if (activeTool === 'rect') {
        const next: DrawingObject = {
          id: makeDrawingId('rect'),
          tool: 'rect',
          p1: draftStart,
          p2: draftEnd,
          color: '#059669',
        };
        onCommitDrawings([...drawings, next]);
        onSelectDrawing(next.id);
      } else if (activeTool === 'fib') {
        const next: DrawingObject = {
          id: makeDrawingId('fib'),
          tool: 'fib',
          p1: draftStart,
          p2: draftEnd,
          color: '#7C3AED',
          levels: FIB_DEFAULT_LEVELS,
        };
        onCommitDrawings([...drawings, next]);
        onSelectDrawing(next.id);
      }
      else if (['ray', 'arrow', 'circle', 'ellipse', 'triangle', 'fibext', 'long', 'short', 'priceRange'].includes(activeTool)) {
        const tool = activeTool as 'ray' | 'arrow' | 'circle' | 'ellipse' | 'triangle' | 'fibext' | 'long' | 'short' | 'priceRange';
        const palette: Record<typeof tool, string> = {
          ray: '#0EA5E9', arrow: '#2563EB', circle: '#8B5CF6', ellipse: '#8B5CF6',
          triangle: '#D97706', fibext: '#7C3AED', long: '#10B981', short: '#EF4444', priceRange: '#64748B',
        };
        const next: DrawingObject = {
          id: makeDrawingId(tool), tool, p1: draftStart, p2: draftEnd, color: palette[tool],
        };
        onCommitDrawings([...drawings, next]);
        onSelectDrawing(next.id);
      }
      if (activeTool !== 'measure') {
        setDraftStart(null);
        setDraftEnd(null);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    onZoom(e.deltaY > 0 ? 6 : -6);
  };

  const startDragDrawing = (e: React.MouseEvent, d: DrawingObject) => {
    e.stopPropagation();
    onSelectDrawing(d.id);
    if (activeTool !== 'crosshair') return;
    const pt = clientToChart(e.clientX, e.clientY);
    if (!pt) return;
    const normalized: DrawingObject = d.tool === 'vline'
      ? { ...d, barIndex: indexForTime(d.timeUtc, d.barIndex), timeUtc: bars[indexForTime(d.timeUtc, d.barIndex)]?.timeUtc }
      : d.tool === 'hline'
      ? d
      : d.tool === 'text'
      ? { ...d, p1: { ...d.p1, barIndex: indexForPoint(d.p1), timeUtc: bars[indexForPoint(d.p1)]?.timeUtc } }
      : { ...d, p1: { ...d.p1, barIndex: indexForPoint(d.p1), timeUtc: bars[indexForPoint(d.p1)]?.timeUtc }, p2: { ...d.p2, barIndex: indexForPoint(d.p2), timeUtc: bars[indexForPoint(d.p2)]?.timeUtc } };
    setDraggingDrawing({ id: d.id, startBar: pt.barIndex, startPrice: pt.price, orig: normalized });
  };

  const activeBar = hoverIdx !== null && bars[hoverIdx] ? bars[hoverIdx] : bars[bars.length - 1];
  const gridPrices = Array.from({ length: 6 }, (_, i) => priceMin + (priceRange / 5) * i);
  const gridColor = isDark ? '#1C293B' : '#E2E8F0';
  const axisText = isDark ? '#94A3B8' : '#475569';
  const bullColor = '#10B981';
  const bearColor = '#EF4444';

  const makeLinePath = (series: Array<number | null>) => {
    let d = '';
    for (let i = startIdx; i < endIdx; i++) {
      const val = series[i];
      if (val === null || val === undefined) continue;
      d += `${d ? ' L' : 'M'} ${xForAbsBar(i).toFixed(1)} ${yForPrice(val).toFixed(1)}`;
    }
    return d;
  };

  const mainLinePath = useMemo(() => {
    return visibleBars
      .map((b, idx) => `${idx === 0 ? 'M' : 'L'} ${xForAbsBar(startIdx + idx).toFixed(1)} ${yForPrice(b.close).toFixed(1)}`)
      .join(' ');
  }, [visibleBars, startIdx, slotW, priceMin, priceRange]);

  const volMax = Math.max(1, ...visibleBars.map((b) => b.volume));
  const volKindLabel = visibleBars[visibleBars.length - 1]?.volumeKind === 'REAL' ? 'Real Volume' : 'Tick Volume';

  const measureInfo =
    activeTool === 'measure' && draftStart && draftEnd
      ? computeMeasure(
          draftStart,
          draftEnd,
          bars[draftStart.barIndex]?.timestampMs,
          bars[draftEnd.barIndex]?.timestampMs
        )
      : null;

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-[#0B1220] select-none overflow-hidden">
      {/* Compact OHLC & Indicator Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1 border-b border-[#E2E8F0] dark:border-[#1C293B] text-[11px] font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-sans font-semibold text-[#0F172A] dark:text-white">
            {symbol} · {timeframe}
          </span>
          {activeBar && (
            <>
              <span className="text-[#64748B]">O <span className="text-[#0F172A] dark:text-white">{activeBar.open.toFixed(decimals)}</span></span>
              <span className="text-[#64748B]">H <span className="text-[#0F172A] dark:text-white">{activeBar.high.toFixed(decimals)}</span></span>
              <span className="text-[#64748B]">L <span className="text-[#0F172A] dark:text-white">{activeBar.low.toFixed(decimals)}</span></span>
              <span className="text-[#64748B]">
                C{' '}
                <span className={activeBar.close >= activeBar.open ? 'text-[#059669] dark:text-[#10B981] font-semibold' : 'text-[#EF4444] font-semibold'}>
                  {activeBar.close.toFixed(decimals)}
                </span>
              </span>
              <span className="text-[#64748B]">
                {volKindLabel === 'Real Volume' ? 'Vol' : 'TickVol'}{' '}
                <span className="text-[#0F172A] dark:text-white">{activeBar.volume}</span>
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[10.5px]">
          {computedOverlays.map(({ ind, line, bb }) => {
            const idx = hoverIdx !== null ? hoverIdx : bars.length - 1;
            const val = line ? line[idx] : bb?.[idx]?.middle ?? null;
            return (
              <span key={ind.id} className="inline-flex items-center gap-1" style={{ color: ind.color }}>
                <span className="font-sans font-medium">{ind.label}</span>
                <span>{val !== null ? val.toFixed(decimals) : '—'}</span>
              </span>
            );
          })}
          {measureInfo && (
            <button
              type="button"
              onClick={() => {
                setDraftStart(null);
                setDraftEnd(null);
              }}
              className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-sans text-[10px]"
            >
              Clear Ruler
            </button>
          )}
        </div>
      </div>

      {/* Main Price SVG */}
      <div className="flex-1 min-h-[260px] relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${chartW} ${chartH}`}
          preserveAspectRatio="none"
          className={`w-full h-full ${activeTool === 'crosshair' ? 'cursor-crosshair' : 'cursor-cell'}`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            setHoverIdx(null);
            setHoverPrice(null);
            setPanStart(null);
            setDraggingDrawing(null);
          }}
          onWheel={handleWheel}
          role="img"
          aria-label={`${symbol} ${timeframe} ${chartType} trading chart`}
        >
          <defs><marker id="chart-arrow-head" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L6,3 z" fill="#2563EB" /></marker></defs>
          {/* Grid */}
          {gridPrices.map((p, i) => (
            <g key={i}>
              <line
                x1={padLeft}
                y1={yForPrice(p)}
                x2={chartW - padRight}
                y2={yForPrice(p)}
                stroke={gridColor}
                strokeWidth="0.7"
                strokeDasharray="2 3"
              />
              <text
                x={chartW - padRight + 6}
                y={yForPrice(p) + 3.5}
                fontSize="10"
                fill={axisText}
                fontFamily="JetBrains Mono, monospace"
              >
                {p.toFixed(decimals)}
              </text>
            </g>
          ))}

          {/* Right price axis border */}
          <line x1={chartW - padRight} y1={padTop} x2={chartW - padRight} y2={chartH - padBottom} stroke={gridColor} strokeWidth="1" />
          <line x1={padLeft} y1={chartH - padBottom} x2={chartW - padRight} y2={chartH - padBottom} stroke={gridColor} strokeWidth="1" />

          {/* X-axis labels */}
          {visibleBars.map((b, idx) => {
            const step = Math.max(1, Math.ceil(visibleBars.length / 8));
            if (idx % step !== 0) return null;
            return (
              <text
                key={idx}
                x={xForAbsBar(startIdx + idx)}
                y={chartH - 8}
                fontSize="10"
                fill={axisText}
                textAnchor="middle"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatAxisTime(b, timezone)}
              </text>
            );
          })}

          {/* Indicator Overlays */}
          {computedOverlays.map(({ ind, line, bb }) => {
            if (line) {
              const path = makeLinePath(line);
              return path ? (
                <path key={ind.id} d={path} fill="none" stroke={ind.color} strokeWidth="1.5" />
              ) : null;
            }
            if (bb) {
              const uPath = makeLinePath(bb.map((p) => (p ? p.upper : null)));
              const mPath = makeLinePath(bb.map((p) => (p ? p.middle : null)));
              const lPath = makeLinePath(bb.map((p) => (p ? p.lower : null)));
              return (
                <g key={ind.id}>
                  {uPath && <path d={uPath} fill="none" stroke={ind.color} strokeWidth="1" strokeDasharray="3 2" opacity="0.85" />}
                  {mPath && <path d={mPath} fill="none" stroke={ind.color} strokeWidth="1.2" opacity="0.7" />}
                  {lPath && <path d={lPath} fill="none" stroke={ind.color} strokeWidth="1" strokeDasharray="3 2" opacity="0.85" />}
                </g>
              );
            }
            if (d.tool === 'ray' || d.tool === 'arrow' || d.tool === 'circle' || d.tool === 'ellipse' || d.tool === 'triangle' || d.tool === 'fibext' || d.tool === 'long' || d.tool === 'short' || d.tool === 'priceRange') {
              const x1 = xForAbsBar(indexForPoint(d.p1));
              const x2 = xForAbsBar(indexForPoint(d.p2));
              const y1 = yForPrice(d.p1.price);
              const y2 = yForPrice(d.p2.price);
              const left = Math.min(x1, x2), right = Math.max(x1, x2);
              const top = Math.min(y1, y2), bottom = Math.max(y1, y2);
              const width = Math.max(3, right - left), height = Math.max(3, bottom - top);
              if (d.tool === 'ray') {
                const dx = x2 - x1, dy = y2 - y1;
                const endX = dx >= 0 ? chartW - padRight : padLeft;
                const endY = Math.max(padTop, Math.min(chartH - padBottom, y1 + (endX - x1) * (dy / (dx || 0.0001))));
                return <g key={d.id} onMouseDown={(e) => startDragDrawing(e, d)} className="cursor-move"><line x1={x1} y1={y1} x2={endX} y2={endY} stroke="transparent" strokeWidth="10" /><line x1={x1} y1={y1} x2={endX} y2={endY} stroke={d.color} strokeWidth={strokeW} /></g>;
              }
              if (d.tool === 'arrow') return <g key={d.id} onMouseDown={(e) => startDragDrawing(e, d)} className="cursor-move"><line x1={x1} y1={y1} x2={x2} y2={y2} stroke={d.color} strokeWidth={strokeW} markerEnd="url(#chart-arrow-head)" /><line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth="10" /></g>;
              if (d.tool === 'circle' || d.tool === 'ellipse') return <ellipse key={d.id} cx={(x1+x2)/2} cy={(y1+y2)/2} rx={width/2} ry={d.tool === 'circle' ? Math.max(width,height)/2 : height/2} fill={d.color} fillOpacity="0.08" stroke={d.color} strokeWidth={strokeW} onMouseDown={(e) => startDragDrawing(e,d)} className="cursor-move" />;
              if (d.tool === 'triangle') return <polygon key={d.id} points={`${(x1+x2)/2},${top} ${right},${bottom} ${left},${bottom}`} fill={d.color} fillOpacity="0.08" stroke={d.color} strokeWidth={strokeW} onMouseDown={(e) => startDragDrawing(e,d)} className="cursor-move" />;
              if (d.tool === 'fibext') {
                const levels = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];
                return <g key={d.id} onMouseDown={(e) => startDragDrawing(e,d)} className="cursor-move">{levels.map(level => { const price=d.p2.price+(d.p2.price-d.p1.price)*level; const y=yForPrice(price); return <g key={level}><line x1={left} y1={y} x2={chartW-padRight} y2={y} stroke={d.color} strokeWidth={level===1?1.6:0.9} strokeDasharray={level===1?'none':'4 3'} /><text x={left+4} y={y-3} fill={d.color} fontSize="9">{(level*100).toFixed(1)}% · {price.toFixed(decimals)}</text></g>; })}</g>;
              }
              if (d.tool === 'long' || d.tool === 'short') {
                const entry=d.p1.price, stop=d.p2.price, risk=Math.abs(entry-stop), target= d.tool === 'long' ? entry+risk*2 : entry-risk*2;
                const stopY=yForPrice(stop), entryY=yForPrice(entry), targetY=yForPrice(target);
                const rewardTop=Math.min(entryY,targetY), rewardHeight=Math.max(2,Math.abs(entryY-targetY));
                const riskTop=Math.min(entryY,stopY), riskHeight=Math.max(2,Math.abs(entryY-stopY));
                return <g key={d.id} onMouseDown={(e) => startDragDrawing(e,d)} className="cursor-move"><rect x={left} y={rewardTop} width={Math.max(24,width)} height={rewardHeight} fill="#10B981" fillOpacity="0.16" stroke="#10B981" /><rect x={left} y={riskTop} width={Math.max(24,width)} height={riskHeight} fill="#EF4444" fillOpacity="0.16" stroke="#EF4444" /><line x1={left} y1={entryY} x2={Math.max(left+24,right)} y2={entryY} stroke={d.color} strokeDasharray="3 2" /><text x={left+4} y={rewardTop+12} fill="#059669" fontSize="10">{d.tool==='long'?'LONG':'SHORT'} · 2R target</text><text x={left+4} y={riskTop+12} fill="#DC2626" fontSize="9">Stop · {risk.toFixed(decimals)}</text></g>;
              }
              return <g key={d.id} onMouseDown={(e) => startDragDrawing(e,d)} className="cursor-move"><rect x={left} y={top} width={width} height={height} fill={d.color} fillOpacity="0.08" stroke={d.color} strokeDasharray="4 2" /><text x={left+4} y={top-4} fill={d.color} fontSize="9">{d.p2.price>=d.p1.price?'+':''}{(d.p2.price-d.p1.price).toFixed(decimals)} ({d.p1.price ? (((d.p2.price-d.p1.price)/d.p1.price)*100).toFixed(2):'0'}%)</text></g>;
            }

            return null;
          })}

          {/* Price display modes — all derived from authenticated broker candles */}
          {chartType === 'line' ? (
            <path d={mainLinePath} fill="none" stroke="#059669" strokeWidth="1.8" />
          ) : chartType === 'area' || chartType === 'baseline' ? (
            <g>
              {chartType === 'baseline' && visibleBars.length > 0 && <line x1={padLeft} y1={yForPrice(visibleBars[0].close)} x2={chartW-padRight} y2={yForPrice(visibleBars[0].close)} stroke="#94A3B8" strokeDasharray="4 3" />}
              {chartType === 'area' && <path d={mainLinePath + ` L ${xForAbsBar(endIdx-1)} ${padTop+plotH} L ${xForAbsBar(startIdx)} ${padTop+plotH} Z`} fill="#10B981" fillOpacity="0.14" stroke="none" />}
              <path d={mainLinePath} fill="none" stroke={chartType === 'baseline' && visibleBars.length && visibleBars[visibleBars.length-1].close < visibleBars[0].close ? "#EF4444" : "#059669"} strokeWidth="2" />
            </g>
          ) : (chartType === 'candlestick' || chartType === 'hollow' || chartType === 'heikinashi') ? (
            (chartType === 'heikinashi' ? heikinAshiBars : visibleBars).map((b, idx) => {
              const absIdx = startIdx + idx;
              const bull = b.close >= b.open;
              const color = bull ? bullColor : bearColor;
              const x = xForAbsBar(absIdx);
              const top = yForPrice(Math.max(b.open, b.close));
              const bot = yForPrice(Math.min(b.open, b.close));
              const h = Math.max(1.2, bot - top);
              return <g key={absIdx}>
                <line x1={x} y1={yForPrice(b.high)} x2={x} y2={yForPrice(b.low)} stroke={color} strokeWidth="1.2" />
                <rect x={x-candleW/2} y={top} width={candleW} height={h} fill={chartType === 'hollow' && bull ? (isDark ? '#0B1220' : '#FFFFFF') : color} stroke={color} strokeWidth="1.2" rx="0.5" />
              </g>;
            })
          ) : (
            visibleBars.map((b, idx) => {
              const absIdx = startIdx + idx;
              const color = b.close >= b.open ? bullColor : bearColor;
              const x = xForAbsBar(absIdx);
              return <g key={absIdx} stroke={color} strokeWidth="1.25" strokeLinecap="square">
                <line x1={x} y1={yForPrice(b.high)} x2={x} y2={yForPrice(b.low)} />
                <line x1={x-candleW*0.38} y1={yForPrice(b.open)} x2={x} y2={yForPrice(b.open)} />
                <line x1={x} y1={yForPrice(b.close)} x2={x+candleW*0.38} y2={yForPrice(b.close)} />
              </g>;
            })
          )}

          {/* Current Bid Price Line */}
          {currentBid >= priceMin && currentBid <= priceMax && (
            <g>
              <line
                x1={padLeft}
                y1={yForPrice(currentBid)}
                x2={chartW - padRight}
                y2={yForPrice(currentBid)}
                stroke="#059669"
                strokeDasharray="4 3"
                strokeWidth="1"
              />
              <rect
                x={chartW - padRight + 2}
                y={yForPrice(currentBid) - 8}
                width={padRight - 4}
                height={16}
                rx="2"
                fill="#059669"
              />
              <text
                x={chartW - padRight + 6}
                y={yForPrice(currentBid) + 3.5}
                fontSize="10"
                fontWeight="600"
                fill="#FFFFFF"
                fontFamily="JetBrains Mono, monospace"
              >
                {currentBid.toFixed(decimals)}
              </text>
            </g>
          )}

          {/* Persisted Drawings */}
          {drawings.map((d) => {
            const isSel = selectedDrawingId === d.id;
            const strokeW = isSel ? 2.2 : 1.5;

            if (d.tool === 'hline') {
              const y = yForPrice(d.price);
              return (
                <g key={d.id} onMouseDown={(e) => startDragDrawing(e, d)} className="cursor-move">
                  <line x1={padLeft} y1={y} x2={chartW - padRight} y2={y} stroke="transparent" strokeWidth="10" />
                  <line x1={padLeft} y1={y} x2={chartW - padRight} y2={y} stroke={d.color} strokeWidth={strokeW} strokeDasharray={isSel ? 'none' : '5 3'} />
                  <text x={padLeft + 6} y={y - 4} fontSize="9.5" fill={d.color} fontFamily="JetBrains Mono, monospace">
                    {d.price.toFixed(decimals)}
                  </text>
                </g>
              );
            }

            if (d.tool === 'vline') {
              const x = xForAbsBar(indexForTime(d.timeUtc, d.barIndex));
              return (
                <g key={d.id} onMouseDown={(e) => startDragDrawing(e, d)} className="cursor-move">
                  <line x1={x} y1={padTop} x2={x} y2={chartH - padBottom} stroke="transparent" strokeWidth="10" />
                  <line x1={x} y1={padTop} x2={x} y2={chartH - padBottom} stroke={d.color} strokeWidth={strokeW} strokeDasharray="4 3" />
                </g>
              );
            }

            if (d.tool === 'trendline') {
              const x1 = xForAbsBar(indexForPoint(d.p1));
              const y1 = yForPrice(d.p1.price);
              const x2 = xForAbsBar(indexForPoint(d.p2));
              const y2 = yForPrice(d.p2.price);
              return (
                <g key={d.id} onMouseDown={(e) => startDragDrawing(e, d)} className="cursor-move">
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth="10" />
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={d.color} strokeWidth={strokeW} />
                  {isSel && (
                    <>
                      <circle cx={x1} cy={y1} r="4" fill="#FFFFFF" stroke={d.color} strokeWidth="1.5" />
                      <circle cx={x2} cy={y2} r="4" fill="#FFFFFF" stroke={d.color} strokeWidth="1.5" />
                    </>
                  )}
                </g>
              );
            }

            if (d.tool === 'rect') {
              const x1 = xForAbsBar(indexForPoint(d.p1));
              const x2 = xForAbsBar(indexForPoint(d.p2));
              const y1 = yForPrice(d.p1.price);
              const y2 = yForPrice(d.p2.price);
              return (
                <rect
                  key={d.id}
                  x={Math.min(x1, x2)}
                  y={Math.min(y1, y2)}
                  width={Math.max(4, Math.abs(x2 - x1))}
                  height={Math.max(4, Math.abs(y2 - y1))}
                  fill={d.color}
                  fillOpacity="0.12"
                  stroke={d.color}
                  strokeWidth={strokeW}
                  className="cursor-move"
                  onMouseDown={(e) => startDragDrawing(e, d)}
                />
              );
            }

            if (d.tool === 'fib') {
              const x1 = Math.min(xForAbsBar(indexForPoint(d.p1)), xForAbsBar(indexForPoint(d.p2)));
              const x2 = Math.max(xForAbsBar(indexForPoint(d.p1)), xForAbsBar(indexForPoint(d.p2)), x1 + 60);
              const lines = computeFibLevels(d.p1.price, d.p2.price, d.levels);
              return (
                <g key={d.id} onMouseDown={(e) => startDragDrawing(e, d)} className="cursor-move">
                  {lines.map((lv) => {
                    const y = yForPrice(lv.price);
                    return (
                      <g key={lv.ratio}>
                        <line x1={x1} y1={y} x2={x2} y2={y} stroke={d.color} strokeWidth={lv.ratio === 0 || lv.ratio === 1 ? 1.5 : 0.9} opacity="0.85" />
                        <text x={x2 + 4} y={y + 3} fontSize="9" fill={d.color} fontFamily="JetBrains Mono, monospace">
                          {lv.label} ({lv.price.toFixed(decimals)})
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            }

            if (d.tool === 'text') {
              const x = xForAbsBar(indexForPoint(d.p1));
              const y = yForPrice(d.p1.price);
              return (
                <g
                  key={d.id}
                  onMouseDown={(e) => startDragDrawing(e, d)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setTextModal({ point: d.p1, value: d.text, editId: d.id });
                  }}
                  className="cursor-move"
                >
                  <text
                    x={x}
                    y={y}
                    fontSize="11"
                    fontWeight="600"
                    fill={isSel ? '#059669' : d.color}
                    fontFamily="Inter, sans-serif"
                  >
                    {d.text}
                  </text>
                </g>
              );
            }

            return null;
          })}

          {/* Draft preview for 2-point drawing or Measure ruler */}
          {draftStart && draftEnd && (
            <>
              {activeTool === 'trendline' && (
                <line
                  x1={xForAbsBar(draftStart.barIndex)}
                  y1={yForPrice(draftStart.price)}
                  x2={xForAbsBar(draftEnd.barIndex)}
                  y2={yForPrice(draftEnd.price)}
                  stroke="#2563EB"
                  strokeWidth="1.5"
                  strokeDasharray="4 2"
                />
              )}
              {activeTool === 'rect' && (
                <rect
                  x={Math.min(xForAbsBar(draftStart.barIndex), xForAbsBar(draftEnd.barIndex))}
                  y={Math.min(yForPrice(draftStart.price), yForPrice(draftEnd.price))}
                  width={Math.abs(xForAbsBar(draftEnd.barIndex) - xForAbsBar(draftStart.barIndex))}
                  height={Math.abs(yForPrice(draftEnd.price) - yForPrice(draftStart.price))}
                  fill="#059669"
                  fillOpacity="0.1"
                  stroke="#059669"
                  strokeDasharray="4 2"
                />
              )}
              {activeTool === 'fib' && (
                <g opacity="0.75">
                  {computeFibLevels(draftStart.price, draftEnd.price).map((lv) => (
                    <line
                      key={lv.ratio}
                      x1={Math.min(xForAbsBar(draftStart.barIndex), xForAbsBar(draftEnd.barIndex))}
                      y1={yForPrice(lv.price)}
                      x2={Math.max(xForAbsBar(draftStart.barIndex), xForAbsBar(draftEnd.barIndex)) + 40}
                      y2={yForPrice(lv.price)}
                      stroke="#7C3AED"
                      strokeDasharray="3 2"
                    />
                  ))}
                </g>
              )}
              {activeTool === 'measure' && measureInfo && (
                <g>
                  <rect
                    x={Math.min(xForAbsBar(draftStart.barIndex), xForAbsBar(draftEnd.barIndex))}
                    y={Math.min(yForPrice(draftStart.price), yForPrice(draftEnd.price))}
                    width={Math.max(2, Math.abs(xForAbsBar(draftEnd.barIndex) - xForAbsBar(draftStart.barIndex)))}
                    height={Math.max(2, Math.abs(yForPrice(draftEnd.price) - yForPrice(draftStart.price)))}
                    fill={measureInfo.priceDelta >= 0 ? '#10B981' : '#EF4444'}
                    fillOpacity="0.12"
                    stroke={measureInfo.priceDelta >= 0 ? '#10B981' : '#EF4444'}
                    strokeWidth="1.2"
                  />
                  <rect
                    x={Math.min(chartW - padRight - 175, Math.max(padLeft, xForAbsBar(draftEnd.barIndex) + 6))}
                    y={Math.max(padTop, yForPrice(draftEnd.price) - 34)}
                    width="168"
                    height="32"
                    rx="4"
                    fill={isDark ? '#151F30' : '#0F172A'}
                  />
                  <text
                    x={Math.min(chartW - padRight - 168, Math.max(padLeft + 7, xForAbsBar(draftEnd.barIndex) + 13))}
                    y={Math.max(padTop + 13, yForPrice(draftEnd.price) - 20)}
                    fontSize="9.5"
                    fill="#FFFFFF"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    Δ {measureInfo.priceDelta >= 0 ? '+' : ''}{measureInfo.priceDelta.toFixed(decimals)} ({measureInfo.pctDelta >= 0 ? '+' : ''}{measureInfo.pctDelta.toFixed(2)}%)
                  </text>
                  <text
                    x={Math.min(chartW - padRight - 168, Math.max(padLeft + 7, xForAbsBar(draftEnd.barIndex) + 13))}
                    y={Math.max(padTop + 26, yForPrice(draftEnd.price) - 7)}
                    fontSize="9"
                    fill="#CBD5E1"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {measureInfo.barCount} bars · {measureInfo.elapsedLabel}
                  </text>
                </g>
              )}
            </>
          )}

          {/* Crosshair */}
          {hoverIdx !== null && hoverPrice !== null && (
            <g pointerEvents="none">
              <line
                x1={xForAbsBar(hoverIdx)}
                y1={padTop}
                x2={xForAbsBar(hoverIdx)}
                y2={chartH - padBottom}
                stroke={isDark ? '#475569' : '#94A3B8'}
                strokeDasharray="3 3"
                strokeWidth="0.9"
              />
              <line
                x1={padLeft}
                y1={yForPrice(hoverPrice)}
                x2={chartW - padRight}
                y2={yForPrice(hoverPrice)}
                stroke={isDark ? '#475569' : '#94A3B8'}
                strokeDasharray="3 3"
                strokeWidth="0.9"
              />
              <rect
                x={chartW - padRight + 2}
                y={yForPrice(hoverPrice) - 8}
                width={padRight - 4}
                height={16}
                rx="2"
                fill={isDark ? '#334155' : '#1E293B'}
              />
              <text
                x={chartW - padRight + 6}
                y={yForPrice(hoverPrice) + 3.5}
                fontSize="10"
                fill="#FFFFFF"
                fontFamily="JetBrains Mono, monospace"
              >
                {hoverPrice.toFixed(decimals)}
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Volume Subpanel */}
      {volConfig && (
        <div className="h-16 border-t border-[#E2E8F0] dark:border-[#1C293B] relative px-2.5 pt-1">
          <div className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-0.5">
            {volKindLabel}
          </div>
          <svg viewBox={`0 0 ${chartW} 44`} preserveAspectRatio="none" className="w-full h-11">
            {visibleBars.map((b, idx) => {
              const x = xForAbsBar(startIdx + idx);
              const h = Math.max(2, (b.volume / volMax) * 40);
              return (
                <rect
                  key={idx}
                  x={x - candleW / 2}
                  y={42 - h}
                  width={candleW}
                  height={h}
                  fill={b.close >= b.open ? bullColor : bearColor}
                  opacity="0.45"
                />
              );
            })}
          </svg>
        </div>
      )}

      {/* Wilder RSI Subpanel */}
      {rsiConfig && (
        <div className="h-20 border-t border-[#E2E8F0] dark:border-[#1C293B] px-2.5 pt-1">
          <div className="flex items-center justify-between text-[10px] mb-0.5">
            <span className="font-medium text-[#64748B] dark:text-[#94A3B8]">
              RSI ({rsiConfig.period}) · Wilder
            </span>
            <span className="font-mono tabular-nums text-[#0F172A] dark:text-white">
              {rsiSeries[hoverIdx !== null ? hoverIdx : bars.length - 1]?.toFixed(1) ?? '—'}
            </span>
          </div>
          <svg viewBox={`0 0 ${chartW} 56`} preserveAspectRatio="none" className="w-full h-14">
            {[70, 50, 30].map((lv) => {
              const y = 4 + ((100 - lv) / 100) * 48;
              return (
                <g key={lv}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={chartW - padRight}
                    y2={y}
                    stroke={lv === 50 ? gridColor : isDark ? '#475569' : '#CBD5E1'}
                    strokeDasharray="3 3"
                    strokeWidth="0.7"
                  />
                  <text x={chartW - padRight + 6} y={y + 3} fontSize="9.5" fill={axisText} fontFamily="JetBrains Mono, monospace">
                    {lv}
                  </text>
                </g>
              );
            })}
            <path
              d={(() => {
                let d = '';
                for (let i = startIdx; i < endIdx; i++) {
                  const v = rsiSeries[i];
                  if (v === null || v === undefined) continue;
                  const y = 4 + ((100 - v) / 100) * 48;
                  d += `${d ? ' L' : 'M'} ${xForAbsBar(i).toFixed(1)} ${y.toFixed(1)}`;
                }
                return d;
              })()}
              fill="none"
              stroke={rsiConfig.color}
              strokeWidth="1.5"
            />
          </svg>
        </div>
      )}

      {/* Text Annotation Modal (no window.prompt) */}
      {textModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-xs rounded-lg border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] p-4 shadow-xl space-y-3">
            <h3 className="text-xs font-semibold text-[#0F172A] dark:text-white">
              {textModal.editId ? 'Edit Chart Note' : 'Add Chart Note'}
            </h3>
            <input
              type="text"
              autoFocus
              value={textModal.value}
              onChange={(e) => setTextModal({ ...textModal, value: e.target.value })}
              placeholder="Support retest, liquidity zone..."
              className="w-full h-8 px-2.5 rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#0F172A] text-xs text-[#0F172A] dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTextModal(null)}
                className="h-7 px-2.5 rounded border border-[#E2E8F0] dark:border-[#2A3B52] text-xs text-[#475569] dark:text-[#94A3B8]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!textModal.value.trim()}
                onClick={() => {
                  const trimmed = textModal.value.trim();
                  if (!trimmed) return;
                  if (textModal.editId) {
                    onCommitDrawings(
                      drawings.map((d) =>
                        d.id === textModal.editId && d.tool === 'text' ? { ...d, text: trimmed } : d
                      )
                    );
                  } else {
                    const next: DrawingObject = {
                      id: makeDrawingId('text'),
                      tool: 'text',
                      p1: textModal.point,
                      text: trimmed,
                      color: isDark ? '#F8FAFC' : '#0F172A',
                    };
                    onCommitDrawings([...drawings, next]);
                    onSelectDrawing(next.id);
                  }
                  setTextModal(null);
                }}
                className="h-7 px-3 rounded bg-[#059669] hover:bg-[#047857] text-xs font-semibold text-white disabled:opacity-40"
              >
                Save Note
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
