import React, { useEffect, useState } from 'react';
import { Activity, ArrowUpRight, Radio, Zap } from 'lucide-react';

type NewsItem = { title: string; link: string; source: string; summary?: string };
type NewsResponse = { items?: NewsItem[]; updatedAt?: string };

const HOT_TERMS = /rate decision|interest rate|inflation|consumer price|cpi|employment|payroll|unemployment|recession|gdp|monetary policy|emergency|financial stability|banking crisis|sanction|default/i;

export const LiveNewsMarquee: React.FC = () => {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'live' | 'offline'>('loading');
  const [updatedAt, setUpdatedAt] = useState<string>('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch('/api/market-intelligence/news', { cache: 'no-store' });
        if (!response.ok) throw new Error('Feed unavailable');
        const payload = await response.json() as NewsResponse;
        if (!active) return;
        const valid = (Array.isArray(payload.items) ? payload.items : [])
          .filter((item) => item && item.title && /^https?:\/\//i.test(item.link || ''))
          .slice(0, 20);
        setItems(valid);
        setUpdatedAt(typeof payload.updatedAt === 'string' && Number.isFinite(Date.parse(payload.updatedAt)) ? payload.updatedAt : new Date().toISOString());
        setStatus(valid.length ? 'live' : 'offline');
      } catch {
        if (active) setStatus('offline');
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 120000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const entries = items.map((item) => ({
    ...item,
    level: HOT_TERMS.test(item.title + ' ' + (item.summary || '')) ? 'HOT' : 'MEDIUM'
  }));
  const ticker = entries.length > 1 ? [...entries, ...entries] : entries;

  return (
    <section className="news-terminal relative isolate overflow-hidden rounded-xl border border-[#26374d] shadow-[0_10px_30px_rgba(15,23,42,0.14)]" aria-label="Live market news">
      <div className="news-terminal-glow" aria-hidden="true" />
      <div className="relative">
        <div className="news-terminal-header flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="news-terminal-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
              <Activity className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold tracking-[0.16em] text-white">LIVE MARKET NEWS</span>
                <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[9px] font-bold tracking-wider text-emerald-200">NEWSWIRE</span>
              </div>
              <div className="mt-0.5 text-[10px] text-slate-300">Verified primary-source headlines · auto refresh every 2 minutes</div>
              <div className="mt-1 text-[10px] font-semibold tabular-nums text-emerald-200">Last updated: {updatedAt ? new Date(updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }) : 'Waiting for first feed update'} · Local time</div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5">
            <span className={status === 'live' ? 'relative flex h-2 w-2' : 'flex h-2 w-2'}>
              {status === 'live' && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
              <span className={status === 'live' ? 'relative inline-flex h-2 w-2 rounded-full bg-emerald-400' : 'inline-flex h-2 w-2 rounded-full bg-slate-400'} />
            </span>
            <span className="text-[10px] font-bold tracking-wider text-white">{status === 'live' ? 'LIVE FEED' : status === 'loading' ? 'CONNECTING' : 'FEED OFFLINE'}</span>
          </div>
        </div>

        {entries.length ? (
          <div className="news-marquee-viewport relative py-4">
            <div className="news-marquee-track">
              {ticker.map((item, index) => (
                <a key={item.link + '-' + index} href={item.link} target="_blank" rel="noreferrer" title={item.title}
                  className="news-marquee-item group inline-flex max-w-[620px] shrink-0 items-center gap-2.5 px-5 text-xs">
                  <span className={item.level === 'HOT' ? 'inline-flex items-center gap-1 rounded-md border border-rose-300/30 bg-rose-500/15 px-2 py-1 text-[9px] font-extrabold tracking-wider text-rose-600 dark:text-rose-300' : 'inline-flex items-center gap-1 rounded-md border border-amber-300/40 bg-amber-400/15 px-2 py-1 text-[9px] font-extrabold tracking-wider text-amber-700 dark:text-amber-200'}>
                    {item.level === 'HOT' ? <Zap className="h-3 w-3" /> : <Radio className="h-3 w-3" />}
                    {item.level}
                  </span>
                  <span className="max-w-[390px] truncate font-semibold text-slate-800 transition-colors group-hover:text-sky-300 text-white">{item.title}</span>
                  <span className="whitespace-nowrap text-[10px] font-medium text-slate-500 dark:text-slate-400">{item.source}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-emerald-600" />
                  <span className="news-marquee-divider" aria-hidden="true" />
                </a>
              ))}
            </div>
          </div>
        ) : (
          <div className="px-5 py-5 text-xs text-slate-500 dark:text-slate-400">{status === 'loading' ? 'Connecting to verified news sources…' : 'No verified headlines are available right now.'}</div>
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-white/10 bg-[#0d1726] px-4 sm:px-5 py-2.5 text-[10px] text-slate-300">
          <span className="inline-flex items-center gap-1.5"><Zap className="h-3 w-3 text-rose-500" /><b className="text-rose-600 dark:text-rose-300">HOT</b> major policy or economic-risk keywords</span>
          <span className="inline-flex items-center gap-1.5"><Radio className="h-3 w-3 text-amber-500" /><b className="text-amber-700 dark:text-amber-200">MEDIUM</b> other official headlines</span>
          <span className="ml-auto">Automated screening · not an official impact rating</span>
        </div>
      </div>
    </section>
  );
};
