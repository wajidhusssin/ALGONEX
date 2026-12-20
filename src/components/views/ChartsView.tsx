import React, { useEffect, useMemo, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Undo2,
  Redo2,
  Maximize2,
  Minimize2,
  Sparkles,
  ArrowRightToLine,
  LocateFixed,
  OctagonAlert,
  Lock,
  CandlestickChart,
  LineChart as LineChartIcon,
  Clock,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { mt5Client, type MT5CandleBar } from '../../lib/mt5Client';
import {
  DEFAULT_INDICATORS,
  INDICATOR_CATALOG,
  analyzeChartSnapshot,
  type ChartBar,
  type IndicatorConfig,
  type IndicatorKind,
} from '../../lib/chartIndicators';
import {
  buildDrawingStorageKey,
  createHistory,
  loadDrawings,
  pushHistory,
  redoHistory,
  saveDrawings,
  undoHistory,
  type DrawingHistoryState,
  type DrawingObject,
  type DrawingTool,
} from '../../lib/chartDrawings';
import { DrawingToolbar } from '../charts/DrawingToolbar';
import { IndicatorMenu } from '../charts/IndicatorMenu';
import { ChartCanvas, type ChartType, type TimezoneDisplay } from '../charts/ChartCanvas';
import { ChartTradingBar } from '../charts/ChartTradingBar';
import { BottomTradingPanel } from '../charts/BottomTradingPanel';
import { ChartAiPanel, type ChartOperatingMode } from '../charts/ChartAiPanel';

const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

function buildPreviewBars(symbol: string, timeframe: string, baseAsk: number): ChartBar[] {
  const seed = (symbol + timeframe).split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const volatility =
    baseAsk > 10000 ? baseAsk * 0.004 : baseAsk > 100 ? baseAsk * 0.0018 : baseAsk * 0.0009;
  const bars: ChartBar[] = [];
  let price = baseAsk - volatility * 4.5;

  const tfMinutes =
    timeframe === 'M1' ? 1 :
    timeframe === 'M5' ? 5 :
    timeframe === 'M15' ? 15 :
    timeframe === 'M30' ? 30 :
    timeframe === 'H1' ? 60 :
    timeframe === 'H4' ? 240 : 1440;

  const endMs = Date.now();
  const count = 96;
  const rand = (i: number, salt: number) => {
    const x = Math.sin(seed * 13.7 + i * 7.3 + salt * 3.1) * 10000;
    return x - Math.floor(x);
  };

  for (let i = 0; i < count; i++) {
    const drift = (rand(i, 1) - 0.47) * volatility * 1.35;
    const open = price;
    const close = open + drift;
    const high = Math.max(open, close) + rand(i, 2) * volatility * 0.65;
    const low = Math.min(open, close) - rand(i, 3) * volatility * 0.65;
    const volume = Math.round(120 + rand(i, 4) * 580);
    const ts = endMs - (count - 1 - i) * tfMinutes * 60000;
    bars.push({
      timeUtc: new Date(ts).toISOString(),
      timestampMs: ts,
      open,
      high,
      low,
      close,
      volume,
      volumeKind: 'TICK',
    });
    price = close;
  }
  return bars;
}

function normalizeMt5Bars(raw: MT5CandleBar[]): ChartBar[] {
  return raw.map((b) => {
    const parsed = Date.parse(b.timeUtc);
    return {
      timeUtc: b.timeUtc,
      timestampMs: Number.isFinite(parsed) ? parsed : Date.now(),
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
      volumeKind: 'TICK',
    };
  });
}

export const ChartsView: React.FC = () => {
  const {
    theme,
    userRole,
    environment,
    realUnlocked,
    account,
    mt5Snapshot,
    mt5WsConnected,
    mt5FeedLive,
    riskSettings,
    toggleEmergencyStop,
    marketPrices,
    positions,
    orders,
    tradeHistory,
    closePosition,
    cancelOrder,
  } = useTrading();

  const isDark = theme === 'dark';
  const roleKey: 'TRADER' | 'OWNER' = userRole === 'owner' ? 'OWNER' : 'TRADER';

  const activeAccount = mt5Snapshot?.accounts[0] || null;
  const activeAccountId = activeAccount?.accountId || 'preview-account';
  const userId = activeAccount?.userId || userRole;
  const activeAdapterId = activeAccount ? 'mt5' : null;
  const accountLabel = activeAccount
    ? `${activeAccount.broker} (${activeAccount.maskedLogin})`
    : 'Disconnected Preview';
  const activeBalance = activeAccount?.balance ?? account.balance ?? 0;

  // Symbol catalog merges real broker symbols (when synced) with reference catalog
  const availableSymbols = useMemo(() => {
    const map = new Map<string, { symbol: string; name: string; bid: number; ask: number; spread: number; digits: number }>();
    if (mt5Snapshot?.symbols && mt5Snapshot.symbols.length > 0) {
      for (const s of mt5Snapshot.symbols) {
        map.set(s.symbol, {
          symbol: s.symbol,
          name: `${s.symbol} (Broker)`,
          bid: s.bid,
          ask: s.ask,
          spread: s.spread,
          digits: s.digits,
        });
      }
    }
    for (const m of marketPrices) {
      if (!map.has(m.symbol)) {
        map.set(m.symbol, {
          symbol: m.symbol,
          name: m.name,
          bid: m.bid,
          ask: m.ask,
          spread: m.spread,
          digits: m.ask > 100 ? 2 : 5,
        });
      }
    }
    return Array.from(map.values());
  }, [mt5Snapshot?.symbols, marketPrices]);

  const [selectedSymbol, setSelectedSymbol] = useState(availableSymbols[0]?.symbol || 'EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [chartType, setChartType] = useState<ChartType>('candlestick');
  const [indicators, setIndicators] = useState<IndicatorConfig[]>(DEFAULT_INDICATORS);
  const [activeTool, setActiveTool] = useState<DrawingTool>('crosshair');
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(56);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [autoScroll, setAutoScroll] = useState(true);
  const [chartShift, setChartShift] = useState(true);
  const [timezone, setTimezone] = useState<TimezoneDisplay>('UTC');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [bottomCollapsed, setBottomCollapsed] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [operatingMode, setOperatingMode] = useState<ChartOperatingMode>('AI_ASSISTED');

  const [liveBars, setLiveBars] = useState<MT5CandleBar[] | null>(null);
  const [liveUpdatedUtc, setLiveUpdatedUtc] = useState<string | null>(null);

  const storageKey = buildDrawingStorageKey(userId, activeAccountId, selectedSymbol, timeframe);
  const [history, setHistory] = useState<DrawingHistoryState>(() => createHistory(loadDrawings(storageKey)));

  // Reload scoped drawings when (user, account, symbol, timeframe) changes
  useEffect(() => {
    setHistory(createHistory(loadDrawings(storageKey)));
    setSelectedDrawingId(null);
  }, [storageKey]);

  // Persist drawings whenever present changes
  useEffect(() => {
    saveDrawings(storageKey, history.present);
  }, [storageKey, history.present]);

  // Fetch genuine candles from MT5 gateway if connected
  useEffect(() => {
    let cancelled = false;
    if (!activeAccount?.accountId) {
      setLiveBars(null);
      setLiveUpdatedUtc(null);
      return;
    }
    mt5Client
      .getMarketData(activeAccount.accountId, selectedSymbol, timeframe, roleKey)
      .then((res) => {
        if (cancelled) return;
        if (res.source === 'MT5_AUTHENTICATED' && res.candles.length > 0) {
          setLiveBars(res.candles);
          setLiveUpdatedUtc(res.updatedAtUtc);
        } else {
          setLiveBars(null);
          setLiveUpdatedUtc(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLiveBars(null);
          setLiveUpdatedUtc(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeAccount?.accountId, selectedSymbol, timeframe, roleKey, mt5Snapshot?.serverTimeUtc]);

  // Auto-scroll snaps back to latest candle on new sync if enabled
  useEffect(() => {
    if (autoScroll) setScrollOffset(0);
  }, [liveUpdatedUtc, autoScroll]);

  // Exit full-screen via Escape
  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  const activeSpec =
    availableSymbols.find((s) => s.symbol === selectedSymbol) ||
    availableSymbols[0] || {
      symbol: 'EURUSD',
      name: 'Euro vs US Dollar',
      bid: 1.08452,
      ask: 1.08465,
      spread: 1.3,
      digits: 5,
    };

  const usingRealFeed = Boolean(liveBars && liveBars.length > 0);
  const bars = useMemo(
    () =>
      usingRealFeed && liveBars
        ? normalizeMt5Bars(liveBars)
        : buildPreviewBars(selectedSymbol, timeframe, activeSpec.ask),
    [usingRealFeed, liveBars, selectedSymbol, timeframe, activeSpec.ask]
  );

  const aiSnapshot = useMemo(
    () =>
      analyzeChartSnapshot(bars, selectedSymbol, timeframe, activeSpec.digits, usingRealFeed),
    [bars, selectedSymbol, timeframe, activeSpec.digits, usingRealFeed]
  );

  const handleCommitDrawings = (next: DrawingObject[]) => {
    setHistory((prev) => pushHistory(prev, next));
  };

  const handleUndo = () => setHistory((prev) => undoHistory(prev));
  const handleRedo = () => setHistory((prev) => redoHistory(prev));

  const handleDeleteSelected = () => {
    if (!selectedDrawingId) return;
    handleCommitDrawings(history.present.filter((d) => d.id !== selectedDrawingId));
    setSelectedDrawingId(null);
  };

  const handleClearDrawings = () => {
    if (history.present.length === 0) return;
    handleCommitDrawings([]);
    setSelectedDrawingId(null);
  };

  const handleAddIndicator = (kind: IndicatorKind) => {
    const meta = INDICATOR_CATALOG.find((c) => c.kind === kind);
    if (!meta) return;
    const id = kind === 'volume' || kind === 'rsi' ? kind : `${kind}-${meta.defaultPeriod}-${Date.now().toString(36)}`;
    const next: IndicatorConfig = {
      id,
      kind,
      label:
        kind === 'bb'
          ? `BB (${meta.defaultPeriod}, ${meta.defaultStdDev ?? 2})`
          : kind === 'volume'
          ? 'Volume'
          : `${meta.shortName} ${meta.defaultPeriod}`,
      enabled: true,
      color: meta.defaultColor,
      period: meta.defaultPeriod,
      stdDev: meta.defaultStdDev,
      source: 'close',
    };
    setIndicators((prev) => [...prev, next]);
  };

  const handleUpdateIndicator = (id: string, patch: Partial<IndicatorConfig>) => {
    setIndicators((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  };

  const handleRemoveIndicator = (id: string) => {
    setIndicators((prev) => prev.filter((i) => i.id !== id));
  };

  const handleZoom = (delta: number) => {
    setVisibleCount((prev) => Math.max(16, Math.min(bars.length, prev + delta)));
  };

  const handlePan = (deltaBars: number) => {
    const maxOffset = Math.max(0, bars.length - visibleCount);
    setScrollOffset((prev) => {
      const next = Math.max(0, Math.min(maxOffset, prev + deltaBars));
      if (next > 0 && autoScroll) setAutoScroll(false);
      return next;
    });
  };

  const realLockedBanner = environment === 'REAL' && !realUnlocked;

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#0B1220]'
          : 'flex flex-col h-[calc(100vh-5.5rem)] min-h-[620px] rounded-lg border border-[#E2E8F0] dark:border-[#1C293B] bg-white dark:bg-[#0B1220] overflow-hidden'
      }
    >
      {/* Safety / Connection strip (ALWAYS preserved in Full-Screen Mode) */}
      {(riskSettings.emergencyStop || realLockedBanner || !usingRealFeed) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1 border-b border-[#E2E8F0] dark:border-[#1C293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            {riskSettings.emergencyStop && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#EF4444]">
                <OctagonAlert className="w-3.5 h-3.5" />
                EMERGENCY STOP ACTIVE — Order execution blocked
              </span>
            )}
            {realLockedBanner && (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                <Lock className="w-3.5 h-3.5" />
                REAL LOCKED — Explicit authorization required
              </span>
            )}
            {!usingRealFeed && (
              <span className="text-[#475569] dark:text-[#94A3B8]">
                <strong className="text-amber-700 dark:text-amber-400">Disconnected Preview:</strong>{' '}
                {mt5FeedLive
                  ? `No ${timeframe} history synced yet for ${selectedSymbol}.`
                  : 'Pair MT5/MT4 in Broker Connections for genuine live ticks & candles.'}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => void toggleEmergencyStop()}
            className={`h-6 px-2 rounded text-[10.5px] font-semibold inline-flex items-center gap-1 transition-colors ${
              riskSettings.emergencyStop
                ? 'bg-[#EF4444] text-white'
                : 'border border-red-200 dark:border-red-500/40 text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-500/15'
            }`}
          >
            <OctagonAlert className="w-3 h-3" />
            {riskSettings.emergencyStop ? 'Release Stop' : 'Emergency Stop'}
          </button>
        </div>
      )}

      {/* A. Top Chart Control Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-[#E2E8F0] dark:border-[#1C293B] bg-white dark:bg-[#0A101C]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Instrument Selector */}
          <select
            value={selectedSymbol}
            onChange={(e) => setSelectedSymbol(e.target.value)}
            aria-label="Select trading instrument"
            className="h-7 px-2 rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] text-xs font-semibold text-[#0F172A] dark:text-white"
          >
            {availableSymbols.map((s) => (
              <option key={s.symbol} value={s.symbol}>
                {s.symbol}
              </option>
            ))}
          </select>

          {/* Compact Bid / Ask / Spread / Feed badge */}
          <div className="hidden lg:flex items-center gap-2.5 text-[11px] font-mono tabular-nums px-2 py-0.5 rounded bg-[#F8FAFC] dark:bg-[#151F30] border border-[#E2E8F0] dark:border-[#1C293B]">
            <span className="text-[#64748B]">
              Bid <strong className="text-[#0F172A] dark:text-white">{activeSpec.bid.toFixed(activeSpec.digits)}</strong>
            </span>
            <span className="text-[#64748B]">
              Ask <strong className="text-[#059669] dark:text-[#10B981]">{activeSpec.ask.toFixed(activeSpec.digits)}</strong>
            </span>
            <span className="text-[#64748B]">
              Spr <strong className="text-[#0F172A] dark:text-white">{activeSpec.spread}</strong>
            </span>
          </div>

          <span
            title={usingRealFeed ? 'Authenticated broker feed' : mt5WsConnected ? 'Gateway socket open (no candles yet)' : 'Gateway offline / preview mode'}
            className={`inline-flex items-center gap-1 px-1.5 h-6 rounded text-[10px] font-semibold ${
              usingRealFeed
                ? 'bg-emerald-50 text-[#059669] dark:bg-emerald-500/15 dark:text-[#10B981]'
                : 'bg-slate-100 text-[#475569] dark:bg-[#1C293B] dark:text-[#94A3B8]'
            }`}
          >
            {usingRealFeed ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {usingRealFeed ? 'LIVE' : 'PREVIEW'}
          </span>

          <div className="h-5 w-px bg-[#E2E8F0] dark:bg-[#1C293B]" />

          {/* Timeframes */}
          <div className="flex items-center gap-0.5" role="group" aria-label="Chart timeframe">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`h-7 px-2 rounded text-[11px] font-mono font-semibold transition-colors ${
                  timeframe === tf
                    ? 'bg-[#059669]/10 text-[#059669] dark:bg-[#10B981]/15 dark:text-[#10B981]'
                    : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#F8FAFC] dark:hover:bg-[#1C293B]'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <div className="h-5 w-px bg-[#E2E8F0] dark:bg-[#1C293B]" />

          {/* Chart Type — ONLY Candlestick and Line */}
          <div className="flex items-center gap-0.5 border border-[#E2E8F0] dark:border-[#2A3B52] rounded p-0.5" role="group" aria-label="Chart type">
            <button
              type="button"
              title="Candlestick Chart"
              aria-pressed={chartType === 'candlestick'}
              onClick={() => setChartType('candlestick')}
              className={`h-6 px-1.5 rounded flex items-center gap-1 text-[11px] ${
                chartType === 'candlestick'
                  ? 'bg-[#059669] text-white'
                  : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              <CandlestickChart className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Line Chart"
              aria-pressed={chartType === 'line'}
              onClick={() => setChartType('line')}
              className={`h-6 px-1.5 rounded flex items-center gap-1 text-[11px] ${
                chartType === 'line'
                  ? 'bg-[#059669] text-white'
                  : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              <LineChartIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <IndicatorMenu
            indicators={indicators}
            onAdd={handleAddIndicator}
            onUpdate={handleUpdateIndicator}
            onRemove={handleRemoveIndicator}
          />

          <button
            type="button"
            title="Zoom In"
            onClick={() => handleZoom(-8)}
            className="h-7 w-7 rounded border border-[#E2E8F0] dark:border-[#2A3B52] flex items-center justify-center text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Zoom Out"
            onClick={() => handleZoom(8)}
            className="h-7 w-7 rounded border border-[#E2E8F0] dark:border-[#2A3B52] flex items-center justify-center text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Undo drawing"
            disabled={history.past.length === 0}
            onClick={handleUndo}
            className="h-7 w-7 rounded border border-[#E2E8F0] dark:border-[#2A3B52] flex items-center justify-center text-[#475569] dark:text-[#94A3B8] disabled:opacity-35 hover:text-[#0F172A] dark:hover:text-white"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Redo drawing"
            disabled={history.future.length === 0}
            onClick={handleRedo}
            className="h-7 w-7 rounded border border-[#E2E8F0] dark:border-[#2A3B52] flex items-center justify-center text-[#475569] dark:text-[#94A3B8] disabled:opacity-35 hover:text-[#0F172A] dark:hover:text-white"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Auto-scroll to latest bar"
            aria-pressed={autoScroll}
            onClick={() => {
              setAutoScroll((v) => !v);
              setScrollOffset(0);
            }}
            className={`h-7 w-7 rounded border flex items-center justify-center ${
              autoScroll
                ? 'border-[#059669]/40 bg-[#059669]/10 text-[#059669] dark:text-[#10B981]'
                : 'border-[#E2E8F0] dark:border-[#2A3B52] text-[#475569] dark:text-[#94A3B8]'
            }`}
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Chart shift (right margin)"
            aria-pressed={chartShift}
            onClick={() => setChartShift((v) => !v)}
            className={`h-7 w-7 rounded border flex items-center justify-center ${
              chartShift
                ? 'border-[#059669]/40 bg-[#059669]/10 text-[#059669] dark:text-[#10B981]'
                : 'border-[#E2E8F0] dark:border-[#2A3B52] text-[#475569] dark:text-[#94A3B8]'
            }`}
          >
            <ArrowRightToLine className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Toggle UTC / Local timestamp display"
            onClick={() => setTimezone((t) => (t === 'UTC' ? 'LOCAL' : 'UTC'))}
            className="h-7 px-2 rounded border border-[#E2E8F0] dark:border-[#2A3B52] text-[10.5px] font-mono font-medium inline-flex items-center gap-1 text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white"
          >
            <Clock className="w-3 h-3" />
            {timezone}
          </button>

          <button
            type="button"
            title="AI Chart Analysis & Operating Mode"
            aria-pressed={aiOpen}
            onClick={() => setAiOpen((v) => !v)}
            className={`h-7 px-2 rounded border text-[11px] font-medium inline-flex items-center gap-1 ${
              aiOpen
                ? 'border-[#059669]/40 bg-[#059669]/10 text-[#059669] dark:text-[#10B981]'
                : 'border-[#E2E8F0] dark:border-[#2A3B52] text-[#0F172A] dark:text-white hover:bg-[#F8FAFC] dark:hover:bg-[#1C293B]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">AI</span>
          </button>

          <button
            type="button"
            title="Emergency Stop"
            onClick={() => void toggleEmergencyStop()}
            className={`h-7 px-2 rounded text-[11px] font-semibold inline-flex items-center gap-1 ${
              riskSettings.emergencyStop
                ? 'bg-[#EF4444] text-white'
                : 'border border-red-200 dark:border-red-500/40 text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-500/15'
            }`}
          >
            <OctagonAlert className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{riskSettings.emergencyStop ? 'STOPPED' : 'Stop'}</span>
          </button>

          <button
            type="button"
            title={isFullscreen ? 'Exit Full Screen (Esc)' : 'Enter Full Screen'}
            onClick={() => setIsFullscreen((v) => !v)}
            className="h-7 w-7 rounded border border-[#E2E8F0] dark:border-[#2A3B52] flex items-center justify-center text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* Compact Buy / Sell / SL / TP / One-Click Trading Bar */}
      <ChartTradingBar
        symbol={selectedSymbol}
        bid={activeSpec.bid}
        ask={activeSpec.ask}
        decimals={activeSpec.digits}
        adapterId={activeAdapterId}
        accountId={activeAccount?.accountId ?? null}
        accountLabel={accountLabel}
        environment={environment}
        balance={activeBalance}
        realUnlocked={realUnlocked}
        emergencyStop={riskSettings.emergencyStop}
        maxRiskCeilingPct={riskSettings.maxCombinedRisk}
        roleKey={roleKey}
        isLiveConnected={usingRealFeed && Boolean(activeAccount?.accountId)}
      />

      {/* B & C. Main Workspace: Left 8-tool Drawing Bar + Canvas + Optional AI Drawer */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <DrawingToolbar
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          hasSelected={selectedDrawingId !== null}
          onDeleteSelected={handleDeleteSelected}
          drawingCount={history.present.length}
          onClearAll={handleClearDrawings}
        />

        <ChartCanvas
          bars={bars}
          symbol={selectedSymbol}
          timeframe={timeframe}
          decimals={activeSpec.digits}
          currentBid={activeSpec.bid}
          currentAsk={activeSpec.ask}
          chartType={chartType}
          indicators={indicators}
          isDark={isDark}
          timezone={timezone}
          visibleCount={visibleCount}
          scrollOffset={scrollOffset}
          chartShift={chartShift}
          activeTool={activeTool}
          drawings={history.present}
          selectedDrawingId={selectedDrawingId}
          onSelectDrawing={setSelectedDrawingId}
          onCommitDrawings={handleCommitDrawings}
          onZoom={handleZoom}
          onPan={handlePan}
        />

        <ChartAiPanel
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          operatingMode={operatingMode}
          onModeChange={setOperatingMode}
          snapshot={aiSnapshot}
          decimals={activeSpec.digits}
        />
      </div>

      {/* D. Compact Collapsible 3-Tab Bottom Trading Panel */}
      <BottomTradingPanel
        positions={positions}
        orders={orders}
        tradeHistory={tradeHistory}
        onClosePosition={closePosition}
        onCancelOrder={cancelOrder}
        collapsed={bottomCollapsed}
        onToggleCollapse={() => setBottomCollapsed((c) => !c)}
        isLiveConnected={usingRealFeed}
      />
    </div>
  );
};
