import React, { useEffect, useMemo, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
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


export const ChartsView: React.FC = () => {
  const { theme, environment, realUnlocked, riskSettings, mt5Snapshot } = useTrading();
  const isDark = theme === 'dark';
  const [category, setCategory] = useState<MarketCategory>('Forex Majors');
  const [symbol, setSymbol] = useState('FX:EURUSD');
  const [interval, setInterval] = useState('15');
  const [search, setSearch] = useState('');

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

  useEffect(() => {\n    try { localStorage.setItem('algonex-chart-selection', JSON.stringify({ symbol, interval })); } catch { /* selection persistence is optional */ }\n  }, [symbol, interval]);\n\n  const realLocked = environment === 'REAL' && !realUnlocked;

  return (
    <div className="flex flex-col h-[calc(100vh-5.5rem)] min-h-[620px] rounded-lg border border-[#E2E8F0] dark:border-[#1C293B] bg-white dark:bg-[#0B1220] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#1C293B]">
        <div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-white">Live Market Chart</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">TradingView market data · Read-only analysis</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="rounded-full px-2.5 py-1 font-semibold bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">EXTERNAL MARKET FEED</span>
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
        <iframe
          key={chartUrl}
          title={`TradingView chart for ${symbol}`}
          src={chartUrl}
          className="h-full w-full border-0"
          allow="clipboard-write; fullscreen"
          loading="eager"
        />
      </div>

      <div className="px-4 py-2 border-t border-slate-200 dark:border-[#1C293B] text-[10px] leading-5 text-slate-500 dark:text-slate-400">
        Live charts use TradingView for read-only market analysis.
      </div>
    </div>
  );
};
