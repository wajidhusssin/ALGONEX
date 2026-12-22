import React from 'react';
import { useTrading } from '../../context/TradingContext';
import { Card, InlineBanner, PageHeader } from '../ui';

export const LiveTradingView: React.FC = () => {
  const { marketPrices, account, environment, mt5FeedLive, riskSettings } = useTrading();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Trading"
        description={`Broker account: ${account.login} · ${account.server} · ${environment} environment`}
      />

      <InlineBanner tone="warning" title="Order execution is not enabled">
        CABNEXA will not create local preview positions or claim that an order was submitted.
        An authenticated broker order-command endpoint and server-side risk approval are required first.
      </InlineBanner>

      {riskSettings.emergencyStop && (
        <InlineBanner tone="danger" title="Emergency Stop is active">
          New trading activity must remain blocked while Emergency Stop is active.
        </InlineBanner>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card padding="none" className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1C293B]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Broker Instruments</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {mt5FeedLive ? 'Quotes received from the authenticated MT5 terminal' : 'Waiting for authenticated MT5 quotes'}
            </p>
          </div>
          {marketPrices.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No broker quotes available. No sample prices are shown.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1C293B]">
              {marketPrices.map((item) => (
                <div key={item.symbol} className="px-5 py-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{item.symbol}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Spread {item.spread}</span>
                  </div>
                  <div className="flex items-center justify-between mt-1.5 text-xs font-mono tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400">Bid <span className="text-slate-900 dark:text-white">{item.bid}</span></span>
                    <span className="text-slate-500 dark:text-slate-400">Ask <span className="text-emerald-600 dark:text-emerald-400">{item.ask}</span></span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">Updated: {item.timestamp || 'Timestamp unavailable'}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card padding="lg" className="lg:col-span-2 space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Order Ticket</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            The ticket is unavailable until broker-side order submission, order validation, and the immutable 2.0% combined-risk check are connected.
          </p>
          <div className="rounded-lg border border-dashed border-slate-200 dark:border-[#1C293B] p-5 text-sm text-slate-500 dark:text-slate-400">
            No simulated balance, estimated margin, fabricated price, or local order confirmation is displayed.
          </div>
        </Card>
      </div>
    </div>
  );
};
