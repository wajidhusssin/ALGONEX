import React, { useState } from 'react';
import { Activity, BarChart3, CandlestickChart, Cpu, LockKeyhole, RadioTower, ShieldCheck, Workflow, BrainCircuit, Waves } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import type { Strategy, StrategyBotSettings, TradeRecord } from '../../types/trading';
import { CTraderConnectionCard } from './CTraderConnectionCard';

const stages = [
  { title: 'Secure cTrader OAuth', detail: 'Authorize your Spotware application and store tokens encrypted on the server.', state: 'AVAILABLE', icon: LockKeyhole },
  { title: 'DEMO account discovery', detail: 'Discover and identify DEMO accounts. REAL accounts are excluded.', state: 'AVAILABLE', icon: ShieldCheck },
  { title: 'Deterministic market research core', detail: 'OHLC swing structure, BOS/CHoCH, fair value gaps, equal-high/low liquidity pools and candle-volume profile calculations.', state: 'ENGINE BUILT', icon: BrainCircuit },
  { title: 'Live cTrader market feed', detail: 'Authenticated historical candles, tick stream, bid/ask volume and Level II depth.', state: 'NEXT BUILD', icon: Waves },
  { title: 'Independent strategy bots', detail: 'Create, pause and monitor one isolated bot for each approved strategy.', state: 'NOT ENABLED', icon: Cpu },
  { title: 'Risk-checked execution', detail: 'Order validation, idempotency, broker confirmations and emergency stop.', state: 'LOCKED', icon: Workflow },
  { title: 'Bot analytics', detail: 'Broker-confirmed trades, equity, drawdown, win rate and per-bot reports.', state: 'AWAITING DATA', icon: BarChart3 },
];


const DEFAULT_BOT_SETTINGS: StrategyBotSettings = { riskMode: 'MANUAL', manualRiskPerTradePercent: 0.5, maxRiskPerTradePercent: 1, dailyLossLimitPercent: 2, maxDrawdownPercent: 5, maxOpenPositions: 1, executionTimeframe: 'M15', takeProfitMode: 'AUTO', autoRiskRewardRatio: 2, manualStopLossPips: null, manualTakeProfitPips: null };
const fieldClass = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white';
const labelClass = 'block text-xs font-semibold text-slate-600 dark:text-slate-300';

const StrategyBotConfigCard: React.FC<{ strategy: Strategy; trades: TradeRecord[]; onSave: (id: string, settings: StrategyBotSettings) => void }> = ({ strategy, trades, onSave }) => {
  const [settings, setSettings] = useState<StrategyBotSettings>(strategy.botSettings || DEFAULT_BOT_SETTINGS);
  const [saved, setSaved] = useState(false);
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);
  const net = trades.reduce((sum, t) => sum + t.pnl, 0);
  const grossWin = wins.reduce((sum, t) => sum + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((sum, t) => sum + t.pnl, 0));
  const update = <K extends keyof StrategyBotSettings>(key: K, value: StrategyBotSettings[K]) => { setSettings((old) => ({ ...old, [key]: value })); setSaved(false); };
  const invalidManual = settings.takeProfitMode === 'MANUAL' && (!(Number(settings.manualStopLossPips) > 0) || !(Number(settings.manualTakeProfitPips) > 0));
  const save = () => { if (!invalidManual) { onSave(strategy.id, settings); setSaved(true); } };
  const metrics = [['Net P/L', (net >= 0 ? '+' : '-') + '
  const { userRole, strategies, tradeHistory, updateStrategyBotSettings } = useTrading();
  const role: 'TRADER' | 'OWNER' = userRole === 'owner' ? 'OWNER' : 'TRADER';

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300">BOT TRADING</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">DEMO FIRST</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">cTrader Bot System</h1>
        <p className="max-w-3xl text-sm leading-6 text-slate-500 dark:text-slate-400">The dedicated cTrader control center for account authorization, market connectivity, independent strategy bots, protected execution and broker-confirmed analytics.</p>
      </header>

      <CTraderConnectionCard role={role} />

      <section className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
        <div className="flex items-start gap-3">
          <RadioTower className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200">Connection is not the same as bot execution</h2>
            <p className="text-xs leading-5 text-amber-800 dark:text-amber-300">The current cTrader integration supports OAuth authorization and DEMO account discovery only. Live market streaming, historical candles, persistent bot workers, order execution and broker-backed analytics must be implemented and verified before a bot can run. This page does not simulate those capabilities.</p>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">System implementation status</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Each stage must be verified before the next stage can use it.</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300"><Activity className="h-3 w-3" /> Readiness map</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stages.map(({ title, detail, state, icon: Icon }) => (
            <article key={title} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D]">
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"><Icon className="h-4 w-4" /></span>
                <span className={`rounded-full px-2 py-1 text-[9px] font-bold tracking-wide ${state === 'AVAILABLE' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : state === 'NEXT BUILD' ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{state}</span>
              </div>
              <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{detail}</p>
            </article>
          ))}
        </div>
      </section>


      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#26364B] dark:bg-[#111C2D] space-y-4">
        <div className="flex items-start gap-3">
          <BrainCircuit className="mt-0.5 h-5 w-5 text-sky-600 dark:text-sky-300" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Autonomous Market Research Lab</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Selected operating mode: continuous learning with automatic DEMO trading after data, validation, risk and worker gates are implemented. The selection does not start a bot or place orders yet.</p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[
            ['Volume profile', 'Candle-volume allocation, POC, value-area high/low', 'ENGINE BUILT'],
            ['SMC & liquidity', 'Swing highs/lows, BOS, CHoCH, FVG and equal-level pools', 'ENGINE BUILT'],
            ['Order flow', 'Bid/ask delta, footprint, absorption and exhaustion', 'NEEDS TICK DATA'],
            ['Market depth', 'Level II liquidity and depth changes', 'NEEDS DEPTH FEED'],
            ['Research loop', 'Hypothesis generation, out-of-sample testing and drift checks', 'NEXT BUILD'],
            ['DEMO bot runtime', 'Independent workers, durable state and broker-confirmed orders', 'LOCKED PENDING BUILD']
          ].map(([name, detail, state]) => (
            <div key={name} className="rounded-xl border border-slate-200 p-3 dark:border-[#26364B]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">{name}</h3>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{state}</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{detail}</p>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
          Data integrity: cTrader candle volume may be tick volume, not centralized exchange volume. The current research core does not invent bid/ask delta or Level II data. No live feed, persistent bot worker or order execution is connected by this build.
        </div>
      </section>


      <section className="space-y-3">
        <div><h2 className="text-base font-bold text-slate-900 dark:text-white">Strategy-specific bot settings & performance</h2><p className="text-xs text-slate-500 dark:text-slate-400">Set risk, launch timeframe and TP/SL independently for each strategy. Results are grouped by the strategy name recorded on each closed trade.</p></div>
        {strategies.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-500 dark:border-slate-700">Create a strategy in Strategy Development first. Its bot settings will appear here.</div> : <div className="space-y-4">{strategies.map((strategy) => <StrategyBotConfigCard key={strategy.id} strategy={strategy} trades={tradeHistory.filter((trade) => trade.strategyName === strategy.name)} onSave={updateStrategyBotSettings}/>)}</div>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D]">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Execution safety rules</h2>
        <ul className="mt-3 grid gap-2 text-xs leading-5 text-slate-600 dark:text-slate-300 sm:grid-cols-2">
          <li>• DEMO account selection is mandatory during initial validation.</li>
          <li>• REAL accounts and REAL order routes remain locked.</li>
          <li>• Bots may only execute the exact strategy rules you approve.</li>
          <li>• Risk checks and emergency-stop validation precede every order.</li>
          <li>• No chart, price or performance metric may be fabricated.</li>
          <li>• AI recommendations cannot silently rewrite a saved strategy.</li>
        </ul>
      </section>
    </div>
  );
};
 + Math.abs(net).toFixed(2)], ['Win rate', (trades.length ? wins.length / trades.length * 100 : 0).toFixed(1) + '%'], ['Profit factor', grossLoss ? (grossWin / grossLoss).toFixed(2) : grossWin ? '∞' : '—'], ['Closed trades', String(trades.length)]];
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#26364B] dark:bg-[#111C2D] space-y-4">
      <div><h3 className="text-base font-bold text-slate-900 dark:text-white">{strategy.name}</h3><p className="text-xs text-slate-500">{strategy.instrument} · Source timeframe: {strategy.timeframe} · {strategy.state}</p></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{metrics.map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900"><p className="text-[10px] text-slate-500">{label}</p><p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{value}</p></div>)}</div>
      {trades.length === 0 && <p className="text-[11px] text-amber-700 dark:text-amber-300">No strategy-tagged closed trades yet. No performance is estimated or fabricated.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <div><label className={labelClass}>Risk management</label><select className={fieldClass} value={settings.riskMode} onChange={(e) => update('riskMode', e.target.value as StrategyBotSettings['riskMode'])}><option value="MANUAL">I set risk manually</option><option value="BOT_MANAGED">Let the bot manage risk automatically</option></select>
          {settings.riskMode === 'MANUAL' ? <><label className={labelClass + ' mt-3'}>Risk per trade (%)</label><input className={fieldClass} type="number" min="0.1" max="2" step="0.1" value={settings.manualRiskPerTradePercent} onChange={(e) => update('manualRiskPerTradePercent', Number(e.target.value))}/></> : <><label className={labelClass + ' mt-3'}>Maximum risk cap per trade (%)</label><input className={fieldClass} type="number" min="0.1" max="2" step="0.1" value={settings.maxRiskPerTradePercent} onChange={(e) => update('maxRiskPerTradePercent', Number(e.target.value))}/><p className="text-[10px] text-slate-500 mt-1">Bot may lower risk but cannot exceed this cap.</p></>}
        </div>
        <div><label className={labelClass}>Timeframe to launch this strategy</label><select className={fieldClass} value={settings.executionTimeframe} onChange={(e) => update('executionTimeframe', e.target.value as StrategyBotSettings['executionTimeframe'])}>{['M1','M5','M15','M30','H1','H4','D1','W1'].map((v) => <option key={v}>{v}</option>)}</select><p className="text-[10px] text-slate-500 mt-1">Execution timeframe can differ from the source timeframe.</p></div>
        <div><label className={labelClass}>Daily loss stop (%)</label><input className={fieldClass} type="number" min="0.1" max="10" step="0.1" value={settings.dailyLossLimitPercent} onChange={(e) => update('dailyLossLimitPercent', Number(e.target.value))}/></div>
        <div><label className={labelClass}>Maximum drawdown stop (%)</label><input className={fieldClass} type="number" min="0.5" max="20" step="0.5" value={settings.maxDrawdownPercent} onChange={(e) => update('maxDrawdownPercent', Number(e.target.value))}/></div>
        <div><label className={labelClass}>Maximum open positions</label><input className={fieldClass} type="number" min="1" max="10" step="1" value={settings.maxOpenPositions} onChange={(e) => update('maxOpenPositions', Number(e.target.value))}/></div>
        <div><label className={labelClass}>Take-profit method</label><select className={fieldClass} value={settings.takeProfitMode} onChange={(e) => update('takeProfitMode', e.target.value as StrategyBotSettings['takeProfitMode'])}><option value="AUTO">Automatic TP</option><option value="MANUAL">Manual TP and SL</option></select>
          {settings.takeProfitMode === 'AUTO' ? <><label className={labelClass + ' mt-3'}>Risk-to-reward target (1:X)</label><input className={fieldClass} type="number" min="0.5" max="10" step="0.1" value={settings.autoRiskRewardRatio} onChange={(e) => update('autoRiskRewardRatio', Number(e.target.value))}/></> : <div className="grid grid-cols-2 gap-2 mt-3"><div><label className={labelClass}>SL (pips)</label><input className={fieldClass} type="number" min="0.1" step="0.1" value={settings.manualStopLossPips ?? ''} onChange={(e) => update('manualStopLossPips', e.target.value === '' ? null : Number(e.target.value))}/></div><div><label className={labelClass}>TP (pips)</label><input className={fieldClass} type="number" min="0.1" step="0.1" value={settings.manualTakeProfitPips ?? ''} onChange={(e) => update('manualTakeProfitPips', e.target.value === '' ? null : Number(e.target.value))}/></div></div>}
        </div>
      </div>
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">Hard safety ceiling: maximum 2% risk per trade. Automatic risk management cannot raise this ceiling. Settings are not connected to an execution worker yet.</div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800"><p className="text-xs text-slate-500">DEMO-first · REAL locked</p><button type="button" onClick={save} disabled={invalidManual} className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Save bot settings</button></div>
      {invalidManual && <p className="text-xs text-rose-600">Enter both manual SL and TP distances to save.</p>}
      {saved && <p className="text-xs font-semibold text-emerald-600">Saved in this workspace session. Bot has not started.</p>}
    </article>
  );
};

export const CTraderBotSystemView: React.FC = () => {
  const { userRole } = useTrading();
  const role: 'TRADER' | 'OWNER' = userRole === 'owner' ? 'OWNER' : 'TRADER';

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300">BOT TRADING</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">DEMO FIRST</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">cTrader Bot System</h1>
        <p className="max-w-3xl text-sm leading-6 text-slate-500 dark:text-slate-400">The dedicated cTrader control center for account authorization, market connectivity, independent strategy bots, protected execution and broker-confirmed analytics.</p>
      </header>

      <CTraderConnectionCard role={role} />

      <section className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
        <div className="flex items-start gap-3">
          <RadioTower className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200">Connection is not the same as bot execution</h2>
            <p className="text-xs leading-5 text-amber-800 dark:text-amber-300">The current cTrader integration supports OAuth authorization and DEMO account discovery only. Live market streaming, historical candles, persistent bot workers, order execution and broker-backed analytics must be implemented and verified before a bot can run. This page does not simulate those capabilities.</p>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">System implementation status</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Each stage must be verified before the next stage can use it.</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300"><Activity className="h-3 w-3" /> Readiness map</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stages.map(({ title, detail, state, icon: Icon }) => (
            <article key={title} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D]">
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"><Icon className="h-4 w-4" /></span>
                <span className={`rounded-full px-2 py-1 text-[9px] font-bold tracking-wide ${state === 'AVAILABLE' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : state === 'NEXT BUILD' ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{state}</span>
              </div>
              <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{detail}</p>
            </article>
          ))}
        </div>
      </section>


      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#26364B] dark:bg-[#111C2D] space-y-4">
        <div className="flex items-start gap-3">
          <BrainCircuit className="mt-0.5 h-5 w-5 text-sky-600 dark:text-sky-300" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Autonomous Market Research Lab</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Selected operating mode: continuous learning with automatic DEMO trading after data, validation, risk and worker gates are implemented. The selection does not start a bot or place orders yet.</p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[
            ['Volume profile', 'Candle-volume allocation, POC, value-area high/low', 'ENGINE BUILT'],
            ['SMC & liquidity', 'Swing highs/lows, BOS, CHoCH, FVG and equal-level pools', 'ENGINE BUILT'],
            ['Order flow', 'Bid/ask delta, footprint, absorption and exhaustion', 'NEEDS TICK DATA'],
            ['Market depth', 'Level II liquidity and depth changes', 'NEEDS DEPTH FEED'],
            ['Research loop', 'Hypothesis generation, out-of-sample testing and drift checks', 'NEXT BUILD'],
            ['DEMO bot runtime', 'Independent workers, durable state and broker-confirmed orders', 'LOCKED PENDING BUILD']
          ].map(([name, detail, state]) => (
            <div key={name} className="rounded-xl border border-slate-200 p-3 dark:border-[#26364B]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">{name}</h3>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{state}</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{detail}</p>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
          Data integrity: cTrader candle volume may be tick volume, not centralized exchange volume. The current research core does not invent bid/ask delta or Level II data. No live feed, persistent bot worker or order execution is connected by this build.
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D]">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Execution safety rules</h2>
        <ul className="mt-3 grid gap-2 text-xs leading-5 text-slate-600 dark:text-slate-300 sm:grid-cols-2">
          <li>• DEMO account selection is mandatory during initial validation.</li>
          <li>• REAL accounts and REAL order routes remain locked.</li>
          <li>• Bots may only execute the exact strategy rules you approve.</li>
          <li>• Risk checks and emergency-stop validation precede every order.</li>
          <li>• No chart, price or performance metric may be fabricated.</li>
          <li>• AI recommendations cannot silently rewrite a saved strategy.</li>
        </ul>
      </section>
    </div>
  );
};
