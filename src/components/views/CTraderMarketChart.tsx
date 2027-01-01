import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Crosshair, Minus, Plus, RotateCcw, Ruler, Search, Star, TrendingUp, Wifi, WifiOff } from 'lucide-react';
import { mt5Client } from '../../lib/mt5Client';

type Props = { role: 'TRADER' | 'OWNER' };
type Environment = 'DEMO' | 'REAL';
type Account = { accountId: string; login: string | null; brokerName: string | null; environment: Environment };
type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Snapshot = { digits: number; candles: Candle[]; quote: { bid: number | null; ask: number | null; timestamp: number | null }; receivedAt: string; historyStart?: number; historyEnd?: number; historyFirstCandle?: number | null; historyLastCandle?: number | null; historyComplete?: boolean; historyPages?: number; historyPageLimit?: number; historyNextToTimestamp?: number | null; candleIntegrity?: unknown };
type CandleIntegrity = {
  status?: string; candleCount?: number; completedCandles?: number;
  duplicateTimestamps?: number; invalidTimestamps?: number; invalidOhlc?: number;
  invalidVolumes?: number; outOfOrder?: number; suspectedGaps?: number;
  historyComplete?: boolean; backtestReady?: boolean;
};
type LiveQuote = { bid: number; ask: number; timestamp: number | null; receivedAt: string };
type FeedStatus = 'connecting' | 'connected' | 'live' | 'reconnecting' | 'offline';
type Tool = 'crosshair' | 'horizontal' | 'trendline' | 'measure';
type Drawing = { id: number; kind: 'horizontal' | 'trendline'; x1: number; y1: number; x2: number; y2: number };
type BrokerResearchResponse = { report: { candleCount: number; dataQuality: { hasVolume: boolean; volumeType: string; orderFlowDelta: string; depthOfMarket: string }; swings: Array<{ index: number; time: number; price: number; kind: 'HIGH' | 'LOW' }>; structure: Array<{ index: number; time: number; direction: 'BULLISH' | 'BEARISH'; type: 'BOS' | 'CHoCH'; level: number }>; fairValueGaps: Array<{ startIndex: number; endIndex: number; direction: 'BULLISH' | 'BEARISH'; low: number; high: number }>; liquidityPools: Array<{ kind: 'EQUAL_HIGHS' | 'EQUAL_LOWS'; level: number; touches: number; indices: number[] }>; volumeProfile: { pointOfControl: number | null; valueAreaHigh: number | null; valueAreaLow: number | null }; limitations: string[] }; source: { provider: string; symbol: string; timeframe: string; environment: Environment; brokerName: string | null; receivedAt: string; candleCount: number; historyComplete: boolean; volumeMeaning: string }; readOnly: true; backtestingEnabled: false; executionEnabled: false };

const timeframes = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
const timeframeSeconds: Record<string, number> = { M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400, W1: 604800 };
const periodLabels: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1D', W1: '1W' };
const W = 1200, H = 650, LEFT = 18, RIGHT = 92, TOP = 22, PRICE_BOTTOM = 490, VOL_TOP = 510, BOTTOM = 610;
const PLOT_W = W - LEFT - RIGHT;
// Reserve a TradingView-style right-side future space so the latest candle is not glued to the price scale.
const RIGHT_PRICE_GAP = 150;
const CANDLE_PLOT_W = PLOT_W - RIGHT_PRICE_GAP;

function isIcMarketsAccount(account: Account) {
  const broker = (account.brokerName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // IC Markets' cTrader legal entity is returned by cTrader as Raw Trading Ltd.
  return broker.includes('rawtrading') || broker.includes('icmarkets');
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
  const [symbolCategories, setSymbolCategories] = useState<Record<string, string>>({});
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
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [researchReport, setResearchReport] = useState<BrokerResearchResponse | null>(null);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchError, setResearchError] = useState('');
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
  const chartWheelRef = useRef<HTMLDivElement | null>(null);
  const chartSelectionKey = `${environment}:${accountId}:${symbol}:${timeframe}`;
  const chartSelectionKeyRef = useRef(chartSelectionKey);
  chartSelectionKeyRef.current = chartSelectionKey;
  const historyRequestIdRef = useRef(0);
  const snapshotRequestIdRef = useRef(0);
  const symbolsRequestIdRef = useRef(0);
  const accountsRequestIdRef = useRef(0);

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

  const runMarketResearch = useCallback(async () => {
    if (!accountId || !symbol) { setResearchError('Select an authorized broker account and instrument first.'); return; }
    const selectionKey = chartSelectionKey;
    setResearchLoading(true);
    setResearchError('');
    try {
      const result = await request('/api/ctrader/research/market-structure', 'POST', { accountId, environment, symbol, timeframe }) as BrokerResearchResponse;
      if (chartSelectionKeyRef.current === selectionKey) setResearchReport(result);
    } catch (failure) {
      if (chartSelectionKeyRef.current === selectionKey) {
        setResearchReport(null);
        setResearchError(failure instanceof Error ? failure.message : 'Broker-backed market research is unavailable.');
      }
    } finally {
      if (chartSelectionKeyRef.current === selectionKey) setResearchLoading(false);
    }
  }, [accountId, environment, symbol, timeframe, request, chartSelectionKey]);

  useEffect(() => { setResearchReport(null); setResearchError(''); }, [chartSelectionKey]);


  const [accountsLoading, setAccountsLoading] = useState(false);

  const loadAccounts = useCallback(async () => {
    const requestId = ++accountsRequestIdRef.current;
    setAccountsLoading(true);
    setError('');
    try {
      const result = await request('/api/ctrader/oauth/accounts/discover', 'POST');
      if (accountsRequestIdRef.current !== requestId) return;
      const discovered = Array.isArray(result.accounts) ? result.accounts as Account[] : [];
      const found = discovered.filter(isIcMarketsAccount);
      setAccounts(found);
      const preferred = found.find((a) => a.environment === 'DEMO') || found[0];
      if (preferred) {
        setEnvironment(preferred.environment);
        setAccountId(preferred.accountId);
      } else {
        setAccountId('');
        setSymbols([]);
        setSymbolCategories({});
        setError(discovered.length ? 'No IC Markets cTrader account was returned. This chart is restricted to IC Markets (Raw Trading Ltd).' : 'No cTrader accounts were returned. Confirm authorization, then refresh accounts.');
      }
    } catch (e) {
      if (accountsRequestIdRef.current === requestId) {
        setAccounts([]);
        setAccountId('');
        setSymbols([]);
        setSymbolCategories({});
        setError(e instanceof Error ? e.message : 'Account discovery failed. Refresh accounts after authorization.');
      }
    } finally {
      if (accountsRequestIdRef.current === requestId) setAccountsLoading(false);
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
      symbolsRequestIdRef.current += 1;
      setSymbols([]);
      setSymbolsLoading(false);
      setError('Select an authorized cTrader account before loading instruments.');
      return;
    }
    const selectionKey = chartSelectionKey;
    const requestId = ++symbolsRequestIdRef.current;
    setSymbolsLoading(true);
    setError('');
    try {
      const result = await request('/api/ctrader/market/symbols', 'POST', { accountId, environment });
      if (chartSelectionKeyRef.current !== selectionKey || symbolsRequestIdRef.current !== requestId) return;
      // The broker response is the sole source of selectable instruments.
      // Do not seed or append common/demo symbols when the broker returns none.
      const brokerSymbols = Array.isArray(result.symbols) ? result.symbols as Array<Record<string, unknown> | string> : [];
      const names = Array.from(new Set(brokerSymbols
        .map((item) => typeof item === 'string' ? item.trim() : typeof item.name === 'string' ? item.name.trim() : '')
        .filter((name) => name.length > 0)));
      const categories: Record<string, string> = {};
      for (const item of brokerSymbols) {
        if (typeof item === 'string' || typeof item.name !== 'string') continue;
        const name = item.name.trim();
        const category = typeof item.categoryName === 'string' && item.categoryName.trim() ? item.categoryName.trim() : 'Other';
        if (name) categories[name] = category;
      }
      setSymbolCategories(categories);
      setSymbols(names);
      // Prefer EURUSD on first load, but only when the selected broker actually supplies it.
      // Preserve the user's current selection when it remains available.
      setSymbol((current) => {
        if (names.includes(current)) return current;
        const eurUsd = names.find((name) => name.toUpperCase().replace(/[^A-Z]/g, '').startsWith('EURUSD'));
        return eurUsd || names[0] || '';
      });
      if (!names.length) setError('No enabled instruments were returned by the selected IC Markets account.');
    } catch (e) {
      if (chartSelectionKeyRef.current === selectionKey && symbolsRequestIdRef.current === requestId) {
        setSymbols([]);
        setSymbolCategories({});
        setError(e instanceof Error ? e.message : 'Could not load broker instruments.');
      }
    } finally {
      if (symbolsRequestIdRef.current === requestId) setSymbolsLoading(false);
    }
  }, [accountId, environment, request, chartSelectionKey]);

  useEffect(() => {
    setSymbols([]);
    setSymbolCategories({});
    setSymbol('');
    setSnapshot(null);
    setLiveQuote(null);
    setDrawings([]);
    void loadSymbols();
  }, [loadSymbols]);

  const loadOlderHistory = useCallback(async () => {
    if (!accountId || !symbol || !snapshot?.historyNextToTimestamp || historyLoading) return;
    const selectionKey = chartSelectionKey;
    const requestId = ++historyRequestIdRef.current;
    setHistoryLoading(true);
    setError('');
    try {
      const result = await request('/api/ctrader/market/snapshot', 'POST', {
        accountId, environment, symbol, timeframe, beforeTimestamp: snapshot.historyNextToTimestamp
      }) as Snapshot;
      // Ignore a slow response if the user changed account, instrument, or timeframe.
      if (chartSelectionKeyRef.current !== selectionKey || historyRequestIdRef.current !== requestId) return;
      setSnapshot((current) => {
        if (!current) return result;
        const merged = new Map<number, Candle>();
        for (const candle of [...(result.candles || []), ...(current.candles || [])]) merged.set(candle.time, candle);
        return {
          ...current,
          candles: [...merged.values()].sort((a, b) => a.time - b.time),
          historyFirstCandle: Math.min(current.historyFirstCandle || Infinity, result.historyFirstCandle || Infinity),
          historyComplete: Boolean(result.historyComplete),
          historyPages: (current.historyPages || 0) + (result.historyPages || 0),
          historyPageLimit: current.historyPageLimit,
          historyNextToTimestamp: result.historyNextToTimestamp ?? null,
          candleIntegrity: result.candleIntegrity
        };
      });
      setEndOffset(0);
    } catch (e) {
      if (chartSelectionKeyRef.current === selectionKey && historyRequestIdRef.current === requestId) {
        setError(e instanceof Error ? e.message : 'Could not load older broker candles.');
      }
    } finally {
      if (historyRequestIdRef.current === requestId) setHistoryLoading(false);
    }
  }, [accountId, environment, symbol, timeframe, snapshot, historyLoading, request, chartSelectionKey]);

  const loadSnapshot = useCallback(async (signal?: AbortSignal) => {
    if (!accountId || !symbol) return;
    const selectionKey = chartSelectionKey;
    const requestId = ++snapshotRequestIdRef.current;
    setSnapshotLoading(true);
    setError('');
    try {
      const result = await request('/api/ctrader/market/snapshot', 'POST', { accountId, environment, symbol, timeframe }, signal);
      if (signal?.aborted || chartSelectionKeyRef.current !== selectionKey || snapshotRequestIdRef.current !== requestId) return;
      setSnapshot(result as Snapshot);
      setLastUpdated(new Date(result.receivedAt || Date.now()).toLocaleTimeString());
      setError('');
    } catch (e) {
      if (signal?.aborted || (e instanceof Error && e.name === 'AbortError')) return;
      if (chartSelectionKeyRef.current === selectionKey && snapshotRequestIdRef.current === requestId) {
        setError(e instanceof Error ? e.message : 'Broker candle request failed.');
      }
    } finally {
      if (!signal?.aborted && snapshotRequestIdRef.current === requestId) setSnapshotLoading(false);
    }
  }, [accountId, environment, symbol, timeframe, request, chartSelectionKey]);

  useEffect(() => {
    if (!accountId || !symbols.length || !symbols.includes(symbol)) { setSnapshotLoading(false); return; }
    const controller = new AbortController();
    setSnapshot(null);
    setSnapshotLoading(true);
    void loadSnapshot(controller.signal);
    return () => controller.abort();
  }, [accountId, symbol, timeframe, symbols, loadSnapshot]);

  useEffect(() => {
    if (!accountId || !symbol || !symbols.includes(symbol)) {
      setFeedStatus('offline');
      return;
    }
    const controller = new AbortController();
    const selectionKey = chartSelectionKey;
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
          if (!active || controller.signal.aborted || chartSelectionKeyRef.current !== selectionKey) break;
          const params = new URLSearchParams({ accountId, environment, symbol });
          let response: Response | null = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            response = await fetch(`/api/ctrader/market/stream?${params}`, {
              headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
              cache: 'no-store',
              signal: controller.signal
            });
            if (!active || controller.signal.aborted || chartSelectionKeyRef.current !== selectionKey) break;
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
          if (!active || controller.signal.aborted || chartSelectionKeyRef.current !== selectionKey) break;
          if (!response?.ok || !response.body) throw new Error('Live broker feed could not be opened.');
          setFeedStatus('connected');
          reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (active) {
            const { value, done } = await reader.read();
            if (!active || controller.signal.aborted || chartSelectionKeyRef.current !== selectionKey) break;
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
              if (!active || controller.signal.aborted || chartSelectionKeyRef.current !== selectionKey) break;
              if (typeof data.bid !== 'number' || typeof data.ask !== 'number' || data.bid > data.ask) continue;
              const quote: LiveQuote = {
                bid: data.bid,
                ask: data.ask,
                timestamp: data.timestamp ?? null,
                receivedAt: data.receivedAt || new Date().toISOString()
              };
              if (!active || controller.signal.aborted || chartSelectionKeyRef.current !== selectionKey) break;
              setLiveQuote(quote);
              setFeedStatus('live');
              setTickCount((n) => n + 1);
              setLastUpdated(new Date(quote.receivedAt).toLocaleTimeString());
              setError('');
              retry = 0;
            }
          }
        } catch (e) {
          if (!active || controller.signal.aborted || chartSelectionKeyRef.current !== selectionKey) break;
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
  }, [accountId, environment, symbol, timeframe, role, symbols]);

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
      // Spot quote events update OHLC only. They are not executed trade records,
      // so never count them as broker tick volume or traded BTC volume.
      next.push({ time: candleTime, open: last.close, high: Math.max(last.close, liveQuote.bid), low: Math.min(last.close, liveQuote.bid), close: liveQuote.bid, volume: 0 });
    } else if (candleTime === last.time) {
      // Keep broker-reported trendbar tick volume unchanged while the forming
      // candle receives live bid/ask price updates.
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

  useEffect(() => {
    const target = chartWheelRef.current;
    if (!target) return;
    const handleWheel = (event: WheelEvent) => {
      if (!candles.length) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = target.getBoundingClientRect();
      if (!rect.width) return;
      const localX = (event.clientX - rect.left) / rect.width;
      const anchorRatio = Math.max(0, Math.min(1, (localX - LEFT / W) / (CANDLE_PLOT_W / W)));
      const startIndex = Math.max(0, candles.length - endOffset - visibleCount);
      const anchorIndex = startIndex + anchorRatio * Math.max(0, visibleCount - 1);
      const factor = Math.exp(Math.max(-0.35, Math.min(0.35, event.deltaY * 0.0015)));
      const nextCount = Math.max(15, Math.min(candles.length, Math.round(visibleCount * factor)));
      const nextStart = anchorIndex - anchorRatio * Math.max(0, nextCount - 1);
      const nextEnd = nextStart + nextCount;
      const nextOffset = Math.max(0, Math.min(candles.length - nextCount, Math.round(candles.length - nextEnd)));
      setVisibleCount(nextCount);
      setEndOffset(nextOffset);
    };
    target.addEventListener('wheel', handleWheel, { passive: false });
    return () => target.removeEventListener('wheel', handleWheel);
  }, [candles.length, visibleCount, endOffset]);
  const range = useMemo(() => {
    if (!visible.length) return { min: 0, max: 1, volumeMax: 1 };
    let min = Math.min(...visible.map((c) => c.low));
    let max = Math.max(...visible.map((c) => c.high));
    if (validQuote && currentBid != null) { min = Math.min(min, currentBid); max = Math.max(max, currentBid); }
    const pad = Math.max((max - min) * 0.08, Math.pow(10, -digits) * 8);
    return { min: min - pad, max: max + pad, volumeMax: Math.max(1, ...visible.map((c) => c.volume || 0)) };
  }, [visible, validQuote, currentBid, digits]);
  const yFor = (price: number) => PRICE_BOTTOM - ((price - range.min) / (range.max - range.min)) * (PRICE_BOTTOM - TOP);
  const xFor = (index: number) => LEFT + (index + 0.5) * (CANDLE_PLOT_W / Math.max(1, visible.length));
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
    if (tool === 'crosshair') {
      const point = pointFromEvent(event);
      setDragStart({ x: point.x, offset: endOffset });
      event.currentTarget.setPointerCapture?.(event.pointerId);
      return;
    }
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
  const instrumentCategories = useMemo(() => ['All', ...Array.from(new Set(symbols.map((name) => symbolCategories[name] || 'Other'))).sort()], [symbols, symbolCategories]);
  const brokerFavorites = useMemo(() => favorites.filter((name) => symbols.includes(name)), [favorites, symbols]);
  const filteredSymbols = useMemo(() => symbols.filter((name) => {
    const matchesSearch = name.toLowerCase().includes(instrumentSearch.trim().toLowerCase());
    const matchesCategory = instrumentCategory === 'All' || (symbolCategories[name] || 'Other') === instrumentCategory;
    const matchesFavorite = !showFavoritesOnly || brokerFavorites.includes(name);
    return matchesSearch && matchesCategory && matchesFavorite;
  }), [symbols, symbolCategories, instrumentSearch, instrumentCategory, showFavoritesOnly, brokerFavorites]);
  const isFavorite = favorites.includes(symbol);
  const toggleFavorite = () => setFavorites((current) => current.includes(symbol) ? current.filter((item) => item !== symbol) : [...current, symbol]);
  const status = feedStatus === 'live' ? 'LIVE TICK FEED' : feedStatus === 'connected' ? 'BROKER STREAM CONNECTED' : feedStatus === 'reconnecting' ? 'RECONNECTING TO BROKER' : feedStatus === 'offline' && snapshot ? 'BROKER CANDLES LOADED' : 'WAITING FOR FEED';
  const integrity = snapshot?.candleIntegrity as CandleIntegrity | undefined;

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
            {filteredSymbols.map((s) => <option key={s} value={s}>{s} · {symbolCategories[s] || 'Other'}</option>)}
          </select>
          <div className="mt-1 text-[10px] text-slate-500">{filteredSymbols.length} of {symbols.length} IC Markets instruments</div>
        </div>
        <label className="text-[11px] font-semibold text-slate-500">TIMEFRAME<select value={timeframe} onChange={(e) => { setTimeframe(e.target.value); setEndOffset(0); }} className="mt-1 block min-w-20 rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">{timeframes.map((t) => <option key={t} value={t}>{periodLabels[t]}</option>)}</select></label>
        <button onClick={() => void loadSymbols()} disabled={symbolsLoading || !accountId} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">{symbolsLoading ? 'Loading instruments…' : 'Refresh instruments'}</button>
        <button onClick={() => void loadSnapshot()} disabled={!symbol || !symbols.includes(symbol)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">Refresh chart</button>
        <button type="button" onClick={() => void runMarketResearch()} disabled={researchLoading || !accountId || !symbol || !symbols.includes(symbol)} className="rounded-md bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50">{researchLoading ? "Analyzing broker data…" : "Analyze market structure"}</button>
      </div>

      {integrity && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#26364B] dark:bg-[#0c1522]" aria-label="Broker candle data quality">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-100">BROKER DATA QUALITY</div>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${integrity.status === 'CANDLE_CHECKS_PASSED' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'}`}>{integrity.status === 'CANDLE_CHECKS_PASSED' ? 'STRUCTURAL CHECKS PASSED' : 'CHECKS NEED ATTENTION'}</span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4 lg:grid-cols-7">
            <div><span className="text-slate-500">Candles</span><div className="font-semibold text-slate-900 dark:text-white">{integrity.candleCount ?? '—'}</div></div>
            <div><span className="text-slate-500">Closed</span><div className="font-semibold text-slate-900 dark:text-white">{integrity.completedCandles ?? '—'}</div></div>
            <div><span className="text-slate-500">Duplicates</span><div className="font-semibold text-slate-900 dark:text-white">{integrity.duplicateTimestamps ?? 0}</div></div>
            <div><span className="text-slate-500">Invalid OHLC</span><div className="font-semibold text-slate-900 dark:text-white">{integrity.invalidOhlc ?? 0}</div></div>
            <div><span className="text-slate-500">Bad timestamps/order</span><div className="font-semibold text-slate-900 dark:text-white">{(integrity.invalidTimestamps ?? 0) + (integrity.outOfOrder ?? 0)}</div></div>
            <div><span className="text-slate-500">Bad volume</span><div className="font-semibold text-slate-900 dark:text-white">{integrity.invalidVolumes ?? 0}</div></div>
            <div><span className="text-slate-500">Suspected gaps</span><div className="font-semibold text-slate-900 dark:text-white">{integrity.suspectedGaps ?? 0}</div></div>
          </div>
          <p className="mt-2 text-[10px] leading-4 text-slate-500">History range: {integrity.historyComplete ? 'complete for the requested range' : 'partial or more broker history may be available'}. Structural checks only; suspected gaps may reflect market closures. These checks do not make data backtest-ready.</p>
        </div>
      )}

      {researchError && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">{researchError}</div>}
      {researchReport && <section className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-900/50 dark:bg-sky-950/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="text-sm font-bold text-slate-900 dark:text-white">Broker-backed market structure research</h3><p className="text-[10px] text-slate-500">{researchReport.source.provider} · {researchReport.source.brokerName || 'Selected broker'} · {researchReport.source.environment} · {researchReport.source.symbol} {researchReport.source.timeframe}</p></div>
          <span className="rounded-md bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">READ ONLY</span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg bg-white p-2 dark:bg-slate-900"><p className="text-[10px] text-slate-500">Candles analyzed</p><b className="text-lg">{researchReport.report.candleCount}</b></div>
          <div className="rounded-lg bg-white p-2 dark:bg-slate-900"><p className="text-[10px] text-slate-500">Confirmed swings</p><b className="text-lg">{researchReport.report.swings.length}</b></div>
          <div className="rounded-lg bg-white p-2 dark:bg-slate-900"><p className="text-[10px] text-slate-500">BOS / CHoCH</p><b className="text-lg">{researchReport.report.structure.length}</b></div>
          <div className="rounded-lg bg-white p-2 dark:bg-slate-900"><p className="text-[10px] text-slate-500">Fair value gaps</p><b className="text-lg">{researchReport.report.fairValueGaps.length}</b></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-white p-3 text-xs dark:bg-slate-900">
            <h4 className="mb-2 font-bold">Recent structure events</h4>
            {researchReport.report.structure.length ? <ul className="space-y-1">{researchReport.report.structure.slice(-5).reverse().map((event) => <li key={event.index + '-' + event.type} className="flex justify-between gap-2"><span>{event.direction} {event.type}</span><span className="font-mono">{event.level}</span></li>)}</ul> : <p className="text-slate-500">No confirmed BOS/CHoCH events in this sample.</p>}
          </div>
          <div className="rounded-lg bg-white p-3 text-xs dark:bg-slate-900">
            <h4 className="mb-2 font-bold">Volume profile · candle allocation</h4>
            <p>POC: <b>{researchReport.report.volumeProfile.pointOfControl?.toFixed(5) ?? 'Unavailable'}</b></p>
            <p>Value area: <b>{researchReport.report.volumeProfile.valueAreaLow?.toFixed(5) ?? '—'} – {researchReport.report.volumeProfile.valueAreaHigh?.toFixed(5) ?? '—'}</b></p>
            <p className="mt-1 text-[10px] text-slate-500">{researchReport.report.dataQuality.volumeType === 'UNAVAILABLE' ? 'Broker volume unavailable.' : 'Broker candle/tick volume proxy; not exchange-wide traded volume.'}</p>
          </div>
        </div>
        <p className="text-[10px] text-slate-500">History {researchReport.source.historyComplete ? 'complete for the returned range' : 'partial; additional broker history may exist'} · Received {new Date(researchReport.source.receivedAt).toLocaleString()} · No signals or orders were generated.</p>
        <ul className="list-disc space-y-1 pl-4 text-[10px] text-slate-500">{researchReport.report.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}</ul>
      </section>}

      <div className="overflow-hidden rounded-xl border border-black bg-black shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-black px-3 py-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-sm font-bold text-white">{symbol} <span className="ml-2 text-xs font-normal text-zinc-400">{timeframe} · {environment} · {selectedAccount?.brokerName || 'IC Markets'}</span></div>
              <button type="button" onClick={toggleFavorite} disabled={!symbol} aria-label={isFavorite ? 'Remove instrument from favorites' : 'Add instrument to favorites'} title={isFavorite ? 'Remove from favorites' : 'Add to favorites'} className={`rounded-md p-1.5 ${isFavorite ? 'text-amber-400 hover:bg-slate-700' : 'text-slate-400 hover:bg-slate-700 hover:text-amber-300'}`}><Star className="h-4 w-4" fill={isFavorite ? 'currentColor' : 'none'} /></button>
            </div>
            <div className="mt-1 text-[10px] text-zinc-500">{snapshot ? `${candles.length.toLocaleString()} broker candles · ${snapshot.historyComplete ? 'available six-month history loaded' : `partial history · ${snapshot.historyPages ?? 0}/${snapshot.historyPageLimit ?? '—'} pages`}` : snapshotLoading ? `Loading ${timeframe} broker history…` : 'No broker candle snapshot'}</div>
          </div>
          <div className="flex flex-wrap gap-4 text-[11px] font-mono">
            <span className="text-slate-400">BID <b className="ml-1 text-emerald-400">{validQuote ? fmt(currentBid!, digits) : '—'}</b></span>
            <span className="text-slate-400">ASK <b className="ml-1 text-rose-400">{validQuote ? fmt(currentAsk!, digits) : '—'}</b></span>
            <span className="text-slate-400">SPREAD <b className="ml-1 text-white">{validQuote ? fmt(currentAsk! - currentBid!, digits) : '—'}</b></span>
            <span className="text-slate-400">TICKS <b className="ml-1 text-white">{tickCount}</b></span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-[#080808] px-3 py-2 text-[10px] text-zinc-400">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-2 font-semibold tracking-wide text-zinc-100">CHART TOOLS</span>
            <button type="button" onClick={() => { setTool('crosshair'); setPendingPoint(null); }} aria-pressed={tool === 'crosshair'} title="Crosshair and pan" className={`inline-flex items-center gap-1 rounded px-2 py-1.5 ${tool === 'crosshair' ? 'bg-sky-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}><Crosshair className="h-3.5 w-3.5"/><span>Cursor</span></button>
            <button type="button" onClick={() => { setTool('horizontal'); setPendingPoint(null); }} aria-pressed={tool === 'horizontal'} title="Horizontal price line" className={`inline-flex items-center gap-1 rounded px-2 py-1.5 ${tool === 'horizontal' ? 'bg-sky-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}><Minus className="h-3.5 w-3.5"/><span>Horizontal</span></button>
            <button type="button" onClick={() => { setTool('trendline'); setPendingPoint(null); }} aria-pressed={tool === 'trendline'} title="Trend line: click two points" className={`inline-flex items-center gap-1 rounded px-2 py-1.5 ${tool === 'trendline' ? 'bg-sky-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}><TrendingUp className="h-3.5 w-3.5"/><span>Trend line</span></button>
            <button type="button" onClick={() => { setTool('measure'); setPendingPoint(null); }} aria-pressed={tool === 'measure'} title="Measure between two points" className={`inline-flex items-center gap-1 rounded px-2 py-1.5 ${tool === 'measure' ? 'bg-sky-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}><Ruler className="h-3.5 w-3.5"/><span>Measure</span></button>
            <button type="button" onClick={() => { setDrawings([]); setPendingPoint(null); setTool('crosshair'); }} disabled={!drawings.length && !pendingPoint} className="rounded px-2 py-1.5 text-zinc-400 hover:bg-zinc-800 disabled:opacity-40">Clear drawings</button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-2 hidden sm:inline">Wheel: zoom · drag: pan · click twice: draw</span>
            <button type="button" onClick={() => setVisibleCount((n) => Math.max(15, Math.floor(n * 0.75)))} disabled={!candles.length || visibleCount <= 15} aria-label="Zoom in" title="Zoom in" className="rounded border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"><Plus className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => setVisibleCount((n) => Math.min(Math.max(15, candles.length), Math.ceil(n * 1.35)))} disabled={!candles.length || visibleCount >= candles.length} aria-label="Zoom out" title="Zoom out" className="rounded border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"><Minus className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => { setVisibleCount(Math.min(100, Math.max(15, candles.length || 100))); setEndOffset(0); }} disabled={!candles.length} aria-label="Reset chart view" title="Reset chart view" className="rounded border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"><RotateCcw className="h-3.5 w-3.5" /></button>
          </div>
        </div>
        <div ref={chartWheelRef} className="w-full overflow-hidden bg-black overscroll-contain" style={{ overscrollBehavior: 'contain', touchAction: 'pan-x pan-y' }}>
          {visible.length ? (
            <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${symbol} ${timeframe} broker candlestick chart`} className={`block h-auto w-full select-none touch-none overscroll-contain ${tool === 'crosshair' ? (dragStart ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-crosshair'}`} onPointerDown={handleChartClick} onPointerMove={(event) => { const p = pointFromEvent(event); if (dragStart && tool === 'crosshair') { const barWidth = CANDLE_PLOT_W / Math.max(1, visible.length); const shift = Math.round((p.x - dragStart.x) / barWidth); setEndOffset(Math.max(0, Math.min(Math.max(0, candles.length - visibleCount), dragStart.offset + shift))); } else { setCrosshair(p); } }} onPointerUp={(event) => { setDragStart(null); if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onPointerCancel={() => setDragStart(null)} onPointerLeave={() => { if (!dragStart) setCrosshair(null); }}>
              <rect x="0" y="0" width={W} height={H} fill="#000000" />
              <rect x={LEFT} y={VOL_TOP-8} width={W-LEFT} height={BOTTOM-VOL_TOP+12} fill="#080808"/>
              <line x1={W-RIGHT} x2={W-RIGHT} y1={TOP} y2={H-8} stroke="#383838" strokeWidth="1"/>
              {Array.from({length:7},(_,i)=>{const y=TOP+i*(PRICE_BOTTOM-TOP)/6;const price=range.max-i*(range.max-range.min)/6;return <g key={i}><line x1={LEFT} x2={W-RIGHT} y1={y} y2={y} stroke="#252525" strokeWidth="1"/><text x={W-RIGHT+10} y={y+4} fontSize="12" fill="#b0b0b0">{fmt(price,digits)}</text></g>;})}
              {Array.from({length:7},(_,i)=>{const x=LEFT+i*CANDLE_PLOT_W/6;const idx=Math.min(visible.length-1,Math.floor(i*(visible.length-1)/6));return <g key={i}><line x1={x} x2={x} y1={TOP} y2={BOTTOM} stroke="#1e1e1e"/>{visible[idx]&&<text x={x} y={H-18} textAnchor="middle" fontSize="11" fill="#b0b0b0">{niceTime(visible[idx].time,timeframe)}</text>}</g>;})}
              <line x1={LEFT} x2={W-RIGHT} y1={VOL_TOP-10} y2={VOL_TOP-10} stroke="#383838"/>
              {visible.map((c,i)=>{const x=xFor(i), cw=Math.max(2,Math.min(12,PLOT_W/visible.length*0.66)), up=c.close>=c.open, color=up?'#16a36a':'#dc4545';const top=Math.min(yFor(c.open),yFor(c.close)), body=Math.max(1,Math.abs(yFor(c.open)-yFor(c.close)));const vh=Math.max(1,(Math.max(0,c.volume)/range.volumeMax)*(BOTTOM-VOL_TOP-8));return <g key={c.time}><line x1={x} x2={x} y1={yFor(c.high)} y2={yFor(c.low)} stroke={color} strokeWidth="1.4"/><rect x={x-cw/2} y={top} width={cw} height={body} fill={color} stroke={color}/><rect x={x-cw/2} y={BOTTOM-vh} width={cw} height={vh} fill={color} opacity="0.42"/></g>;})}
              <text x={LEFT+4} y={VOL_TOP+14} fontSize="10" fontWeight="600" letterSpacing="1" fill="#858585" >BROKER TICK VOLUME</text><text x={LEFT+4} y={VOL_TOP+27} fontSize="9" fill="#737373">Tick count · not BTC traded size · live quotes excluded</text>
              {drawings.map(d=><line key={d.id} x1={xFor(d.x1)} x2={xFor(d.x2)} y1={yFor(d.y1)} y2={yFor(d.y2)} stroke="#2563eb" strokeWidth="2" strokeDasharray={d.kind==='horizontal'?'0':'6 3'}/>)}
              {pendingPoint&&<circle cx={xFor(pendingPoint.x)} cy={yFor(pendingPoint.y)} r="4" fill="#2563eb"/>}
              {validQuote&&currentBid!=null&&<g><line x1={LEFT} x2={W-RIGHT} y1={yFor(currentBid)} y2={yFor(currentBid)} stroke="#0d9488" strokeDasharray="5 4" strokeWidth="1.5"/><rect x={W-RIGHT+3} y={yFor(currentBid)-10} width={RIGHT-5} height="20" rx="3" fill="#0d9488"/><text x={W-RIGHT+8} y={yFor(currentBid)+4} fontSize="10" fill="#fff">{fmt(currentBid,digits)}</text></g>}
              {crosshair&&crosshair.x>=LEFT&&crosshair.x<=W-RIGHT&&crosshair.y>=TOP&&crosshair.y<=PRICE_BOTTOM&&<g pointerEvents="none"><line x1={crosshair.x} x2={crosshair.x} y1={TOP} y2={BOTTOM} stroke="#a3a3a3" strokeDasharray="3 3"/><line x1={LEFT} x2={W-RIGHT} y1={crosshair.y} y2={crosshair.y} stroke="#a3a3a3" strokeDasharray="3 3"/><rect x={W-RIGHT+3} y={Math.max(TOP,Math.min(PRICE_BOTTOM-20,crosshair.y-10))} width={RIGHT-5} height="20" rx="3" fill="#555"/><text x={W-RIGHT+8} y={Math.max(TOP+14,Math.min(PRICE_BOTTOM-6,crosshair.y+4))} fontSize="10" fill="#fff">{fmt(priceForY(crosshair.y),digits)}</text><rect x={Math.max(LEFT,Math.min(W-RIGHT-112,crosshair.x-56))} y={H-27} width="112" height="20" rx="3" fill="#555"/><text x={Math.max(LEFT+56,Math.min(W-RIGHT-56,crosshair.x))} y={H-13} textAnchor="middle" fontSize="10" fill="#fff">{visible[Math.max(0,Math.min(visible.length-1,Math.floor((crosshair.x-LEFT)/(PLOT_W/Math.max(1,visible.length))))) ] ? niceTime(visible[Math.max(0,Math.min(visible.length-1,Math.floor((crosshair.x-LEFT)/(PLOT_W/Math.max(1,visible.length)))))].time,timeframe) : ''}</text></g>}
            </svg>
          ) : (
            <div className="flex min-h-[420px] items-center justify-center bg-black text-sm text-zinc-400">{error || (symbolsLoading ? 'Loading broker instruments…' : 'Select a broker account and instrument to load broker candles.')}</div>
          )}
        </div>
        {snapshot?.historyNextToTimestamp && <div className="flex items-center justify-center border-t border-zinc-800 bg-black px-3 py-2"><button type="button" onClick={() => void loadOlderHistory()} disabled={historyLoading} className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50">{historyLoading ? 'Loading older broker candles…' : 'Load older history'}</button><span className="ml-3 text-[10px] text-zinc-500">History loads in small broker-safe batches to keep the chart responsive.</span></div>}
        {candles.length > 0 && <div className="flex items-center gap-3 border-t border-zinc-800 bg-black px-3 py-2"><span className="shrink-0 text-[10px] font-semibold text-zinc-400">HISTORY</span><input aria-label="Scroll chart history" type="range" min={0} max={Math.max(0, candles.length - visibleCount)} value={Math.min(endOffset, Math.max(0, candles.length - visibleCount))} onChange={(event) => setEndOffset(Number(event.target.value))} className="h-1.5 min-w-0 flex-1 cursor-pointer accent-sky-600"/><span className="shrink-0 text-[10px] tabular-nums text-zinc-400">{Math.min(endOffset, Math.max(0, candles.length - visibleCount))} / {Math.max(0, candles.length - visibleCount)}</span></div>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-black px-3 py-2 text-[10px] text-zinc-400">
          <span>Live source: cTrader Open API · {snapshot ? `${candles.length.toLocaleString()} candles · ${snapshot.historyFirstCandle ? new Date(snapshot.historyFirstCandle * 1000).toLocaleDateString() : '—'} to ${snapshot.historyLastCandle ? new Date(snapshot.historyLastCandle * 1000).toLocaleDateString() : '—'} · ${snapshot.historyComplete ? 'available range complete' : 'more history may be available'}` : snapshotLoading ? `Loading ${timeframe} broker candles…` : 'No candle snapshot yet'}</span>
          <span>{lastUpdated ? `Last broker update ${lastUpdated}` : 'No live tick received'} · {tickCount} ticks</span>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">{error}</div>}
      <p className="text-[11px] leading-5 text-slate-500">This is the ALGONEX-native professional chart rendered directly from broker-returned cTrader candles and live spot quotes. Drawing tools are local chart annotations. No indicators are added automatically. REAL account data remains read-only; this chart cannot place or modify trades.</p>
    </section>
  );
};
