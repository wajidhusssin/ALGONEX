import React from 'react';
import { useTrading } from '../../context/TradingContext';
import { ListOrdered } from 'lucide-react';
import {
  Card,
  EmptyState,
  PageHeader,
  btnDanger,
  btnSecondary,
  tableCell,
  tableHeaderCell,
} from '../ui';

export const OrdersView: React.FC = () => {
  const { orders, cancelOrder, setActiveTab } = useTrading();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Orders"
        description="Review and cancel pending limit and stop orders awaiting execution."
        actions={
          <button
            type="button"
            onClick={() => setActiveTab('live_trading')}
            className={btnSecondary}
          >
            Place Order
          </button>
        }
      />

      <Card padding="none" className="overflow-hidden">
        {orders.length === 0 ? (
          <EmptyState
            icon={<ListOrdered className="w-5 h-5" />}
            title="No pending orders"
            description="Pending limit and stop orders will appear here until filled or cancelled."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                  <th className={tableHeaderCell}>Order ID</th>
                  <th className={tableHeaderCell}>Symbol</th>
                  <th className={tableHeaderCell}>Type</th>
                  <th className={`${tableHeaderCell} text-right`}>Volume</th>
                  <th className={`${tableHeaderCell} text-right`}>Target Price</th>
                  <th className={`${tableHeaderCell} text-right`}>Stop Loss</th>
                  <th className={`${tableHeaderCell} text-right`}>Take Profit</th>
                  <th className={tableHeaderCell}>Status</th>
                  <th className={`${tableHeaderCell} text-right`}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
                {orders.map((o) => (
                  <tr
                    key={o.id}
                    className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35 transition-colors"
                  >
                    <td className={`${tableCell} font-mono text-slate-500 dark:text-slate-400`}>
                      {o.id}
                    </td>
                    <td className={`${tableCell} font-semibold text-slate-900 dark:text-white`}>
                      {o.symbol}
                    </td>
                    <td className={`${tableCell} text-blue-600 dark:text-blue-400 font-medium`}>
                      {o.type.replace('_', ' ')}
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums`}>
                      {o.volume.toFixed(2)}
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums`}>{o.price}</td>
                    <td className={`${tableCell} text-right font-mono tabular-nums text-slate-500`}>
                      {o.sl}
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums text-slate-500`}>
                      {o.tp}
                    </td>
                    <td className={`${tableCell} text-amber-600 dark:text-amber-400 font-medium`}>
                      {o.status}
                    </td>
                    <td className={`${tableCell} text-right`}>
                      <button
                        type="button"
                        onClick={() => cancelOrder(o.id)}
                        className={`${btnDanger} h-8 px-3 text-xs`}
                      >
                        Cancel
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
