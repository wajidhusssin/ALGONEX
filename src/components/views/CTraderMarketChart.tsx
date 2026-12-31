import React, { useState } from 'react';
import { CandlestickChart, Crosshair, Maximize2, Radio, RefreshCw } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';

const timeframes = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
const instruments = ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD', 'US30', 'NAS100', 'BTCUSD'];

export const CTraderMarketChart: React.FC = () => {
  const { strategies } = useTrading();
  const [symbol, setSymbol] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [strategyId, setStrategyId] = useState('all');
  const [indicators, setIndicators] = useState({ ema: true, rsi: false, macd: false, volume: true, smc: true });
  const [zoom, setZoom] = useState(100);
  const [expanded, setExpanded] = useState(false);
  const toggle = (key: keyof typeof indicators) => setIndicators((current) => ({ ...current, [key]: !current[key] }));

  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-4 ${expanded ? 'ring-2 ring-sky-500/30' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"><CandlestickChart className="h-5 w-5" /></span>
          <div><h2 className="text-base font-bold text-slate-900 dark:text-white">cTrader Market Chart</h2><p className="text-xs text-slate-500">Native ALGONEX chart · cTrader DEMO data source</p></div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"><Radio className="h-3 w-3" /> FEED NOT CONNECTED</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Instrument
          <select value={symbol} onChange={(event) => setSymbol(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">{instruments.map((item) => <option key={item}>{item}</option>)}</select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Chart timeframe
          <select value={timeframe} onChange={(event) => setTimeframe(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">{timeframes.map((item) => <option key={item}>{item}</option>)}</select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Strategy overlay
          <select value={strategyId} onChange={(event) => setStrategyId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"><option value="all">All strategies</option>{strategies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        </label>
        <div className="flex items-end gap-2">
          <button type="button" onClick={() => setZoom((value) => Math.max(50, value - 10))} className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200" aria-label="Zoom out">−</button>
          <span className="min-w-12 pb-2 text-center text-xs tabular-nums text-slate-500">{zoom}%</span>
          <button type="button" onClick={() => setZoom((value) => Math.min(200, value + 10))} className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200" aria-label="Zoom in">+</button>
          <button type="button" onClick={() => { setZoom(100); setExpanded((value) => !value); }} className="rounded-lg border border-slate-300 p-2 text-slate-600 dark:border-slate-700 dark:text-slate-300" title="Toggle chart focus"><Maximize2 className="h-4 w-4" /></button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-y border-slate-100 py-3 dark:border-slate-800">
        <span className="mr-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">Studies</span>
        {([['ema', 'EMA'], ['rsi', 'RSI'], ['macd', 'MACD'], ['volume', 'Volume'], ['smc', 'SMC structure']] as const).map(([key, label]) => <button key={key} type="button" onClick={() => toggle(key)} aria-pressed={indicators[key]} className={`rounded-full border px-3 py-1.5 text-[10px] font-semibold ${indicators[key] ? 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200' : 'border-slate-200 text-slate-500 dark:border-slate-700'}`}>{label}</button>)}
      </div>

      <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-[#0A1422]">
        <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 dark:border-slate-800">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">{symbol} <span className="ml-1 font-normal text-slate-500">{timeframe} · DEMO</span></div>
          <div className="flex items-center gap-2 text-[10px] text-slate-500"><Crosshair className="h-3 w-3" /> Chart workspace</div>
        </div>
        <div className="relative h-[340px] sm:h-[440px]">
          <svg viewBox="0 0 1000 420" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
            {Array.from({ length: 8 }, (_, index) => <line key={`h-${index}`} x1="0" x2="1000" y1={30 + index * 50} y2={30 + index * 50} stroke="currentColor" opacity=".10" strokeDasharray="3 5" />)}
            {Array.from({ length: 12 }, (_, index) => <line key={`v-${index}`} y1="0" y2="420" x1={50 + index * 80} x2={50 + index * 80} stroke="currentColor" opacity=".08" strokeDasharray="3 5" />)}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            <CandlestickChart className="mb-3 h-10 w-10 text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">Waiting for cTrader market data</p>
            <p className="mt-2 max-w-md text-xs leading-5 text-slate-500">The chart layout is integrated. Historical candles and live prices will appear after the authenticated cTrader symbol and market-data streaming service is implemented and verified.</p>
            <span className="mt-3 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[10px] font-semibold text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">No simulated candles or prices are displayed</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-[10px] text-slate-500 dark:border-slate-800">
          <span>Indicators selected: {Object.values(indicators).filter(Boolean).length} · Strategy overlay: {strategyId === 'all' ? 'All' : strategies.find((item) => item.id === strategyId)?.name || 'Selected'}</span>
          <span>Zoom preference: {zoom}%</span>
        </div>
      </div>
      <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-sky-200">
        <RefreshCw className="mt-0.5 h-4 w-4 shrink-0" />
        <p>Next connection step: load broker-approved symbols, fetch historical candles, then subscribe to live price updates. EMA/RSI/MACD calculations and SMC/volume overlays will only render from received market data.</p>
      </div>
    </section>
  );
};
