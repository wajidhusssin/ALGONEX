import React from 'react';
import { useTrading } from '../../context/TradingContext';
import { Card, PageHeader } from '../ui';

export const TradingAccountsView: React.FC = () => {
  const { account, brokerConnections, environment, realUnlocked } = useTrading();
  const connected = brokerConnections.filter((connection) => connection.status === 'CONNECTED');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trading Accounts"
        description="Account details are shown only when received from an authenticated broker terminal."
      />

      {connected.length === 0 ? (
        <Card padding="lg" className="space-y-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">No broker account connected</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No account number, broker server, balance, leverage or equity is available yet. Connect an MT5 terminal to load verified account details.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Environment: {environment} · REAL trading: {realUnlocked ? 'Owner-unlocked' : 'Locked'}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {connected.map((connection) => (
            <Card key={connection.id} padding="lg" className="space-y-5">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-[#1C293B]">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">{connection.brokerName}</h2>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">{connection.server}</p>
                </div>
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Connected</span>
              </div>
              <dl className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Login ID</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">{connection.login}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Balance</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">
                    {account.currency} {account.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Equity</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">
                    {account.currency} {account.equity.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Leverage</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">{account.leverage}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Environment</dt>
                  <dd className="font-mono text-slate-900 dark:text-white">{connection.environment}</dd>
                </div>
              </dl>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
