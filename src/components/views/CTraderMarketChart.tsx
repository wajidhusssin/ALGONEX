import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickChart, Crosshair, Wifi, WifiOff } from 'lucide-react';
import { mt5Client } from '../../lib/mt5Client';

type Props = { role: 'TRADER' | 'OWNER' };
type Environment = 'DEMO' | 'REAL';
type Account = { accountId: string; login: string | null; brokerName: string | null; environment: Environment };
type LiveQuote = { bid: number; ask: number; timestamp: number | null; receivedAt: string };
type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Snapshot = { digits: number; candles: unknown[]; quote: { bid: number | null; ask: number | null; timestamp: number | null }; receivedAt: string };

const timeframes = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
const periodLabels: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1D', W1: '1W' };
type MarketCategory = 'All' | 'Forex' | 'Crypto' | 'Metals' | 'Indices' | 'Energies' | 'Shares' | 'Other';
const marketCategories: MarketCategory[] = ['All', 'Forex', 'Crypto', 'Metals', 'Indices', 'Energies', 'Shares', 'Other'];
function classifySymbol(name: string): Exclude<MarketCategory, 'All'> {
  const s = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/(BTC|XBT|ETH|LTC|XRP|SOL|ADA|DOGE|DOT|AVAX|LINK|BCH|BNB|TRX|TON|SHIB)/.test(s)) return 'Crypto';
  if (/(XAU|GOLD|XAG|SILVER|XPT|PLATINUM|XPD|PALLADIUM)/.test(s)) return 'Metals';
  if (/(US30|DJ30|NAS100|USTEC|US100|SPX500|US500|GER40|DE40|DAX|UK100|FTSE|JP225|JPN225|HK50|AUS200|EU50|STOXX)/.test(s)) return 'Indices';
  if (/(WTI|BRENT|UKOIL|USOIL|NGAS|NATGAS|OIL|GAS)/.test(s)) return 'Energies';
  // cTrader commonly formats FX symbols as "EUR/USD"; classify the normalized
  // name so separators and broker suffixes do not cause valid pairs to fall through.
  if (/^[A-Z]{6}[A-Z0-9]*$/.test(s) && !/^(BTC|ETH|LTC|XRP|ADA|SOL|DOGE|DOT|AVAX|LINK|BCH|BNB|TRX|TON|SHIB)/.test(s)) return 'Forex';
  if (/^[A-Z]{1,6}[A-Z0-9]*$/.test(s) && !/(USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD)$/.test(s)) return 'Shares';
  return 'Other';
}

export const CTraderMarketChart: React.FC<Props> = ({ role }) => {
  const [environment, setEnvironment] = useState<Environment>('DEMO');
  const [symbol, setSymbol] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [symbols, setSymbols] = useState<string[]>([]);
  const [symbolSearch, setSymbolSearch] = useState('');
  const [marketCategory, setMarketCategory] = useState<MarketCategory>('All');
  const [accountId, setAccountId] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const [liveQuote, setLiveQuote] = useState<LiveQuote | null>(null);
  const [lastPipMove, setLastPipMove] = useState(0);
  const [tickCount, setTickCount] = useState(0);
  const [chartMode, setChartMode] = useState<'terminal' | 'official'>('terminal');
  const [visibleBars, setVisibleBars] = useState(90);
  const [crosshair, setCrosshair] = useState<{x:number;y:number}|null>(null);
  const [horizontalLevels, setHorizontalLevels] = useState<number[]>([]);
  const [drawingMode, setDrawingMode] = useState(false);
  const previousBid = useRef<number | null>(null);
  const widgetId = 'ctrader-plugin-root';

  const request = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    let token = await mt5Client.ensureSession(role);
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      const sessionExpired = response.status === 401;
      const sessionIpChanged = response.status === 403 && data.code === 'SESSION_IP_CHANGED';
      if ((sessionExpired || sessionIpChanged) && attempt === 0) {
        mt5Client.clearSession();
        token = await mt5Client.ensureSession(role);
        continue;
      }
      if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status})${data.code ? ` · ${data.code}` : ''}`);
      return data;
    }
    throw new Error('Workspace session could not be renewed. Please sign in again.');
  }, [role]);

  useEffect(() => {
    let active = true;
    void request('/api/ctrader/oauth/accounts/discover', 'POST').then((result) => {
      if (!active) return;
      const discovered = Array.isArray(result.accounts) ? result.accounts as Account[] : [];
      setAccounts(discovered);
      const preferred = discovered.find((account) => account.environment === 'DEMO') || discovered[0];
      if (preferred) { setEnvironment(preferred.environment); setAccountId(preferred.accountId); }
      else setError('No authorized cTrader DEMO or REAL account was found. Connect cTrader and discover accounts above.');
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Could not load cTrader DEMO accounts.'); });
    return () => { active = false; };
  }, [request]);

  useEffect(() => {
    const available = accounts.filter((account) => account.environment === environment);
    if (!available.length) {
      setAccountId('');
      setSnapshot(null);
      setError(`No authorized ${environment} account is available. Discover or authorize an account for this environment first.`);
      return;
    }
    if (!available.some((account) => account.accountId === accountId)) setAccountId(available[0].accountId);
  }, [accounts, environment, accountId]);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    setSnapshot(null);
    setSymbols([]);
    void request('/api/ctrader/market/symbols', 'POST', { accountId, environment }).then((result) => {
      if (!active) return;
      const names = Array.isArray(result.symbols) ? result.symbols.map((item: { name?: string }) => String(item.name || '')).filter(Boolean) : [];
      setSymbols(names);
      setSymbol((current) => names.includes(current) ? current : (names[0] || current));
      if (!names.length) setError(`The selected ${environment} account returned no symbols.`);
      else setError('');
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Could not load broker symbols.'); });
    return () => { active = false; };
  }, [accountId, environment, request]);

  const loadMarketData = useCallback(async () => {
    if (!accountId) return;
    try {
      const result = await request('/api/ctrader/market/snapshot', 'POST', { accountId, environment, symbol, timeframe });
      setSnapshot(result as Snapshot);
      setLastUpdated(new Date(result.receivedAt || Date.now()).toLocaleTimeString());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Market data request failed.');
    }
  }, [accountId, environment, symbol, timeframe, request]);

  useEffect(() => {
    if (!accountId) return;
    void loadMarketData();
    return undefined;
  }, [accountId, symbol, timeframe, loadMarketData]);

  useEffect(() => {
    if (!accountId || !symbol) return;
    const controller = new AbortController();
    previousBid.current = null;
    setLiveQuote(null);
    setLastPipMove(0);
    setTickCount(0);
    let active = true;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    void (async () => {
      try {
        const token = await mt5Client.ensureSession(role);
        const params = new URLSearchParams({ accountId, environment, symbol });
        const response = await fetch(`/api/ctrader/market/stream?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
          cache: 'no-store',
          signal: controller.signal
        });
        if (!response.ok || !response.body) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || `Live cTrader feed unavailable (HTTP ${response.status}).`);
        }
        reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() || '';
          for (const block of blocks) {
            const line = block.split('\n').find((part) => part.startsWith('data:'));
            if (!line) continue;
            try {
              const data = JSON.parse(line.slice(5).trim());
              if (block.includes('event: error')) { setError(data.message || 'Live cTrader stream error.'); continue; }
              if (typeof data.bid !== 'number' || typeof data.ask !== 'number' || data.bid > data.ask) continue;
              const next: LiveQuote = { bid: data.bid, ask: data.ask, timestamp: data.timestamp ?? null, receivedAt: data.receivedAt || new Date().toISOString() };
              if (next.bid != null && previousBid.current != null) {
                const digits = snapshot?.digits ?? 5;
                const pip = classifySymbol(symbol) === 'Forex' ? Math.pow(10, -(digits >= 5 ? 4 : digits >= 3 ? 2 : digits)) : Math.pow(10, -digits);
                setLastPipMove((next.bid - previousBid.current) / pip);
              }
              if (next.bid != null) previousBid.current = next.bid;
              setLiveQuote(next);
              setTickCount((count) => count + 1);
              setLastUpdated(new Date(next.receivedAt).toLocaleTimeString());
              setError('');
            } catch { /* Ignore malformed event frames. */ }
          }
        }
      } catch (err) {
        if (active && !controller.signal.aborted) setError(err instanceof Error ? err.message : 'Live cTrader price stream disconnected.');
      }
    })();
    return () => { active = false; controller.abort(); void reader?.cancel(); };
  }, [accountId, environment, symbol, role, snapshot?.digits]);

  // Use cTrader's documented Market Chart embed code contract verbatim:
  // a script element with id="init", then putInitScript('runPlugin'), then runPlugin(root, {route}).
  useEffect(() => {
    const root = document.getElementById(widgetId);
    if (!root || chartMode !== 'official') return;
    let cancelled = false;
    root.innerHTML = '';
    root.style.width = '100%';
    root.style.height = '700px';
    root.style.minHeight = '700px';
    root.style.position = 'relative';
    root.style.display = 'block';

    const run = () => {
      if (cancelled) return;
      const api = window as typeof window & { putInitScript?: (name: string) => void; runPlugin?: (id: string, config: { route: string }) => void };
      if (typeof api.putInitScript !== 'function' || typeof api.runPlugin !== 'function') {
        setError('The official cTrader widget script loaded, but its documented embed functions are unavailable. Check browser extensions or network blocking.');
        return;
      }
      try {
        api.putInitScript('runPlugin');
        const route = `/market-chart/?s=${encodeURIComponent(symbol)}&period=${encodeURIComponent(timeframe)}&charttype=candlestick&palettename=dark&lang=en&w=1200&h=700`;
        api.runPlugin(widgetId, { route });
        setError('');
      } catch (err) {
        setError(err instanceof Error ? `cTrader chart embed failed: ${err.message}` : 'cTrader chart embed failed during initialization.');
      }
    };

    const existing = document.getElementById('init') as HTMLScriptElement | null;
    const api = window as typeof window & { putInitScript?: (name: string) => void; runPlugin?: (id: string, config: { route: string }) => void };
    if (typeof api.putInitScript === 'function' && typeof api.runPlugin === 'function') {
      run();
    } else if (existing && existing.dataset.loaded !== 'true') {
      existing.addEventListener('load', () => { existing.dataset.loaded = 'true'; run(); }, { once: true });
      existing.addEventListener('error', () => { if (!cancelled) setError('Could not download cTrader widget.js from ct.spotware.com.'); }, { once: true });
    } else {
      const script = document.createElement('script');
      script.id = 'init';
      script.type = 'text/javascript';
      script.defer = true;
      script.src = 'https://ct.spotware.com/widget.js';
      script.addEventListener('load', () => { script.dataset.loaded = 'true'; run(); }, { once: true });
      script.addEventListener('error', () => { if (!cancelled) setError('Could not download cTrader widget.js from ct.spotware.com.'); }, { once: true });
      document.body.appendChild(script);
    }

    return () => {
      cancelled = true;
      root.innerHTML = '';
    };
  }, [widgetId, symbol, timeframe, chartMode]);

  useEffect(() => {
    if (!liveQuote || !snapshot?.candles?.length) return;
    setSnapshot((current) => {
      if (!current?.candles?.length) return current;
      const bars = current.candles as Candle[];
      const last = bars[bars.length - 1];
      if (!last) return current;
      const updated: Candle = { ...last, high: Math.max(last.high, liveQuote.bid), low: Math.min(last.low, liveQuote.bid), close: liveQuote.bid };
      return { ...current, candles: [...bars.slice(0, -1), updated] };
    });
  }, [liveQuote]);

  const selectedAccount = accounts.find((account) => account.accountId === accountId && account.environment === environment);
  const filteredSymbols = useMemo(() => symbols.filter((name) => {
    const matchesCategory = marketCategory === 'All' || classifySymbol(name) === marketCategory;
    return matchesCategory && name.toLowerCase().includes(symbolSearch.trim().toLowerCase());
  }), [symbols, marketCategory, symbolSearch]);
  const categoryCounts = useMemo(() => marketCategories.reduce((counts, category) => {
    counts[category] = category === 'All' ? symbols.length : symbols.filter((name) => classifySymbol(name) === category).length;
    return counts;
  }, {} as Record<MarketCategory, number>), [symbols]);
  const chartCandles = ((snapshot?.candles || []) as Candle[]).filter((bar) =>
    Number.isFinite(bar.time) && Number.isFinite(bar.open) && Number.isFinite(bar.high) &&
    Number.isFinite(bar.low) && Number.isFinite(bar.close)
  ).slice(-visibleBars);
  const chartHigh = chartCandles.length ? Math.max(...chartCandles.map((bar) => bar.high)) : 0;
  const chartLow = chartCandles.length ? Math.min(...chartCandles.map((bar) => bar.low)) : 0;
  const chartRange = Math.max(chartHigh - chartLow, Math.pow(10, -(snapshot?.digits ?? 5)) * 10);
  const chartY = (price: number) => 28 + ((chartHigh - price) / chartRange) * 330;
  const maxVolume = Math.max(1, ...chartCandles.map((bar) => Number(bar.volume) || 0));
  const currentBid = liveQuote?.bid ?? snapshot?.quote.bid ?? null;
  const currentAsk = liveQuote?.ask ?? snapshot?.quote.ask ?? null;
  const validCurrentQuote = currentBid != null && currentAsk != null && currentBid <= currentAsk;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"><CandlestickChart className="h-5 w-5" /></span>
          <div><h2 className="text-base font-bold text-slate-900 dark:text-white">cTrader Market Chart</h2><p className="text-xs text-slate-500">Interactive cTrader broker chart · integrated chart tools</p></div>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${snapshot ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300'}`}>
          {liveQuote ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}{liveQuote ? `${environment} LIVE TICK FEED` : snapshot ? `${environment} SNAPSHOT ONLY` : 'WAITING FOR FEED'}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Environment
          <select value={environment} onChange={(event) => { setEnvironment(event.target.value as Environment); setSnapshot(null); }} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            <option value="DEMO">DEMO</option><option value="REAL">REAL · read-only</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">{environment} account
          <select value={accountId} onChange={(event) => setAccountId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {accounts.filter((account) => account.environment === environment).map((account) => <option key={account.accountId} value={account.accountId}>{account.brokerName || 'cTrader'} · {account.login || account.accountId}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Find instrument
          <input value={symbolSearch} onChange={(event) => setSymbolSearch(event.target.value)} placeholder="Search all broker symbols…" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          <span className="mt-1 block text-[10px] font-normal text-slate-500">{symbols.length.toLocaleString()} instruments returned by this cTrader account</span>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Market category
          <select value={marketCategory} onChange={(event) => setMarketCategory(event.target.value as MarketCategory)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {marketCategories.map((category) => <option key={category} value={category}>{category} ({categoryCounts[category] ?? 0})</option>)}
          </select>
          <select aria-label="Broker instrument" value={symbol} onChange={(event) => setSymbol(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {filteredSymbols.map((item) => <option key={item} value={item}>{item}</option>)}
            {!filteredSymbols.length && <option value={symbol}>{symbols.length ? 'No matching instruments' : 'Waiting for broker symbols'}</option>}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Timeframe
          <select value={timeframe} onChange={(event) => setTimeframe(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {timeframes.map((item) => <option key={item} value={item}>{periodLabels[item]}</option>)}
          </select>
        </label>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#26364B] bg-[#080F1A] text-slate-200 shadow-2xl shadow-slate-950/10">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#26364B] bg-[#0D1725] px-4 py-3">
          <div className="text-sm font-bold tracking-wide text-white">{symbol} <span className="ml-1 font-normal text-slate-500">{timeframe} · {environment}</span></div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
            <span>BID <b className="ml-1 font-mono text-emerald-400">{validCurrentQuote ? currentBid : '—'}</b></span>
            <span>ASK <b className="ml-1 font-mono text-rose-400">{validCurrentQuote ? currentAsk : '—'}</b></span>
            <span>SPREAD <b className="ml-1 font-mono text-white">{validCurrentQuote ? (currentAsk! - currentBid!).toFixed(snapshot?.digits ?? 5) : '—'}</b></span>
            <span>LAST MOVE <b className={`ml-1 font-mono ${lastPipMove >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{tickCount > 1 ? `${lastPipMove >= 0 ? '+' : ''}${lastPipMove.toFixed(1)} ${classifySymbol(symbol) === 'Forex' ? 'pips' : 'points'}` : '—'}</b></span>
            <span>LIVE TICKS <b className="ml-1 font-mono text-white">{tickCount}</b></span>
            <span><Crosshair className="mr-1 inline h-3 w-3" />{snapshot?.candles.length ?? 0} bars</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#26364B] bg-[#0A1421] px-4 py-2">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setChartMode('terminal')} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${chartMode === 'terminal' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>Professional chart</button>
            <button type="button" onClick={() => setChartMode('official')} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${chartMode === 'official' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>Original cTrader widget</button>
          </div>
          <span className="text-[10px] text-slate-500">Broker OHLC candles · no indicators or synthetic prices</span>
        </div>
        {chartMode === 'terminal' ? (
          <div className="bg-[#080F1A]">
            {chartCandles.length ? (
              <div className="relative px-2 py-3">
                <div className="absolute left-4 top-4 z-10 flex items-center gap-1 rounded-lg border border-slate-600 bg-[#101D2C]/95 p-1 shadow-xl">
                  <button type="button" title="Crosshair cursor" onClick={() => setDrawingMode(false)} className={!drawingMode ? 'rounded bg-sky-600 px-3 py-2 text-xs text-white' : 'rounded px-3 py-2 text-xs text-slate-300'}>Crosshair</button>
                  <button type="button" title="Add horizontal price level by clicking chart" onClick={() => setDrawingMode(true)} className={drawingMode ? 'rounded bg-amber-600 px-3 py-2 text-xs text-white' : 'rounded px-3 py-2 text-xs text-slate-300'}>Price line</button>
                  <span className="mx-1 h-5 w-px bg-slate-600" />
                  <button type="button" title="Zoom in" onClick={() => setVisibleBars((v) => Math.max(25, v - 10))} className="rounded px-3 py-2 text-sm text-white hover:bg-slate-700">＋</button>
                  <button type="button" title="Zoom out" onClick={() => setVisibleBars((v) => Math.min(200, v + 10))} className="rounded px-3 py-2 text-sm text-white hover:bg-slate-700">－</button>
                  <button type="button" title="Reset chart zoom and drawings" onClick={() => { setVisibleBars(90); setHorizontalLevels([]); setDrawingMode(false); }} className="rounded px-3 py-2 text-xs text-white hover:bg-slate-700">Reset</button>
                </div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-2 pt-12 text-[10px] font-mono text-slate-400">
                  <span>OHLC · {chartCandles.length} broker candles</span>
                  <span>O {chartCandles[chartCandles.length - 1].open.toFixed(snapshot?.digits ?? 5)} · H {chartCandles[chartCandles.length - 1].high.toFixed(snapshot?.digits ?? 5)} · L {chartCandles[chartCandles.length - 1].low.toFixed(snapshot?.digits ?? 5)} · C {chartCandles[chartCandles.length - 1].close.toFixed(snapshot?.digits ?? 5)}</span>
                </div>
                <svg viewBox="0 0 1200 500" preserveAspectRatio="none" className="block h-[500px] w-full touch-none" role="img" onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setCrosshair({ x: ((e.clientX-r.left)/r.width)*1200, y: ((e.clientY-r.top)/r.height)*500 }); }} onPointerLeave={() => setCrosshair(null)} onClick={(e) => { if (drawingMode) { const r=e.currentTarget.getBoundingClientRect(); setHorizontalLevels((levels) => [...levels, ((e.clientY-r.top)/r.height)*500]); } }} onWheel={(e) => { e.preventDefault(); setVisibleBars((v) => Math.max(25, Math.min(200, v + (e.deltaY > 0 ? 8 : -8)))); }} aria-label={`Broker candlestick chart for ${symbol} ${timeframe}`}>
                  {[0,1,2,3,4,5].map((step) => {
                    const y = 24 + step * 66;
                    const value = chartHigh - (step / 5) * chartRange;
                    return <g key={step}><line x1="0" x2="1200" y1={y} y2={y} stroke="#233247" strokeWidth="1" /><text x="1192" y={y - 4} textAnchor="end" fill="#8292A8" fontSize="12">{value.toFixed(snapshot?.digits ?? 5)}</text></g>;
                  })}
                  {validCurrentQuote && <line x1="0" x2="1200" y1={chartY(currentBid!)} y2={chartY(currentBid!)} stroke="#34D399" strokeDasharray="5 5" strokeWidth="1.5" />}
                  {chartCandles.map((bar, index) => {
                    const slot = 1160 / chartCandles.length;
                    const x = 8 + index * slot + slot / 2;
                    const up = bar.close >= bar.open;
                    const bodyTop = chartY(Math.max(bar.open, bar.close));
                    const bodyBottom = chartY(Math.min(bar.open, bar.close));
                    const bodyHeight = Math.max(1.5, bodyBottom - bodyTop);
                    const volumeHeight = (Math.max(0, Number(bar.volume) || 0) / maxVolume) * 72;
                    const color = up ? '#22C55E' : '#F05252';
                    return <g key={bar.time}><line x1={x} x2={x} y1={chartY(bar.high)} y2={chartY(bar.low)} stroke={color} strokeWidth={Math.max(1, slot * 0.22)} /><rect x={x - Math.max(1, slot * 0.32)} y={bodyTop} width={Math.max(1.5, slot * 0.64)} height={bodyHeight} fill={color} /><rect x={x - Math.max(1, slot * 0.32)} y={410 + (72 - volumeHeight)} width={Math.max(1.5, slot * 0.64)} height={volumeHeight} fill={color} opacity="0.55" /></g>;
                  })}
                  <line x1="0" x2="1200" y1="398" y2="398" stroke="#334155" strokeWidth="1" />
                  <text x="10" y="414" fill="#8292A8" fontSize="10">TICK VOLUME</text>
                  <text x="10" y="493" fill="#8292A8" fontSize="10">{new Date(chartCandles[0].time * 1000).toLocaleString()}</text>
                  <text x="1190" y="493" textAnchor="end" fill="#8292A8" fontSize="10">{new Date(chartCandles[chartCandles.length - 1].time * 1000).toLocaleString()}</text>
                {horizontalLevels.map((y,index)=><line key={'level-'+index} x1="0" x2="1200" y1={y} y2={y} stroke="#F5C451" strokeWidth="2" strokeDasharray="8 5" />)}
                  {crosshair && <g pointerEvents="none"><line x1={crosshair.x} x2={crosshair.x} y1="0" y2="500" stroke="#A6B6C9" strokeDasharray="4 4" /><line x1="0" x2="1200" y1={crosshair.y} y2={crosshair.y} stroke="#A6B6C9" strokeDasharray="4 4" /></g>}</svg>
              </div>
            ) : <div className="flex h-[460px] items-center justify-center px-6 text-center text-sm text-slate-400">{error || 'Waiting for broker historical candles…'}</div>}
          </div>
        ) : (
          <div id={widgetId} className="block h-[700px] min-h-[700px] w-full bg-[#080F1A]" style={{ width: "100%", height: "700px", position: "relative" }} aria-label="Official embedded cTrader Market Chart" />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#26364B] bg-[#0D1725] px-4 py-3 text-[10px] text-slate-400">
          <span>Official cTrader Market Chart · {selectedAccount?.brokerName || `cTrader ${environment}`} account quotes</span>
          <span>{lastUpdated ? `Live broker update ${lastUpdated} · ${tickCount} ticks received` : 'Waiting for the first live broker tick'}</span>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">{error}</div>}
      <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-sky-200">
        <p><b>Data integrity:</b> Chart uses cTrader broker candles with integrated crosshair, zoom and price-level tools. Bid/ask and pip movement are received separately from your authorized cTrader {environment} account through the Open API spot-event stream. No synthetic prices are generated.</p>
        <p className="mt-1">The quote stream is live while connected; if the market is closed, cTrader may send only an initial quote. Chart/widget availability and the broker quote stream are separate. No order, position or account setting can be changed here. REAL account data remains read-only.</p>
      </div>
    </section>
  );
};
