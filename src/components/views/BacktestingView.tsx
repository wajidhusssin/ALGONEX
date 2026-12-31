import React, { useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { SlidersHorizontal, RefreshCw } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Card,
  EmptyState,
  InlineBanner,
  KpiCard,
  PageHeader,
  btnPrimary,
  inputBase,
  labelBase,
  selectBase,
  tableCell,
  tableHeaderCell,
} from '../ui';

export const BacktestingView: React.FC = () => {
  const { strategies, theme } = useTrading();
  const [selectedStratId, setSelectedStratId] = useState(strategies[0]?.id || '');
  const [instrument, setInstrument] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [initialBalance, setInitialBalance] = useState(0);
  const [loading, setLoading] = useState(false);
  const [backtestResult, setBacktestResult] = useState<any>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isDark = theme === 'dark';

  const handleRunBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    setBacktestResult(null);
    try {
      const strat = strategies.find((s) => s.id === selectedStratId);
      const res = await fetch('/api/strategies/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategy: strat,
          instrument,
          timeframe,
          initialBalance,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Backtest request failed (HTTP ${res.status})`);
      setBacktestResult(data);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Backtest could not be completed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Backtesting"
        description="Backtesting is locked until broker-verified historical candles and a deterministic rules engine are connected."
      />

      <InlineBanner tone="warning" title="Backtesting is not ready">
        No backtest results will be generated yet. The server is intentionally blocking simulations until it can verify broker-sourced historical data, executable strategy rules, and realistic execution costs. This prevents fabricated P/L and win-rate figures.
      </InlineBanner>
      {errorMessage && <InlineBanner tone="warning" title="Backtest unavailable">{errorMessage}</InlineBanner>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Parameters */}
        <Card padding="lg">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
            Backtest configuration (locked)
          </h2>
          <form onSubmit={handleRunBacktest} className="space-y-4">
            <div>
              <label className={labelBase} htmlFor="bt-strat">
                Strategy
              </label>
              <select
                id="bt-strat"
                value={selectedStratId}
                onChange={(e) => setSelectedStratId(e.target.value)}
                className={selectBase}
              >
                {strategies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelBase} htmlFor="bt-symbol">
                Instrument
              </label>
              <select
                id="bt-symbol"
                value={instrument}
                onChange={(e) => setInstrument(e.target.value)}
                className={selectBase}
              >
                <option value="EURUSD">EURUSD</option>
                <option value="GBPUSD">GBPUSD</option>
                <option value="XAUUSD">XAUUSD (Gold)</option>
                <option value="BTCUSD">BTCUSD</option>
                <option value="US30">US30</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelBase} htmlFor="bt-tf">
                  Timeframe
                </label>
                <select
                  id="bt-tf"
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value)}
                  className={selectBase}
                >
                  <option value="M5">M5</option>
                  <option value="M15">M15</option>
                  <option value="H1">H1</option>
                  <option value="H4">H4</option>
                </select>
              </div>
              <div>
                <label className={labelBase} htmlFor="bt-bal">
                  Initial Balance ($)
                </label>
                <input
                  id="bt-bal"
                  type="number"
                  min="100"
                  required
                  placeholder="Enter starting balance"
                  value={initialBalance || ''}
                  onChange={(e) => setInitialBalance(parseInt(e.target.value, 10) || 0)}
                  className={`${inputBase} font-mono tabular-nums`}
                />
              </div>
            </div>

            <button type="submit" disabled={true} className={`${btnPrimary} w-full h-10`}>
              {loading ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <SlidersHorizontal className="w-4 h-4" />
              )}
              <span>Backtesting not available yet</span>
            </button>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {strategies.length === 0
                ? 'Create a strategy before running a backtest. No sample strategies are preloaded.'
                : 'Backtest output is simulated from historical data and is not a live broker execution record.'}
            </p>
          </form>
        </Card>

        {/* Report */}
        <div className="lg:col-span-2 space-y-6">
          {backtestResult ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <KpiCard
                  label="Net Profit"
                  value={`${backtestResult.metrics.netProfit >= 0 ? '+' : '-'}$${Math.abs(backtestResult.metrics.netProfit).toLocaleString()}`}
                  trend={backtestResult.metrics.netProfit >= 0 ? 'positive' : 'negative'}
                  valueClassName={
                    backtestResult.metrics.netProfit >= 0
                      ? 'text-emerald-600 dark:text-emerald-400 text-xl'
                      : 'text-red-600 dark:text-red-400 text-xl'
                  }
                />
                <KpiCard
                  label="Win Rate"
                  value={`${backtestResult.metrics.winRate}%`}
                  subtext={`${backtestResult.metrics.totalTrades} trades`}
                  valueClassName="text-xl"
                />
                <KpiCard
                  label="Profit Factor"
                  value={`${backtestResult.metrics.profitFactor}`}
                  valueClassName="text-xl"
                />
                <KpiCard
                  label="Max Drawdown"
                  value={`${backtestResult.metrics.maxDrawdown}%`}
                  trend="negative"
                  valueClassName="text-red-600 dark:text-red-400 text-xl"
                />
              </div>

              <Card padding="lg" className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Simulated Equity Curve
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Final balance: ${backtestResult.metrics.finalBalance.toLocaleString()}
                  </span>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={backtestResult.equityCurve} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="btEquityFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#059669" stopOpacity={isDark ? 0.25 : 0.12} />
                          <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke={isDark ? '#1C293B' : '#E2E8F0'}
                      />
                      <XAxis dataKey="date" hide />
                      <YAxis
                        stroke={isDark ? '#64748B' : '#94A3B8'}
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                        domain={['auto', 'auto']}
                        width={64}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: isDark ? '#151F30' : '#FFFFFF',
                          borderColor: isDark ? '#2A3B52' : '#E2E8F0',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="equity"
                        stroke={isDark ? '#10B981' : '#059669'}
                        strokeWidth={2}
                        fill="url(#btEquityFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <InlineBanner tone="info" title="Simulation assumptions">
                Executed as SIMULATED backtest for {instrument} ({timeframe}). Actual broker spreads, slippage, and swaps vary by market regime.
              </InlineBanner>

              <Card padding="none" className="overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#1C293B]">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Backtest Trades (Latest 10)
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                        <th className={tableHeaderCell}>ID</th>
                        <th className={tableHeaderCell}>Side</th>
                        <th className={`${tableHeaderCell} text-right`}>Entry</th>
                        <th className={`${tableHeaderCell} text-right`}>Exit</th>
                        <th className={`${tableHeaderCell} text-right`}>P/L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
                      {backtestResult.trades.slice(-10).reverse().map((t: any) => (
                        <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35">
                          <td className={`${tableCell} font-mono text-slate-500`}>{t.id}</td>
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
                            {t.entryPrice}
                          </td>
                          <td className={`${tableCell} text-right font-mono tabular-nums`}>
                            {t.exitPrice}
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
              </Card>
            </>
          ) : (
            <Card>
              <EmptyState
                icon={<SlidersHorizontal className="w-5 h-5" />}
                title="No verified backtest engine yet"
                description="Your strategies are saved, but backtesting stays disabled until the historical data and rule execution engine pass verification."
              />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};
