import React, { useState, useMemo } from 'react';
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
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Card,
  KpiCard,
  PageHeader,
  SegmentedControl,
  btnPrimary,
  btnSecondary,
  tableCell,
  tableHeaderCell,
} from '../ui';

type Period = '1D' | '1W' | '1M' | 'ALL';

const PERIOD_SERIES: Record<Period, { label: string; equity: number }[]> = {
  '1D': [
    { label: '08:00', equity: 49920 },
    { label: '10:00', equity: 50040 },
    { label: '12:00', equity: 49980 },
    { label: '14:00', equity: 50160 },
    { label: '16:00', equity: 50245 },
    { label: 'Now', equity: 50302 },
  ],
  '1W': [
    { label: 'Mon', equity: 48500 },
    { label: 'Tue', equity: 49100 },
    { label: 'Wed', equity: 48920 },
    { label: 'Thu', equity: 49640 },
    { label: 'Fri', equity: 50302 },
  ],
  '1M': [
    { label: 'Wk 1', equity: 46800 },
    { label: 'Wk 2', equity: 47950 },
    { label: 'Wk 3', equity: 47400 },
    { label: 'Wk 4', equity: 49120 },
    { label: 'Current', equity: 50302 },
  ],
  ALL: [
    { label: 'Jul', equity: 40000 },
    { label: 'Aug', equity: 42150 },
    { label: 'Sep', equity: 41600 },
    { label: 'Oct', equity: 44800 },
    { label: 'Nov', equity: 47900 },
    { label: 'Dec', equity: 50302 },
  ],
};

export const DashboardView: React.FC = () => {
  const { account, positions, strategies, marketPrices, tradeHistory, theme, setActiveTab } =
    useTrading();
  const [period, setPeriod] = useState<Period>('1W');

  const activeStrategiesCount = strategies.filter((s) => s.state.includes('Running')).length;
  const totalOpenProfit = positions.reduce((acc, p) => acc + p.profit, 0);
  const realizedToday = tradeHistory.reduce((acc, t) => acc + t.pnl, 0);
  const combinedRiskPct = 1.2;

  const isDark = theme === 'dark';

  const chartData = useMemo(() => {
    const base = PERIOD_SERIES[period];
    return base.map((point, idx) =>
      idx === base.length - 1 ? { ...point, equity: Math.round(account.equity) } : point
    );
  }, [period, account.equity]);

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
          value={`$${account.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          subtext={`Account currency · ${account.currency}`}
          icon={<Wallet className="w-4 h-4" />}
        />
        <KpiCard
          label="Equity"
          value={`$${account.equity.toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          subtext={`Used margin $${account.margin.toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          trend="positive"
          icon={<DollarSign className="w-4 h-4" />}
        />
        <KpiCard
          label="Free Margin"
          value={`$${account.freeMargin.toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          subtext={`${combinedRiskPct.toFixed(1)}% open risk of 2.0% ceiling`}
          icon={<ShieldCheck className="w-4 h-4" />}
        />
        <KpiCard
          label="Floating P/L"
          value={`${totalOpenProfit >= 0 ? '+' : '-'}$${Math.abs(totalOpenProfit).toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          subtext={`${positions.length} open ${positions.length === 1 ? 'position' : 'positions'}`}
          trend={totalOpenProfit >= 0 ? 'positive' : 'negative'}
          valueClassName={
            totalOpenProfit >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-red-600 dark:text-red-400'
          }
          icon={<Activity className="w-4 h-4" />}
        />
        <KpiCard
          label="Realized P/L"
          value={`${realizedToday >= 0 ? '+' : '-'}$${Math.abs(realizedToday).toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          subtext={`${tradeHistory.length} closed trades recorded`}
          trend={realizedToday >= 0 ? 'positive' : 'negative'}
          valueClassName={
            realizedToday >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-red-600 dark:text-red-400'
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Equity Curve
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Account valuation over the selected reporting period
              </p>
            </div>
            <SegmentedControl<Period>
              size="xs"
              value={period}
              onChange={setPeriod}
              options={[
                { value: '1D', label: '1D' },
                { value: '1W', label: '1W' },
                { value: '1M', label: '1M' },
                { value: 'ALL', label: 'All' },
              ]}
            />
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="cabnexaEquityFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={isDark ? 0.25 : 0.12} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? '#1C293B' : '#E2E8F0'}
                />
                <XAxis
                  dataKey="label"
                  stroke={isDark ? '#64748B' : '#94A3B8'}
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  dy={8}
                />
                <YAxis
                  stroke={isDark ? '#64748B' : '#94A3B8'}
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  domain={['auto', 'auto']}
                  width={68}
                  tickFormatter={(v) => `$${(v / 1000).toFixed(1)}k`}
                />
                <Tooltip
                  formatter={(value: any) => [
                    `$${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
                    'Equity',
                  ]}
                  contentStyle={{
                    backgroundColor: isDark ? '#151F30' : '#FFFFFF',
                    borderColor: isDark ? '#2A3B52' : '#E2E8F0',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: isDark ? '#F8FAFC' : '#0F172A',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="equity"
                  stroke={isDark ? '#10B981' : '#059669'}
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#cabnexaEquityFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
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
                Live bid/ask quotes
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
            {marketPrices.map((item) => (
              <button
                key={item.symbol}
                type="button"
                onClick={() => setActiveTab('live_trading')}
                className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-[#1C293B]/40 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {item.symbol}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {item.category} · Spread {item.spread}
                  </div>
                </div>
                <div className="text-right shrink-0 pl-3">
                  <div className="text-sm font-mono font-medium tabular-nums text-slate-900 dark:text-white">
                    {item.ask}
                  </div>
                  <div
                    className={`text-xs font-mono tabular-nums font-medium ${
                      item.change24h >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {item.change24h >= 0 ? '+' : ''}
                    {item.change24h.toFixed(2)}%
                  </div>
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
