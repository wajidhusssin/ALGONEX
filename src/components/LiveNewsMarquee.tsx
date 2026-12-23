import React, { useEffect, useState } from 'react';
import { Activity, ArrowUpRight, Radio, RefreshCw, WifiOff, Zap } from 'lucide-react';

type NewsItem = { title: string; link: string; source: string; summary?: string };
type NewsResponse = { items?: NewsItem[]; updatedAt?: string; stale?: boolean; warning?: string };

const HOT_TERMS = /rate decision|interest rate|inflation|consumer price|cpi|employment|payroll|unemployment|recession|gdp|monetary policy|emergency|financial stability|banking crisis|sanction|default/i;

export const LiveNewsMarquee: React.FC = () => {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'live' | 'cached' | 'offline'>('loading');
  const [updatedAt, setUpdatedAt] = useState('');

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    const load = async (manual = false) => {
      controller?.abort();
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 12000);
      try {
        const response = await fetch('/api/market-intelligence/news', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          signal: controller.signal
        });
        if (!response.ok) throw new Error('News service returned HTTP ' + response.status);
        const payload = await response.json() as NewsResponse;
        if (!active) return;
        const valid = (Array.isArray(payload.items) ? payload.items : [])
          .filter((item) => item && typeof item.title === 'string' && item.title.trim() && /^https?:\/\//i.test(item.link || ''))
          .filter((item, index, all) => all.findIndex(other => other.link === item.link || other.title === item.title) === index)
          .slice(0, 30);
        if (valid.length) {
          setItems(valid);
          setUpdatedAt(typeof payload.updatedAt === 'string' && Number.isFinite(Date.parse(payload.updatedAt)) ? payload.updatedAt : '');
          setStatus(payload.stale ? 'cached' : 'live');
        } else {
          setStatus('offline');
        }
      } catch {
        if (active) setStatus((current) => items.length ? 'cached' : 'offline');
      } finally {
        window.clearTimeout(timeout);
      }
    };
    const onRefresh = () => void load(true);
    window.addEventListener('algonex-news-refresh', onRefresh);
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    return () => { active = false; controller?.abort(); window.clearInterval(timer); window.removeEventListener('algonex-news-refresh', onRefresh); };
    // The initial item count is intentionally not a dependency: polling is managed by this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const entries = items.map((item) => ({
    ...item,
    level: HOT_TERMS.test(item.title + ' ' + (item.summary || '')) ? 'HOT' : 'MEDIUM'
  }));
  // Duplicate even a single headline so the ticker can animate continuously.
  const ticker = entries.length ? [...entries, ...entries] : [];

  return (
    <section className="news-terminal relative isolate overflow-hidden rounded-xl border border-[#26374d] shadow-[0_10px_30px_rgba(15,23,42,0.14)]" aria-label="Live market news">
      <div className="news-terminal-glow" aria-hidden="true" />
      <div className="relative">
        <div className="news-terminal-header flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="news-terminal-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"><Activity className="h-4.5 w-4.5" /></div>
            <div className="min-w-0">
              <div className="flex items-center gap-2"><span className="text-xs font-extrabold tracking-[0.16em] text-white">LIVE MARKET NEWS</span><span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[9px] font-bold tracking-wider text-emerald-200">NEWSWIRE</span></div>
              <div className="mt-0.5 text-[10px] text-slate-300">Current forex trading day only · resets 5:00 PM New York · refreshes every minute</div>
              <div className="mt-1 text-[10px] font-semibold tabular-nums text-emerald-200">Last updated: {updatedAt ? new Date(updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }) : 'Waiting for first feed update'} · Local time</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => window.dispatchEvent(new Event('algonex-news-refresh'))} className="rounded-full border border-white/15 bg-white/[0.07] p-2 text-white hover:bg-white/15" aria-label="Refresh news feed" title="Refresh news feed"><RefreshCw className="h-3.5 w-3.5"/></button>
            <div className="flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5">
              <span className={status === 'live' ? 'relative flex h-2 w-2' : 'flex h-2 w-2'}>
                {status === 'live' && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
                <span className={status === 'live' ? 'relative inline-flex h-2 w-2 rounded-full bg-emerald-400' : status === 'cached' ? 'inline-flex h-2 w-2 rounded-full bg-amber-400' : 'inline-flex h-2 w-2 rounded-full bg-slate-400'} />
              </span>
              <span className="text-[10px] font-bold tracking-wider text-white">{status === 'live' ? 'LIVE FEED' : status === 'cached' ? 'CACHED FEED' : status === 'loading' ? 'CONNECTING' : 'FEED OFFLINE'}</span>
            </div>
          </div>
        </div>

        {entries.length ? (
          <div className="news-marquee-viewport relative py-4">
            <div className="news-marquee-track">
              {ticker.map((item, index) => (
                <a key={item.link + '-' + index} href={item.link} target="_blank" rel="noreferrer" title={item.title} className="news-marquee-item group inline-flex max-w-[620px] shrink-0 items-center gap-2.5 px-5 text-xs">
                  <span className={item.level === 'HOT' ? 'inline-flex items-center gap-1 rounded-md border border-rose-300/30 bg-rose-500/15 px-2 py-1 text-[9px] font-extrabold tracking-wider text-rose-300' : 'inline-flex items-center gap-1 rounded-md border border-amber-300/40 bg-amber-400/15 px-2 py-1 text-[9px] font-extrabold tracking-wider text-amber-200'}>
                    {item.level === 'HOT' ? <Zap className="h-3 w-3" /> : <Radio className="h-3 w-3" />}{item.level}
                  </span>
                  <span className="max-w-[390px] truncate font-semibold text-white transition-colors group-hover:text-sky-300">{item.title}</span>
                  <span className="whitespace-nowrap text-[10px] font-medium text-slate-300">{item.source}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-emerald-400" />
                  <span className="news-marquee-divider" aria-hidden="true" />
                </a>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 px-5 py-5 text-xs text-slate-300"><WifiOff className="h-4 w-4 shrink-0"/>{status === 'loading' ? 'Connecting to market news providers…' : 'No verified headlines are available. The feed will retry automatically.'}</div>
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-white/10 bg-[#0d1726] px-4 sm:px-5 py-2.5 text-[10px] text-slate-300">
          <span className="inline-flex items-center gap-1.5"><Zap className="h-3 w-3 text-rose-400" /><b className="text-rose-300">HOT</b> major policy or economic-risk keywords</span>
          <span className="inline-flex items-center gap-1.5"><Radio className="h-3 w-3 text-amber-400" /><b className="text-amber-200">MEDIUM</b> other headlines</span>
          <span className="ml-auto">Automated screening · not an official impact rating</span>
        </div>
      </div>
    </section>
  );
};
