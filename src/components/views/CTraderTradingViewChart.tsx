import React, { useEffect, useMemo, useRef, useState } from 'react';

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Props = {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  digits: number;
  bid: number | null;
  ask: number | null;
  error?: string;
  onRetry: () => void;
};

declare global {
  interface Window { LightweightCharts?: any; }
}

export const CTraderTradingViewChart: React.FC<Props> = ({
  candles, symbol, timeframe, digits, bid, ask, error, onRetry
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<any>(null);
  const candleSeriesRef = useRef<any>(null);
  const volumeSeriesRef = useRef<any>(null);
  const bidLineRef = useRef<any>(null);
  const askLineRef = useRef<any>(null);
  const drawingsRef = useRef<any[]>([]);
  const firstPointRef = useRef<{ time: number; price: number } | null>(null);
  const activeToolRef = useRef('cursor');
  const identityRef = useRef('');
  const [activeTool, setActiveTool] = useState('cursor');
  const [drawingCount, setDrawingCount] = useState(0);
  useEffect(() => { activeToolRef.current = activeTool; firstPointRef.current = null; }, [activeTool]);
  const [libraryReady, setLibraryReady] = useState(() => Boolean(window.LightweightCharts));
  const [libraryError, setLibraryError] = useState('');

  useEffect(() => {
    if (window.LightweightCharts) { setLibraryReady(true); return; }
    const existing = document.querySelector<HTMLScriptElement>('script[data-algonex-tradingview]');
    const script = existing || document.createElement('script');
    const fail = () => setLibraryError('TradingView chart library could not be loaded. Check the browser network connection and refresh.');
    const ready = () => {
      if (window.LightweightCharts) setLibraryReady(true);
      else fail();
    };
    if (!existing) {
      script.src = 'https://unpkg.com/lightweight-charts@5.0.9/dist/lightweight-charts.standalone.production.js';
      script.async = true;
      script.dataset.algonexTradingview = 'true';
      script.onload = ready;
      script.onerror = fail;
      document.head.appendChild(script);
    } else {
      script.addEventListener('load', ready, { once: true });
      script.addEventListener('error', fail, { once: true });
      if (window.LightweightCharts) ready();
    }
    return () => {
      script.removeEventListener('load', ready);
      script.removeEventListener('error', fail);
    };
  }, []);

  useEffect(() => {
    if (!libraryReady || !hostRef.current || !window.LightweightCharts) return;
    const lib = window.LightweightCharts;
    const chart = lib.createChart(hostRef.current, {
      autoSize: true,
      width: hostRef.current.clientWidth || 900,
      height: 520,
      layout: {
        background: { type: lib.ColorType.Solid, color: '#ffffff' },
        textColor: '#334155',
        fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
        fontSize: 12,
        attributionLogo: true
      },
      grid: {
        vertLines: { color: '#edf1f5' },
        horzLines: { color: '#edf1f5' }
      },
      crosshair: {
        mode: lib.CrosshairMode.Normal,
        vertLine: { color: '#94a3b8', width: 1, style: lib.LineStyle.Dashed, labelBackgroundColor: '#475569' },
        horzLine: { color: '#8da2bd', width: 1, style: lib.LineStyle.Dashed, labelBackgroundColor: '#334155' }
      },
      rightPriceScale: { borderColor: '#d8dee8', scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: {
        borderColor: '#d8dee8',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
        barSpacing: 8,
        fixLeftEdge: false
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true }
    });
    const candlesSeries = chart.addSeries(lib.CandlestickSeries, {
      upColor: '#16c784',
      downColor: '#ea3943',
      borderUpColor: '#16c784',
      borderDownColor: '#ea3943',
      wickUpColor: '#16c784',
      wickDownColor: '#ea3943',
      priceLineVisible: false,
      lastValueVisible: true,
      priceFormat: { type: 'price', precision: digits, minMove: Math.pow(10, -digits) }
    });
    const volumeSeries = chart.addSeries(lib.HistogramSeries, {
      priceFormat: { type: 'custom', minMove: 1, formatter: (value: number) => Math.round(value).toLocaleString('en-US') },
      priceScaleId: 'volume',
      lastValueVisible: false,
      priceLineVisible: false
    });
    chart.priceScale('volume').applyOptions({
      visible: true,
      scaleMargins: { top: 0.80, bottom: 0 },
      borderVisible: false,
      entireTextOnly: true
    });
    chartRef.current = chart;
    candleSeriesRef.current = candlesSeries;
    volumeSeriesRef.current = volumeSeries;
    const onChartClick = (param: any) => {
      const tool = activeToolRef.current;
      if (!tool || tool === 'cursor' || !param?.time || !param?.point) return;
      const price = candlesSeries.coordinateToPrice(param.point.y);
      const time = typeof param.time === 'number' ? param.time : null;
      if (price == null || !Number.isFinite(price) || time == null) return;
      if (tool === 'horizontal') {
        const line = candlesSeries.createPriceLine({ price, color: '#2563eb', lineWidth: 2, lineStyle: lib.LineStyle.Solid, axisLabelVisible: true, title: '水平線' });
        drawingsRef.current.push({ kind: 'price', series: candlesSeries, item: line });
      } else if (tool === 'trendline' || tool === 'fibonacci') {
        const first = firstPointRef.current;
        if (!first) { firstPointRef.current = { time, price }; return; }
        if (first.time === time) { firstPointRef.current = null; return; }
        if (tool === 'trendline') {
          const lineSeries = chart.addSeries(lib.LineSeries, { color: '#2563eb', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: true });
          lineSeries.setData([{ time: Math.min(first.time, time), value: first.time < time ? first.price : price }, { time: Math.max(first.time, time), value: first.time < time ? price : first.price }]);
          drawingsRef.current.push({ kind: 'series', series: lineSeries });
        } else {
          const low = Math.min(first.price, price), high = Math.max(first.price, price);
          [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].forEach((level) => {
            const line = candlesSeries.createPriceLine({ price: high - (high - low) * level, color: level === 0 || level === 1 ? '#7c3aed' : '#a78bfa', lineWidth: 1, lineStyle: lib.LineStyle.Dashed, axisLabelVisible: true, title: (level * 100).toFixed(1) + '%' });
            drawingsRef.current.push({ kind: 'price', series: candlesSeries, item: line });
          });
        }
        firstPointRef.current = null;
      }
      setDrawingCount(drawingsRef.current.length);
    };
    chart.subscribeClick(onChartClick);
    const resize = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0) chart.applyOptions({ width: Math.floor(rect.width) });
    });
    resize.observe(hostRef.current);
    return () => {
      resize.disconnect();
      chart.unsubscribeClick(onChartClick);
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      bidLineRef.current = null;
      askLineRef.current = null;
      drawingsRef.current = [];
    };
  }, [libraryReady, digits]);

  const candleData = useMemo(() => candles
    .filter((c) => Number.isFinite(c.time) && [c.open, c.high, c.low, c.close].every(Number.isFinite) && c.high >= c.low)
    .map((c) => ({ time: Math.floor(c.time), open: c.open, high: c.high, low: c.low, close: c.close })), [candles]);
  const volumeData = useMemo(() => candles
    .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.volume) && c.volume >= 0)
    .map((c) => ({ time: Math.floor(c.time), value: Math.max(0, Math.floor(c.volume)), color: c.close >= c.open ? 'rgba(22,199,132,0.55)' : 'rgba(234,57,67,0.55)' })), [candles]);
  const latestTickVolume = candles.length ? Math.max(0, Math.floor(candles[candles.length - 1].volume || 0)) : 0;

  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !volumeSeries || !chart) return;
    const previousRange = chart.timeScale().getVisibleLogicalRange();
    candleSeries.setData(candleData);
    volumeSeries.setData(volumeData);
    const identity = symbol + ':' + timeframe;
    if (identityRef.current !== identity || !previousRange) {
      chart.timeScale().fitContent();
      identityRef.current = identity;
    } else if (candleData.length) {
      try { chart.timeScale().setVisibleLogicalRange(previousRange); } catch { /* New history may have a shorter range. */ }
    }
  }, [candleData, volumeData, symbol, timeframe]);

  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    if (bidLineRef.current) { try { series.removePriceLine(bidLineRef.current); } catch { /* Chart may be rebuilding. */ } bidLineRef.current = null; }
    if (askLineRef.current) { try { series.removePriceLine(askLineRef.current); } catch { /* Chart may be rebuilding. */ } askLineRef.current = null; }
    if (bid != null && Number.isFinite(bid)) bidLineRef.current = series.createPriceLine({ price: bid, color: '#2f9cff', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'BID' });
    if (ask != null && Number.isFinite(ask)) askLineRef.current = series.createPriceLine({ price: ask, color: '#f06a83', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'ASK' });
  }, [bid, ask, libraryReady]);

  return (
    <div className="relative bg-white text-slate-800">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 text-xs">
        <span className="mr-1 font-semibold text-slate-600">Drawing tools</span>\n        <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-700">Tick volume: {latestTickVolume.toLocaleString("en-US")}</span>
        {([["cursor", "Cursor"], ["trendline", "Trend line"], ["horizontal", "Horizontal line"], ["fibonacci", "Fib retracement"]] as const).map(([tool, label]) => (
          <button key={tool} onClick={() => setActiveTool(tool)} className={"rounded-md border px-3 py-1.5 font-medium " + (activeTool === tool ? "border-blue-600 bg-blue-50 text-blue-700" : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50")}>{label}</button>
        ))}
        <button onClick={() => { drawingsRef.current.forEach((d) => { try { if (d.kind === "price") d.series.removePriceLine(d.item); else d.series.applyOptions({ visible: false }); } catch { /* ignore removed drawing */ } }); drawingsRef.current = []; firstPointRef.current = null; setDrawingCount(0); }} className="rounded-md border border-slate-300 px-3 py-1.5 text-slate-600 hover:bg-slate-50">Clear drawings</button>
        <span className="ml-auto text-slate-500">{drawingCount} drawing elements</span>
      </div>
      {activeTool !== "cursor" && <div className="border-b border-blue-100 bg-blue-50 px-3 py-1.5 text-xs text-blue-800">{activeTool === "horizontal" ? "Click once on the chart to place a horizontal line." : "Click two points on the chart to complete the drawing."}</div>}
      {!libraryReady && (
        <div className="absolute inset-0 z-10 flex min-h-[520px] flex-col items-center justify-center gap-3 bg-white px-6 text-center">
          <div className="text-sm font-semibold text-slate-700">{libraryError ? 'Chart library unavailable' : 'Loading TradingView chart…'}</div>
          <p className="max-w-md text-xs leading-5 text-slate-500">{libraryError || 'Preparing the professional chart with your selected cTrader broker data.'}</p>
          {libraryError && <button onClick={() => window.location.reload()} className="rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-700 hover:bg-slate-100">Reload chart</button>}
        </div>
      )}
      <div ref={hostRef} className="h-[520px] w-full" role="img" aria-label={symbol + ' ' + timeframe + ' cTrader broker candlestick chart'} />
      {libraryReady && candleData.length === 0 && (
        <div className="absolute inset-0 flex min-h-[520px] flex-col items-center justify-center gap-3 bg-white/95 px-6 text-center">
          <div className="text-sm font-semibold text-slate-700">{error ? 'Market data unavailable' : 'Waiting for cTrader candles'}</div>
          <p className="max-w-md text-xs leading-5 text-slate-500">{error || 'Select an authorized cTrader account and broker instrument to load historical candles.'}</p>
          <button onClick={onRetry} className="rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-700 hover:bg-slate-100">Retry market data</button>
        </div>
      )}
    </div>
  );
};
