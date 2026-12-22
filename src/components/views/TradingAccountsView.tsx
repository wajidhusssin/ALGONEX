import React from 'react';
import { useTrading } from '../../context/TradingContext';
import { Card, PageHeader } from '../ui';

export const TradingAccountsView: React.FC = () => {
  const { mt5Snapshot, environment, realUnlocked } = useTrading();
  const accounts = (mt5Snapshot?.accounts || []).filter((account) => account.accountMode === environment);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trading Accounts"
        description="Only account records received from authenticated broker terminals are displayed."
      />

      {accounts.length === 0 ? (
        <Card padding="lg" className="space-y-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">No broker account data</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Connect an MT5 terminal to load its actual account number, broker server, balance, equity and leverage. No sample accounts or balances are used.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Selected environment: {environment} · REAL authorization: {realUnlocked ? 'Owner-authorized' : 'Locked'}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {accounts.map((acc) => (
            <Card key={acc.accountId} padding="lg" className="space-y-5">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-[#1C293B]">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">{acc.broker} · {acc.accountMode}</h2>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">{acc.server}</p>
                </div>
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Authenticated snapshot</span>
              </div>
              <dl className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Login ID</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">{acc.maskedLogin}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Balance</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">{acc.currency} {acc.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Equity</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">{acc.currency} {acc.equity.toLocaleString('en-US', { minimumFractionDigits: 2 })}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Leverage</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">1:{acc.leverage}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Free margin</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">{acc.currency} {acc.freeMargin.toLocaleString('en-US', { minimumFractionDigits: 2 })}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Trade permission</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">{acc.tradeAllowed ? 'Broker allows trading' : 'Broker trading disabled'}</dd>
                </div>
              </dl>
              <p className="text-[11px] text-slate-400">Last broker update: {acc.updatedAtUtc}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
