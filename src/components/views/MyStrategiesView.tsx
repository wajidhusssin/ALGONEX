import React, { useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Layers, Trash2, Plus, Search } from 'lucide-react';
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
  const { strategies, deleteStrategy, setActiveTab } = useTrading();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'draft'>('all');

  const filtered = strategies.filter((s) => {
    const matchesSearch =
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.instrument.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (filter === 'draft') return s.state === 'Draft' || s.state === 'Paused' || s.state === 'Stopped';
    return true;
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Strategies"
        description="Manage saved strategy drafts. Bot runtime is not connected yet, so strategies cannot be started or paused from this screen."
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
              value: 'draft',
              label: `Saved drafts (${strategies.filter((s) => s.state === 'Draft' || s.state === 'Paused' || s.state === 'Stopped').length})`,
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
            return (
              <Card key={s.id} padding="lg" className="flex flex-col justify-between gap-5">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {s.instrument} · {s.timeframe} · {s.rules.riskPercent}% risk
                    </div>
                    <span
                      className="text-xs font-semibold whitespace-nowrap text-slate-500 dark:text-slate-400"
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
                  <div><div className="text-[11px] text-slate-500 dark:text-slate-400">Backtest</div><div className="text-sm font-semibold text-slate-600 dark:text-slate-300 mt-0.5">Not run</div></div>
                  <div><div className="text-[11px] text-slate-500 dark:text-slate-400">Performance</div><div className="text-sm font-semibold text-slate-600 dark:text-slate-300 mt-0.5">No verified data</div></div>
                  <div><div className="text-[11px] text-slate-500 dark:text-slate-400">Execution</div><div className="text-sm font-semibold text-slate-600 dark:text-slate-300 mt-0.5">Disabled</div></div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs font-semibold text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-300">
                      Bot runtime not connected
                    </span>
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
