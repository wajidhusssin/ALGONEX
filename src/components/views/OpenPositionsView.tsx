import React from 'react';
import { useTrading } from '../../context/TradingContext';
import { Activity } from 'lucide-react';
import {
  Card,
  EmptyState,
  KpiCard,
  PageHeader,
  btnDanger,
  btnPrimary,
  tableCell,
  tableHeaderCell,
} from '../ui';

export const OpenPositionsView: React.FC = () => {
  const { positions, closePosition, setActiveTab } = useTrading();
  const floatingTotal = positions.reduce((acc, p) => acc + p.profit, 0);
  const totalVolume = positions.reduce((acc, p) => acc + p.volume, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Open Positions"
        description="Monitor active trades, stop-loss protection, and unrealized profit and loss."
        actions={
          <button
            type="button"
            onClick={() => setActiveTab('live_trading')}
            className={btnPrimary}
          >
            New Order
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Active Positions" value={`${positions.length}`} />
        <KpiCard label="Total Volume" value={`${totalVolume.toFixed(2)} lots`} />
        <KpiCard
          label="Floating P/L"
          value={`${floatingTotal >= 0 ? '+' : '-'}$${Math.abs(floatingTotal).toFixed(2)}`}
          trend={floatingTotal >= 0 ? 'positive' : 'negative'}
          valueClassName={
            floatingTotal >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-red-600 dark:text-red-400'
          }
        />
      </div>

      <Card padding="none" className="overflow-hidden">
        {positions.length === 0 ? (
          <EmptyState
            icon={<Activity className="w-5 h-5" />}
            title="No open positions"
            description="Submit an order in Live Trading or start a strategy to see active positions here."
            action={
              <button
                type="button"
                onClick={() => setActiveTab('live_trading')}
                className={btnPrimary}
              >
                Open Order Ticket
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                  <th className={tableHeaderCell}>ID</th>
                  <th className={tableHeaderCell}>Symbol</th>
                  <th className={tableHeaderCell}>Side</th>
                  <th className={`${tableHeaderCell} text-right`}>Volume</th>
                  <th className={`${tableHeaderCell} text-right`}>Open</th>
                  <th className={`${tableHeaderCell} text-right`}>Current</th>
                  <th className={`${tableHeaderCell} text-right`}>Stop Loss</th>
                  <th className={`${tableHeaderCell} text-right`}>Take Profit</th>
                  <th className={`${tableHeaderCell} text-right`}>P/L</th>
                  <th className={`${tableHeaderCell} text-right`}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
                {positions.map((p) => (
                  <tr
                    key={p.id}
                    className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35 transition-colors"
                  >
                    <td className={`${tableCell} font-mono text-slate-500 dark:text-slate-400`}>
                      {p.id}
                    </td>
                    <td className={`${tableCell} font-semibold text-slate-900 dark:text-white`}>
                      {p.symbol}
                    </td>
                    <td className={tableCell}>
                      <span
                        className={`text-xs font-semibold ${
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
                    <td className={`${tableCell} text-right font-mono tabular-nums text-slate-500`}>
                      {p.sl}
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums text-slate-500`}>
                      {p.tp}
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
                    <td className={`${tableCell} text-right`}>
                      <button
                        type="button"
                        onClick={() => closePosition(p.id)}
                        className={`${btnDanger} h-8 px-3 text-xs`}
                      >
                        Close
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
