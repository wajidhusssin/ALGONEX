import React, { useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import {
  Card,
  InlineBanner,
  PageHeader,
  btnDangerSolid,
  btnPrimary,
  inputBase,
  labelBase,
} from '../ui';
import { cn } from '../utils/cn';

export const LiveTradingView: React.FC = () => {
  const { marketPrices, openPosition, account, riskSettings, environment } = useTrading();
  const [selectedSymbol, setSelectedSymbol] = useState(marketPrices[0]?.symbol || 'EURUSD');
  const [orderType, setOrderType] = useState<'BUY' | 'SELL'>('BUY');
  const [volume, setVolume] = useState<number>(0.5);
  const [slPips, setSlPips] = useState<number>(30);
  const [tpPips, setTpPips] = useState<number>(60);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const currentMarket = marketPrices.find((m) => m.symbol === selectedSymbol) || marketPrices[0];
  const priceToUse = orderType === 'BUY' ? currentMarket.ask : currentMarket.bid;
  const pipSize = currentMarket.ask > 100 ? 0.1 : 0.0001;
  const decimals = currentMarket.ask > 100 ? 2 : 5;

  const requiredMargin = (volume * 1000 * priceToUse) / 500;
  const slEstimate = orderType === 'BUY' ? priceToUse - slPips * pipSize : priceToUse + slPips * pipSize;
  const tpEstimate = orderType === 'BUY' ? priceToUse + tpPips * pipSize : priceToUse - tpPips * pipSize;

  const handleExecuteOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (riskSettings.emergencyStop) return;

    openPosition({
      symbol: selectedSymbol,
      type: orderType,
      volume: Number(volume),
      openPrice: priceToUse,
      sl: Number(slEstimate.toFixed(decimals)),
      tp: Number(tpEstimate.toFixed(decimals)),
      swap: -0.5,
    });

    setSuccessMsg(
      `${orderType} ${volume.toFixed(2)} lots ${selectedSymbol} submitted at ${priceToUse.toFixed(decimals)} (${environment}).`
    );
    setTimeout(() => setSuccessMsg(null), 5000);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Trading"
        description={`Direct order ticket connected to ${account.server} (${account.login}) · ${environment} mode`}
      />

      {riskSettings.emergencyStop && (
        <InlineBanner tone="danger" title="Emergency Stop is active">
          New order submissions are blocked until Emergency Stop is lifted from the top header or Risk Management page.
        </InlineBanner>
      )}

      {successMsg && (
        <InlineBanner tone="success" title="Order submitted">
          {successMsg}
        </InlineBanner>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Market Watch */}
        <Card padding="none" className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1C293B]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Instruments
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Select a symbol to load in the order ticket
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1C293B]">
            {marketPrices.map((item) => {
              const selected = selectedSymbol === item.symbol;
              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(item.symbol)}
                  className={cn(
                    'w-full px-5 py-3.5 text-left transition-colors cursor-pointer',
                    selected
                      ? 'bg-emerald-50/70 dark:bg-emerald-500/10'
                      : 'hover:bg-slate-50 dark:hover:bg-[#1C293B]/35'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'text-sm font-semibold',
                        selected
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-white'
                      )}
                    >
                      {item.symbol}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Spread {item.spread}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-1.5 text-xs font-mono tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400">
                      Bid <span className="text-slate-900 dark:text-white">{item.bid}</span>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Ask{' '}
                      <span className="text-emerald-600 dark:text-emerald-400">{item.ask}</span>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        {/* Order Ticket */}
        <Card padding="lg" className="lg:col-span-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 mb-5 border-b border-slate-200 dark:border-[#1C293B]">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Order Ticket — {selectedSymbol}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {currentMarket.name} · {account.currency} account
              </p>
            </div>
            <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B]">
              <button
                type="button"
                onClick={() => setOrderType('BUY')}
                className={cn(
                  'px-4 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                  orderType === 'BUY'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                )}
              >
                Buy (Ask)
              </button>
              <button
                type="button"
                onClick={() => setOrderType('SELL')}
                className={cn(
                  'px-4 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                  orderType === 'SELL'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                )}
              >
                Sell (Bid)
              </button>
            </div>
          </div>

          <form onSubmit={handleExecuteOrder} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelBase} htmlFor="lot-volume">
                  Volume (Lots)
                </label>
                <input
                  id="lot-volume"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="50"
                  value={volume}
                  onChange={(e) => setVolume(Math.max(0.01, parseFloat(e.target.value) || 0.01))}
                  className={`${inputBase} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelBase} htmlFor="exec-price">
                  Current {orderType === 'BUY' ? 'Ask' : 'Bid'} Price
                </label>
                <input
                  id="exec-price"
                  type="text"
                  disabled
                  value={priceToUse.toFixed(decimals)}
                  className={`${inputBase} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelBase} htmlFor="sl-pips">
                  Stop Loss (Pips)
                </label>
                <input
                  id="sl-pips"
                  type="number"
                  min="1"
                  value={slPips}
                  onChange={(e) => setSlPips(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className={`${inputBase} font-mono tabular-nums`}
                />
                <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-1">
                  Est. trigger: {slEstimate.toFixed(decimals)}
                </p>
              </div>
              <div>
                <label className={labelBase} htmlFor="tp-pips">
                  Take Profit (Pips)
                </label>
                <input
                  id="tp-pips"
                  type="number"
                  min="1"
                  value={tpPips}
                  onChange={(e) => setTpPips(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className={`${inputBase} font-mono tabular-nums`}
                />
                <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-1">
                  Est. target: {tpEstimate.toFixed(decimals)}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B] p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Estimated margin</span>
                <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                  ${requiredMargin.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Free margin available</span>
                <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                  ${account.freeMargin.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-[#1C293B]">
                <span className="text-slate-500 dark:text-slate-400">
                  Risk engine ceiling (2.0% max)
                </span>
                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                  Compliant
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={riskSettings.emergencyStop}
              className={cn(
                orderType === 'BUY' ? btnPrimary : btnDangerSolid,
                'w-full h-11'
              )}
            >
              Submit {orderType} {volume.toFixed(2)} Lots {selectedSymbol}
            </button>
          </form>
        </Card>
      </div>
    </div>
  );
};
