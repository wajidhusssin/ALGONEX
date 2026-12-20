import React, { useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Download, History, Search } from 'lucide-react';
import {
  Card,
  EmptyState,
  PageHeader,
  btnSecondary,
  inputBase,
  tableCell,
  tableHeaderCell,
} from '../ui';

export const TradeHistoryView: React.FC = () => {
  const { tradeHistory } = useTrading();
  const [search, setSearch] = useState('');

  const filtered = tradeHistory.filter(
    (t) =>
      t.symbol.toLowerCase().includes(search.toLowerCase()) ||
      t.strategyName.toLowerCase().includes(search.toLowerCase()) ||
      t.id.toLowerCase().includes(search.toLowerCase())
  );

  const handleExportCsv = () => {
    const header = 'Trade ID,Symbol,Side,Volume,Entry Price,Exit Price,Commission,Swap,PnL,Strategy\n';
    const rows = filtered
      .map(
        (t) =>
          `${t.id},${t.symbol},${t.type},${t.volume},${t.entryPrice},${t.exitPrice},${t.commission},${t.swap},${t.pnl},"${t.strategyName}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'cabnexa-trade-history.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trade History"
        description="Complete execution ledger with fees, entry and exit prices, and strategy attribution."
        actions={
          <button type="button" onClick={handleExportCsv} className={btnSecondary}>
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        }
      />

      <Card padding="none" className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1C293B] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {filtered.length} recorded {filtered.length === 1 ? 'trade' : 'trades'}
          </span>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by symbol or strategy..."
              className={`${inputBase} h-9 pl-9`}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<History className="w-5 h-5" />}
            title="No closed trades"
            description="Closed positions and executed strategy trades will be logged here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                  <th className={tableHeaderCell}>Trade ID</th>
                  <th className={tableHeaderCell}>Symbol</th>
                  <th className={tableHeaderCell}>Side</th>
                  <th className={`${tableHeaderCell} text-right`}>Volume</th>
                  <th className={`${tableHeaderCell} text-right`}>Entry</th>
                  <th className={`${tableHeaderCell} text-right`}>Exit</th>
                  <th className={tableHeaderCell}>Strategy</th>
                  <th className={`${tableHeaderCell} text-right`}>Net P/L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
                {filtered.map((t) => (
                  <tr
                    key={t.id}
                    className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35 transition-colors"
                  >
                    <td className={`${tableCell} font-mono text-slate-500 dark:text-slate-400`}>
                      {t.id}
                    </td>
                    <td className={`${tableCell} font-semibold text-slate-900 dark:text-white`}>
                      {t.symbol}
                    </td>
                    <td className={tableCell}>
                      <span
                        className={`text-xs font-semibold ${
                          t.type === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {t.type}
                      </span>
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums`}>
                      {t.volume.toFixed(2)}
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums`}>
                      {t.entryPrice}
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums`}>
                      {t.exitPrice}
                    </td>
                    <td className={`${tableCell} text-slate-600 dark:text-slate-300`}>
                      {t.strategyName}
                    </td>
                    <td
                      className={`${tableCell} text-right font-mono tabular-nums font-semibold ${
                        t.pnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {t.pnl >= 0 ? '+' : '-'}${Math.abs(t.pnl).toFixed(2)}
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
