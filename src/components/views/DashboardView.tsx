import React from 'react';
import { useTrading } from '../../context/TradingContext';
import {
  Wallet,
  TrendingUp,
  Layers,
  ShieldCheck,
  Activity,
  DollarSign,
  Plus,
  ArrowUpRight,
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

export const DashboardView: React.FC = () => {
  const { account, positions, strategies, marketPrices, tradeHistory, setActiveTab, mt5FeedLive } =
    useTrading();

  const accountReady = mt5FeedLive && account.login !== 'No Terminal';
  const activeStrategiesCount = strategies.filter((s) => s.state.includes('Running')).length;
  const totalOpenProfit = positions.reduce((acc, p) => acc + p.profit, 0);
  const realizedToday = tradeHistory.reduce((acc, t) => acc + t.pnl, 0);




  return (
    <div className="space-y-8">
      <PageHeader
        title="Welcome back"
        description={`${account.login} · ${account.server} · ${account.environment} environment · Leverage ${account.leverage}`}
        actions={
          <>
            <button
              type="button"
              onClick={() => setActiveTab('live_trading')}
              className={btnSecondary}
            >
              Order Ticket
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('strategy_builder')}
              className={btnPrimary}
            >
              <Plus className="w-4 h-4" />
              <span>New Strategy</span>
            </button>
          </>
        }
      />

      {/* 6 Institutional Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiCard
          label="Balance"
          value={accountReady ? `${account.currency} ${account.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
          subtext={accountReady ? `Account currency · ${account.currency}` : 'No authenticated broker account'}
          icon={<Wallet className="w-4 h-4" />}
        />
        <KpiCard
          label="Equity"
          value={accountReady ? `${account.currency} ${account.equity.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
          subtext={accountReady ? `Used margin ${account.currency} ${account.margin.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : 'No authenticated account snapshot'}
          icon={<DollarSign className="w-4 h-4" />}
        />
        <KpiCard
          label="Free Margin"
          value={accountReady ? `${account.currency} ${account.freeMargin.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
          subtext={accountReady ? "Verified open-risk calculation unavailable" : "No authenticated account snapshot"}
          icon={<ShieldCheck className="w-4 h-4" />}
        />
        <KpiCard
          label="Floating P/L"
          value={accountReady ? `${account.currency} ${totalOpenProfit >= 0 ? '+' : '-'}${Math.abs(totalOpenProfit).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
          subtext={accountReady ? `${positions.length} open ${positions.length === 1 ? 'position' : 'positions'}` : 'No authenticated position snapshot'}
          valueClassName={
            accountReady && totalOpenProfit >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : accountReady ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
          }
          icon={<Activity className="w-4 h-4" />}
        />
        <KpiCard
          label="Realized P/L"
          value={tradeHistory.length > 0 ? `${account.currency} ${realizedToday >= 0 ? '+' : '-'}${Math.abs(realizedToday).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
          subtext={tradeHistory.length > 0 ? `${tradeHistory.length} closed trades recorded` : 'No broker trade history available'}
          valueClassName={
            tradeHistory.length > 0 && realizedToday >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : tradeHistory.length > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
          }
          icon={<TrendingUp className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Strategies"
          value={`${activeStrategiesCount} / ${strategies.length}`}
          subtext={activeStrategiesCount > 0 ? 'Automated execution running' : 'All strategies idle'}
          icon={<Layers className="w-4 h-4" />}
        />
      </div>

      {/* Equity Curve + Live Market Watch */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 flex flex-col" padding="lg">
          <div className="mb-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Equity Curve</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Historical account valuations will appear after a verified broker history feed is available.
            </p>
          </div>
          <div className="h-72 w-full flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-[#1C293B]">
            <div className="text-center px-6">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No verified equity history</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">No sample curve or estimated account values are displayed.</p>
            </div>
          </div>
        </Card>

        {/* Market Watch */}
        <Card padding="none" className="flex flex-col overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1C293B] flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Market Watch
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Authenticated MT5 bid/ask quotes
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('charts')}
              className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Charts</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1C293B] flex-1">
            {marketPrices.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {mt5FeedLive ? 'No symbol quotes received from MT5.' : 'Market feed offline — connect an authenticated MT5 terminal.'}
              </div>
            ) : marketPrices.map((item) => (
              <button
                key={item.symbol}
                type="button"
                onClick={() => setActiveTab('live_trading')}
                className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-[#1C293B]/40 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{item.symbol}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.category} · Spread {item.spread}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Bid {item.bid}</div>
                </div>
                <div className="text-right shrink-0 pl-3">
                  <div className="text-sm font-mono font-medium tabular-nums text-slate-900 dark:text-white">{item.ask}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Ask</div>
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* Open Positions Table */}
      <Card padding="none" className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1C293B] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Open Positions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {positions.length} active market {positions.length === 1 ? 'exposure' : 'exposures'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('open_positions')}
            className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap cursor-pointer"
          >
            Manage all
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                <th className={tableHeaderCell}>ID</th>
                <th className={tableHeaderCell}>Symbol</th>
                <th className={tableHeaderCell}>Side</th>
                <th className={`${tableHeaderCell} text-right`}>Volume</th>
                <th className={`${tableHeaderCell} text-right`}>Entry</th>
                <th className={`${tableHeaderCell} text-right`}>Current</th>
                <th className={`${tableHeaderCell} text-right`}>Floating P/L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
              {positions.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    No open positions.
                  </td>
                </tr>
              ) : (
                positions.map((p) => (
                  <tr
                    key={p.id}
                    className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35 transition-colors"
                  >
                    <td className={`${tableCell} font-mono tabular-nums text-slate-500 dark:text-slate-400`}>
                      {p.id}
                    </td>
                    <td className={`${tableCell} font-semibold text-slate-900 dark:text-white`}>
                      {p.symbol}
                    </td>
                    <td className={tableCell}>
                      <span
                        className={`font-semibold text-xs ${
                          p.type === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {p.type}
                      </span>
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums`}>
                      {p.volume.toFixed(2)}
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums`}>
                      {p.openPrice}
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums`}>
                      {p.currentPrice}
                    </td>
                    <td
                      className={`${tableCell} text-right font-mono tabular-nums font-semibold ${
                        p.profit >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {p.profit >= 0 ? '+' : '-'}${Math.abs(p.profit).toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
