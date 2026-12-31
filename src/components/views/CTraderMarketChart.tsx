import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Crosshair, Minus, Plus, RotateCcw, Ruler, Search, Star, TrendingUp, Wifi, WifiOff } from 'lucide-react';
import { mt5Client } from '../../lib/mt5Client';

type Props = { role: 'TRADER' | 'OWNER' };
type Environment = 'DEMO' | 'REAL';
type Account = { accountId: string; login: string | null; brokerName: string | null; environment: Environment };
type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Snapshot = { digits: number; candles: Candle[]; quote: { bid: number | null; ask: number | null; timestamp: number | null }; receivedAt: string };
type LiveQuote = { bid: number; ask: number; timestamp: number | null; receivedAt: string };
type FeedStatus = 'connecting' | 'connected' | 'live' | 'reconnecting' | 'offline';
type Tool = 'crosshair' | 'horizontal' | 'trendline' | 'measure';
type Drawing = { id: number; kind: 'horizontal' | 'trendline'; x1: number; y1: number; x2: number; y2: number };

const timeframes = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
const timeframeSeconds: Record<string, number> = { M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400, W1: 604800 };
const periodLabels: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1D', W1: '1W' };
const W = 1200, H = 650, LEFT = 18, RIGHT = 92, TOP = 22, PRICE_BOTTOM = 490, VOL_TOP = 510, BOTTOM = 610;
const PLOT_W = W - LEFT - RIGHT;

function classifySymbol(name: string) {
  const s = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]{6}[A-Z0-9]*$/.test(s) ? 'Forex' : /(XAU|GOLD|XAG|SILVER)/.test(s) ? 'Metals' : /(BTC|ETH|XRP|LTC|SOL)/.test(s) ? 'Crypto' : 'Market';
}
const fmt = (value: number, digits: number) => value.toFixed(Math.max(0, Math.min(8, digits)));
const niceTime = (seconds: number, timeframe: string) => {
  const d = new Date(seconds * 1000);
  return ['D1', 'W1'].includes(timeframe) ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export const CTraderMarketChart: React.FC<Props> = ({ role }) => {
  const [environment, setEnvironment] = useState<Environment>('DEMO');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState('');
  const [symbols, setSymbols] = useState<string[]>([]);
  const [symbolsLoading, setSymbolsLoading] = useState(false);
  const [instrumentSearch, setInstrumentSearch] = useState('');
  const [instrumentCategory, setInstrumentCategory] = useState('All');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const saved = window.localStorage.getItem('algonex:ctrader:favorites:v1');
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    } catch { return []; }
  });

  useEffect(() => {
    try { window.localStorage.setItem('algonex:ctrader:favorites:v1', JSON.stringify(favorites)); }
    catch { /* Ignore browser storage restrictions without affecting market data. */ }
  }, [favorites]);
  const [symbol, setSymbol] = useState('');
  const [timeframe, setTimeframe] = useState('M15');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [liveQuote, setLiveQuote] = useState<LiveQuote | null>(null);
  const [feedStatus, setFeedStatus] = useState<FeedStatus>('connecting');
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const [tickCount, setTickCount] = useState(0);
  const [tool, setTool] = useState<Tool>('crosshair');
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [pendingPoint, setPendingPoint] = useState<{ x: number; y: number } | null>(null);
  const [crosshair, setCrosshair] = useState<{ x: number; y: number } | null>(null);
  const [visibleCount, setVisibleCount] = useState(100);
  const [endOffset, setEndOffset] = useState(0);
  const [dragStart, setDragStart] = useState<{ x: number; offset: number } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const request = useCallback(async (path: string, method = 'GET', body?: unknown, signal?: AbortSignal) => {
    let token = await mt5Client.ensureSession(role);
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal });
      const data = await response.json().catch(() => ({}));
      if ((response.status === 401 || (response.status === 403 && data.code === 'SESSION_IP_CHANGED')) && attempt === 0) {
        mt5Client.clearSession();
        token = await mt5Client.ensureSession(role);
        continue;
      }
      if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status})${data.code ? ` · ${data.code}` : ''}`);
      return data;
    }
    throw new Error('Workspace session could not be renewed. Sign in again.');
  }, [role]);

  const [accountsLoading, setAccountsLoading] = useState(false);

  const loadAccounts = useCallback(async () => {
    setAccountsLoading(true);
    setError('');
    try {
      const result = await request('/api/ctrader/oauth/accounts/discover', 'POST');
      const found = Array.isArray(result.accounts) ? result.accounts as Account[] : [];
      setAccounts(found);
      const preferred = found.find((a) => a.environment === 'DEMO') || found[0];
      if (preferred) {
        setEnvironment(preferred.environment);
        setAccountId(preferred.accountId);
      } else {
        setAccountId('');
        setSymbols([]);
        setError('No cTrader accounts were returned. Confirm authorization, then refresh accounts.');
      }
    } catch (e) {
      setAccounts([]);
      setAccountId('');
      setSymbols([]);
      setError(e instanceof Error ? e.message : 'Account discovery failed. Refresh accounts after authorization.');
    } finally {
      setAccountsLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void loadAccounts();
    const refresh = () => { void loadAccounts(); };
    window.addEventListener('algonex:ctrader-accounts-updated', refresh);
    return () => window.removeEventListener('algonex:ctrader-accounts-updated', refresh);
  }, [loadAccounts]);

  useEffect(() => {
    const available = accounts.filter((a) => a.environment === environment);
    if (!available.some((a) => a.accountId === accountId)) setAccountId(available[0]?.accountId || '');
  }, [accounts, environment, accountId]);

  const loadSymbols = useCallback(async () => {
    if (!accountId) {
      setSymbols([]);
      setError('Select an authorized cTrader account before loading instruments.');
      return;
    }
    setSymbolsLoading(true);
    setError('');
    try {
      const result = await request('/api/ctrader/market/symbols', 'POST', { accountId, environment });
      // The broker response is the sole source of selectable instruments.
      // Do not seed or append common/demo symbols when the broker returns none.
      const names = Array.isArray(result.symbols)
        ? Array.from(new Set(result.symbols
            .map((v: unknown) => {
              if (typeof v === 'string') return v.trim();
              if (v && typeof v === 'object' && 'name' in v && typeof (v as { name?: unknown }).name === 'string') {
                return (v as { name: string }).name.trim();
              }
              return '';
            })
            .filter((name: string) => name.length > 0)))
        : [];
      setSymbols(names);
      setSymbol((current) => names.includes(current) ? current : names[0] || '');
      if (!names.length) setError('cTrader returned an empty instrument list for this account.');
    } catch (e) {
      setSymbols([]);
      setError(e instanceof Error ? e.message : 'Could not load broker instruments.');
    } finally {
      setSymbolsLoading(false);
    }
  }, [accountId, environment, request]);

  useEffect(() => {
    setSymbols([]);
    setSymbol('');
    setSnapshot(null);
    setLiveQuote(null);
    setDrawings([]);
    void loadSymbols();
  }, [loadSymbols]);

  const loadSnapshot = useCallback(async (signal?: AbortSignal) => {
    if (!accountId || !symbol) return;
    try {
      const result = await request('/api/ctrader/market/snapshot', 'POST', { accountId, environment, symbol, timeframe }, signal);
      if (signal?.aborted) return;
      setSnapshot(result as Snapshot);
      setLastUpdated(new Date(result.receivedAt || Date.now()).toLocaleTimeString());
      setError('');
    } catch (e) {
      if (signal?.aborted || (e instanceof Error && e.name === 'AbortError')) return;
      setError(e instanceof Error ? e.message : 'Broker candle request failed.');
    }
  }, [accountId, environment, symbol, timeframe, request]);

  useEffect(() => {
    if (!accountId || !symbols.length || !symbols.includes(symbol)) return;
    const controller = new AbortController();
    setSnapshot(null);
    void loadSnapshot(controller.signal);
    return () => controller.abort();
  }, [accountId, symbol, timeframe, symbols, loadSnapshot]);

  useEffect(() => {
    if (!accountId || !symbol || !symbols.includes(symbol)) {
      setFeedStatus('offline');
      return;
    }
    const controller = new AbortController();
    setLiveQuote(null);
    setTickCount(0);
    setFeedStatus('connecting');
    let active = true;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

    const waitBeforeRetry = (ms: number) => new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout>;
      const finish = () => {
        clearTimeout(timer);
        controller.signal.removeEventListener('abort', finish);
        resolve();
      };
      timer = setTimeout(finish, ms);
      controller.signal.addEventListener('abort', finish, { once: true });
    });

    void (async () => {
      let retry = 0;
      while (active && !controller.signal.aborted) {
        try {
          setFeedStatus(retry === 0 ? 'connecting' : 'reconnecting');
          let token = await mt5Client.ensureSession(role);
          const params = new URLSearchParams({ accountId, environment, symbol });
          let response: Response | null = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            response = await fetch(`/api/ctrader/market/stream?${params}`, {
              headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
              cache: 'no-store',
              signal: controller.signal
            });
            if (response.ok) break;
            const data = await response.clone().json().catch(() => ({}));
            if (attempt === 0 && (response.status === 401 || (response.status === 403 && data.code === 'SESSION_IP_CHANGED'))) {
              mt5Client.clearSession();
              token = await mt5Client.ensureSession(role);
              continue;
            }
            const error = new Error(data.error || `Live broker feed unavailable (HTTP ${response.status})${data.code ? ` · ${data.code}` : ''}.`) as Error & { permanent?: boolean };
            error.permanent = response.status >= 400 && response.status < 500 && response.status !== 429;
            throw error;
          }
          if (!response?.ok || !response.body) throw new Error('Live broker feed could not be opened.');
          setFeedStatus('connected');
          reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (active) {
            const { value, done } = await reader.read();
            if (done) throw new Error('The cTrader live stream closed. Reconnecting…');
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() || '';
            for (const block of blocks) {
              const line = block.split('\n').find((part) => part.startsWith('data:'));
              if (!line) continue;
              let data: any;
              try { data = JSON.parse(line.slice(5).trim()); }
              catch { continue; }
              if (block.includes('event: error')) throw new Error(data.message || 'cTrader live price stream error.');
              if (typeof data.bid !== 'number' || typeof data.ask !== 'number' || data.bid > data.ask) continue;
              const quote: LiveQuote = {
                bid: data.bid,
                ask: data.ask,
                timestamp: data.timestamp ?? null,
                receivedAt: data.receivedAt || new Date().toISOString()
              };
              setLiveQuote(quote);
              setFeedStatus('live');
              setTickCount((n) => n + 1);
              setLastUpdated(new Date(quote.receivedAt).toLocaleTimeString());
              setError('');
              retry = 0;
            }
          }
        } catch (e) {
          if (!active || controller.signal.aborted) break;
          const message = e instanceof Error ? e.message : 'Live feed disconnected.';
          setError(message);
          const permanent = Boolean((e as Error & { permanent?: boolean }).permanent);
          if (permanent) {
            setFeedStatus('offline');
            setLiveQuote(null);
            break;
          }
          setFeedStatus('reconnecting');
          await waitBeforeRetry(Math.min(1000 * (2 ** retry), 15000));
          retry += 1;
        } finally {
          if (reader) {
            await reader.cancel().catch(() => undefined);
            reader = null;
          }
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
      void reader?.cancel();
    };
  }, [accountId, environment, symbol, role, symbols]);

  const candles = useMemo(() => {
    const base = snapshot?.candles || [];
    if (!base.length || !liveQuote) return base;
    const next = [...base];
    const last = next[next.length - 1];
    const rawTimestamp = Number(liveQuote.timestamp);
    const tickSeconds = rawTimestamp > 1e12
      ? Math.floor(rawTimestamp / 1000)
      : rawTimestamp > 1e9
        ? Math.floor(rawTimestamp)
        : Math.floor(Date.parse(liveQuote.receivedAt) / 1000);
    const interval = timeframeSeconds[timeframe] || 900;
    const candleTime = Math.floor(tickSeconds / interval) * interval;
    if (candleTime > last.time) {
      next.push({ time: candleTime, open: last.close, high: Math.max(last.close, liveQuote.bid), low: Math.min(last.close, liveQuote.bid), close: liveQuote.bid, volume: 0 });
    } else if (candleTime === last.time) {
      next[next.length - 1] = { ...last, high: Math.max(last.high, liveQuote.bid), low: Math.min(last.low, liveQuote.bid), close: liveQuote.bid };
    }
    return next;
  }, [snapshot, liveQuote, timeframe]);

  const digits = snapshot?.digits ?? 5;
  const currentBid = liveQuote?.bid ?? snapshot?.quote.bid ?? null;
  const currentAsk = liveQuote?.ask ?? snapshot?.quote.ask ?? null;
  const validQuote = currentBid != null && currentAsk != null && currentBid <= currentAsk;

  const visible = useMemo(() => {
    if (!candles.length) return [];
    const end = Math.max(0, candles.length - endOffset);
    const start = Math.max(0, end - visibleCount);
    return candles.slice(start, end);
  }, [candles, visibleCount, endOffset]);
  const range = useMemo(() => {
    if (!visible.length) return { min: 0, max: 1, volumeMax: 1 };
    let min = Math.min(...visible.map((c) => c.low));
    let max = Math.max(...visible.map((c) => c.high));
    if (validQuote && currentBid != null) { min = Math.min(min, currentBid); max = Math.max(max, currentBid); }
    const pad = Math.max((max - min) * 0.08, Math.pow(10, -digits) * 8);
    return { min: min - pad, max: max + pad, volumeMax: Math.max(1, ...visible.map((c) => c.volume || 0)) };
  }, [visible, validQuote, currentBid, digits]);
  const yFor = (price: number) => PRICE_BOTTOM - ((price - range.min) / (range.max - range.min)) * (PRICE_BOTTOM - TOP);
  const xFor = (index: number) => LEFT + (index + 0.5) * (PLOT_W / Math.max(1, visible.length));
  const priceForY = (y: number) => range.max - ((y - TOP) / (PRICE_BOTTOM - TOP)) * (range.max - range.min);
  const pointFromEvent = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * W / rect.width, y: (event.clientY - rect.top) * H / rect.height };
  };
  const toDataPoint = (p: { x: number; y: number }) => ({
    x: Math.max(0, Math.min(visible.length - 1, Math.round((p.x - LEFT) / (PLOT_W / Math.max(1, visible.length)) - 0.5))),
    y: priceForY(Math.max(TOP, Math.min(PRICE_BOTTOM, p.y)))
  });
  const handleChartClick = (event: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'crosshair') return;
    const p = toDataPoint(pointFromEvent(event));
    if (tool === 'horizontal') {
      setDrawings((all) => [...all, { id: Date.now(), kind: 'horizontal', x1: 0, x2: Math.max(0, visible.length - 1), y1: p.y, y2: p.y }]);
    } else if (tool === 'trendline' || tool === 'measure') {
      if (!pendingPoint) setPendingPoint(p);
      else {
        setDrawings((all) => [...all, { id: Date.now(), kind: 'trendline', x1: pendingPoint.x, x2: p.x, y1: pendingPoint.y, y2: p.y }]);
        setPendingPoint(null);
        if (tool === 'measure') setTool('crosshair');
      }
    }
  };
  const selectedAccount = accounts.find((a) => a.accountId === accountId && a.environment === environment);
  const instrumentCategories = useMemo(() => ['All', ...Array.from(new Set(symbols.map(classifySymbol))).sort()], [symbols]);
  const brokerFavorites = useMemo(() => favorites.filter((name) => symbols.includes(name)), [favorites, symbols]);
  const filteredSymbols = useMemo(() => symbols.filter((name) => {
    const matchesSearch = name.toLowerCase().includes(instrumentSearch.trim().toLowerCase());
    const matchesCategory = instrumentCategory === 'All' || classifySymbol(name) === instrumentCategory;
    const matchesFavorite = !showFavoritesOnly || brokerFavorites.includes(name);
    return matchesSearch && matchesCategory && matchesFavorite;
  }), [symbols, instrumentSearch, instrumentCategory, showFavoritesOnly, brokerFavorites]);
  const isFavorite = favorites.includes(symbol);
  const toggleFavorite = () => setFavorites((current) => current.includes(symbol) ? current.filter((item) => item !== symbol) : [...current, symbol]);
  const status = feedStatus === 'live' ? 'LIVE TICK FEED' : feedStatus === 'connected' ? 'BROKER STREAM CONNECTED' : feedStatus === 'reconnecting' ? 'RECONNECTING TO BROKER' : feedStatus === 'offline' && snapshot ? 'BROKER CANDLES LOADED' : 'WAITING FOR FEED';

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#101a29]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><div className="flex items-center gap-2"><Activity className="h-5 w-5 text-sky-500" /><h2 className="text-lg font-bold text-slate-900 dark:text-white">ALGONEX Professional Chart</h2></div><p className="mt-1 text-xs text-slate-500">Native broker-candle chart · live tick updates · integrated drawing tools</p></div>
        <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-bold ${feedStatus === 'live' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' : feedStatus === 'connected' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'}`}>{feedStatus === 'live' || feedStatus === 'connected' ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}{status}</span>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#26364B] dark:bg-[#0c1522]">
        <label className="text-[11px] font-semibold text-slate-500">ENVIRONMENT<select value={environment} onChange={(e) => setEnvironment(e.target.value as Environment)} className="mt-1 block min-w-24 rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"><option>DEMO</option><option>REAL</option></select></label>
        <label className="text-[11px] font-semibold text-slate-500">BROKER ACCOUNT<select value={accountId} onChange={(e) => setAccountId(e.target.value)} disabled={accountsLoading || accounts.filter((a) => a.environment === environment).length === 0} className="mt-1 block min-w-48 rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white"><option value="">{accountsLoading ? 'Loading accounts…' : accounts.filter((a) => a.environment === environment).length ? 'Select account' : 'No accounts discovered'}</option>{accounts.filter((a) => a.environment === environment).map((a) => <option key={a.accountId} value={a.accountId}>{a.brokerName || 'cTrader'} · {a.login || a.accountId}</option>)}</select></label>
        <button onClick={() => void loadAccounts()} disabled={accountsLoading} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">{accountsLoading ? 'Refreshing accounts…' : 'Refresh accounts'}</button>
        <div className="min-w-[260px] flex-1 basis-[300px]">
          <label className="block text-[11px] font-semibold text-slate-500">SEARCH INSTRUMENT
            <div className="mt-1 flex items-center gap-2 rounded-md border border-slate-300 bg-white px-2.5 dark:border-slate-700 dark:bg-slate-900">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input value={instrumentSearch} onChange={(e) => setInstrumentSearch(e.target.value)} disabled={symbolsLoading || symbols.length === 0} placeholder={symbolsLoading ? 'Loading broker instruments…' : 'Search symbol, e.g. EURUSD'} className="min-w-0 flex-1 bg-transparent py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white" />
            </div>
          </label>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {instrumentCategories.map((category) => <button key={category} type="button" onClick={() => setInstrumentCategory(category)} className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${instrumentCategory === category ? 'bg-sky-600 text-white' : 'border border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'}`}>{category}</button>)}
            <button type="button" onClick={() => setShowFavoritesOnly((value) => !value)} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold ${showFavoritesOnly ? 'bg-amber-400 text-slate-950' : 'border border-amber-500/50 text-amber-700 dark:text-amber-300'}`}><Star className="h-3 w-3" />Favorites ({brokerFavorites.length})</button>
          </div>
          <select value={symbol} disabled={symbolsLoading || filteredSymbols.length === 0} onChange={(e) => setSymbol(e.target.value)} className="mt-2 block w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm font-bold text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            <option value="">{symbolsLoading ? 'Loading instruments…' : filteredSymbols.length ? 'Choose instrument' : 'No matching instruments'}</option>
            {filteredSymbols.map((s) => <option key={s} value={s}>{s} · {classifySymbol(s)}</option>)}
          </select>
          <div className="mt-1 text-[10px] text-slate-500">{filteredSymbols.length} of {symbols.length} broker instruments</div>
        </div>
        <label className="text-[11px] font-semibold text-slate-500">TIMEFRAME<select value={timeframe} onChange={(e) => { setTimeframe(e.target.value); setEndOffset(0); }} className="mt-1 block min-w-20 rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">{timeframes.map((t) => <option key={t} value={t}>{periodLabels[t]}</option>)}</select></label>
        <button onClick={() => void loadSymbols()} disabled={symbolsLoading || !accountId} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">{symbolsLoading ? 'Loading instruments…' : 'Refresh instruments'}</button>
        <button onClick={() => void loadSnapshot()} disabled={!symbol || !symbols.includes(symbol)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">Refresh chart</button>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#27364a] bg-[#0b1220] shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#26364B] bg-[#111c2c] px-3 py-2.5">
          <div><div className="flex flex-wrap items-center gap-2"><div className="text-sm font-bold text-white">{symbol} <span className="ml-2 text-xs font-normal text-slate-400">{timeframe} · {environment} · {selectedAccount?.brokerName || 'cTrader'}</span></div><button type="button" onClick={toggleFavorite} disabled={!symbol} aria-label={isFavorite ? 'Remove instrument from favorites' : 'Add instrument to favorites'} title={isFavorite ? 'Remove from favorites' : 'Add to favorites'} className={`rounded-md p-1.5 ${isFavorite ? 'text-amber-400 hover:bg-slate-700' : 'text-slate-400 hover:bg-slate-700 hover:text-amber-300'}`}><Star className="h-4 w-4" fill={isFavorite ? 'currentColor' : 'none'} /></button></div><div className="mt-1 text-[10px] text-slate-500">{snapshot ? `${candles.length} broker candles` : 'Waiting for broker candle history'}</div></div>
          <div className="flex flex-wrap gap-4 text-[11px] font-mono"><span className="text-slate-400">BID <b className="ml-1 text-emerald-400">{validQuote ? fmt(currentBid!, digits) : '—'}</b></span><span className="text-slate-400">ASK <b className="ml-1 text-rose-400">{validQuote ? fmt(currentAsk!, digits) : '—'}</b></span><span className="text-slate-400">SPREAD <b className="ml-1 text-white">{validQuote ? fmt(currentAsk! - currentBid!, digits) : '—'}</b></span><span className="text-slate-400">TICKS <b className="ml-1 text-white">{tickCount}</b></span></div>
        </div>

        <div className="flex flex-wrap items-center gap-1 border-b border-[#26364B] bg-[#0e1928] p-2">
          <span className="mr-2 px-2 text-[10px] font-bold tracking-wider text-slate-500">DRAW</span>
          {([
            ['crosshair', 'Crosshair', Crosshair],
            ['horizontal', 'Horizontal line', Minus],
            ['trendline', 'Trend line', TrendingUp],
            ['measure', 'Measure', Ruler]
          ] as const).map(([id, label, Icon]) => <button key={id} title={label} onClick={() => { setTool(id); setPendingPoint(null); }} className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold ${tool === id ? 'bg-sky-500 text-white' : 'text-slate-300 hover:bg-slate-700'}`}><Icon className="h-3.5 w-3.5" />{label}</button>)}
          <span className="mx-2 h-5 w-px bg-slate-700" />
          <button title="Zoom in" onClick={() => setVisibleCount((n) => Math.max(25, n - 15))} className="rounded-md p-1.5 text-slate-300 hover:bg-slate-700"><Plus className="h-4 w-4" /></button>
          <button title="Zoom out" onClick={() => setVisibleCount((n) => Math.min(240, n + 15))} className="rounded-md p-1.5 text-slate-300 hover:bg-slate-700"><Minus className="h-4 w-4" /></button>
          <button title="Reset chart view" onClick={() => { setVisibleCount(100); setEndOffset(0); setDrawings([]); setPendingPoint(null); }} className="rounded-md p-1.5 text-slate-300 hover:bg-slate-700"><RotateCcw className="h-4 w-4" /></button>
          <span className="ml-auto text-[10px] text-slate-500">{tool === 'horizontal' ? 'Click chart to place a price line' : tool === 'trendline' || tool === 'measure' ? 'Click two points to draw' : 'Drag to pan · scroll to zoom'}</span>
        </div>

        <div className="relative w-full bg-[#0b1220]">
          {visible.length ? <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full touch-none select-none" role="img" aria-label={`${symbol} ${timeframe} broker candlestick chart`} onPointerMove={(e) => { const p = pointFromEvent(e); setCrosshair(p); if (dragStart && tool === 'crosshair') { const dx = p.x - dragStart.x; setEndOffset(Math.max(0, Math.min(Math.max(0, candles.length - 20), dragStart.offset + Math.round(dx / (PLOT_W / visible.length))))); } }} onPointerLeave={() => setCrosshair(null)} onPointerDown={(e) => { if (tool !== 'crosshair') { handleChartClick(e); return; } setDragStart({ x: pointFromEvent(e).x, offset: endOffset }); (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId); }} onPointerUp={() => setDragStart(null)} onWheel={(e) => { e.preventDefault(); setVisibleCount((n) => Math.max(25, Math.min(240, n + (e.deltaY > 0 ? 10 : -10)))); }}>
            <defs><clipPath id="algonex-plot-clip"><rect x={LEFT} y={TOP} width={PLOT_W} height={BOTTOM - TOP} /></clipPath></defs>
            <rect width={W} height={H} fill="#0b1220" />
            {Array.from({ length: 7 }, (_, i) => { const y = TOP + i * (PRICE_BOTTOM - TOP) / 6; const price = range.max - i * (range.max - range.min) / 6; return <g key={i}><line x1={LEFT} x2={W - RIGHT} y1={y} y2={y} stroke="#243247" strokeDasharray="3 5" /><text x={W - RIGHT + 10} y={y + 4} fill="#93a4b8" fontSize="12" fontFamily="monospace">{fmt(price, digits)}</text></g>; })}
            {Array.from({ length: 6 }, (_, i) => { const x = LEFT + i * PLOT_W / 5; return <line key={i} x1={x} x2={x} y1={TOP} y2={BOTTOM} stroke="#1d2b3d" strokeDasharray="2 7" />; })}
            <rect x={LEFT} y={VOL_TOP + 1} width={PLOT_W} height="88" fill="#0e1928" opacity=".72" />
            <g clipPath="url(#algonex-plot-clip)">
              {visible.map((c, i) => { const x = xFor(i), cw = Math.max(2, Math.min(12, PLOT_W / visible.length * 0.62)), up = c.close >= c.open, color = up ? '#22c98a' : '#f05b72'; const top = yFor(Math.max(c.open, c.close)), bottom = yFor(Math.min(c.open, c.close)); const bodyH = Math.max(1.5, bottom - top); const volumeH = (c.volume || 0) / range.volumeMax * 82; return <g key={c.time}><line x1={x} x2={x} y1={yFor(c.high)} y2={yFor(c.low)} stroke={color} strokeWidth="1.4" /><rect x={x - cw / 2} y={top} width={cw} height={bodyH} fill={color} rx="0.6" /><rect x={x - cw / 2} y={VOL_TOP + 88 - volumeH} width={cw} height={Math.max(1, volumeH)} fill={color} opacity=".48" /></g>; })}
              {drawings.map((d) => { const x1 = xFor(Math.min(d.x1, visible.length - 1)), x2 = xFor(Math.min(d.x2, visible.length - 1)); return d.kind === 'horizontal' ? <line key={d.id} x1={LEFT} x2={W - RIGHT} y1={yFor(d.y1)} y2={yFor(d.y1)} stroke="#f6c85f" strokeWidth="1.5" strokeDasharray="8 4" /> : <line key={d.id} x1={x1} x2={x2} y1={yFor(d.y1)} y2={yFor(d.y2)} stroke="#f6c85f" strokeWidth="2" />; })}
              {pendingPoint && <circle cx={xFor(pendingPoint.x)} cy={yFor(pendingPoint.y)} r="4" fill="#f6c85f" />}
              {validQuote && currentBid != null && <line x1={LEFT} x2={W - RIGHT} y1={yFor(currentBid)} y2={yFor(currentBid)} stroke="#38a6ff" strokeWidth="1.2" strokeDasharray="5 4" />}
              {crosshair && crosshair.x >= LEFT && crosshair.x <= W - RIGHT && crosshair.y >= TOP && crosshair.y <= PRICE_BOTTOM && <g><line x1={crosshair.x} x2={crosshair.x} y1={TOP} y2={BOTTOM} stroke="#b8c6d8" strokeDasharray="3 4" opacity=".7" /><line x1={LEFT} x2={W - RIGHT} y1={crosshair.y} y2={crosshair.y} stroke="#b8c6d8" strokeDasharray="3 4" opacity=".7" /><rect x={W - RIGHT + 2} y={crosshair.y - 10} width={RIGHT - 4} height="20" rx="3" fill="#d7e0ec" /><text x={W - RIGHT + 8} y={crosshair.y + 4} fill="#0b1220" fontSize="11" fontFamily="monospace">{fmt(priceForY(crosshair.y), digits)}</text></g>}
            </g>
            {validQuote && currentBid != null && <g><rect x={W - RIGHT + 2} y={yFor(currentBid) - 10} width={RIGHT - 4} height="20" rx="3" fill="#1687cf" /><text x={W - RIGHT + 8} y={yFor(currentBid) + 4} fill="#fff" fontSize="11" fontWeight="bold" fontFamily="monospace">{fmt(currentBid, digits)}</text></g>}
            <line x1={LEFT} x2={W - RIGHT} y1={VOL_TOP} y2={VOL_TOP} stroke="#42536a" />
            <line x1={LEFT} x2={W - RIGHT} y1={VOL_TOP + 89} y2={VOL_TOP + 89} stroke="#243247" />
            <text x={LEFT + 4} y={VOL_TOP + 14} fill="#91a4bb" fontSize="10" fontWeight="600">BROKER TICK VOLUME</text>
            {visible.some((c) => c.volume > 0) ? <text x={W - RIGHT - 8} y={VOL_TOP + 14} fill="#91a4bb" fontSize="10" textAnchor="end">MAX {Math.max(...visible.map((c) => c.volume || 0)).toLocaleString()}</text> : <text x={LEFT + PLOT_W / 2} y={VOL_TOP + 55} fill="#71839a" fontSize="11" textAnchor="middle">Volume not supplied by broker for this history</text>}
            {visible.filter((_, i) => i === 0 || i === Math.floor(visible.length / 2) || i === visible.length - 1).map((c) => { const i = visible.indexOf(c); return <text key={c.time} x={xFor(i)} y={BOTTOM + 22} fill="#93a4b8" textAnchor="middle" fontSize="11">{niceTime(c.time, timeframe)}</text>; })}
          </svg> : <div className="flex min-h-[440px] flex-col items-center justify-center gap-3 bg-[#0b1220] px-6 text-center"><Activity className="h-9 w-9 text-slate-500" /><div className="text-sm font-semibold text-slate-200">{error ? 'Market data unavailable' : 'Loading broker candles'}</div><p className="max-w-md text-xs leading-5 text-slate-400">{error || (symbols.length ? 'Waiting for historical candles from the selected cTrader account.' : 'Waiting for the selected broker account to return its instruments.')}</p><button onClick={() => void loadSnapshot()} className="rounded-md border border-slate-600 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800">Retry market data</button></div>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#26364B] bg-[#111c2c] px-3 py-2 text-[10px] text-slate-400"><span>Broker source: cTrader Open API · {snapshot ? `${candles.length} candles` : 'No candle snapshot yet'}</span><span>{lastUpdated ? `Last broker update ${lastUpdated}` : 'No live tick received'} · {tickCount} ticks</span></div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">{error}</div>}
      <p className="text-[11px] leading-5 text-slate-500">This is a new ALGONEX-native chart rendered from broker-returned cTrader candles and live spot quotes—not the external cTrader widget. Drawing tools are local chart annotations. No indicators are added automatically. REAL account data remains read-only; this chart cannot place or modify trades.</p>
    </section>
  );
};
