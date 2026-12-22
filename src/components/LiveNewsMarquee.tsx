import React, { useEffect, useState } from 'react';
import { Card } from './ui';

type NewsItem = { title: string; link: string; source: string; summary?: string };
type NewsResponse = { items?: NewsItem[] };

const HOT_TERMS = /rate decision|interest rate|inflation|consumer price|cpi|employment|payroll|unemployment|recession|gdp|monetary policy|emergency|financial stability|banking crisis|sanction|default/i;

export const LiveNewsMarquee: React.FC = () => {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'live' | 'offline'>('loading');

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
        setStatus(valid.length ? 'live' : 'offline');
      } catch {
        if (active) setStatus('offline');
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 180000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const entries = items.map((item) => ({
    ...item,
    level: HOT_TERMS.test(item.title + ' ' + (item.summary || '')) ? 'HOT' : 'MEDIUM'
  }));
  const ticker = entries.length > 1 ? [...entries, ...entries] : entries;

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 dark:border-[#29364A]">
        <span className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-slate-900 dark:text-white whitespace-nowrap">
          <span className={status === 'live' ? 'h-2 w-2 rounded-full bg-emerald-500 animate-pulse' : 'h-2 w-2 rounded-full bg-slate-400'} />
          MARKET NEWS
        </span>
        <span className="text-[10px] text-slate-500 dark:text-slate-400">{status === 'live' ? 'LIVE · official central-bank feeds · refreshes every 3 min' : status === 'loading' ? 'Connecting to official news feeds…' : 'Official news feed currently unavailable'}</span>
      </div>
      {entries.length ? (
        <div className="news-marquee-viewport py-3">
          <div className="news-marquee-track">
            {ticker.map((item, index) => (
              <a key={item.link + '-' + index} href={item.link} target="_blank" rel="noreferrer" title={item.title}
                className="inline-flex max-w-[520px] shrink-0 items-center gap-2 px-4 text-xs text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400">
                <span className={item.level === 'HOT' ? 'rounded px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300' : 'rounded px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'}>{item.level}</span>
                <span className="truncate font-semibold">{item.title}</span>
                <span className="text-slate-400 whitespace-nowrap">· {item.source}</span>
              </a>
            ))}
          </div>
        </div>
      ) : (
        <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400">{status === 'loading' ? 'Loading headlines…' : 'No verified headlines are available right now.'}</div>
      )}
      <div className="flex flex-wrap items-center gap-4 px-4 pb-3 text-[10px] text-slate-500 dark:text-slate-400">
        <span><b className="text-red-600 dark:text-red-400">HOT</b> · major policy, rates or economic risk keywords</span>
        <span><b className="text-amber-600 dark:text-amber-400">MEDIUM</b> · other official headlines</span>
        <span>Automated headline screening, not an official impact rating.</span>
      </div>
    </Card>
  );
};
