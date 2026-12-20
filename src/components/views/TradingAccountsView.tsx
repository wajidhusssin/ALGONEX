import React from 'react';
import { useTrading } from '../../context/TradingContext';
import { Card, PageHeader } from '../ui';

export const TradingAccountsView: React.FC = () => {
  const { account, environment, realUnlocked } = useTrading();

  const accounts = [
    {
      label: 'DEMO Account',
      login: 'DEMO-984210',
      server: 'Exness-MT5Trial',
      balance: '$50,000.00',
      leverage: '1:500',
      status: environment === 'DEMO' ? 'Active' : 'Available',
      active: environment === 'DEMO',
    },
    {
      label: 'REAL Account',
      login: 'REAL-551022',
      server: 'Exness-Real9',
      balance:
        environment === 'REAL'
          ? `$${account.equity.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
          : '$25,420.50',
      leverage: '1:200',
      status: realUnlocked ? (environment === 'REAL' ? 'Active' : 'Unlocked') : 'Locked',
      active: environment === 'REAL',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trading Accounts"
        description="Inspect DEMO and REAL trading accounts, server bindings, leverage, and environment locks."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {accounts.map((acc) => (
          <Card key={acc.login} padding="lg" className="space-y-5">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-[#1C293B]">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {acc.label}
                </h2>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                  {acc.server}
                </p>
              </div>
              <span
                className={`text-xs font-semibold ${
                  acc.active
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : acc.status === 'Locked'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {acc.status}
              </span>
            </div>

            <dl className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Login ID</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                  {acc.login}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Balance / Equity</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {acc.balance}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Leverage</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {acc.leverage}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Currency</dt>
                <dd className="font-mono text-slate-900 dark:text-white">{account.currency}</dd>
              </div>
            </dl>
          </Card>
        ))}
      </div>
    </div>
  );
};
