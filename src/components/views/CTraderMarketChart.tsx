import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CandlestickChart, Crosshair, Maximize2, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { mt5Client } from '../../lib/mt5Client';

type Props = { role: 'TRADER' | 'OWNER' };
type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Account = { accountId: string; login: string | null; brokerName: string | null; environment: 'DEMO' };
type Snapshot = {
  environment: 'DEMO'; source: string; symbol: string; timeframe: string; digits: number;
  candles: Candle[]; quote: { bid: number | null; ask: number | null; timestamp: number | null };
  receivedAt: string; dataType: 'BROKER_MARKET_DATA'; tradingEnabled: false;
};

const timeframes = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
const periodLabels: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1D', W1: '1W' };

export const CTraderMarketChart: React.FC<Props> = ({ role }) => {
  const { strategies } = useTrading();
  const [symbol, setSymbol] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [strategyId, setStrategyId] = useState('all');
  const [indicators, setIndicators] = useState({ ema: true, volume: true });
  const [zoom, setZoom] = useState(100);
  const [expanded, setExpanded] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [symbols, setSymbols] = useState<string[]>([]);
  const [accountId, setAccountId] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const toggle = (key: keyof typeof indicators) => setIndicators((current) => ({ ...current, [key]: !current[key] }));

  const request = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    const token = await mt5Client.ensureSession(role);
    const response = await fetch(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status})`);
    return data;
  }, [role]);

  useEffect(() => {
    let active = true;
    void request('/api/ctrader/oauth/accounts/discover', 'POST').then((result) => {
      if (!active) return;
      const demo = Array.isArray(result.accounts) ? result.accounts as Account[] : [];
      setAccounts(demo);
      if (demo.length) setAccountId(demo[0].accountId);
      else setError('No authorized cTrader DEMO account was found. Connect cTrader and discover DEMO accounts above.');
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Could not load cTrader DEMO accounts.'); });
    return () => { active = false; };
  }, [request]);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    setSnapshot(null);
    void request('/api/ctrader/market/symbols', 'POST', { accountId }).then((result) => {
      if (!active) return;
      const names = Array.isArray(result.symbols) ? result.symbols.map((item: { name?: string }) => String(item.name || '')).filter(Boolean) : [];
      setSymbols(names);
      if (names.length && !names.includes(symbol)) setSymbol(names[0]);
      if (!names.length) setError('The selected DEMO account returned no tradable symbols.');
      else setError('');
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Could not load broker symbols.'); });
    return () => { active = false; };
  }, [accountId, request, symbol]);

  const loadMarketData = useCallback(async (silent = false) => {
    if (!accountId) return;
    if (!silent) setLoading(true);
    try {
      const result = await request('/api/ctrader/market/snapshot', 'POST', { accountId, symbol, timeframe });
      setSnapshot(result as Snapshot);
      setLastUpdated(new Date(result.receivedAt || Date.now()).toLocaleTimeString());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Market data request failed.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [accountId, symbol, timeframe, request]);

  useEffect(() => {
    if (!accountId) return;
    void loadMarketData();
    const timer = window.setInterval(() => { void loadMarketData(true); }, 15000);
    return () => window.clearInterval(timer);
  }, [accountId, symbol, timeframe, loadMarketData]);

  const chart = useMemo(() => {
    const all = snapshot?.candles || [];
    const visibleCount = Math.max(30, Math.min(all.length, Math.round(all.length * 100 / zoom)));
    const candles = all.slice(-visibleCount);
    if (!candles.length) return null;
    const min = Math.min(...candles.map((c) => c.low));
    const max = Math.max(...candles.map((c) => c.high));
    const range = Math.max(max - min, Number.EPSILON);
    const x = (index: number) => 18 + index * (964 / Math.max(1, candles.length - 1));
    const y = (price: number) => 18 + (max - price) / range * 270;
    const maxVolume = Math.max(1, ...candles.map((c) => c.volume));
    const emaValues: number[] = [];
    const alpha = 2 / (20 + 1);
    candles.forEach((c, i) => emaValues.push(i === 0 ? c.close : c.close * alpha + emaValues[i - 1] * (1 - alpha)));
    const emaPoints = emaValues.map((value, i) => `${x(i)},${y(value)}`).join(' ');
    return { candles, min, max, x, y, maxVolume, emaPoints };
  }, [snapshot, zoom]);

  const selectedAccount = accounts.find((account) => account.accountId === accountId);
  const selectedStrategy = strategyId === 'all' ? 'All strategies' : strategies.find((item) => item.id === strategyId)?.name || 'Selected strategy';

  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-4 ${expanded ? 'ring-2 ring-sky-500/30' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"><CandlestickChart className="h-5 w-5" /></span>
          <div><h2 className="text-base font-bold text-slate-900 dark:text-white">cTrader Market Chart</h2><p className="text-xs text-slate-500">Broker candles and quotes · DEMO read-only</p></div>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${snapshot ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300'}`}>
          {snapshot ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}{snapshot ? 'DEMO DATA RECEIVED' : 'WAITING FOR FEED'}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">DEMO account
          <select value={accountId} onChange={(event) => setAccountId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {accounts.map((account) => <option key={account.accountId} value={account.accountId}>{account.brokerName || 'cTrader'} · {account.login || account.accountId}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Instrument
          <select value={symbol} onChange={(event) => setSymbol(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {(symbols.length ? symbols : [symbol]).map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Timeframe
          <select value={timeframe} onChange={(event) => setTimeframe(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {timeframes.map((item) => <option key={item} value={item}>{periodLabels[item]}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Strategy context
          <select value={strategyId} onChange={(event) => setStrategyId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            <option value="all">All strategies</option>{strategies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-100 py-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">Studies</span>
          {([['ema', 'EMA 20'], ['volume', 'Tick volume']] as const).map(([key, label]) => <button key={key} type="button" onClick={() => toggle(key)} aria-pressed={indicators[key]} className={`rounded-full border px-3 py-1.5 text-[10px] font-semibold ${indicators[key] ? 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200' : 'border-slate-200 text-slate-500 dark:border-slate-700'}`}>{label}</button>)} <span className="rounded-full border border-slate-200 px-3 py-1.5 text-[10px] text-slate-400 dark:border-slate-700">RSI · MACD · SMC (next stage)</span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setZoom((value) => Math.max(50, value - 10))} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700">−</button>
          <span className="text-xs tabular-nums text-slate-500">{zoom}%</span>
          <button type="button" onClick={() => setZoom((value) => Math.min(200, value + 10))} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700">+</button>
          <button type="button" onClick={() => { setZoom(100); setExpanded((value) => !value); }} className="rounded-lg border border-slate-300 p-2 text-slate-600 dark:border-slate-700 dark:text-slate-300" title="Toggle chart focus"><Maximize2 className="h-4 w-4" /></button>
          <button type="button" onClick={() => void loadMarketData()} disabled={loading || !accountId} className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-[#0A1422]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-800">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">{symbol} <span className="ml-1 font-normal text-slate-500">{timeframe} · DEMO</span></div>
          <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-500">
            <span>Bid: <b className="text-slate-800 dark:text-slate-200">{snapshot?.quote.bid ?? '—'}</b></span>
            <span>Ask: <b className="text-slate-800 dark:text-slate-200">{snapshot?.quote.ask ?? '—'}</b></span>
            <span><Crosshair className="mr-1 inline h-3 w-3" />{snapshot?.candles.length ?? 0} bars</span>
          </div>
        </div>
        <div className="relative h-[360px] sm:h-[460px]">
          {chart ? (
            <svg viewBox="0 0 1000 340" preserveAspectRatio="none" className="h-full w-full" role="img" aria-label={`${symbol} ${timeframe} cTrader DEMO candlestick chart`}>
              {Array.from({ length: 7 }, (_, i) => <line key={i} x1="0" x2="1000" y1={18 + i * 45} y2={18 + i * 45} stroke="currentColor" opacity=".12" strokeDasharray="3 5" />)}
              {chart.candles.map((candle, index) => {
                const x = chart.x(index);
                const bodyTop = chart.y(Math.max(candle.open, candle.close));
                const bodyBottom = chart.y(Math.min(candle.open, candle.close));
                const rising = candle.close >= candle.open;
                const width = Math.max(2, Math.min(7, 900 / chart.candles.length * 0.62));
                return <g key={candle.time}>
                  <line x1={x} x2={x} y1={chart.y(candle.high)} y2={chart.y(candle.low)} stroke={rising ? '#16a34a' : '#dc2626'} strokeWidth="1.2" />
                  <rect x={x - width / 2} y={bodyTop} width={width} height={Math.max(1.5, bodyBottom - bodyTop)} fill={rising ? '#16a34a' : '#dc2626'} opacity=".9" />
                  {indicators.volume && <rect x={x - width / 2} y={326 - candle.volume / chart.maxVolume * 34} width={width} height={candle.volume / chart.maxVolume * 34} fill={rising ? '#16a34a' : '#dc2626'} opacity=".35" />}
                </g>;
              })}
              {indicators.ema && <polyline points={chart.emaPoints} fill="none" stroke="#eab308" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
              <text x="12" y="14" fontSize="10" fill="currentColor" opacity=".65">High {chart.max.toFixed(snapshot?.digits ?? 5)}</text>
              <text x="12" y="310" fontSize="10" fill="currentColor" opacity=".65">Low {chart.min.toFixed(snapshot?.digits ?? 5)}</text>
            </svg>
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
              <CandlestickChart className="mb-3 h-10 w-10 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{loading ? 'Loading broker candles…' : 'Waiting for cTrader DEMO data'}</p>
              <p className="mt-2 max-w-md text-xs leading-5 text-slate-500">Connect and authorize cTrader, then select a DEMO account. Only broker-returned candles and quotes are drawn.</p>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-[10px] text-slate-500 dark:border-slate-800">
          <span>{selectedAccount?.brokerName || 'cTrader DEMO'} · {selectedStrategy}</span>
          <span>{lastUpdated ? `Last received ${lastUpdated} · refreshes every 15s` : 'No market snapshot received yet'}</span>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">{error}</div>}
      <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-sky-200">
        <p><b>Data integrity:</b> Candles and bid/ask are requested from your authorized cTrader DEMO account. Volume is broker-reported tick volume, not centralized exchange volume. EMA 20 is calculated from returned closes. RSI, MACD, SMC overlays, drawing tools and continuous push streaming are not active yet.</p>
        <p className="mt-1">Chart access is read-only. No order, position or account setting can be changed from this panel. REAL trading remains locked.</p>
      </div>
    </section>
  );
};
