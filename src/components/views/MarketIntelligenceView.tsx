import React, { useEffect, useState } from 'react';
import { Activity, Newspaper, RefreshCw, ExternalLink, WifiOff } from 'lucide-react';
import { Card, PageHeader } from '../ui';
import { LiveNewsMarquee } from '../LiveNewsMarquee';
import { ForexSessionStrip } from '../ForexSessionStrip';

type NewsItem = { title: string; link: string; source: string; publishedAt: string; summary: string };
type NewsResponse = { items: NewsItem[]; sources: string[]; updatedAt: string; warning?: string; feedStatus?: { name: string; status: string; message?: string }[] };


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
    <ForexSessionStrip />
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
