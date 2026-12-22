import React, { useEffect, useMemo, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import {
  Wallet,
  DollarSign,
  ShieldCheck,
  Activity,
  TrendingUp,
  Layers,
  Plus,
  ArrowUpRight,
  WifiOff,
  Radio
} from 'lucide-react';
import {
  Card,
  KpiCard,
  PageHeader,
  btnPrimary,
  btnSecondary,
  tableCell,
  tableHeaderCell,
} from '../ui';

type DashboardNewsItem = { title: string; link: string; source: string; publishedAt: string; summary: string };
type DashboardNewsResponse = { items?: DashboardNewsItem[] };

const HOT_NEWS_TERMS = /rate decision|interest rate|inflation|consumer price|cpi|employment|payroll|unemployment|recession|gdp|monetary policy|emergency|financial stability|banking crisis|sanction|default/i;

const LiveNewsMarquee: React.FC = () => {
  const { setActiveTab } = useTrading();
  const [items, setItems] = useState<DashboardNewsItem[]>([]);
  const [feedState, setFeedState] = useState<'loading' | 'live' | 'offline'>('loading');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch('/api/market-intelligence/news', { cache: 'no-store' });
        if (!response.ok) throw new Error('News feed unavailable');
        const payload = await response.json() as DashboardNewsResponse;
        if (!active) return;
        const valid = (Array.isArray(payload.items) ? payload.items : [])
          .filter((item) => item && item.title && /^https?:\/\//i.test(item.link || ''))
          .slice(0, 20);
        setItems(valid);
        setFeedState(valid.length ? 'live' : 'offline');
      } catch {
        if (active) setFeedState('offline');
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 120000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const classified = useMemo(() => items.map((item) => ({
    ...item,
    level: HOT_NEWS_TERMS.test(item.title + ' ' + (item.summary || '')) ? 'HOT' as const : 'MEDIUM' as const
  })), [items]);
  const tickerItems = classified.length > 1 ? [...classified, ...classified] : classified;

  return (
    <section aria-label="Live market news ticker" className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#111A29] shadow-sm">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 dark:border-[#29364A]">
        <span className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-slate-900 dark:text-white whitespace-nowrap">
          <span className={feedState === 'live' ? 'h-2 w-2 rounded-full bg-emerald-500 animate-pulse' : 'h-2 w-2 rounded-full bg-slate-400'} />
          MARKET NEWS
        </span>
        <span className="text-[10px] text-slate-500 dark:text-slate-400">{feedState === 'live' ? 'LIVE · official central-bank feeds · refreshes every 2 min' : feedState === 'loading' ? 'Connecting to official news feeds…' : 'Official news feed currently unavailable'}</span>
        <button type="button" onClick={() => setActiveTab('market_intelligence')} className="ml-auto text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap hover:underline">View all news →</button>
      </div>
      {classified.length ? (
        <div className="news-marquee-viewport py-3">
          <div className="news-marquee-track">
            {tickerItems.map((item, index) => (
              <a key={item.link + '-' + index} href={item.link} target="_blank" rel="noreferrer" className="inline-flex max-w-[520px] shrink-0 items-center gap-2 px-4 text-xs text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400" title={item.title}>
                <span className={item.level === 'HOT' ? 'rounded px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300' : 'rounded px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'}>{item.level}</span>
                <span className="truncate font-semibold">{item.title}</span>
                <span className="text-slate-400 whitespace-nowrap">· {item.source}</span>
              </a>
            ))}
          </div>
        </div>
      ) : (
        <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400">{feedState === 'loading' ? 'Loading headlines…' : 'No verified headlines are available right now. No placeholder news is shown.'}</div>
      )}
      <div className="flex flex-wrap items-center gap-4 px-4 pb-3 text-[10px] text-slate-500 dark:text-slate-400">
        <span><b className="text-red-600 dark:text-red-400">HOT</b> · major policy, rates or economic risk keywords</span>
        <span><b className="text-amber-600 dark:text-amber-400">MEDIUM</b> · other official headlines</span>
        <span>Priority labels are automated headline screening, not an official impact rating.</span>
      </div>
    </section>
  );
};

export const DashboardView: React.FC = () => {
  const {
    account,
    positions,
    strategies,
    marketPrices,
    tradeHistory,
    setActiveTab,
    mt5FeedLive,
    mt5Error
  } = useTrading();

  // Dashboard figures are shown only while an authenticated MT5 terminal is live.
  const accountReady = mt5FeedLive && account.login !== 'No Terminal';
  const visiblePositions = accountReady ? positions : [];
  const visibleQuotes = accountReady ? marketPrices : [];
  const visibleHistory = accountReady ? tradeHistory : [];
  const activeStrategiesCount = strategies.filter((s) => s.state.includes('Running')).length;
  const totalOpenProfit = visiblePositions.reduce((sum, position) => sum + position.profit, 0);
  const realizedTotal = visibleHistory.reduce((sum, trade) => sum + trade.pnl, 0);
  const money = (value: number) =>
    `${account.currency} ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="mx-auto w-full space-y-5 lg:space-y-6">
      <PageHeader
        title="Overview"
        description="Verified account activity and platform status"
        actions={
          <>
            <button type="button" onClick={() => setActiveTab('live_trading')} className={btnSecondary}>
              Order Ticket
            </button>
            <button type="button" onClick={() => setActiveTab('strategy_builder')} className={btnPrimary}>
              <Plus className="w-4 h-4" />
              <span>New Strategy</span>
            </button>
          </>
        }
      />

      <LiveNewsMarquee />

      <Card padding="lg" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className={`rounded-lg p-2 ${accountReady ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
            {accountReady ? <Radio className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              {accountReady ? 'Broker terminal connected' : 'No authenticated terminal'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {accountReady
                ? `${account.login} · ${account.server} · ${account.environment}`
                : mt5Error || 'Connect an MT5 DEMO terminal to load verified account data.'}
            </div>
          </div>
        </div>
        <button type="button" onClick={() => setActiveTab('broker_connections')} className="text-sm font-medium text-emerald-600 hover:underline">
          Manage broker connections <ArrowUpRight className="inline w-3.5 h-3.5" />
        </button>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-3 lg:gap-4">
        <KpiCard label="Balance" value={accountReady ? money(account.balance) : '—'} subtext={accountReady ? `Verified ${account.currency} account balance` : 'Waiting for broker snapshot'} icon={<Wallet className="w-4 h-4" />} />
        <KpiCard label="Equity" value={accountReady ? money(account.equity) : '—'} subtext={accountReady ? 'Live broker account equity' : 'Unavailable while disconnected'} icon={<DollarSign className="w-4 h-4" />} />
        <KpiCard label="Free Margin" value={accountReady ? money(account.freeMargin) : '—'} subtext={accountReady ? `Used margin: ${money(account.margin)}` : 'Unavailable while disconnected'} icon={<ShieldCheck className="w-4 h-4" />} />
        <KpiCard label="Floating P/L" value={accountReady ? money(totalOpenProfit) : '—'} subtext={accountReady ? `${visiblePositions.length} broker positions` : 'No live position snapshot'} icon={<Activity className="w-4 h-4" />} />
        <KpiCard label="Realized P/L" value={accountReady && visibleHistory.length ? money(realizedTotal) : '—'} subtext={accountReady && visibleHistory.length ? `${visibleHistory.length} broker history records` : 'No verified broker history'} icon={<TrendingUp className="w-4 h-4" />} />
        <KpiCard label="Strategies" value={`${activeStrategiesCount} running / ${strategies.length} saved`} subtext="Strategy status only; no simulated performance" icon={<Layers className="w-4 h-4" />} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 lg:gap-5">
        <Card padding="lg" className="xl:col-span-2">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Account history</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">A performance chart will appear when verified broker history is available.</p>
          </div>
          <div className="min-h-64 rounded-lg border border-dashed border-slate-200 dark:border-[#1C293B] flex items-center justify-center text-center p-6">
            <div>
              <TrendingUp className="w-7 h-7 mx-auto mb-3 text-slate-400" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No verified account history</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">No sample curve, estimated balance or placeholder scale is displayed.</p>
            </div>
          </div>
        </Card>

        <Card padding="none" className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1C293B] flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Market Watch</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Authenticated broker quotes only</p>
            </div>
            <button type="button" onClick={() => setActiveTab('charts')} className="text-xs font-medium text-emerald-600 hover:underline">
              Charts <ArrowUpRight className="inline w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1C293B]">
            {visibleQuotes.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <WifiOff className="w-6 h-6 mx-auto mb-2 text-slate-400" />
                <p className="text-sm text-slate-600 dark:text-slate-300">Market feed unavailable</p>
                <p className="text-xs text-slate-500 mt-1">Connect a terminal to receive broker bid/ask prices.</p>
              </div>
            ) : visibleQuotes.map((quote) => (
              <button key={quote.symbol} type="button" onClick={() => setActiveTab('charts')} className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-[#1C293B]/40">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{quote.symbol}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{quote.category} · Spread {quote.spread}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Bid {quote.bid}</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-mono font-medium text-slate-900 dark:text-white">{quote.ask}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Ask</div>
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>

      <Card padding="none" className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1C293B] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Open Positions</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{visiblePositions.length} verified open positions</p>
          </div>
          <button type="button" onClick={() => setActiveTab('open_positions')} className="text-xs font-medium text-emerald-600 hover:underline">Manage all</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead><tr className="border-b border-slate-200 dark:border-[#1C293B]">
              <th className={tableHeaderCell}>Ticket</th>
              <th className={tableHeaderCell}>Symbol</th>
              <th className={tableHeaderCell}>Side</th>
              <th className={`${tableHeaderCell} text-right`}>Volume</th>
              <th className={`${tableHeaderCell} text-right`}>Entry</th>
              <th className={`${tableHeaderCell} text-right`}>Current</th>
              <th className={`${tableHeaderCell} text-right`}>Floating P/L</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
              {visiblePositions.length === 0 ? (
                <tr><td colSpan={7} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  {accountReady ? 'No open broker positions.' : 'Positions will appear after an authenticated terminal connects.'}
                </td></tr>
              ) : visiblePositions.map((position) => (
                <tr key={position.id}>
                  <td className={tableCell}>{position.id}</td>
                  <td className={tableCell}>{position.symbol}</td>
                  <td className={tableCell}>{position.type}</td>
                  <td className={`${tableCell} text-right`}>{position.volume.toFixed(2)}</td>
                  <td className={`${tableCell} text-right`}>{position.openPrice}</td>
                  <td className={`${tableCell} text-right`}>{position.currentPrice}</td>
                  <td className={`${tableCell} text-right`}>{money(position.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <span>Risk policy: maximum combined open risk is capped at 2.0% per account.</span>
        <span>Current open-risk calculation: unavailable until broker positions and stop-loss data are verified.</span>
      </div>
    </div>
  );
};
