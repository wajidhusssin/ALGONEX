import React, { useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { Order, Position, TradeRecord } from '../../types/trading';

interface BottomTradingPanelProps {
  positions: Position[];
  orders: Order[];
  tradeHistory: TradeRecord[];
  onClosePosition: (id: string) => void;
  onCancelOrder: (id: string) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  isLiveConnected: boolean;
}

type TabKey = 'positions' | 'orders' | 'closed';

export const BottomTradingPanel: React.FC<BottomTradingPanelProps> = ({
  positions,
  orders,
  tradeHistory,
  onClosePosition,
  onCancelOrder,
  collapsed,
  onToggleCollapse,
  isLiveConnected,
}) => {
  const [activeTab, setActiveTab] = useState<TabKey>('positions');
  const pendingOrders = orders.filter((o) => o.status === 'PENDING');

  const floatingPnl = positions.reduce((sum, p) => sum + p.profit, 0);

  return (
    <section
      aria-label="Chart trading terminal panel"
      className="border-t border-[#E2E8F0] dark:border-[#1C293B] bg-white dark:bg-[#0A101C] shrink-0"
    >
      <div className="flex items-center justify-between px-3 h-8 border-b border-[#E2E8F0] dark:border-[#1C293B] bg-[#F8FAFC] dark:bg-[#0F172A]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              { key: 'positions', label: `Open Positions (${positions.length})` },
              { key: 'orders', label: `Pending Orders (${pendingOrders.length})` },
              { key: 'closed', label: `Closed Trades (${tradeHistory.length})` },
            ] as Array<{ key: TabKey; label: string }>
          ).map((tab) => {
            const active = activeTab === tab.key && !collapsed;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  if (collapsed) onToggleCollapse();
                }}
                className={`px-2.5 h-6 rounded text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#151F30] text-[#059669] dark:text-[#10B981] border border-[#E2E8F0] dark:border-[#2A3B52]'
                    : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {!isLiveConnected && (
            <span className="hidden sm:inline text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
              Disconnected — No live broker positions
            </span>
          )}
          <span
            className={`text-[11px] font-mono tabular-nums font-semibold ${
              floatingPnl > 0
                ? 'text-[#059669] dark:text-[#10B981]'
                : floatingPnl < 0
                ? 'text-[#EF4444]'
                : 'text-[#475569] dark:text-[#94A3B8]'
            }`}
          >
            Floating: {floatingPnl >= 0 ? '+' : ''}
            {floatingPnl.toFixed(2)}
          </span>
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand bottom panel' : 'Collapse bottom panel'}
            className="p-1 rounded text-[#475569] dark:text-[#94A3B8] hover:bg-white dark:hover:bg-[#1C293B]"
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="h-40 overflow-auto">
          {activeTab === 'positions' && (
            positions.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#64748B] dark:text-[#94A3B8] px-4 text-center">
                No open positions synchronized from the active broker account.
              </div>
            ) : (
              <table className="w-full text-xs text-left border-collapse min-w-[680px]">
                <thead className="sticky top-0 bg-[#F8FAFC] dark:bg-[#0F172A] text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] border-b border-[#E2E8F0] dark:border-[#1C293B]">
                  <tr>
                    <th className="px-3 py-1.5 font-semibold">Symbol</th>
                    <th className="px-3 py-1.5 font-semibold">Side</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Volume</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Open</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Current</th>
                    <th className="px-3 py-1.5 font-semibold text-right">SL</th>
                    <th className="px-3 py-1.5 font-semibold text-right">TP</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Profit</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1C293B] font-mono tabular-nums">
                  {positions.map((pos) => (
                    <tr key={pos.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#151F30]">
                      <td className="px-3 py-1.5 font-sans font-semibold text-[#0F172A] dark:text-white">{pos.symbol}</td>
                      <td className={`px-3 py-1.5 font-sans font-semibold ${pos.type === 'BUY' ? 'text-[#059669] dark:text-[#10B981]' : 'text-[#EF4444]'}`}>
                        {pos.type}
                      </td>
                      <td className="px-3 py-1.5 text-right text-[#0F172A] dark:text-[#F8FAFC]">{pos.volume.toFixed(2)}</td>
                      <td className="px-3 py-1.5 text-right text-[#475569] dark:text-[#94A3B8]">{pos.openPrice}</td>
                      <td className="px-3 py-1.5 text-right text-[#0F172A] dark:text-[#F8FAFC]">{pos.currentPrice}</td>
                      <td className="px-3 py-1.5 text-right text-[#475569] dark:text-[#94A3B8]">{pos.sl || '—'}</td>
                      <td className="px-3 py-1.5 text-right text-[#475569] dark:text-[#94A3B8]">{pos.tp || '—'}</td>
                      <td className={`px-3 py-1.5 text-right font-semibold ${pos.profit >= 0 ? 'text-[#059669] dark:text-[#10B981]' : 'text-[#EF4444]'}`}>
                        {pos.profit >= 0 ? '+' : ''}{pos.profit.toFixed(2)}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => onClosePosition(pos.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E2E8F0] dark:border-[#2A3B52] font-sans text-[11px] text-[#475569] dark:text-[#94A3B8] hover:text-[#EF4444] hover:border-red-300"
                        >
                          <X className="w-3 h-3" /> Close
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {activeTab === 'orders' && (
            pendingOrders.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#64748B] dark:text-[#94A3B8] px-4 text-center">
                No pending limit or stop orders on this account.
              </div>
            ) : (
              <table className="w-full text-xs text-left border-collapse min-w-[640px]">
                <thead className="sticky top-0 bg-[#F8FAFC] dark:bg-[#0F172A] text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] border-b border-[#E2E8F0] dark:border-[#1C293B]">
                  <tr>
                    <th className="px-3 py-1.5 font-semibold">Symbol</th>
                    <th className="px-3 py-1.5 font-semibold">Type</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Volume</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Price</th>
                    <th className="px-3 py-1.5 font-semibold text-right">SL</th>
                    <th className="px-3 py-1.5 font-semibold text-right">TP</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1C293B] font-mono tabular-nums">
                  {pendingOrders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#151F30]">
                      <td className="px-3 py-1.5 font-sans font-semibold text-[#0F172A] dark:text-white">{ord.symbol}</td>
                      <td className="px-3 py-1.5 font-sans text-[#475569] dark:text-[#94A3B8]">{ord.type}</td>
                      <td className="px-3 py-1.5 text-right">{ord.volume.toFixed(2)}</td>
                      <td className="px-3 py-1.5 text-right">{ord.price}</td>
                      <td className="px-3 py-1.5 text-right text-[#475569] dark:text-[#94A3B8]">{ord.sl || '—'}</td>
                      <td className="px-3 py-1.5 text-right text-[#475569] dark:text-[#94A3B8]">{ord.tp || '—'}</td>
                      <td className="px-3 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => onCancelOrder(ord.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E2E8F0] dark:border-[#2A3B52] font-sans text-[11px] text-[#475569] dark:text-[#94A3B8] hover:text-[#EF4444]"
                        >
                          Cancel
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {activeTab === 'closed' && (
            tradeHistory.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#64748B] dark:text-[#94A3B8] px-4 text-center">
                No closed trades recorded yet.
              </div>
            ) : (
              <table className="w-full text-xs text-left border-collapse min-w-[680px]">
                <thead className="sticky top-0 bg-[#F8FAFC] dark:bg-[#0F172A] text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] border-b border-[#E2E8F0] dark:border-[#1C293B]">
                  <tr>
                    <th className="px-3 py-1.5 font-semibold">Symbol</th>
                    <th className="px-3 py-1.5 font-semibold">Side</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Volume</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Entry</th>
                    <th className="px-3 py-1.5 font-semibold text-right">Exit</th>
                    <th className="px-3 py-1.5 font-semibold">Closed</th>
                    <th className="px-3 py-1.5 font-semibold text-right">PnL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1C293B] font-mono tabular-nums">
                  {tradeHistory.map((t) => (
                    <tr key={t.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#151F30]">
                      <td className="px-3 py-1.5 font-sans font-semibold text-[#0F172A] dark:text-white">{t.symbol}</td>
                      <td className={`px-3 py-1.5 font-sans font-semibold ${t.type === 'BUY' ? 'text-[#059669] dark:text-[#10B981]' : 'text-[#EF4444]'}`}>{t.type}</td>
                      <td className="px-3 py-1.5 text-right">{t.volume.toFixed(2)}</td>
                      <td className="px-3 py-1.5 text-right text-[#475569] dark:text-[#94A3B8]">{t.entryPrice}</td>
                      <td className="px-3 py-1.5 text-right text-[#475569] dark:text-[#94A3B8]">{t.exitPrice}</td>
                      <td className="px-3 py-1.5 font-sans text-[#64748B] dark:text-[#94A3B8]">{t.closeTime}</td>
                      <td className={`px-3 py-1.5 text-right font-semibold ${t.pnl >= 0 ? 'text-[#059669] dark:text-[#10B981]' : 'text-[#EF4444]'}`}>
                        {t.pnl >= 0 ? '+' : ''}{t.pnl.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
        </div>
      )}
    </section>
  );
};
