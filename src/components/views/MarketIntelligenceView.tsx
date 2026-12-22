import React, { useEffect, useState } from 'react';
import { Activity, Newspaper, RefreshCw, ExternalLink, WifiOff } from 'lucide-react';
import { Card, PageHeader } from '../ui';
import { LiveNewsMarquee } from '../LiveNewsMarquee';

type NewsItem = { title: string; link: string; source: string; publishedAt: string; summary: string };
type NewsResponse = { items: NewsItem[]; sources: string[]; updatedAt: string; warning?: string; feedStatus?: { name: string; status: string; message?: string }[] };


type ForexSession = { name: string; zone: string; openHour: number; closeHour: number };
const FOREX_SESSIONS: ForexSession[] = [
  { name: 'Sydney', zone: 'Australia/Sydney', openHour: 7, closeHour: 16 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', openHour: 9, closeHour: 18 },
  { name: 'London', zone: 'Europe/London', openHour: 8, closeHour: 17 },
  { name: 'New York', zone: 'America/New_York', openHour: 8, closeHour: 17 }
];
const zonedParts = (date: Date, zone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, Number(part.value)])) as Record<string, number>;
};
const zonedDateTime = (year: number, month: number, day: number, hour: number, zone: string) => {
  const target = Date.UTC(year, month - 1, day, hour, 0, 0);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(new Date(guess), zone);
    const represented = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    guess += target - represented;
  }
  return guess;
};
const getSessionWindow = (session: ForexSession, now: Date) => {
  const local = zonedParts(now, session.zone);
  const localNoon = zonedDateTime(local.year, local.month, local.day, 12, session.zone);
  const weekday = new Date(localNoon).getUTCDay();
  const start = zonedDateTime(local.year, local.month, local.day, session.openHour, session.zone);
  const end = zonedDateTime(local.year, local.month, local.day, session.closeHour, session.zone);
  const active = weekday >= 1 && weekday <= 5 && now.getTime() >= start && now.getTime() < end;
  let nextOpen = start;
  if (now.getTime() >= start || weekday === 0 || weekday === 6) {
    for (let add = 1; add <= 3; add++) {
      const candidate = new Date(Date.UTC(local.year, local.month - 1, local.day + add, 12));
      const day = candidate.getUTCDay();
      if (day >= 1 && day <= 5) {
        nextOpen = zonedDateTime(candidate.getUTCFullYear(), candidate.getUTCMonth() + 1, candidate.getUTCDate(), session.openHour, session.zone);
        break;
      }
    }
  }
  return { active, start, end, nextOpen };
};
const formatDubaiTime = (timestamp: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(timestamp));
const formatCountdown = (milliseconds: number) => {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return (days ? days + 'd ' : '') + hours + 'h ' + minutes + 'm';
};
const ForexSessionsPanel: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const rows = FOREX_SESSIONS.map((session) => ({ session, ...getSessionWindow(session, now) }));
  const active = rows.filter((row) => row.active);
  const upcoming = rows.filter((row) => !row.active).sort((a, b) => a.nextOpen - b.nextOpen);
  const next = upcoming[0];
  return <Card padding="lg">
    <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div><div className="flex items-center gap-2"><Activity className="w-5 h-5 text-emerald-600"/><h2 className="font-semibold">Forex market sessions</h2></div><p className="text-xs text-slate-500 mt-1">Live session status · all times shown in Dubai (GST)</p></div>
      <div className="text-right"><div className="text-xs text-slate-500">Dubai time</div><div className="font-mono text-lg font-semibold text-slate-900 dark:text-white">{formatDubaiTime(now.getTime())}</div></div>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {rows.map((row) => <div key={row.session.name} className="rounded-xl border border-slate-200 dark:border-[#29364A] p-3">
        <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-slate-900 dark:text-white">{row.session.name}</span><span className={row.active ? 'text-[11px] font-semibold text-emerald-700 dark:text-emerald-400' : 'text-[11px] text-slate-500'}>{row.active ? '● LIVE NOW' : '○ CLOSED'}</span></div>
        <div className="mt-1 text-xs text-slate-500">Opens {formatDubaiTime(row.start)} · Closes {formatDubaiTime(row.end)}</div>
        {!row.active && <div className="mt-2 text-xs text-slate-600 dark:text-slate-300">Opens in {formatCountdown(row.nextOpen - now.getTime())}</div>}
      </div>)}
    </div>
    <div className="mt-4 rounded-lg bg-slate-50 dark:bg-[#111C2D] p-3">
      {active.length > 0 ? <div className="text-sm text-slate-800 dark:text-slate-100"><span className="font-semibold">Currently active:</span> {active.map((row) => row.session.name).join(' + ')}</div> : <div className="text-sm text-slate-800 dark:text-slate-100 font-semibold">All main Forex sessions are currently closed.</div>}
      {next && <div className="mt-1 text-sm text-slate-600 dark:text-slate-300">Next: <span className="font-semibold">{next.session.name}</span> at {formatDubaiTime(next.nextOpen)} Dubai time · in {formatCountdown(next.nextOpen - now.getTime())}.</div>}
    </div>
    <p className="mt-3 text-[11px] text-slate-500">Session hours follow each financial centre's local clock, including daylight-saving changes. Forex liquidity and broker trading hours may differ; this is an indicative session guide.</p>
  </Card>;
};


const MarketIntelligenceContent: React.FC = () => {
  const [data, setData] = useState<NewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/market-intelligence/news', { cache: 'no-store' });
      if (!response.ok) throw new Error('Market news feed is temporarily unavailable.');
      setData(await response.json());
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load news.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  return <div className="space-y-6">
    <PageHeader title="Market Intelligence" description="Market-moving headlines and transparent analysis from free, primary-source feeds." actions={<button onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-[#29364A] px-3 py-2 text-sm">{loading ? <RefreshCw className="w-4 h-4 animate-spin"/> : <RefreshCw className="w-4 h-4"/>} Refresh</button>} />
    <LiveNewsMarquee />
    <ForexSessionsPanel />
    <Card padding="lg">
      <div className="flex items-center gap-2 mb-2"><Activity className="w-5 h-5 text-emerald-600"/><h2 className="font-semibold">Market analysis & signal status</h2></div>
      <p className="text-sm text-slate-600 dark:text-slate-300">Signals are not published unless verified price history is available for the selected instrument and timeframe. This release does not invent BUY/SELL calls from headlines or delayed quotes. Connect an authenticated MT5 terminal and use its chart data for technical confirmation.</p>
      <div className="mt-3 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 p-3 text-xs text-amber-800 dark:text-amber-300">Signal engine status: awaiting verified candle-history integration. News is informational, not a trade instruction.</div>
    </Card>
    <Card padding="none" className="overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1C293B] flex items-center gap-2"><Newspaper className="w-5 h-5 text-emerald-600"/><div><h2 className="font-semibold">Latest market & central-bank news</h2><p className="text-xs text-slate-500 mt-0.5">Free official RSS sources · source links retained</p></div></div>
      {loading && !data ? <div className="p-8 text-center text-sm text-slate-500">Loading verified headlines…</div> : error && !data ? <div className="p-8 text-center text-sm text-slate-500"><WifiOff className="mx-auto mb-2"/> {error}</div> : <div className="divide-y divide-slate-100 dark:divide-[#1C293B]">
        {(data?.items || []).map((item, i) => <article key={item.link || i} className="px-5 py-4">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500"><span className="font-semibold text-emerald-700 dark:text-emerald-400">{item.source}</span><span>·</span><time>{item.publishedAt ? new Date(item.publishedAt).toLocaleString() : 'Date unavailable'}</time></div>
          <a href={item.link} target="_blank" rel="noreferrer" className="mt-1 block text-sm font-semibold text-slate-900 dark:text-white hover:text-emerald-700 dark:hover:text-emerald-400">{item.title} <ExternalLink className="inline w-3 h-3"/></a>
          {item.summary && <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{item.summary}</p>}
        </article>)}
        {!data?.items?.length && <div className="p-5 text-sm text-amber-700 dark:text-amber-300">{data?.warning || 'No headlines returned by the official feeds. Try refreshing later.'}</div>}
      </div>}
      <div className="px-5 py-3 border-t border-slate-200 dark:border-[#1C293B] text-[11px] text-slate-500"><div>Sources: {data?.sources.join(' · ') || 'Checking official feeds…'}{data?.updatedAt ? ` · Updated ${new Date(data.updatedAt).toLocaleTimeString()}` : ''}</div>{data?.feedStatus?.map((feed) => <div key={feed.name} className="mt-1">{feed.status === 'online' ? '●' : '○'} {feed.name}: {feed.status}{feed.message ? ` — ${feed.message}` : ''}</div>)}</div>
    </Card>
  </div>;
};


type MarketIntelligenceBoundaryState = { hasError: boolean; message: string };
class MarketIntelligenceErrorBoundary extends React.Component<
  { children: React.ReactNode },
  MarketIntelligenceBoundaryState
> {
  state: MarketIntelligenceBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): MarketIntelligenceBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'An unexpected rendering error occurred.'
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Market Intelligence rendering error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="space-y-4">
          <PageHeader
            title="Market Intelligence"
            description="Market news and session information."
          />
          <Card padding="lg">
            <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-semibold">
              <WifiOff className="w-5 h-5" />
              Market Intelligence could not render
            </div>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {this.state.message}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Other trading sections remain available. Refresh the page after the issue is corrected.
            </p>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}

export const MarketIntelligenceView: React.FC = () => (
  <MarketIntelligenceErrorBoundary>
    <MarketIntelligenceContent />
  </MarketIntelligenceErrorBoundary>
);
