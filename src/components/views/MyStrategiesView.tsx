import React, { useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Layers, Play, Pause, Trash2, Plus, Search } from 'lucide-react';
import {
  Card,
  EmptyState,
  PageHeader,
  SegmentedControl,
  btnPrimary,
  btnSecondary,
  inputBase,
} from '../ui';

export const MyStrategiesView: React.FC = () => {
  const { strategies, updateStrategyState, deleteStrategy, setActiveTab } = useTrading();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'running' | 'draft'>('all');

  const filtered = strategies.filter((s) => {
    const matchesSearch =
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.instrument.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (filter === 'running') return s.state.includes('Running');
    if (filter === 'draft') return s.state === 'Draft' || s.state === 'Paused';
    return true;
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Strategies"
        description="Manage draft, paused, and active automated trading strategies."
        actions={
          <button
            type="button"
            onClick={() => setActiveTab('strategy_builder')}
            className={btnPrimary}
          >
            <Plus className="w-4 h-4" />
            <span>New Strategy</span>
          </button>
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `All (${strategies.length})` },
            {
              value: 'running',
              label: `Running (${strategies.filter((s) => s.state.includes('Running')).length})`,
            },
            {
              value: 'draft',
              label: `Draft / Paused (${strategies.filter((s) => s.state === 'Draft' || s.state === 'Paused').length})`,
            },
          ]}
        />
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search strategies..."
            className={`${inputBase} h-9 pl-9`}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Layers className="w-5 h-5" />}
            title="No strategies found"
            description="Create a strategy visually or draft one using AI to populate your library."
            action={
              <button
                type="button"
                onClick={() => setActiveTab('strategy_builder')}
                className={btnPrimary}
              >
                Create Strategy
              </button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filtered.map((s) => {
            const isRunning = s.state.includes('Running');
            return (
              <Card key={s.id} padding="lg" className="flex flex-col justify-between gap-5">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {s.instrument} · {s.timeframe} · {s.rules.riskPercent}% risk
                    </div>
                    <span
                      className={`text-xs font-semibold whitespace-nowrap ${
                        isRunning
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {s.state}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {s.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {s.description}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-4 py-3.5 border-y border-slate-100 dark:border-[#1C293B] text-left">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Net P/L</div>
                    <div
                      className={`text-sm font-mono tabular-nums font-semibold mt-0.5 ${
                        s.performance.netProfit >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      ${s.performance.netProfit.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Win Rate</div>
                    <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                      {s.performance.winRate}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Profit Factor
                    </div>
                    <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                      {s.performance.profitFactor}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isRunning ? (
                      <button
                        type="button"
                        onClick={() => updateStrategyState(s.id, 'Paused')}
                        className={btnSecondary}
                      >
                        <Pause className="w-3.5 h-3.5" />
                        <span>Pause</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => updateStrategyState(s.id, 'DEMO Running')}
                        className={btnPrimary}
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Start DEMO</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('backtesting')}
                      className={btnSecondary}
                    >
                      Backtest
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => deleteStrategy(s.id)}
                    aria-label={`Delete ${s.name}`}
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
