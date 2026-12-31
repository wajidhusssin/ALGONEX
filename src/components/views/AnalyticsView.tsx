import React from 'react';
import { useTrading } from '../../context/TradingContext';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from 'recharts';
import { Card, KpiCard, PageHeader } from '../ui';

export const AnalyticsView: React.FC = () => {
  const { tradeHistory, theme } = useTrading();
  const isDark = theme === 'dark';

  const totalPnL = tradeHistory.reduce((acc, t) => acc + t.pnl, 0);
  const wins = tradeHistory.filter((t) => t.result === 'WIN');
  const losses = tradeHistory.filter((t) => t.result === 'LOSS');
  const winRate = tradeHistory.length > 0 ? (wins.length / tradeHistory.length) * 100 : 0;
  const grossProfit = wins.reduce((acc, t) => acc + Math.max(0, t.pnl), 0);
  const grossLoss = Math.abs(losses.reduce((acc, t) => acc + Math.min(0, t.pnl), 0));
  const profitFactor = grossLoss > 0 ? (grossProfit / grossLoss).toFixed(2) : grossProfit > 0 ? '∞' : '0.00';

  const strategyStats = Object.values(tradeHistory.reduce((groups, trade) => { const key = trade.strategyName || 'Unassigned strategy'; const group = groups[key] || { name: key, trades: 0, wins: 0, net: 0, grossProfit: 0, grossLoss: 0 }; group.trades += 1; group.net += trade.pnl; if (trade.pnl > 0) { group.wins += 1; group.grossProfit += trade.pnl; } if (trade.pnl < 0) group.grossLoss += Math.abs(trade.pnl); groups[key] = group; return groups; }, {} as Record<string, { name: string; trades: number; wins: number; net: number; grossProfit: number; grossLoss: number }>));

  const barData = tradeHistory.map((t) => ({
    label: t.symbol,
    pnl: t.pnl,
    id: t.id,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="Realized profit and loss distribution, win rate, and risk-adjusted metrics."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Net P/L"
          value={`${totalPnL >= 0 ? '+' : '-'}$${Math.abs(totalPnL).toFixed(2)}`}
          trend={totalPnL >= 0 ? 'positive' : 'negative'}
          valueClassName={
            totalPnL >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-red-600 dark:text-red-400'
          }
        />
        <KpiCard
          label="Win Rate"
          value={`${winRate.toFixed(1)}%`}
          subtext={`${wins.length} wins / ${losses.length} losses`}
        />
        <KpiCard label="Profit Factor" value={profitFactor} subtext="Gross profit / gross loss" />
        <KpiCard
          label="Closed Trades"
          value={`${tradeHistory.length}`}
          subtext="Included in calculation"
        />
      </div>

      <Card padding="lg" className="space-y-4">
        <div><h2 className="text-base font-semibold text-slate-900 dark:text-white">Performance by Strategy</h2><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Closed trades grouped by their recorded strategy name.</p></div>
        {strategyStats.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">No closed strategy-tagged trades are available yet. No performance is estimated or fabricated.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead><tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700"><th className="py-2 pr-3">Strategy name</th><th className="py-2 pr-3">Trades</th><th className="py-2 pr-3">Win rate</th><th className="py-2 pr-3">Net P/L</th><th className="py-2 pr-3">Profit factor</th></tr></thead><tbody>{strategyStats.map((item) => <tr key={item.name} className="border-b border-slate-100 dark:border-slate-800"><td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">{item.name}</td><td className="py-3 pr-3">{item.trades}</td><td className="py-3 pr-3">{(item.wins / item.trades * 100).toFixed(1)}%</td><td className={item.net >= 0 ? "py-3 pr-3 font-semibold text-emerald-600" : "py-3 pr-3 font-semibold text-rose-600"}>{item.net >= 0 ? "+" : "-"}${Math.abs(item.net).toFixed(2)}</td><td className="py-3 pr-3">{item.grossLoss ? (item.grossProfit / item.grossLoss).toFixed(2) : item.grossProfit ? "∞" : "—"}</td></tr>)}</tbody></table></div>}
      </Card>
      <Card padding="lg" className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            P/L by Executed Trade
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Net realized profit or loss per closed position
          </p>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
              />
              <YAxis
                stroke={isDark ? '#64748B' : '#94A3B8'}
                fontSize={12}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => `$${v}`}
              />
              <Tooltip
                formatter={(value: any) => [`$${Number(value).toFixed(2)}`, 'Net P/L']}
                contentStyle={{
                  backgroundColor: isDark ? '#151F30' : '#FFFFFF',
                  borderColor: isDark ? '#2A3B52' : '#E2E8F0',
                  borderRadius: '10px',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="pnl" radius={[6, 6, 0, 0]}>
                {barData.map((entry, idx) => (
                  <Cell
                    key={idx}
                    fill={
                      entry.pnl >= 0
                        ? isDark
                          ? '#10B981'
                          : '#059669'
                        : isDark
                        ? '#EF4444'
                        : '#DC2626'
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
};
