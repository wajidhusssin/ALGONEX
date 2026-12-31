import React from 'react';
import { Activity, BarChart3, CandlestickChart, Cpu, LockKeyhole, RadioTower, ShieldCheck, Workflow } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { CTraderConnectionCard } from './CTraderConnectionCard';

const stages = [
  { title: 'Secure cTrader OAuth', detail: 'Authorize your Spotware application and store tokens encrypted on the server.', state: 'AVAILABLE', icon: LockKeyhole },
  { title: 'DEMO account discovery', detail: 'Discover and identify DEMO accounts. REAL accounts are excluded.', state: 'AVAILABLE', icon: ShieldCheck },
  { title: 'Live prices and candles', detail: 'Market-data streaming, symbol metadata and historical candles from cTrader.', state: 'NEXT BUILD', icon: CandlestickChart },
  { title: 'Independent strategy bots', detail: 'Create, pause and monitor one isolated bot for each approved strategy.', state: 'NOT ENABLED', icon: Cpu },
  { title: 'Risk-checked execution', detail: 'Order validation, idempotency, broker confirmations and emergency stop.', state: 'LOCKED', icon: Workflow },
  { title: 'Bot analytics', detail: 'Broker-confirmed trades, equity, drawdown, win rate and per-bot reports.', state: 'AWAITING DATA', icon: BarChart3 },
];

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
