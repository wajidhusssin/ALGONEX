import React, { useEffect, useMemo, useState } from 'react';
import { Clock3, Globe2, Search } from 'lucide-react';
import { useTrading } from '../context/TradingContext';

type Session = { name: string; zone: string; open: number; close: number };
type PublicMarketQuote = { symbol: string; category: string; bid: number; ask: number; change24h: number | null; timestamp: string; quoteAgeSeconds: number | null; stale: boolean; marketState: string; source: string };

const SESSIONS: Session[] = [
  { name: 'Sydney', zone: 'Australia/Sydney', open: 8, close: 17 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', open: 9, close: 18 },
  { name: 'London', zone: 'Europe/London', open: 8, close: 17 },
  { name: 'New York', zone: 'America/New_York', open: 8, close: 17 },
];

const REGION_LABELS: Record<string, string> = {
  'Asia/Dubai': 'Dubai · GST',
  'Europe/London': 'London · UK',
  'America/New_York': 'New York · ET',
  'America/Los_Angeles': 'Los Angeles · PT',
  'Asia/Tokyo': 'Tokyo · JST',
  'Asia/Singapore': 'Singapore · SGT',
  'Asia/Hong_Kong': 'Hong Kong · HKT',
  'Australia/Sydney': 'Sydney · AEDT',
  'Asia/Karachi': 'Karachi · PKT',
  'Asia/Kolkata': 'Mumbai · IST',
  'Europe/Berlin': 'Frankfurt · CET',
  'America/Toronto': 'Toronto · ET',
  UTC: 'UTC',
};

const MARKET_NAMES: Record<string, string> = {
  EURUSD: 'Euro / US Dollar', GBPUSD: 'British Pound / US Dollar', USDJPY: 'US Dollar / Japanese Yen',
  USDCHF: 'US Dollar / Swiss Franc', USDCAD: 'US Dollar / Canadian Dollar', AUDUSD: 'Australian Dollar / US Dollar',
  NZDUSD: 'New Zealand Dollar / US Dollar', EURGBP: 'Euro / British Pound', EURJPY: 'Euro / Japanese Yen',
  GBPJPY: 'British Pound / Japanese Yen', AUDJPY: 'Australian Dollar / Japanese Yen', EURAUD: 'Euro / Australian Dollar',
  EURCHF: 'Euro / Swiss Franc', EURCAD: 'Euro / Canadian Dollar', EURNZD: 'Euro / New Zealand Dollar',
  GBPAUD: 'British Pound / Australian Dollar', GBPCAD: 'British Pound / Canadian Dollar', GBPCHF: 'British Pound / Swiss Franc',
  GBPNZD: 'British Pound / New Zealand Dollar', AUDCAD: 'Australian Dollar / Canadian Dollar', AUDCHF: 'Australian Dollar / Swiss Franc',
  AUDNZD: 'Australian Dollar / New Zealand Dollar', CADJPY: 'Canadian Dollar / Japanese Yen', CHFJPY: 'Swiss Franc / Japanese Yen',
  NZDJPY: 'New Zealand Dollar / Japanese Yen', CADCHF: 'Canadian Dollar / Swiss Franc', NZDCAD: 'New Zealand Dollar / Canadian Dollar',
  NZDCHF: 'New Zealand Dollar / Swiss Franc', BTCUSD: 'Bitcoin / US Dollar', ETHUSD: 'Ethereum / US Dollar',
  BNBUSD: 'BNB / US Dollar', XRPUSD: 'XRP / US Dollar', SOLUSD: 'Solana / US Dollar', ADAUSD: 'Cardano / US Dollar',
  DOGEUSD: 'Dogecoin / US Dollar', LTCUSD: 'Litecoin / US Dollar', BCHUSD: 'Bitcoin Cash / US Dollar',
  LINKUSD: 'Chainlink / US Dollar', AVAXUSD: 'Avalanche / US Dollar', DOTUSD: 'Polkadot / US Dollar',
  XAUUSD: 'Gold / US Dollar', XAGUSD: 'Silver / US Dollar', XPTUSD: 'Platinum / US Dollar',
  XPDUSD: 'Palladium / US Dollar', XAUEUR: 'Gold / Euro', XAUGBP: 'Gold / British Pound',
  XAGEUR: 'Silver / Euro', XAGGBP: 'Silver / British Pound', XCUUSD: 'Copper / US Dollar', GOLD: 'Gold',
};

const partsInZone = (date: Date, zone: string) => Object.fromEntries(
  new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value])
);

const zonedTimeToUtc = (year: number, month: number, day: number, hour: number, zone: string) => {
  const target = Date.UTC(year, month - 1, day, hour);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = partsInZone(new Date(guess), zone);
    const represented = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
    guess += target - represented;
  }
  return guess;
};

const getSessionState = (session: Session, now: Date) => {
  const p = partsInZone(now, session.zone);
  const minuteOfDay = Number(p.hour) * 60 + Number(p.minute);
  const weekday = !['Sat', 'Sun'].includes(p.weekday);
  const active = weekday && minuteOfDay >= session.open * 60 && minuteOfDay < session.close * 60;
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: session.zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const y = Number(p.year), m = Number(p.month), d = Number(p.day);
  const target = active ? session.close : session.open;
  let targetDay = new Date(Date.UTC(y, m - 1, d));
  if (!active && (!weekday || minuteOfDay >= target * 60)) {
    do { targetDay = new Date(targetDay.getTime() + 86400000); }
    while ([0, 6].includes(targetDay.getUTCDay()));
  }
  const remainingSeconds = Math.max(0, Math.floor((zonedTimeToUtc(targetDay.getUTCFullYear(), targetDay.getUTCMonth() + 1, targetDay.getUTCDate(), target, session.zone) - now.getTime()) / 1000));
  const progress = active ? Math.min(100, ((minuteOfDay - session.open * 60) / ((session.close - session.open) * 60)) * 100) : 0;
  return { active, clock, remainingSeconds, progress };
};

const countdown = (seconds: number) => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return days ? `${days}d ${String(hours).padStart(2, '0')}h` : `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const positionInZone = (utcMs: number, zone: string) => {
  const p = partsInZone(new Date(utcMs), zone);
  return Number(p.hour) + Number(p.minute) / 60 + Number(p.second) / 3600;
};

const sessionWindow = (session: Session, now: Date, displayZone: string) => {
  const p = partsInZone(now, session.zone);
  const y = Number(p.year), m = Number(p.month), d = Number(p.day);
  const startUtc = zonedTimeToUtc(y, m, d, session.open, session.zone);
  const endUtc = zonedTimeToUtc(y, m, d, session.close, session.zone);
  const start = positionInZone(startUtc, displayZone);
  const end = positionInZone(endUtc, displayZone);
  return { start, end, wraps: end <= start };
};

const formatAxisTime = (hour: number, zone: string, now: Date) => {
  const p = partsInZone(now, zone);
  const date = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), hour));
  return new Intl.DateTimeFormat('en', { timeZone: 'UTC', hour: 'numeric', hour12: true }).format(date).toLowerCase();
};

export const TradingSessionStrip: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  const [region, setRegion] = useState(() => window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai');
  const [marketSearch, setMarketSearch] = useState('');
  const [publicQuotes, setPublicQuotes] = useState<PublicMarketQuote[]>([]);
  const [publicFeedError, setPublicFeedError] = useState(false);
  const { marketPrices, mt5FeedLive } = useTrading();

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    const loadPublicQuotes = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const response = await fetch('/api/public-market/quotes', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Public market feed unavailable');
        const payload = await response.json();
        if (!active) return;
        setPublicQuotes(Array.isArray(payload.items) ? payload.items : []);
        setPublicFeedError(false);
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === 'AbortError')) setPublicFeedError(true);
      }
    };
    void loadPublicQuotes();
    const timer = window.setInterval(loadPublicQuotes, 10000);
    return () => { active = false; controller?.abort(); window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    const syncRegion = (event?: Event) => {
      const selected = (event as CustomEvent<string> | undefined)?.detail || window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai';
      setRegion(selected);
    };
    window.addEventListener('algonex-region-change', syncRegion);
    window.addEventListener('storage', syncRegion);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('algonex-region-change', syncRegion);
      window.removeEventListener('storage', syncRegion);
    };
  }, []);

  const states = useMemo(() => SESSIONS.map(session => ({
    session,
    ...getSessionState(session, now),
    window: sessionWindow(session, now, region),
  })), [now, region]);
  const activeNames = states.filter(item => item.active).map(item => item.session.name);
  const marketOpen = activeNames.length > 0;
  const nextSession = marketOpen ? null : [...states].sort((a, b) => a.remainingSeconds - b.remainingSeconds)[0];
  const overlapActive = activeNames.length > 1;
  const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: region, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const currentHour = positionInZone(now.getTime(), region);
  const ticks = Array.from({ length: 12 }, (_, i) => i * 2);
  const regionLabel = REGION_LABELS[region] || region;
  const trackedMarkets = [
    ...['EURUSD','GBPUSD','USDJPY','USDCHF','USDCAD','AUDUSD','NZDUSD','EURGBP','EURJPY','GBPJPY','AUDJPY','EURAUD','EURCHF','EURCAD','EURNZD','GBPAUD','GBPCAD','GBPCHF','GBPNZD','AUDCAD','AUDCHF','AUDNZD','CADJPY','CHFJPY','NZDJPY','CADCHF','NZDCAD','NZDCHF'].map(symbol => ({ symbol, category: 'Forex' as const })),
    ...['BTCUSD','ETHUSD','BNBUSD','XRPUSD','SOLUSD','ADAUSD','DOGEUSD','LTCUSD','BCHUSD','LINKUSD','AVAXUSD','DOTUSD'].map(symbol => ({ symbol, category: 'Crypto' as const })),
    ...['XAUUSD','XAGUSD','XPTUSD','XPDUSD','XAUEUR','XAUGBP','XAGEUR','XAGGBP','XCUUSD','GOLD'].map(symbol => ({ symbol, category: 'Metals' as const })),
  ];
  const marketGroups = ['Forex', 'Crypto', 'Metals'] as const;
  const liveMarketRows = trackedMarkets.map(asset => {
    const brokerQuote = marketPrices.find(item => item.category === asset.category &&
      item.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '').startsWith(asset.symbol));
    const publicQuote = publicQuotes.find(item => item.category === asset.category && item.symbol === asset.symbol);
    return { ...asset, quote: brokerQuote || publicQuote, isPublic: !brokerQuote && Boolean(publicQuote) };
  });
  const freshPublicQuoteCount = publicQuotes.filter(quote => !quote.stale && (quote.quoteAgeSeconds === null || quote.quoteAgeSeconds <= 300)).length;
  const publicFeedLive = freshPublicQuoteCount > 0;

  return (
    <div className="mr-auto flex w-full min-w-0 flex-col gap-2">
    {!marketOpen && (
      <div role="status" aria-live="polite" className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 shadow-sm">
        <span className="text-xs font-bold uppercase tracking-wide">Forex market is closed now</span>
        <span className="text-[11px] font-medium">Next session: {nextSession?.session.name || 'Sydney'} opens in {countdown(nextSession?.remainingSeconds || 0)}</span>
      </div>
    )}
    <div className="flex w-full min-w-0 items-stretch gap-2">
    <section aria-label="Current forex trading sessions" className="w-1/2 min-w-0 flex-1 rounded-lg border border-slate-200 bg-[#F7FAFE] px-2 py-1 text-slate-800 shadow-sm">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
        <div className="flex items-center gap-1.5">
          <Globe2 className="h-3.5 w-3.5 text-[#65784F]" />
          <span className="text-xs font-medium uppercase tracking-[0.04em] text-slate-800">Trading Sessions</span>
          <span className="rounded-md border border-[#9BAA83] bg-[#596B45] px-2 py-0.5 text-sm font-medium text-white shadow-sm">{regionLabel} · {localTime}</span>
        </div>
        <div className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 ${marketOpen ? 'border-emerald-300 bg-emerald-50' : 'border-amber-300 bg-amber-50'}`} aria-live="polite">
          <Clock3 className={`h-3 w-3 ${marketOpen ? 'text-emerald-700' : 'text-amber-700'}`} />
          <span className={`text-xs font-medium uppercase tracking-wide text-slate-800`}>
            {marketOpen ? (overlapActive ? 'Session overlap active' : 'Forex market open') : 'Forex market closed'}
          </span>
          <span className="text-xs font-medium text-slate-800">
            {marketOpen ? activeNames.join(' + ') : `Next: ${nextSession?.session.name || 'Sydney'} in ${countdown(nextSession?.remainingSeconds || 0)}`}
          </span>
        </div>
      </div>

      <div className="rounded-md border border-slate-200 bg-white/95 shadow-inner">
        <div className="w-full px-1.5 py-1">
          <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-1">
            <div className="flex items-end pb-0 text-[10px] font-medium uppercase tracking-wider text-slate-800">Session</div>
            <div className="relative grid grid-cols-12 border-b border-slate-300 pb-0.5">
              {ticks.map(hour => (
                <div key={hour} className="text-left text-[10px] font-normal font-mono tabular-nums text-slate-800">{formatAxisTime(hour, region, now)}</div>
              ))}
            </div>
            {states.map(({ session, active, clock, remainingSeconds, progress, window }) => {
              const left = window.start / 24 * 100;
              const width = (session.close - session.open) / 24 * 100;
              const segments = window.wraps
                ? [{ left, width: 100 - left }, { left: 0, width: window.end / 24 * 100 }]
                : [{ left, width }];
              return (
                <React.Fragment key={session.name}>
                  <div className="flex min-w-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-slate-900">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-emerald-300 shadow-[0_0_7px_rgba(110,231,183,.8)]' : 'bg-slate-400'}`} />
                    <span className="whitespace-nowrap text-xs font-medium text-slate-900">{session.name}</span>
                    <span className="ml-auto font-mono text-[10px] font-normal tabular-nums text-slate-900">{clock}</span>
                  </div>
                  <div className="relative h-5 border-b border-slate-200 bg-[linear-gradient(to_right,rgba(100,116,139,.18)_1px,transparent_1px)]" style={{ backgroundSize: '8.333333% 100%' }}>
                    {segments.map((segment, index) => (
                      <div key={index} className={`absolute top-1 h-3 overflow-hidden rounded-sm border shadow-sm ${active ? 'border-emerald-500/70 bg-emerald-100 shadow-emerald-400/10' : 'border-sky-400/60 bg-sky-100'}`} style={{ left: `${segment.left}%`, width: `${segment.width}%` }}>
                        {active && index === 0 && <div className="h-full rounded-sm bg-emerald-400/70" style={{ width: `${progress}%` }} />}
                      </div>
                    ))}
                    <div className="absolute -top-1 bottom-0 z-10 w-px bg-sky-700 shadow-[0_0_5px_rgba(14,116,144,.35)]" style={{ left: `${currentHour / 24 * 100}%` }} />
                  </div>
                  <div className="col-span-2 -mt-0.5 flex justify-end text-[9px] font-normal text-slate-800">
                    {active ? <span className="font-normal text-slate-800">OPEN · closes in {countdown(remainingSeconds)}</span> : <span>CLOSED · opens in {countdown(remainingSeconds)}</span>}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          <div className="mt-0.5 flex items-center justify-between text-[8px] font-normal text-slate-800">
            <span>00:00</span><span>12:00</span><span>24:00</span>
            <span className="font-normal text-slate-800">All times: {regionLabel}</span>
          </div>
        </div>
      </div>


    </section>
    <section aria-label="Top 50 forex, crypto and metals markets" className="w-1/2 min-w-0 flex-1 rounded-lg border border-slate-200 bg-[#F7FAFE] px-2 py-1 text-slate-800 shadow-sm">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
        <span className="text-xs font-medium uppercase tracking-[0.04em] text-slate-800">Top 50 Markets</span>
        <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${mt5FeedLive || publicFeedLive ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : publicFeedError ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-amber-300 bg-amber-50 text-amber-800'}`}>
          {mt5FeedLive ? (publicFeedLive ? 'BROKER + PUBLIC FEEDS' : 'BROKER FEED LIVE') : publicFeedLive ? 'PUBLIC FEED LIVE' : publicFeedError ? 'PUBLIC FEED OFFLINE' : 'CONNECTING PUBLIC FEED'}
        </span>
      </div>
      <label className="mb-1 flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1.5">
        <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <input
          type="search"
          value={marketSearch}
          onChange={event => setMarketSearch(event.target.value)}
          placeholder="Search pair (e.g. EURUSD, BTCUSD, XAUUSD)"
          aria-label="Search forex, crypto and metals pairs"
          className="w-full min-w-0 bg-transparent text-[11px] text-slate-900 outline-none placeholder:text-slate-400"
        />
        {marketSearch && <button type="button" onClick={() => setMarketSearch('')} className="shrink-0 text-[10px] font-semibold text-slate-500 hover:text-slate-900">Clear</button>}
      </label>
      <div className="max-h-56 space-y-1 overflow-y-auto overscroll-contain pr-0.5">
        {marketGroups.map(category => {
          const searchTerm = marketSearch.trim().toLowerCase();
          const items = liveMarketRows.filter(item => item.category === category &&
            (item.symbol.toLowerCase().includes(searchTerm) || (MARKET_NAMES[item.symbol] || '').toLowerCase().includes(searchTerm)));
          return (
            <div key={category}>
              <div className="sticky top-0 z-10 border-b border-slate-200 bg-[#F7FAFE] px-0.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">{category} · {items.length}</div>
              <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                {items.map(({ symbol, quote, isPublic }) => {
                  const digits = symbol.includes('JPY') ? 3 : symbol.startsWith('XAU') || symbol.startsWith('XAG') || symbol === 'GOLD' ? 2 : 5;
                  const change = quote?.change24h;
                  const publicQuote = isPublic ? quote as PublicMarketQuote | undefined : undefined;
                  const quoteIsStale = Boolean(publicQuote?.stale);
                  const positive = typeof change === 'number' && change > 0;
                  const negative = typeof change === 'number' && change < 0;
                  return (
                    <div key={symbol} className="min-w-0 rounded border border-slate-200 bg-white px-1.5 py-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[10px] font-bold text-slate-900">{symbol}</span>
                        <span className={`shrink-0 text-[9px] font-semibold ${positive ? 'text-emerald-700' : negative ? 'text-rose-700' : 'text-slate-500'}`}>
                          {typeof change === 'number' && !(isPublic && publicQuote?.marketState === 'closed') ? `${change > 0 ? '+' : ''}${change.toFixed(2)}%` : '—'}
                        </span>
                      </div>
                      <div className="truncate text-[8px] leading-tight text-slate-500" title={MARKET_NAMES[symbol] || symbol}>{MARKET_NAMES[symbol] || symbol}</div>
                      {quote ? (
                        <>
                          <div className="mt-0.5 flex justify-between gap-1 font-mono text-[9px] tabular-nums text-slate-700">
                            <span>{quote.bid.toFixed(digits)}</span><span>{quote.ask.toFixed(digits)}</span>
                          </div>
                          <div className={`mt-0.5 flex items-center justify-between gap-1 text-[8px] ${quoteIsStale ? 'text-amber-700' : 'text-slate-400'}`}>
                            <span>{isPublic ? (quoteIsStale ? 'PUBLIC · STALE' : publicQuote?.marketState === 'closed' ? 'PUBLIC · CLOSED' : 'PUBLIC · LIVE') : 'BROKER'}</span>
                            <span>{publicQuote && publicQuote.quoteAgeSeconds !== null ? `${publicQuote.quoteAgeSeconds}s ago` : ''}</span>
                          </div>
                        </>
                      ) : <div className="mt-0.5 text-[9px] text-slate-500">No live quote</div>}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {!liveMarketRows.some(item => item.symbol.toLowerCase().includes(marketSearch.trim().toLowerCase()) || (MARKET_NAMES[item.symbol] || '').toLowerCase().includes(marketSearch.trim().toLowerCase())) && (
          <div className="rounded border border-dashed border-slate-300 bg-white px-2 py-3 text-center text-[10px] text-slate-500">No matching pair found.</div>
        )}
      </div>
      <div className="mt-1 text-[9px] text-slate-500">Public quotes refresh every 10 seconds; broker quotes take priority. Public data is indicative, not an execution price.</div>
    </section>
    </div>
    </div>
  );
};
