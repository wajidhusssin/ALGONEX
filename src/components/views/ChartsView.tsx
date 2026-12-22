import React, { useEffect, useMemo, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
type ReplayCandle = { timeUtc: string; open: number; high: number; low: number; close: number; volume: number };

type MarketCategory = 'Forex Majors' | 'Forex Crosses' | 'Crypto' | 'Metals' | 'Energy';

type Instrument = {
  symbol: string;
  label: string;
  category: MarketCategory;
};

const INSTRUMENTS: Instrument[] = [
  { symbol: 'FX:EURUSD', label: 'EUR/USD · Euro / US Dollar', category: 'Forex Majors' },
  { symbol: 'FX:GBPUSD', label: 'GBP/USD · British Pound / US Dollar', category: 'Forex Majors' },
  { symbol: 'FX:USDJPY', label: 'USD/JPY · US Dollar / Japanese Yen', category: 'Forex Majors' },
  { symbol: 'FX:USDCHF', label: 'USD/CHF · US Dollar / Swiss Franc', category: 'Forex Majors' },
  { symbol: 'FX:AUDUSD', label: 'AUD/USD · Australian Dollar / US Dollar', category: 'Forex Majors' },
  { symbol: 'FX:USDCAD', label: 'USD/CAD · US Dollar / Canadian Dollar', category: 'Forex Majors' },
  { symbol: 'FX:NZDUSD', label: 'NZD/USD · New Zealand Dollar / US Dollar', category: 'Forex Majors' },
  { symbol: 'FX:EURGBP', label: 'EUR/GBP · Euro / British Pound', category: 'Forex Crosses' },
  { symbol: 'FX:EURJPY', label: 'EUR/JPY · Euro / Japanese Yen', category: 'Forex Crosses' },
  { symbol: 'FX:GBPJPY', label: 'GBP/JPY · British Pound / Japanese Yen', category: 'Forex Crosses' },
  { symbol: 'FX:AUDJPY', label: 'AUD/JPY · Australian Dollar / Japanese Yen', category: 'Forex Crosses' },
  { symbol: 'FX:EURCHF', label: 'EUR/CHF · Euro / Swiss Franc', category: 'Forex Crosses' },
  { symbol: 'BINANCE:BTCUSDT', label: 'BTC/USDT · Bitcoin', category: 'Crypto' },
  { symbol: 'BINANCE:ETHUSDT', label: 'ETH/USDT · Ethereum', category: 'Crypto' },
  { symbol: 'BINANCE:BNBUSDT', label: 'BNB/USDT · BNB', category: 'Crypto' },
  { symbol: 'BINANCE:SOLUSDT', label: 'SOL/USDT · Solana', category: 'Crypto' },
  { symbol: 'BINANCE:XRPUSDT', label: 'XRP/USDT · XRP', category: 'Crypto' },
  { symbol: 'BINANCE:ADAUSDT', label: 'ADA/USDT · Cardano', category: 'Crypto' },
  { symbol: 'OANDA:XAUUSD', label: 'XAU/USD · Gold', category: 'Metals' },
  { symbol: 'OANDA:XAGUSD', label: 'XAG/USD · Silver', category: 'Metals' },
  { symbol: 'TVC:PLATINUM', label: 'Platinum · TVC', category: 'Metals' },
  { symbol: 'TVC:PALLADIUM', label: 'Palladium · TVC', category: 'Metals' },
  { symbol: 'TVC:USOIL', label: 'WTI Crude Oil', category: 'Energy' },
  { symbol: 'TVC:UKOIL', label: 'Brent Crude Oil', category: 'Energy' },
  { symbol: 'NYMEX:NG1!', label: 'Natural Gas Futures', category: 'Energy' },
];

const CATEGORIES: MarketCategory[] = ['Forex Majors', 'Forex Crosses', 'Crypto', 'Metals', 'Energy'];
const TIMEFRAMES = [
  { label: '1m', value: '1' },
  { label: '5m', value: '5' },
  { label: '15m', value: '15' },
  { label: '30m', value: '30' },
  { label: '1H', value: '60' },
  { label: '4H', value: '240' },
  { label: '1D', value: 'D' },
  { label: '1W', value: 'W' },
  { label: '1M', value: 'M' },
];


const REPLAY_TIMEFRAMES: Record<string, string> = {
  '1': 'M1', '5': 'M5', '15': 'M15', '30': 'M30', '60': 'H1', '240': 'H4', D: 'D1'
};

const HistoricalCandleReplay: React.FC<{
  candles: ReplayCandle[];
  symbol: string;
  timeframe: string;
  isDark: boolean;
  loading: boolean;
  error: string;
  sourceUpdatedAt: string | null;
  serverCoverageDays?: number | null;
  providerLimited?: boolean;
  onReload: () => void;
}> = ({ candles, symbol, timeframe, isDark, loading, error, sourceUpdatedAt, serverCoverageDays, providerLimited, onReload }) => {
  const sixMonthsAgo = Date.now() - 183 * 24 * 60 * 60 * 1000;
  const history = candles.filter(c => Date.parse(c.timeUtc) >= sixMonthsAgo);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  useEffect(() => { setCursor(0); setPlaying(false); }, [symbol, timeframe, history.length]);
  useEffect(() => {
    if (!playing || history.length < 2) return;
    const timer = window.setInterval(() => setCursor(value => {
      if (value >= history.length - 1) { setPlaying(false); return value; }
      return value + 1;
    }), Math.max(40, 700 / speed));
    return () => window.clearInterval(timer);
  }, [playing, speed, history.length]);

  const visible = history.slice(Math.max(0, cursor - 99), Math.max(0, cursor) + 1);
  const allPrices = visible.flatMap(c => [c.high, c.low]).filter(Number.isFinite);
  const minPrice = allPrices.length ? Math.min(...allPrices) : 0;
  const maxPrice = allPrices.length ? Math.max(...allPrices) : 1;
  const spread = Math.max(maxPrice - minPrice, Math.abs(maxPrice) * 0.0001, 0.000001);
  const low = minPrice - spread * 0.08;
  const high = maxPrice + spread * 0.08;
  const y = (price: number) => 24 + ((high - price) / (high - low)) * 340;
  const step = 1080 / Math.max(1, visible.length);
  const bodyWidth = Math.max(2, Math.min(9, step * 0.62));
  const current = history[cursor];
  const firstDate = history[0]?.timeUtc;
  const lastDate = current?.timeUtc;
  const coverageDays = firstDate ? Math.max(0, (Date.now() - Date.parse(firstDate)) / 86400000) : 0;
  const enoughSixMonths = coverageDays >= 175;

  return <div className="space-y-3 p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><div className="text-sm font-bold text-slate-900 dark:text-white">Historical candle replay · {symbol}</div><div className="text-[11px] text-slate-500 dark:text-slate-400">Live market-data history · {REPLAY_TIMEFRAMES[timeframe] || timeframe} · {serverCoverageDays == null ? 'Loading history range' : serverCoverageDays + ' days available'}</div></div>
      <button type="button" onClick={onReload} disabled={loading} className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200">{loading ? 'Loading…' : 'Refresh candles'}</button>
    </div>
    {error && <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">{error}</div>}
    {!loading && !error && history.length === 0 && <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700">No historical candles are available for this symbol and timeframe. Historical data is fetched independently of MT5.</div>}
    {history.length > 0 && <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-md bg-slate-50 p-2 dark:bg-slate-900"><div className="text-[10px] text-slate-500">Replay date</div><div className="text-xs font-semibold text-slate-900 dark:text-white">{lastDate ? new Date(lastDate).toLocaleString() : '—'}</div></div>
        <div className="rounded-md bg-slate-50 p-2 dark:bg-slate-900"><div className="text-[10px] text-slate-500">Visible candles</div><div className="text-xs font-semibold text-slate-900 dark:text-white">{cursor + 1} / {history.length}</div></div>
        <div className="rounded-md bg-slate-50 p-2 dark:bg-slate-900"><div className="text-[10px] text-slate-500">Open / Close</div><div className="text-xs font-semibold text-slate-900 dark:text-white">{current ? current.open + ' / ' + current.close : '—'}</div></div>
        <div className="rounded-md bg-slate-50 p-2 dark:bg-slate-900"><div className="text-[10px] text-slate-500">History coverage</div><div className={'text-xs font-semibold ' + (enoughSixMonths ? 'text-emerald-600' : 'text-amber-600')}>{Math.min(183, Math.floor(coverageDays))} / 183 days</div></div>
      </div>
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-[#26364b] dark:bg-[#0b1220]">
        <svg viewBox="0 0 1120 390" preserveAspectRatio="none" className="h-[300px] w-full sm:h-[390px]" role="img" aria-label={symbol + ' historical candlestick replay'}>
          {[0,1,2,3,4].map(i => <g key={i}><line x1="0" x2="1120" y1={24+i*85} y2={24+i*85} stroke={isDark ? '#26364b' : '#e2e8f0'} strokeDasharray="4 4"/><text x="8" y={19+i*85} fontSize="10" fill={isDark ? '#94a3b8' : '#64748b'}>{(high - ((high-low)*i/4)).toFixed(5)}</text></g>)}
          {visible.map((c, i) => {
            const x = 32 + i * step;
            const up = c.close >= c.open;
            const color = up ? '#10b981' : '#ef4444';
            const top = y(Math.max(c.open, c.close));
            const bottom = y(Math.min(c.open, c.close));
            return <g key={c.timeUtc + '-' + i}><line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth="1.2"/><rect x={x-bodyWidth/2} y={top} width={bodyWidth} height={Math.max(1.5,bottom-top)} fill={color} /></g>;
          })}
          {current && <line x1="0" x2="1120" y1={y(current.close)} y2={y(current.close)} stroke="#3b82f6" strokeDasharray="5 4" strokeWidth="1.2"/>}
        </svg>
      </div>
      {!enoughSixMonths && <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">{providerLimited ? 'The public historical-data provider limits this intraday timeframe to about ' + (timeframe === '1' ? '7' : '60') + ' days. The replay shows all candles the provider makes available; it does not fabricate the missing months.' : 'Only ' + Math.floor(coverageDays) + ' days of historical candles are available. The chart will not invent missing candles.'}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => { setPlaying(false); setCursor(0); }} className="rounded-md border border-slate-200 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:text-slate-200">Reset</button>
        <button type="button" onClick={() => { setPlaying(false); setCursor(v => Math.max(0,v-1)); }} disabled={cursor <= 0} className="rounded-md border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700 dark:text-slate-200">← Previous candle</button>
        <button type="button" onClick={() => setPlaying(v => !v)} className="min-w-24 rounded-md bg-emerald-600 px-4 py-2 text-xs font-bold text-white">{playing ? 'Pause' : '▶ Play'}</button>
        <button type="button" onClick={() => { setPlaying(false); setCursor(v => Math.min(history.length-1,v+1)); }} disabled={cursor >= history.length-1} className="rounded-md border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700 dark:text-slate-200">Next candle →</button>
        <label className="ml-auto flex items-center gap-2 text-xs text-slate-500">Speed <select value={speed} onChange={e => setSpeed(Number(e.target.value))} className="rounded-md border border-slate-200 bg-white px-2 py-2 dark:border-slate-700 dark:bg-slate-900 dark:text-white"><option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option><option value={8}>8×</option></select></label>
      </div>
      <input aria-label="Historical candle position" type="range" min={0} max={Math.max(0,history.length-1)} value={cursor} onChange={e => { setPlaying(false); setCursor(Number(e.target.value)); }} className="w-full accent-emerald-600" />
      <div className="flex justify-between text-[10px] text-slate-500"><span>{firstDate ? new Date(firstDate).toLocaleDateString() : '—'}</span><span>{lastDate ? new Date(lastDate).toLocaleDateString() : '—'}</span></div>
      <div className="text-[10px] text-slate-500">Source: public market-data OHLC feed. {sourceUpdatedAt ? 'Last synchronized ' + new Date(sourceUpdatedAt).toLocaleString() + '.' : ''} Replay is read-only and does not place broker orders.</div>
    </>}
  </div>;
};

export const ChartsView: React.FC = () => {
  const { theme, environment, realUnlocked, riskSettings, mt5Snapshot } = useTrading();
  const isDark = theme === 'dark';
  const [category, setCategory] = useState<MarketCategory>('Forex Majors');
  const [symbol, setSymbol] = useState('FX:EURUSD');
  const [interval, setInterval] = useState('15');
  const [search, setSearch] = useState('');
  const [replayMode, setReplayMode] = useState(false);
  const [replayCandles, setReplayCandles] = useState<ReplayCandle[]>([]);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState('');
  const [replayUpdatedAt, setReplayUpdatedAt] = useState<string | null>(null);
  const [replayCoverageDays, setReplayCoverageDays] = useState<number | null>(null);
  const [replayProviderLimited, setReplayProviderLimited] = useState(false);

  const filteredInstruments = useMemo(() => {
    const term = search.trim().toLowerCase();
    return INSTRUMENTS.filter((item) => item.category === category &&
      (!term || item.label.toLowerCase().includes(term) || item.symbol.toLowerCase().includes(term)));
  }, [category, search]);

  const chartUrl = useMemo(() => {
    const params = new URLSearchParams({
      symbol,
      interval,
      timezone: 'Etc/UTC',
      theme: isDark ? 'dark' : 'light',
      style: '1',
      locale: 'en',
      toolbarbg: isDark ? '0B1220' : 'FFFFFF',
      enable_publishing: 'false',
      hide_top_toolbar: 'false',
      hide_side_toolbar: 'false',
      allow_symbol_change: 'true',
      save_image: 'false',
      details: 'true',
      hotlist: 'false',
      calendar: 'false',
      studies: 'MASimple@tv-basicstudies,RSI@tv-basicstudies,BB@tv-basicstudies,Volume@tv-basicstudies',
    });
    return `https://s.tradingview.com/widgetembed/?${params.toString()}`;
  }, [symbol, interval, isDark]);

  const replaySymbol = symbol;
  const loadReplayCandles = async () => {
    const params = new URLSearchParams({ symbol: replaySymbol, interval });
    setReplayLoading(true);
    setReplayError('');
    try {
      const response = await fetch('/api/market-data/history?' + params.toString(), {
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      const responseText = await response.text();
      let result: any;
      try {
        result = JSON.parse(responseText);
      } catch {
        const isHtml = /<!doctype html|<html[\\s>]/i.test(responseText.slice(0, 500));
        throw new Error(isHtml
          ? 'The live server is returning the app page instead of the historical-data API. Render is still running an older deployment. Deploy the latest GitHub main commit (51fd511) and try Refresh candles again.'
          : 'The historical-data service returned an invalid response. Please try Refresh candles again.');
      }
      if (!response.ok) throw new Error(result.error || 'Historical market data is unavailable.');
      if (!Array.isArray(result.candles) || !result.candles.length) {
        setReplayCandles([]);
        setReplayCoverageDays(0);
        setReplayProviderLimited(Boolean(result.providerLimited));
        setReplayError('No historical candles were returned for this symbol and timeframe.');
      } else {
        setReplayCandles(result.candles);
        setReplayCoverageDays(Number(result.coverageDays ?? 0));
        setReplayProviderLimited(Boolean(result.providerLimited));
        setReplayUpdatedAt(result.updatedAt || new Date().toISOString());
      }
    } catch (error) {
      setReplayCandles([]);
      setReplayError(error instanceof Error ? error.message : 'Unable to load historical market candles.');
    } finally { setReplayLoading(false); }
  };

  useEffect(() => {
    if (replayMode) void loadReplayCandles();
  }, [replayMode, symbol, interval]);

  const realLocked = environment === 'REAL' && !realUnlocked;

  return (
    <div className="flex flex-col h-[calc(100vh-5.5rem)] min-h-[620px] rounded-lg border border-[#E2E8F0] dark:border-[#1C293B] bg-white dark:bg-[#0B1220] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#1C293B]">
        <div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-white">Live Market Chart</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">TradingView market data · Read-only analysis</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="rounded-full px-2.5 py-1 font-semibold bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">EXTERNAL MARKET FEED</span>
          <button type="button" onClick={() => { if (!replayMode) setInterval('D'); setReplayMode(!replayMode); }} className={`rounded-full px-3 py-1.5 font-semibold ${replayMode ? 'bg-emerald-600 text-white' : 'border border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'}`}>{replayMode ? 'Exit Candle Replay' : 'Historical Candle Replay'}</button>
          {riskSettings.emergencyStop && <span className="rounded-full px-2.5 py-1 font-semibold bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300">EMERGENCY STOP ACTIVE</span>}
          {realLocked && <span className="rounded-full px-2.5 py-1 font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">REAL LOCKED</span>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-200 dark:border-[#1C293B]">
        <div className="flex flex-wrap gap-1">
          {CATEGORIES.map((item) => (
            <button key={item} type="button" onClick={() => { setCategory(item); setSearch(''); const first = INSTRUMENTS.find((entry) => entry.category === item); if (first) setSymbol(first.symbol); }}
              className={`rounded-md px-3 py-2 text-xs font-medium transition-colors ${category === item ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
              {item}
            </button>
          ))}
        </div>
        <div className="flex-1 min-w-[220px] flex items-center gap-2">
          <input aria-label="Search instruments" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search instruments in this category"
            className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500" />
          <select aria-label="Instrument" value={symbol} onChange={(event) => setSymbol(event.target.value)}
            className="max-w-[260px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100">
            {filteredInstruments.map((item) => <option key={item.symbol} value={item.symbol}>{item.label}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 p-1">
          {TIMEFRAMES.map((tf) => (
            <button key={tf.value} type="button" onClick={() => setInterval(tf.value)}
              className={`rounded px-2 py-1.5 text-[11px] font-medium ${interval === tf.value ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
              {tf.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-[420px] bg-white dark:bg-[#0B1220]">
        {replayMode ? <HistoricalCandleReplay candles={replayCandles} symbol={symbol} timeframe={interval} isDark={isDark} loading={replayLoading} error={replayError} sourceUpdatedAt={replayUpdatedAt} serverCoverageDays={replayCoverageDays} providerLimited={replayProviderLimited} onReload={() => void loadReplayCandles()} /> : <iframe
          key={chartUrl}
          title={`TradingView chart for ${symbol}`}
          src={chartUrl}
          className="h-full w-full border-0"
          allow="clipboard-write; fullscreen"
          loading="eager"
        />}
      </div>

      <div className="px-4 py-2 border-t border-slate-200 dark:border-[#1C293B] text-[10px] leading-5 text-slate-500 dark:text-slate-400">
        Live charts use TradingView. Candle Replay uses public historical market OHLC data, shows the provider's actual available range, and is read-only; it never submits orders.
      </div>
    </div>
  );
};
