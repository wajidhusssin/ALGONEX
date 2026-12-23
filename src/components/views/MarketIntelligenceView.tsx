import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Newspaper, RefreshCw, ExternalLink, WifiOff, TrendingUp, TrendingDown, Minus, ShieldAlert, Clock3 } from 'lucide-react';
import { Card, PageHeader } from '../ui';
import { useTrading } from '../../context/TradingContext';
import { mt5Client } from '../../lib/mt5Client';
import { buildMarketSignal, type MarketSignal, type SignalCalendarEvent, type SignalNewsItem } from '../../lib/marketSignalEngine';

type NewsItem = { title: string; link: string; source: string; publishedAt: string; summary: string; imageUrl?: string };
type NewsResponse = { items: NewsItem[]; sources: string[]; updatedAt: string; warning?: string; feedStatus?: { name: string; status: string; message?: string }[] };
type CalendarResponse = { events: SignalCalendarEvent[]; updatedAt: string; source?: string; stale?: boolean; warning?: string };

const timeframeMap: Record<string, string> = { '1': 'M1', '5': 'M5', '15': 'M15', '30': 'M30', '60': 'H1', '240': 'H4', D: 'D1', W: 'W1', M: 'MN1' };
const newsImageSrc = (url?: string) => url ? `/api/market-intelligence/image?url=${encodeURIComponent(url)}` : '';
const prettyTimeframe: Record<string, string> = { M1: '1 minute', M5: '5 minutes', M15: '15 minutes', M30: '30 minutes', H1: '1 hour', H4: '4 hours', D1: '1 day', W1: '1 week', MN1: '1 month' };
const fmt = (value: number, digits = 5) => Number.isFinite(value) ? value.toFixed(Math.min(Math.max(digits, 2), 8)) : '—';

const MarketIntelligenceContent: React.FC = () => {
  const { environment, realUnlocked, userRole } = useTrading();
  const [data, setData] = useState<NewsResponse | null>(null);
  const [signal, setSignal] = useState<MarketSignal | null>(null);
  const [selected, setSelected] = useState({ symbol: 'EURUSD', timeframe: 'M15' });
  const [loading, setLoading] = useState(true);
  const [signalLoading, setSignalLoading] = useState(true);
  const [error, setError] = useState('');
  const [signalError, setSignalError] = useState('');
  const [lastChecked, setLastChecked] = useState('');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const load = useCallback(async (quiet = false) => {
    if (!quiet) { setLoading(true); setSignalLoading(true); }
    setError(''); setSignalError('');
    try {
      const saved = JSON.parse(localStorage.getItem('algonex-chart-selection') || '{}');
      const chartSymbol = String(saved.symbol || 'FX:EURUSD');
      const baseSymbol = chartSymbol.split(':').pop()?.replace(/[^A-Z0-9]/gi, '').toUpperCase() || 'EURUSD';
      const timeframe = timeframeMap[String(saved.interval || '15')] || 'M15';
      setSelected({ symbol: baseSymbol, timeframe });

      const [newsResponse, calendarResponse] = await Promise.all([
        fetch('/api/market-intelligence/news', { cache: 'no-store' }),
        fetch('/api/market-intelligence/calendar', { cache: 'no-store' })
      ]);
      const [newsPayload, calendarPayload] = await Promise.all([
        newsResponse.ok ? newsResponse.json() : Promise.resolve(null),
        calendarResponse.ok ? calendarResponse.json() : Promise.resolve(null)
      ]);
      if (newsPayload) setData(newsPayload);
      else setError('Public market news is temporarily unavailable.');
      const news: SignalNewsItem[] = Array.isArray(newsPayload?.items) ? newsPayload.items.map((item: NewsItem) => ({
        title: item.title, source: item.source, publishedAt: item.publishedAt, summary: item.summary, link: item.link, imageUrl: item.imageUrl
      })) : [];
      const events: SignalCalendarEvent[] = Array.isArray(calendarPayload?.events) ? calendarPayload.events : [];
      const calendarUpdatedAt = Date.parse(String(calendarPayload?.updatedAt || ''));
      const calendarAge = Date.now() - calendarUpdatedAt;
      const calendarFresh = Boolean(calendarPayload && calendarPayload.stale !== true && Number.isFinite(calendarUpdatedAt) && calendarAge >= -30_000 && calendarAge <= 15 * 60_000);

      try {
        const role = userRole === 'owner' ? 'OWNER' : 'TRADER';
        const snapshot = await mt5Client.getSnapshot(role);
        const mode = realUnlocked && environment === 'REAL' ? 'REAL' : 'DEMO';
        const account = snapshot.accounts.find(item => item.accountMode === mode);
        const terminal = account && snapshot.connections.find(item => item.terminalId === account.terminalId && item.status === 'CONNECTED' && item.terminalConnected);
        if (!account || !terminal) {
          setSignal(buildMarketSignal({
            symbol: baseSymbol, timeframe, candles: [], source: 'UNAVAILABLE', updatedAtUtc: null,
            news, events, calendarFresh
          }));
          setSignalError(`Connect an authenticated ${mode} MT5 terminal to analyse ${baseSymbol}.`);
        } else {
          const candidates = snapshot.symbols.filter(item => item.accountId === account.accountId);
          const brokerSymbol = baseSymbol.endsWith('USDT') ? baseSymbol.slice(0, -4) + 'USD' : baseSymbol;
          const matched = candidates.find(item => item.symbol.toUpperCase() === baseSymbol || item.symbol.toUpperCase() === brokerSymbol)
            || candidates.find(item => {
              const normalized = item.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
              return normalized.startsWith(baseSymbol) || normalized.startsWith(brokerSymbol);
            });
          if (!matched) {
            setSignal(buildMarketSignal({ symbol: baseSymbol, timeframe, candles: [], source: 'UNAVAILABLE', updatedAtUtc: null, news, events, calendarFresh }));
            setSignalError(`${baseSymbol} is not available in the connected MT5 account's Market Watch. Add the symbol in MT5 and sync again.`);
          } else {
            const market = await mt5Client.getMarketData(account.accountId, matched.symbol, timeframe, role);
            const nextSignal = buildMarketSignal({
              symbol: matched.symbol, timeframe, candles: market.candles,
              source: market.source, updatedAtUtc: market.updatedAtUtc, news, events, calendarFresh
            });
            setSignal(nextSignal);
            if (market.source !== 'MT5_AUTHENTICATED') setSignalError('MT5 has not supplied authenticated candle history for this symbol and timeframe.');
          }
        }
      } catch (e) {
        setSignal(null);
        setSignalError(e instanceof Error ? e.message : 'Unable to read authenticated MT5 candle history.');
      }
      setLastChecked(new Date().toISOString());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load market news.');
    } finally {
      setLoading(false);
      setSignalLoading(false);
    }
  }, [environment, realUnlocked, userRole]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const signalColor = signal?.status === 'BUY' ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30'
    : signal?.status === 'SELL' ? 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30'
      : 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30';
  const SignalIcon = signal?.status === 'BUY' ? TrendingUp : signal?.status === 'SELL' ? TrendingDown : Minus;

  return <div className="space-y-6">
    <PageHeader title="Market News" description="Chart-confirmed market signals, central-bank headlines and economic-event risk." actions={<button onClick={() => void load()} disabled={loading || signalLoading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-[#29364A] px-3 py-2 text-sm">{loading || signalLoading ? <RefreshCw className="w-4 h-4 animate-spin"/> : <RefreshCw className="w-4 h-4"/>} Refresh analysis</button>} />

    <Card padding="lg">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2"><Activity className="w-5 h-5 text-emerald-600"/><h2 className="font-semibold">Live chart + news signal</h2></div>
        <div className="flex items-center gap-2 text-xs text-slate-500"><span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1">{environment === 'REAL' && realUnlocked ? 'REAL account' : 'DEMO account'}</span><span>{selected.symbol} · {selected.timeframe}</span></div>
      </div>
      {signalLoading && !signal ? <div className="py-8 text-center text-sm text-slate-500"><RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2"/>Checking authenticated chart candles and news…</div> : <>
        <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${signalColor}`}>
          <div className="flex items-center gap-3"><SignalIcon className="w-8 h-8"/><div><div className="text-2xl font-extrabold tracking-wide">{signal?.status || 'WAIT'}</div><div className="text-xs font-medium opacity-80">{signal?.symbol || selected.symbol} · {prettyTimeframe[signal?.timeframe || selected.timeframe] || selected.timeframe}</div></div></div>
          <div className="text-right"><div className="text-xs uppercase tracking-wide opacity-70">Setup strength</div><div className="text-xl font-bold">{signal?.setupStrength || 0}/100</div></div>
        </div>
        <p className="mt-3 text-sm text-slate-700 dark:text-slate-200">{signal?.reason || signalError || 'Waiting for market data.'}</p>
        {signalError && <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"><WifiOff className="w-4 h-4 shrink-0 mt-0.5"/>{signalError}</div>}
        {signal && signal.status !== 'WAIT' && <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
          <div className="rounded-lg bg-slate-50 dark:bg-[#111d2d] p-3"><div className="text-[11px] text-slate-500">Entry reference</div><div className="font-semibold tabular-nums">{fmt(signal.entry!, 6)}</div></div>
          <div className="rounded-lg bg-slate-50 dark:bg-[#111d2d] p-3"><div className="text-[11px] text-slate-500">ATR stop reference · 1.5×</div><div className="font-semibold tabular-nums">{fmt(signal.stopLoss!, 6)}</div></div>
          <div className="rounded-lg bg-slate-50 dark:bg-[#111d2d] p-3"><div className="text-[11px] text-slate-500">Target reference · 2R</div><div className="font-semibold tabular-nums">{fmt(signal.takeProfit!, 6)}</div></div>
        </div>}
        {signal && signal.ema20 > 0 && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
          {[['Last close', signal.lastPrice], ['EMA 20', signal.ema20], ['EMA 50', signal.ema50], ['RSI 14', signal.rsi14]].map(([label, value]) => <div key={String(label)} className="rounded-lg border border-slate-200 dark:border-[#29364A] p-3"><div className="text-[11px] text-slate-500">{label}</div><div className="font-semibold tabular-nums">{fmt(Number(value), label === 'RSI 14' ? 1 : 6)}</div></div>)}
        </div>}
        {signal?.warnings.map((warning, index) => <div key={index} className="mt-2 flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300"><ShieldAlert className="w-4 h-4 shrink-0"/>{warning}</div>)}
        <div className="mt-4 border-t border-slate-200 dark:border-[#29364A] pt-3">
          <div className="flex items-center gap-2 text-xs text-slate-500"><Clock3 className="w-3.5 h-3.5"/> Last check: {lastChecked ? new Date(lastChecked).toLocaleTimeString() : '—'} · MT5 candle data refreshed automatically every 30 seconds</div>
          <p className="mt-2 text-[11px] text-slate-500">Signals are analytical setups, not guaranteed outcomes or orders. Entry/stop/target are reference levels calculated from the latest candle and ATR. Always verify spread, execution price and account risk before acting. REAL trading remains subject to owner authorization and the 2.0% account risk ceiling.</p>
        </div>
      </>}
    </Card>

    <Card padding="lg">
      <div className="flex items-center gap-2 mb-3"><Newspaper className="w-5 h-5 text-emerald-600"/><h2 className="font-semibold">News & event context for {selected.symbol}</h2></div>
      <p className="text-xs text-slate-500 mb-3">Relevant official headlines and currency events are checked alongside the chart. High-impact releases close to their scheduled time suppress a fresh signal; headlines do not independently create BUY or SELL calls.</p>
      {signal?.news?.length ? <div className="space-y-2 mb-4"><div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Relevant instrument headlines</div>{signal.news.slice(0, 4).map((item, i) => <article key={item.link || i} className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#111d2d]">{item.imageUrl && !failedImages[item.link] && <a href={item.link || '#'} target="_blank" rel="noreferrer" className="block"><img src={newsImageSrc(item.imageUrl)} alt="" loading="lazy" className="h-36 w-full object-cover" onError={() => setFailedImages((current) => ({ ...current, [item.link]: true }))}/></a>}<div className="p-3"><div className="text-[11px] text-slate-500">{item.source} · {item.publishedAt ? new Date(item.publishedAt).toLocaleString() : 'Time unavailable'}</div><a href={item.link || '#'} target="_blank" rel="noreferrer" className="mt-1 block text-sm font-semibold text-slate-900 dark:text-white hover:text-emerald-600">{item.title}</a>{item.summary && <p className="mt-1 text-xs text-slate-500">{item.summary}</p>}</div></article>)}</div> : <div className="mb-3 text-xs text-slate-500">No pair-specific official headlines matched this instrument in the latest feed. The signal engine will not infer direction from unrelated headlines.</div>}
      {signal?.events?.length ? <div className="space-y-2 mb-4">{signal.events.slice(0, 4).map((event, i) => <div key={i} className="rounded-lg border border-slate-200 dark:border-[#29364A] p-3"><div className="flex justify-between gap-2 text-xs"><span className="font-semibold">{event.country} · {event.impact} impact</span><span className="text-slate-500">{event.date ? new Date(event.date).toLocaleString() : 'Time unavailable'}</span></div><div className="mt-1 text-sm">{event.title}</div><div className="mt-1 text-[11px] text-slate-500">Forecast: {event.forecast || '—'} · Previous: {event.previous || '—'} · Actual: {event.actual || '—'}</div></div>)}</div> : <div className="text-xs text-slate-500 mb-3">No matching currency events were returned by the economic calendar.</div>}
      {loading && !data ? <div className="p-6 text-center text-sm text-slate-500">Loading verified headlines…</div> : error && !data ? <div className="p-6 text-center text-sm text-slate-500"><WifiOff className="mx-auto mb-2"/> {error}</div> : <div className="divide-y divide-slate-100 dark:divide-[#1C293B]">
        {(data?.items || []).map((item, i) => <article key={item.link || i} className="grid grid-cols-1 sm:grid-cols-[148px_minmax(0,1fr)] gap-3 border-b border-slate-100 dark:border-[#1C293B] py-4 last:border-0">
          {item.imageUrl && !failedImages[item.link] ? <a href={item.link} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-slate-100 dark:bg-[#172438]"><img src={newsImageSrc(item.imageUrl)} alt="" loading="lazy" className="h-28 w-full object-cover" onError={() => setFailedImages((current) => ({ ...current, [item.link]: true }))}/></a> : <div className="flex h-28 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-[#172438]"><Newspaper className="h-7 w-7"/><span className="ml-2 text-[10px] font-semibold">IMAGE UNAVAILABLE</span></div>}
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500"><span className="font-semibold text-emerald-700 dark:text-emerald-400">{item.source}</span><span>·</span><time>{item.publishedAt ? new Date(item.publishedAt).toLocaleString() : 'Date unavailable'}</time></div>
          <a href={item.link} target="_blank" rel="noreferrer" className="mt-1 block text-sm font-semibold text-slate-900 dark:text-white hover:text-emerald-700 dark:hover:text-emerald-400">{item.title} <ExternalLink className="inline w-3 h-3"/></a>
          {item.summary && <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{item.summary}</p>}</div>
        </article>)}
        {!data?.items?.length && <div className="py-5 text-sm text-amber-700 dark:text-amber-300">{data?.warning || 'No headlines returned by the official feeds. Try refreshing later.'}</div>}
      </div>}
      <div className="pt-3 border-t border-slate-200 dark:border-[#1C293B] text-[11px] text-slate-500"><div>Sources: {data?.sources.join(' · ') || 'Checking official feeds…'}{data?.updatedAt ? ` · Updated ${new Date(data.updatedAt).toLocaleTimeString()}` : ''}</div>{data?.feedStatus?.map(feed => <div key={feed.name} className="mt-1">{feed.status === 'online' ? '●' : '○'} {feed.name}: {feed.status}{feed.message ? ` — ${feed.message}` : ''}</div>)}</div>
    </Card>
  </div>;
};

type MarketIntelligenceBoundaryState = { hasError: boolean; message: string };
class MarketIntelligenceErrorBoundary extends React.Component<{ children: React.ReactNode }, MarketIntelligenceBoundaryState> {
  state: MarketIntelligenceBoundaryState = { hasError: false, message: '' };
  static getDerivedStateFromError(error: unknown): MarketIntelligenceBoundaryState {
    return { hasError: true, message: error instanceof Error ? error.message : 'An unexpected rendering error occurred.' };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Market News rendering error:', error, info.componentStack);
  }
  render() {
    if (this.state.hasError) return <div className="space-y-4"><PageHeader title="Market News" description="Market news and chart-confirmed signals."/><Card padding="lg"><div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-semibold"><WifiOff className="w-5 h-5"/>Market News could not render</div><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{this.state.message}</p><p className="mt-2 text-xs text-slate-500">Other trading sections remain available. Refresh the page after the issue is corrected.</p></Card></div>;
    return this.props.children;
  }
}
export const MarketIntelligenceView: React.FC = () => <MarketIntelligenceErrorBoundary><MarketIntelligenceContent/></MarketIntelligenceErrorBoundary>;
