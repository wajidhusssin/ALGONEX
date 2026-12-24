import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  loadDrawings,
  saveDrawings,
  type DrawingObject,
  type DrawingTool,
} from '../../lib/chartDrawings';
import { ChartCanvas, type ChartType } from '../charts/ChartCanvas';
import { DrawingToolbar } from '../charts/DrawingToolbar';
import { IndicatorMenu } from '../charts/IndicatorMenu';
import { Activity, Maximize2, Minimize2, RefreshCw, Save, StickyNote } from 'lucide-react';

const TIMEFRAMES = [
  { label: 'M1', value: 'M1' },
  { label: 'M5', value: 'M5' },
  { label: 'M15', value: 'M15' },
  { label: 'M30', value: 'M30' },
  { label: 'H1', value: 'H1' },
  { label: 'H4', value: 'H4' },
  { label: 'D1', value: 'D1' },
];

function mapCandles(candles: MT5CandleBar[]): ChartBar[] {
  return candles.map((candle) => ({
    timeUtc: candle.timeUtc,
    timestampMs: Date.parse(candle.timeUtc),
    open: Number(candle.open),
    high: Number(candle.high),
    low: Number(candle.low),
    close: Number(candle.close),
    volume: Number(candle.volume) || 0,
    volumeKind: 'TICK',
  })).filter((bar) =>
    Number.isFinite(bar.timestampMs) &&
    [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite) &&
    bar.high >= bar.low
  );
}

function safeReadIndicators(key: string): IndicatorConfig[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return DEFAULT_INDICATORS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as IndicatorConfig[] : DEFAULT_INDICATORS;
  } catch {
    return DEFAULT_INDICATORS;
  }
}

export const ChartsView: React.FC = () => {
  const { theme, environment, realUnlocked, riskSettings, mt5Snapshot, userRole } = useTrading();
  const isDark = theme === 'dark';
  const role = userRole === 'owner' ? 'OWNER' : 'TRADER';
  const accounts = useMemo(
    () => (mt5Snapshot?.accounts || []).filter((account) => account.accountMode !== 'REAL' || realUnlocked),
    [mt5Snapshot?.accounts, realUnlocked]
  );

  const [accountId, setAccountId] = useState('');
  const selectedAccount = accounts.find((account) => account.accountId === accountId) || accounts[0] || null;
  const accountSymbols = useMemo(() => {
    if (!selectedAccount) return [];
    return (mt5Snapshot?.symbols || [])
      .filter((item) => item.accountId === selectedAccount.accountId)
      .map((item) => item.symbol)
      .filter((item, index, all) => all.indexOf(item) === index)
      .sort((a, b) => a.localeCompare(b));
  }, [mt5Snapshot?.symbols, selectedAccount?.accountId]);

  const [symbol, setSymbol] = useState('');
  const [timeframe, setTimeframe] = useState('M15');
  const [bars, setBars] = useState<ChartBar[]>([]);
  const [dataSource, setDataSource] = useState<'MT5_AUTHENTICATED' | 'UNAVAILABLE'>('UNAVAILABLE');
  const [updatedAtUtc, setUpdatedAtUtc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [activeTool, setActiveTool] = useState<DrawingTool>('crosshair');
  const [drawings, setDrawings] = useState<DrawingObject[]>([]);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [loadedDrawingKey, setLoadedDrawingKey] = useState('');
  const [indicators, setIndicators] = useState<IndicatorConfig[]>(DEFAULT_INDICATORS);
  const [loadedIndicatorsKey, setLoadedIndicatorsKey] = useState('');
  const [chartType, setChartType] = useState<ChartType>(() => {
    try { return (localStorage.getItem('algonex-chart-display-mode') as ChartType) || 'candlestick'; } catch { return 'candlestick'; }
  });
  useEffect(() => { try { localStorage.setItem('algonex-chart-display-mode', chartType); } catch { /* Storage may be unavailable. */ } }, [chartType]);
  const [visibleCount, setVisibleCount] = useState(90);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [showAnalysis, setShowAnalysis] = useState(true);
  const [analysisNotes, setAnalysisNotes] = useState('');
  const [notesLoadedKey, setNotesLoadedKey] = useState('');
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (accounts.length && !accounts.some((account) => account.accountId === accountId)) {
      const demo = accounts.find((account) => account.accountMode === 'DEMO');
      setAccountId((demo || accounts[0]).accountId);
    }
  }, [accounts, accountId]);

  useEffect(() => {
    if (accountSymbols.length && !accountSymbols.includes(symbol)) setSymbol(accountSymbols[0]);
    if (!accountSymbols.length) setSymbol('');
  }, [accountSymbols, symbol]);

  const layoutKey = selectedAccount && symbol
    ? buildDrawingStorageKey(selectedAccount.userId, selectedAccount.accountId, symbol, 'ALL')
    : '';
  const notesKey = layoutKey ? layoutKey + ':analysis' : '';
  const indicatorsKey = layoutKey ? layoutKey + ':indicators' : '';

  useEffect(() => {
    if (!layoutKey) {
      setDrawings([]);
      setLoadedDrawingKey('');
      setAnalysisNotes('');
      setNotesLoadedKey('');
      return;
    }
    let restoredDrawings = loadDrawings(layoutKey);
    if (restoredDrawings.length === 0 && selectedAccount) {
      const legacy = TIMEFRAMES.flatMap((item) => loadDrawings(buildDrawingStorageKey(selectedAccount.userId, selectedAccount.accountId, symbol, item.value)));
      restoredDrawings = legacy.filter((drawing, index, all) => all.findIndex((item) => item.id === drawing.id) === index);
    }
    setDrawings(restoredDrawings);
    setLoadedDrawingKey(layoutKey);
    setSelectedDrawingId(null);
    try {
      setAnalysisNotes(localStorage.getItem(notesKey) || '');
      setNotesLoadedKey(notesKey);
      setIndicators(safeReadIndicators(indicatorsKey));
      setLoadedIndicatorsKey(indicatorsKey);
    } catch {
      setAnalysisNotes('');
      setNotesLoadedKey(notesKey);
      setIndicators(DEFAULT_INDICATORS);
      setLoadedIndicatorsKey(indicatorsKey);
    }
  }, [layoutKey, notesKey, indicatorsKey]);

  useEffect(() => {
    if (layoutKey && loadedDrawingKey === layoutKey) saveDrawings(layoutKey, drawings);
  }, [layoutKey, loadedDrawingKey, drawings]);

  useEffect(() => {
    if (notesKey && notesLoadedKey === notesKey) {
      try { localStorage.setItem(notesKey, analysisNotes); } catch { /* Browser storage may be unavailable. */ }
    }
  }, [notesKey, notesLoadedKey, analysisNotes]);

  useEffect(() => {
    if (!indicatorsKey || loadedIndicatorsKey !== indicatorsKey) return;
    try { localStorage.setItem(indicatorsKey, JSON.stringify(indicators)); } catch { /* Browser storage may be unavailable. */ }
  }, [indicatorsKey, loadedIndicatorsKey, indicators]);

  const refreshMarketData = useCallback(async () => {
    if (!selectedAccount || !symbol) {
      setBars([]);
      setDataSource('UNAVAILABLE');
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const response = await mt5Client.getMarketData(selectedAccount.accountId, symbol, timeframe, role);
      const mapped = mapCandles(response.candles || []);
      setBars(mapped);
      setDataSource(response.source);
      setUpdatedAtUtc(response.updatedAtUtc);
      if (!mapped.length) {
        setLoadError('No broker candles are available for this symbol and timeframe yet. Confirm that the connected MT5 terminal has synchronized this market history.');
      }
    } catch (error) {
      setBars([]);
      setDataSource('UNAVAILABLE');
      setLoadError(error instanceof Error ? error.message : 'Unable to load authenticated broker candles.');
    } finally {
      setLoading(false);
    }
  }, [selectedAccount?.accountId, symbol, timeframe, role]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!selectedAccount || !symbol) {
        setBars([]);
        setDataSource('UNAVAILABLE');
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError('');
      try {
        const response = await mt5Client.getMarketData(selectedAccount.accountId, symbol, timeframe, role);
        if (!active) return;
        const mapped = mapCandles(response.candles || []);
        setBars(mapped);
        setDataSource(response.source);
        setUpdatedAtUtc(response.updatedAtUtc);
        if (!mapped.length) {
          setLoadError('No broker candles are available for this symbol and timeframe yet. Confirm that the connected MT5 terminal has synchronized this market history.');
        }
      } catch (error) {
        if (!active) return;
        setBars([]);
        setDataSource('UNAVAILABLE');
        setLoadError(error instanceof Error ? error.message : 'Unable to load authenticated broker candles.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [selectedAccount?.accountId, symbol, timeframe, role]);

  useEffect(() => {
    setScrollOffset(0);
  }, [timeframe, symbol, accountId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const symbolSpec = mt5Snapshot?.symbols.find(
    (item) => item.accountId === selectedAccount?.accountId && item.symbol.toUpperCase() === symbol.toUpperCase()
  );
  const decimals = symbolSpec?.digits ?? (symbol.includes('JPY') ? 3 : 5);
  const bid = symbolSpec?.bid ?? 0;
  const ask = symbolSpec?.ask ?? 0;
  const snapshot = useMemo(
    () => analyzeChartSnapshot(bars, symbol, timeframe, decimals, dataSource === 'MT5_AUTHENTICATED'),
    [bars, symbol, timeframe, decimals, dataSource]
  );
  const realLocked = environment === 'REAL' && !realUnlocked;

  const addIndicator = (kind: IndicatorKind) => {
    const catalog = INDICATOR_CATALOG.find((item) => item.kind === kind);
    if (!catalog) return;
    if ((kind === 'volume' || kind === 'rsi') && indicators.some((item) => item.kind === kind)) return;
    const next: IndicatorConfig = {
      id: kind + '-' + Date.now().toString(36),
      kind,
      label: kind === 'bb' ? 'BB (' + catalog.defaultPeriod + ', ' + (catalog.defaultStdDev ?? 2) + ')' : kind.toUpperCase() + ' ' + catalog.defaultPeriod,
      enabled: true,
      color: catalog.defaultColor,
      period: catalog.defaultPeriod,
      stdDev: catalog.defaultStdDev,
      source: 'close',
    };
    setIndicators((current) => [...current, next]);
  };

  const updateIndicator = (id: string, patch: Partial<IndicatorConfig>) => {
    setIndicators((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  };
  const removeIndicator = (id: string) => setIndicators((current) => current.filter((item) => item.id !== id));
  // Write each drawing change to localStorage immediately, not only in a later effect.
  // This protects the latest stroke if the user reloads or closes the tab straight away.
  const commitDrawings = (next: DrawingObject[]) => {
    if (layoutKey && loadedDrawingKey === layoutKey) saveDrawings(layoutKey, next);
    setDrawings(next);
  };

  const deleteSelectedDrawing = () => {
    if (!selectedDrawingId) return;
    commitDrawings(drawings.filter((item) => item.id !== selectedDrawingId));
    setSelectedDrawingId(null);
  };

  const rootClass = fullscreen
    ? 'fixed inset-0 z-[80] flex flex-col bg-white dark:bg-[#0B1220]'
    : 'flex flex-col h-[calc(100vh-5.5rem)] min-h-[620px] rounded-lg border border-[#E2E8F0] dark:border-[#1C293B] bg-white dark:bg-[#0B1220] overflow-hidden';

  return (
    <section className={rootClass}>
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-[#E2E8F0] dark:border-[#1C293B]">
        <div className="min-w-0">
          <h1 className="text-sm font-semibold text-[#0F172A] dark:text-white">ALGONEX Professional Chart</h1>
          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {selectedAccount ? selectedAccount.broker + ' · ' + selectedAccount.server + ' · ' + selectedAccount.accountMode : 'No broker account connected'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px]">
          <span className={dataSource === 'MT5_AUTHENTICATED'
            ? 'rounded-full px-2 py-1 font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
            : 'rounded-full px-2 py-1 font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'}>
            {dataSource === 'MT5_AUTHENTICATED' ? 'BROKER DATA' : 'WAITING FOR BROKER DATA'}
          </span>
          {riskSettings.emergencyStop && <span className="rounded-full px-2 py-1 font-semibold bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300">EMERGENCY STOP</span>}
          {realLocked && <span className="rounded-full px-2 py-1 font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">REAL LOCKED</span>}
          <button type="button" onClick={() => void refreshMarketData()} disabled={loading} className="h-7 px-2 rounded border border-[#E2E8F0] dark:border-[#2A3B52] text-[#475569] dark:text-[#CBD5E1] inline-flex items-center gap-1 disabled:opacity-50">
            <RefreshCw className={'w-3 h-3 ' + (loading ? 'animate-spin' : '')} /> Refresh
          </button>
          <button type="button" onClick={() => setShowAnalysis((value) => !value)} className="h-7 px-2 rounded border border-[#E2E8F0] dark:border-[#2A3B52] text-[#475569] dark:text-[#CBD5E1] inline-flex items-center gap-1">
            <Activity className="w-3 h-3" /> Analysis
          </button>
          <button type="button" onClick={() => setFullscreen((value) => !value)} aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} className="h-7 w-7 rounded border border-[#E2E8F0] dark:border-[#2A3B52] text-[#475569] dark:text-[#CBD5E1] inline-flex items-center justify-center">
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[#E2E8F0] dark:border-[#1C293B]">
        <select aria-label="Broker account" value={selectedAccount?.accountId || ''} onChange={(event) => setAccountId(event.target.value)} className="h-8 max-w-[240px] rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] px-2 text-xs text-[#0F172A] dark:text-white">
          {accounts.map((account) => <option key={account.accountId} value={account.accountId}>{account.broker} · {account.maskedLogin} · {account.accountMode}</option>)}
        </select>
        <select aria-label="Market symbol" value={symbol} onChange={(event) => setSymbol(event.target.value)} disabled={!accountSymbols.length} className="h-8 max-w-[190px] rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] px-2 text-xs text-[#0F172A] dark:text-white">
          {accountSymbols.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <div className="flex items-center gap-0.5 rounded border border-[#E2E8F0] dark:border-[#2A3B52] p-0.5">
          {TIMEFRAMES.map((item) => <button key={item.value} type="button" onClick={() => setTimeframe(item.value)} className={'h-7 px-2 rounded text-[11px] font-medium ' + (timeframe === item.value ? 'bg-[#0F172A] text-white dark:bg-slate-100 dark:text-slate-900' : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1C293B]')}>{item.label}</button>)}
        </div>
        <div className="h-5 w-px bg-[#E2E8F0] dark:bg-[#1C293B]" />
        {([
          ['candlestick', 'Candles'], ['hollow', 'Hollow'], ['heikinashi', 'Heikin Ashi'],
          ['bars', 'OHLC'], ['line', 'Line'], ['area', 'Area'], ['baseline', 'Baseline'],
        ] as [ChartType, string][]).map(([mode, label]) => (
          <button key={mode} type="button" onClick={() => setChartType(mode)} aria-pressed={chartType === mode}
            className={'h-7 px-2 rounded text-[11px] whitespace-nowrap ' + (chartType === mode ? 'bg-emerald-600 text-white' : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1C293B]')}>{label}</button>
        ))}
        <div className="flex items-center gap-0.5 border-l border-[#E2E8F0] dark:border-[#2A3B52] pl-2">
          <button type="button" title="Zoom out" onClick={() => setVisibleCount((n) => Math.min(300, n + 10))} className="h-7 w-7 rounded text-sm text-[#475569] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1C293B]">−</button>
          <button type="button" title="Zoom in" onClick={() => setVisibleCount((n) => Math.max(20, n - 10))} className="h-7 w-7 rounded text-sm text-[#475569] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1C293B]">+</button>
          <button type="button" title="Fit latest candles" onClick={() => { setVisibleCount(90); setScrollOffset(0); }} className="h-7 px-2 rounded text-[11px] text-[#475569] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1C293B]">Fit</button>
        </div>
        <IndicatorMenu indicators={indicators} onAdd={addIndicator} onUpdate={updateIndicator} onRemove={removeIndicator} />
        <span className="ml-auto text-[10px] text-[#64748B] dark:text-[#94A3B8] inline-flex items-center gap-1"><Save className="w-3 h-3" /> Auto-save on</span>
      </div>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <DrawingToolbar
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          hasSelected={Boolean(selectedDrawingId)}
          onDeleteSelected={deleteSelectedDrawing}
          drawingCount={drawings.length}
          onClearAll={() => { commitDrawings([]); setSelectedDrawingId(null); }}
        />
        <div className="flex-1 min-w-0 min-h-[360px] flex flex-col">
          {bars.length > 0 ? (
            <ChartCanvas
              bars={bars}
              symbol={symbol}
              timeframe={timeframe}
              decimals={decimals}
              currentBid={bid}
              currentAsk={ask}
              chartType={chartType}
              indicators={indicators}
              isDark={isDark}
              timezone="NEW_YORK"
              visibleCount={visibleCount}
              scrollOffset={scrollOffset}
              chartShift={true}
              activeTool={activeTool}
              drawings={drawings}
              selectedDrawingId={selectedDrawingId}
              onSelectDrawing={setSelectedDrawingId}
              onCommitDrawings={commitDrawings}
              onZoom={(delta) => setVisibleCount((current) => Math.max(20, Math.min(300, current + delta)))}
              onPan={(delta) => setScrollOffset((current) => Math.max(0, Math.min(Math.max(0, bars.length - visibleCount), current + delta)))}
            />
          ) : (
            <div className="flex-1 min-h-[360px] flex items-center justify-center p-8 text-center bg-white dark:bg-[#0B1220]">
              <div className="max-w-md space-y-2">
                <div className="mx-auto w-10 h-10 rounded-full bg-slate-100 dark:bg-[#151F30] flex items-center justify-center"><Activity className="w-5 h-5 text-slate-500" /></div>
                <h2 className="text-sm font-semibold text-[#0F172A] dark:text-white">{loading ? 'Loading broker candles…' : accounts.length ? 'No authenticated candles available' : 'Connect a DEMO broker account'}</h2>
                <p className="text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">{loadError || 'Connect and synchronize a DEMO terminal, then select one of its broker-provided symbols. ALGONEX will not display fabricated prices.'}</p>
                {!accounts.length && <p className="text-[11px] text-amber-700 dark:text-amber-300">REAL accounts remain hidden until the owner unlocks REAL access.</p>}
              </div>
            </div>
          )}
        </div>

        {showAnalysis && (
          <aside className="w-64 shrink-0 border-l border-[#E2E8F0] dark:border-[#1C293B] bg-white dark:bg-[#0A101C] flex flex-col overflow-y-auto">
            <div className="px-3 py-2 border-b border-[#E2E8F0] dark:border-[#1C293B] flex items-center gap-2 text-xs font-semibold text-[#0F172A] dark:text-white"><Activity className="w-3.5 h-3.5 text-emerald-600" /> Chart Analysis</div>
            <div className="p-3 space-y-3 text-xs">
              {snapshot ? (
                <>
                  <div className="flex items-center justify-between"><span className="font-semibold">{snapshot.symbol} · {snapshot.timeframe}</span><span className={'px-1.5 py-0.5 rounded text-[10px] font-semibold ' + (snapshot.trendBias === 'Bullish' ? 'bg-emerald-50 text-emerald-700' : snapshot.trendBias === 'Bearish' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600')}>{snapshot.trendBias}</span></div>
                  <p className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">{snapshot.barCount} broker bars · {snapshot.dataSource === 'MT5_AUTHENTICATED' ? 'Authenticated MT5 data' : 'Unavailable source'}</p>
                  <p className="p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B] bg-slate-50 dark:bg-[#111A29] leading-relaxed">{snapshot.summary}</p>
                  <div className="space-y-2 text-[11px]">
                    <div><div className="text-[9px] uppercase text-[#64748B]">EMA structure</div><p>{snapshot.emaAlignment}</p></div>
                    <div><div className="text-[9px] uppercase text-[#64748B]">RSI 14</div><p>{snapshot.rsiCondition}</p></div>
                    <div><div className="text-[9px] uppercase text-[#64748B]">Bollinger Bands</div><p>{snapshot.bollingerState}</p></div>
                    <div><div className="text-[9px] uppercase text-[#64748B]">Volume</div><p>{snapshot.volumeState}</p></div>
                    <div className="grid grid-cols-2 gap-2 font-mono"><div className="p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B]"><div className="text-[9px] text-[#64748B]">Support</div><div className="text-emerald-600">{snapshot.supportLevel.toFixed(decimals)}</div></div><div className="p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B]"><div className="text-[9px] text-[#64748B]">Resistance</div><div className="text-red-600">{snapshot.resistanceLevel.toFixed(decimals)}</div></div></div>
                  </div>
                </>
              ) : <p className="text-[#64748B]">Technical analysis appears when broker candles are available.</p>}
              <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#1C293B]">
                <label className="flex items-center gap-1.5 mb-1.5 font-semibold"><StickyNote className="w-3.5 h-3.5" /> My Analysis Notes</label>
                <textarea value={analysisNotes} onChange={(event) => setAnalysisNotes(event.target.value)} placeholder="Record your setup, levels, and trade thesis…" rows={7} className="w-full resize-y rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] p-2 text-[11px] text-[#0F172A] dark:text-white outline-none focus:ring-1 focus:ring-emerald-500" />
                <p className="mt-1 text-[9px] text-[#64748B] dark:text-[#94A3B8]">Notes and drawings auto-save in this browser for this account and symbol, across all timeframes.</p>
              </div>
            </div>
          </aside>
        )}
      </div>
      <footer className="px-3 py-1.5 border-t border-[#E2E8F0] dark:border-[#1C293B] flex items-center justify-between text-[10px] text-[#64748B] dark:text-[#94A3B8]">
        <span>{dataSource === 'MT5_AUTHENTICATED' ? 'Source: authenticated broker terminal' : 'Source: unavailable — no synthetic candles shown'}</span>
        <span>{updatedAtUtc ? 'Updated ' + new Date(updatedAtUtc).toLocaleTimeString() : 'Awaiting broker sync'} · {drawings.length} saved drawings</span>
      </footer>
    </section>
  );
};
