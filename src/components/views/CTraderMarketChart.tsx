import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickChart, Crosshair, Maximize2, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { mt5Client } from '../../lib/mt5Client';

type Props = { role: 'TRADER' | 'OWNER' };
type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Environment = 'DEMO' | 'REAL';
type Account = { accountId: string; login: string | null; brokerName: string | null; environment: Environment };
type LiveQuote = { bid: number | null; ask: number | null; timestamp: number | null; receivedAt: string };\ntype Snapshot = {
  environment: Environment; source: string; symbol: string; timeframe: string; digits: number;
  candles: Candle[]; quote: { bid: number | null; ask: number | null; timestamp: number | null };
  receivedAt: string; dataType: 'BROKER_MARKET_DATA'; tradingEnabled: false;
};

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
  const [zoom, setZoom] = useState(100);
  const [chartTool, setChartTool] = useState<'cursor' | 'crosshair' | 'horizontal' | 'trendline' | 'rectangle'>('crosshair');
  const [crosshair, setCrosshair] = useState<{ x: number; y: number } | null>(null);
  const [drawings, setDrawings] = useState<Array<{ id: number; type: 'horizontal' | 'trendline' | 'rectangle'; x1: number; y1: number; x2: number; y2: number }>>([]);
  const [pendingDrawing, setPendingDrawing] = useState<{ x: number; y: number } | null>(null);
  const [panStart, setPanStart] = useState<{ x: number; offset: number } | null>(null);
  const [panOffset, setPanOffset] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [symbols, setSymbols] = useState<string[]>([]);
  const [symbolSearch, setSymbolSearch] = useState('');
  const [marketCategory, setMarketCategory] = useState<MarketCategory>('All');
  const [accountId, setAccountId] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');\n  const [liveQuote, setLiveQuote] = useState<LiveQuote | null>(null);\n  const [lastPipMove, setLastPipMove] = useState(0);\n  const [tickCount, setTickCount] = useState(0);\n  const previousBid = useRef<number | null>(null);\n  const widgetId = useMemo(() => `ctrader-market-chart-${Math.random().toString(36).slice(2)}`, []);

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

  const loadMarketData = useCallback(async (silent = false) => {
    if (!accountId) return;
    if (!silent) setLoading(true);
    try {
      const result = await request('/api/ctrader/market/snapshot', 'POST', { accountId, environment, symbol, timeframe });
      setSnapshot(result as Snapshot);
      setLastUpdated(new Date(result.receivedAt || Date.now()).toLocaleTimeString());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Market data request failed.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [accountId, environment, symbol, timeframe, request]);

  useEffect(() => {
    if (!accountId) return;
    void loadMarketData();
    const timer = window.setInterval(() => { void loadMarketData(true); }, 15000);
    return () => window.clearInterval(timer);
  }, [accountId, symbol, timeframe, loadMarketData]);


  useEffect(() => {
    if (!accountId || !symbol) return;
    const controller = new AbortController();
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
          const blocks = buffer.split('\\n\\n');
          buffer = blocks.pop() || '';
          for (const block of blocks) {
            const line = block.split('\\n').find((part) => part.startsWith('data:'));
            if (!line) continue;
            try {
              const data = JSON.parse(line.slice(5).trim());
              if (typeof data.bid !== 'number' && typeof data.ask !== 'number') continue;
              const next: LiveQuote = { bid: typeof data.bid === 'number' ? data.bid : null, ask: typeof data.ask === 'number' ? data.ask : null, timestamp: data.timestamp ?? null, receivedAt: data.receivedAt || new Date().toISOString() };
              if (next.bid != null && previousBid.current != null) {
                const pip = classifySymbol(symbol) === 'Forex' ? Math.pow(10, -Math.max(0, (snapshot?.digits ?? 5) - 1)) : Math.pow(10, -(snapshot?.digits ?? 5));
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

  useEffect(() => {
    const root = document.getElementById(widgetId);
    if (!root) return;
    root.innerHTML = '';
    let cancelled = false;
    const startWidget = () => {
      if (cancelled) return;
      const globals = window as any;
      if (typeof globals.putInitScript !== 'function' || typeof globals.runPlugin !== 'function') return;
      globals.putInitScript('runPlugin');
      const route = `/market-chart/?s=${encodeURIComponent(symbol)}&period=${encodeURIComponent(timeframe)}&charttype=candlestick&palettename=dark&lang=en&w=1200&h=620`;
      globals.runPlugin(widgetId, { route });
    };
    const existing = document.querySelector<HTMLScriptElement>('script[data-ctrader-market-widget="true"]');
    if (existing && (window as any).runPlugin) startWidget();
    else {
      const script = existing || document.createElement('script');
      if (!existing) {
        script.src = 'https://ct.spotware.com/widget.js';
        script.async = true;
        script.dataset.ctraderMarketWidget = 'true';
        document.head.appendChild(script);
      }
      script.addEventListener('load', startWidget, { once: true });
      script.addEventListener('error', () => { if (!cancelled) setError('The official cTrader Market Chart widget could not be loaded. Check network access and try again.'); }, { once: true });
    }
    return () => { cancelled = true; root.innerHTML = ''; };
  }, [widgetId, symbol, timeframe]);

  const chart = useMemo(() => {
    const all = snapshot?.candles || [];
    const visibleCount = Math.max(30, Math.min(all.length, Math.round(all.length * 100 / zoom)));
    const end = Math.max(1, all.length - panOffset);
    const candles = all.slice(Math.max(0, end - visibleCount), end);
    if (!candles.length) return null;
    const min = Math.min(...candles.map((c) => c.low));
    const max = Math.max(...candles.map((c) => c.high));
    const range = Math.max(max - min, Number.EPSILON);
    const x = (index: number) => 22 + index * (870 / Math.max(1, candles.length - 1));
    const y = (price: number) => 18 + (max - price) / range * 238;
    const maxVolume = Math.max(1, ...candles.map((c) => c.volume));
    return { candles, min, max, x, y, maxVolume };
  }, [snapshot, zoom, panOffset]);

  const chartPoint = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: Math.max(12, Math.min(930, (event.clientX - rect.left) / rect.width * 1000)), y: Math.max(18, Math.min(274, (event.clientY - rect.top) / rect.height * 380)) };
  };
  const handleChartPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const point = chartPoint(event);
    setCrosshair(point);
    if (panStart && chartTool === 'cursor') {
      const rect = event.currentTarget.getBoundingClientRect();
      const delta = (event.clientX - panStart.x) / Math.max(1, rect.width) * (chart?.candles.length || 100);
      setPanOffset(Math.max(0, Math.min((snapshot?.candles.length || 0) - 1, Math.round(panStart.offset + delta))));
    }
  };
  const handleChartPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (chartTool === 'cursor') { setPanStart({ x: event.clientX, offset: panOffset }); return; }
    if (chartTool === 'crosshair') return;
    const point = chartPoint(event);
    if (chartTool === 'horizontal') {
      setDrawings((items) => [...items, { id: Date.now(), type: 'horizontal', x1: 12, y1: point.y, x2: 930, y2: point.y }]);
    } else if (!pendingDrawing) {
      setPendingDrawing(point);
    } else {
      setDrawings((items) => [...items, { id: Date.now(), type: chartTool, x1: pendingDrawing.x, y1: pendingDrawing.y, x2: point.x, y2: point.y }]);
      setPendingDrawing(null);
    }
  };
  const handleChartPointerUp = () => setPanStart(null);
  const handleChartWheel = (event: React.WheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    setZoom((value) => Math.max(50, Math.min(300, value + (event.deltaY < 0 ? 10 : -10))));
  };

  const selectedAccount = accounts.find((account) => account.accountId === accountId && account.environment === environment);
  const filteredSymbols = useMemo(() => symbols.filter((name) => {
    const matchesCategory = marketCategory === 'All' || classifySymbol(name) === marketCategory;
    return matchesCategory && name.toLowerCase().includes(symbolSearch.trim().toLowerCase());
  }), [symbols, marketCategory, symbolSearch]);
  const categoryCounts = useMemo(() => marketCategories.reduce((counts, category) => {
    counts[category] = category === 'All' ? symbols.length : symbols.filter((name) => classifySymbol(name) === category).length;
    return counts;
  }, {} as Record<MarketCategory, number>), [symbols]);

  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-4 ${expanded ? 'ring-2 ring-sky-500/30' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"><CandlestickChart className="h-5 w-5" /></span>
          <div><h2 className="text-base font-bold text-slate-900 dark:text-white">cTrader Market Chart</h2><p className="text-xs text-slate-500">Official cTrader Market Chart · live account quote stream</p></div>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${snapshot ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300'}`}>
          {snapshot ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}{snapshot ? `${environment} DATA RECEIVED` : 'WAITING FOR FEED'}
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
            <span>BID <b className="ml-1 font-mono text-emerald-400">{liveQuote?.bid ?? snapshot?.quote.bid ?? '—'}</b></span>
            <span>ASK <b className="ml-1 font-mono text-rose-400">{liveQuote?.ask ?? snapshot?.quote.ask ?? '—'}</b></span>
            <span>SPREAD <b className="ml-1 font-mono text-white">{(liveQuote?.bid ?? snapshot?.quote.bid) != null && (liveQuote?.ask ?? snapshot?.quote.ask) != null ? (((liveQuote?.ask ?? snapshot?.quote.ask)! - (liveQuote?.bid ?? snapshot?.quote.bid)!).toFixed(snapshot?.digits ?? 5)) : '—'}</b></span>\n            <span>LAST MOVE <b className={`ml-1 font-mono ${lastPipMove >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{tickCount > 1 ? `${lastPipMove >= 0 ? '+' : ''}${lastPipMove.toFixed(1)} pips` : '—'}</b></span>\n            <span>LIVE TICKS <b className="ml-1 font-mono text-white">{tickCount}</b></span>
            <span><Crosshair className="mr-1 inline h-3 w-3" />{snapshot?.candles.length ?? 0} bars</span>
          </div>
        </div>
        <div className="relative h-[460px] bg-[#080F1A] sm:h-[560px]">
          {chart ? (
            <svg viewBox="0 0 1000 380" preserveAspectRatio="none" className={`h-full w-full touch-none ${chartTool === 'cursor' ? 'cursor-grab active:cursor-grabbing' : chartTool === 'crosshair' ? 'cursor-crosshair' : 'cursor-cell'}`} role="img" aria-label={`${symbol} ${timeframe} cTrader ${environment} candlestick chart`} onPointerMove={handleChartPointerMove} onPointerDown={handleChartPointerDown} onPointerUp={handleChartPointerUp} onPointerLeave={() => { setCrosshair(null); setPanStart(null); }} onWheel={handleChartWheel}>
              {Array.from({ length: 6 }, (_, i) => { const price = chart.max - (chart.max - chart.min) * i / 5; const y = 18 + i * 47.6; return <g key={i}><line x1="12" x2="930" y1={y} y2={y} stroke="#334155" opacity=".48" strokeDasharray="3 5" /><text x="944" y={y + 4} fontSize="11" fill="#94A3B8" fontFamily="monospace">{price.toFixed(snapshot?.digits ?? 5)}</text></g>; })}<line x1="12" x2="930" y1="274" y2="274" stroke="#334155" opacity=".8" /><text x="18" y="288" fontSize="9" fill="#64748B">TICK VOLUME</text>
              {drawings.map((drawing) => drawing.type === 'horizontal'
                ? <line key={drawing.id} x1={drawing.x1} y1={drawing.y1} x2={drawing.x2} y2={drawing.y2} stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="6 4" />
                : drawing.type === 'trendline'
                  ? <line key={drawing.id} x1={drawing.x1} y1={drawing.y1} x2={drawing.x2} y2={drawing.y2} stroke="#38BDF8" strokeWidth="2" />
                  : <rect key={drawing.id} x={Math.min(drawing.x1, drawing.x2)} y={Math.min(drawing.y1, drawing.y2)} width={Math.abs(drawing.x2 - drawing.x1)} height={Math.abs(drawing.y2 - drawing.y1)} fill="#38BDF8" fillOpacity=".08" stroke="#38BDF8" strokeWidth="1.5" />)}
              {crosshair && <g pointerEvents="none"><line x1={crosshair.x} x2={crosshair.x} y1="18" y2="360" stroke="#CBD5E1" strokeWidth="1" strokeDasharray="3 4" opacity=".85" /><line x1="12" x2="930" y1={crosshair.y} y2={crosshair.y} stroke="#CBD5E1" strokeWidth="1" strokeDasharray="3 4" opacity=".85" /></g>}
              {chart.candles.map((candle, index) => {
                const x = chart.x(index);
                const bodyTop = chart.y(Math.max(candle.open, candle.close));
                const bodyBottom = chart.y(Math.min(candle.open, candle.close));
                const rising = candle.close >= candle.open;
                const width = Math.max(2, Math.min(12, 850 / chart.candles.length * 0.68));
                return <g key={candle.time}>
                  <line x1={x} x2={x} y1={chart.y(candle.high)} y2={chart.y(candle.low)} stroke={rising ? '#16a34a' : '#dc2626'} strokeWidth="1.2" />
                  <rect x={x - width / 2} y={bodyTop} width={width} height={Math.max(1.5, bodyBottom - bodyTop)} fill={rising ? '#16a34a' : '#dc2626'} opacity=".9" />
                  <rect x={x - width / 2} y={326 - candle.volume / chart.maxVolume * 34} width={width} height={candle.volume / chart.maxVolume * 34} fill={rising ? '#16a34a' : '#dc2626'} opacity=".35" />
                </g>;
              })}
              {crosshair && chart && <g pointerEvents="none"><rect x="18" y="8" width="220" height="16" rx="3" fill="#172536" opacity=".96" /><text x="24" y="19" fontSize="10" fill="#E2E8F0" fontFamily="monospace">{(() => { const idx = Math.max(0, Math.min(chart.candles.length - 1, Math.round((crosshair.x - 22) / 870 * Math.max(1, chart.candles.length - 1)))); const c = chart.candles[idx]; return c ? `O ${c.open.toFixed(snapshot?.digits ?? 5)} H ${c.high.toFixed(snapshot?.digits ?? 5)} L ${c.low.toFixed(snapshot?.digits ?? 5)} C ${c.close.toFixed(snapshot?.digits ?? 5)}` : ''; })()}</text></g>}
              {chart.candles.length > 1 && [0, Math.floor((chart.candles.length - 1) / 2), chart.candles.length - 1].map((index) => { const candle = chart.candles[index]; return <text key={candle.time} x={chart.x(index)} y="378" textAnchor={index === 0 ? "start" : index === chart.candles.length - 1 ? "end" : "middle"} fontSize="10" fill="#94A3B8">{new Date(candle.time * 1000).toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</text>; })}{snapshot?.quote.bid != null && <g><line x1="12" x2="930" y1={chart.y(snapshot.quote.bid)} y2={chart.y(snapshot.quote.bid)} stroke="#22C55E" strokeWidth="1" strokeDasharray="5 4" opacity=".9" /><rect x="934" y={chart.y(snapshot.quote.bid) - 9} width="62" height="18" rx="3" fill="#15803D" /><text x="965" y={chart.y(snapshot.quote.bid) + 4} textAnchor="middle" fontSize="10" fill="#FFFFFF" fontFamily="monospace">{snapshot.quote.bid.toFixed(snapshot.digits)}</text></g>}
            </svg>
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
              <CandlestickChart className="mb-3 h-10 w-10 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{loading ? 'Loading broker candles…' : `Waiting for cTrader ${environment} data`}</p>
              <p className="mt-2 max-w-md text-xs leading-5 text-slate-500">Connect and authorize cTrader, then select an account for this environment. Only broker-returned candles and quotes are drawn.</p>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#26364B] bg-[#0D1725] px-4 py-3 text-[10px] text-slate-400">
          <span>Official cTrader Market Chart · {selectedAccount?.brokerName || `cTrader ${environment}`} account quotes</span>
          <span>{lastUpdated ? `Live broker update ${lastUpdated} · ${tickCount} ticks received` : 'Waiting for the first live broker tick'}</span>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">{error}</div>}
      <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-sky-200">
        <p><b>Data integrity:</b> Chart is the official cTrader Market Chart widget. Bid/ask and pip movement are received separately from your authorized cTrader {environment} account through the Open API spot-event stream. No synthetic prices are generated.</p>
        <p className="mt-1">The quote stream is live while connected; if the market is closed, cTrader may send only an initial quote. Chart/widget availability and the broker quote stream are separate. No order, position or account setting can be changed here. REAL account data remains read-only.</p>
      </div>
    </section>
  );
};
