import React from 'react';
import { useTrading } from '../../context/TradingContext';
import { Play, Pause } from 'lucide-react';
import {
  Card,
  InlineBanner,
  PageHeader,
  ProgressBar,
  btnPrimary,
  btnSecondary,
} from '../ui';

export const AutomatedTradingView: React.FC = () => {
  const { strategies, updateStrategyState, riskSettings, environment } = useTrading();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Automated Trading"
        description={`Control DEMO execution engines and monitor allocated risk across strategies. Current environment: ${environment}.`}
      />

      {riskSettings.emergencyStop && (
        <InlineBanner tone="danger" title="Emergency Stop active">
          All automated strategy loops are paused until the emergency override is lifted.
        </InlineBanner>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {strategies.map((s) => {
          const isRunning = s.state.includes('Running');
          return (
            <Card key={s.id} padding="lg" className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {s.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    {s.instrument} · {s.timeframe}
                  </p>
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

              <ProgressBar
                label="Allocated Risk vs 2.0% Ceiling"
                valueLabel={`${s.rules.riskPercent.toFixed(1)}% / 2.0%`}
                value={s.rules.riskPercent}
                max={2.0}
                tone={s.rules.riskPercent > 1.5 ? 'amber' : 'emerald'}
              />

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-[#1C293B]">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {isRunning ? 'Monitoring signals in DEMO mode' : 'Idle — awaiting start confirmation'}
                </span>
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
                    disabled={riskSettings.emergencyStop}
                    onClick={() => updateStrategyState(s.id, 'DEMO Running')}
                    className={btnPrimary}
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Start DEMO</span>
                  </button>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
