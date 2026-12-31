import React, { useMemo, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Bot, ShieldCheck, AlertTriangle, Wifi, WifiOff, Settings2, Play, Pause, ArrowRight } from 'lucide-react';
import {
  Card,
  InlineBanner,
  PageHeader,
  ProgressBar,
  btnPrimary,
  btnSecondary,
} from '../ui';

export const AutomatedTradingView: React.FC = () => {
  const {
    strategies, updateStrategyState, riskSettings, environment,
    mt5Snapshot, mt5WsConnected, mt5Error, setActiveTab
  } = useTrading();
  const [symbol, setSymbol] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [riskPerTrade, setRiskPerTrade] = useState('0.25');
  const [executionMode, setExecutionMode] = useState<'signal' | 'auto'>('auto');

  const demoTerminal = useMemo(() => mt5Snapshot?.connections.find(
    (terminal) => terminal.accountMode === 'DEMO' && terminal.status === 'CONNECTED' && terminal.terminalConnected
  ), [mt5Snapshot]);
  const demoAccount = useMemo(() => mt5Snapshot?.accounts.find(
    (account) => account.accountMode === 'DEMO' && account.accountId === demoTerminal?.accountId
  ), [mt5Snapshot, demoTerminal]);
  const symbolReady = Boolean(mt5Snapshot?.symbols.some(
    (item) => item.accountId === demoAccount?.accountId && item.symbol.toUpperCase() === symbol.toUpperCase()
  ));
  const emergencyStop = riskSettings.emergencyStop || Boolean(mt5Snapshot?.state.emergencyStop);
  const readyChecks = [
    { label: 'Authenticated MT5 DEMO terminal', ok: Boolean(demoTerminal && demoAccount) },
    { label: 'Broker trading permission', ok: Boolean(demoAccount?.tradeAllowed && demoTerminal?.tradeAllowed) },
    { label: 'Selected symbol synced', ok: symbolReady },
    { label: 'Emergency Stop inactive', ok: !emergencyStop },
    { label: 'DEMO environment selected', ok: environment === 'DEMO' },
  ];
  const readyCount = readyChecks.filter((item) => item.ok).length;
  const canArm = readyCount === readyChecks.length && Number(riskPerTrade) > 0 && Number(riskPerTrade) <= 0.5;

  return (
    <div className="space-y-6">
      <PageHeader
        title="DEMO Bot Setup"
        description="Review broker prerequisites and planned settings. The persistent strategy runner is not deployed, so execution remains disabled."
      />

      {emergencyStop && (
        <InlineBanner tone="danger" title="Emergency Stop active">
          Automated entries are blocked until the platform owner clears the global Emergency Stop.
        </InlineBanner>
      )}

      <Card padding="lg" className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-indigo-50 p-3 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300"><Bot className="h-6 w-6" /></div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">DEMO Bot Setup</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Broker readiness only · DEMO first · REAL locked</p>
            </div>
          </div>
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${canArm ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'}`}>
            {canArm ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {canArm ? 'Broker prerequisites met — runtime locked' : 'Setup required'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Trading symbol
                <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                  {Array.from(new Set((mt5Snapshot?.symbols || []).filter((item) => item.accountId === demoAccount?.accountId).map((item) => item.symbol))).sort().map((item) => <option key={item} value={item}>{item}</option>)}
                  {!mt5Snapshot?.symbols.some((item) => item.accountId === demoAccount?.accountId) && <option value="EURUSD">EURUSD (awaiting sync)</option>}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Timeframe
                <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                  {['M5', 'M15', 'M30', 'H1', 'H4'].map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Risk per trade (%)
                <input type="number" min="0.05" max="0.5" step="0.05" value={riskPerTrade} onChange={(e) => setRiskPerTrade(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
                <span className="mt-1 block text-[11px] text-slate-500">Initial DEMO cap: 0.50% per trade.</span>
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Operating mode
                <select value={executionMode} onChange={(e) => setExecutionMode(e.target.value as 'signal' | 'auto')} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                  <option value="auto">Automatic execution (DEMO)</option>
                  <option value="signal">Signals only · approval required</option>
                </select>
              </label>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-200">
              <div className="mb-1 flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" /> Execution is not armed</div>
              This screen checks broker prerequisites only. It does not arm a bot or place trades. A persistent strategy runner, verified execution rules and broker-confirmed DEMO order handling are still required. No simulated orders or balances are created.
            </div>
            <button type="button" onClick={() => setActiveTab('broker_connections')} className={btnSecondary}>
              <Settings2 className="h-4 w-4" /> Open broker connections <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">DEMO readiness checks</h3>
              <span className="text-xs font-semibold tabular-nums text-slate-500">{readyCount}/5</span>
            </div>
            <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${readyCount / 5 * 100}%` }} />
            </div>
            <div className="space-y-3">
              {readyChecks.map((check) => (
                <div key={check.label} className="flex items-center gap-2 text-xs">
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${check.ok ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-slate-100 text-slate-400 dark:bg-slate-800'}`}>{check.ok ? '✓' : '·'}</span>
                  <span className="text-slate-700 dark:text-slate-300">{check.label}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 border-t border-slate-100 pt-3 text-xs dark:border-slate-700">
              <div className="flex justify-between gap-3"><span className="text-slate-500">Broker</span><span className="text-right font-medium text-slate-800 dark:text-slate-200">{demoTerminal?.broker || 'Not connected'}</span></div>
              <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Account</span><span className="text-right font-medium text-slate-800 dark:text-slate-200">{demoAccount?.maskedLogin || '—'}</span></div>
              <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Equity</span><span className="font-medium tabular-nums text-slate-800 dark:text-slate-200">{demoAccount ? `${demoAccount.currency} ${demoAccount.equity.toLocaleString()}` : '—'}</span></div>
              <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">UI stream</span><span className="font-medium text-slate-800 dark:text-slate-200">{mt5WsConnected ? 'Online' : 'Offline'}</span></div>
            </div>
            {mt5Error && <p className="mt-3 text-xs text-rose-600 dark:text-rose-400">{mt5Error}</p>}
          </div>
        </div>
      </Card>

      <div className="flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-emerald-600" />
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Strategy monitors</h2>
      </div>
      {strategies.length === 0 ? (
        <Card padding="lg"><p className="text-sm text-slate-500 dark:text-slate-400">No strategies configured yet. Create a strategy in Strategy Builder before connecting it to the DEMO bot.</p></Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {strategies.map((s) => {
            const isRunning = s.state.includes('Running');
            return (
              <Card key={s.id} padding="lg" className="space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{s.name}</h3>
                    <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">{s.instrument} · {s.timeframe}</p>
                  </div>
                  <span className={`whitespace-nowrap text-xs font-semibold ${isRunning ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>{s.state}</span>
                </div>
                <ProgressBar label="Allocated Risk vs 2.0% Ceiling" valueLabel={`${s.rules.riskPercent.toFixed(1)}% / 2.0%`} value={s.rules.riskPercent} max={2.0} tone={s.rules.riskPercent > 1.5 ? 'amber' : 'emerald'} />
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-[#1C293B]">
                  <span className="text-xs text-slate-500 dark:text-slate-400">{isRunning ? 'Strategy marked running in workspace' : 'Paused — awaiting configuration'}</span>
                  {isRunning ? (
                    <button type="button" onClick={() => updateStrategyState(s.id, 'Paused')} className={btnSecondary}><Pause className="h-3.5 w-3.5" /><span>Pause</span></button>
                  ) : (
                    <button type="button" disabled className={`${btnPrimary} cursor-not-allowed opacity-50`} title="Execution remains disabled until the broker-connected strategy runner is deployed."><Play className="h-3.5 w-3.5" /><span>Execution locked</span></button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
