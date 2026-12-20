import React from 'react';
import { Sparkles, X, ShieldCheck, Clock } from 'lucide-react';
import type { ChartTechnicalSnapshot } from '../../lib/chartIndicators';

export type ChartOperatingMode = 'AI_AUTOMATED' | 'AI_ASSISTED' | 'MANUAL';

interface ChartAiPanelProps {
  open: boolean;
  onClose: () => void;
  operatingMode: ChartOperatingMode;
  onModeChange: (mode: ChartOperatingMode) => void;
  snapshot: ChartTechnicalSnapshot | null;
  decimals: number;
}

const MODE_LABELS: Array<{ value: ChartOperatingMode; label: string; desc: string }> = [
  {
    value: 'AI_AUTOMATED',
    label: 'AI Automated',
    desc: 'Authorized strategies route signals through the server risk engine.',
  },
  {
    value: 'AI_ASSISTED',
    label: 'AI Assisted',
    desc: 'Technical summary on chart only. Trader approves every order.',
  },
  {
    value: 'MANUAL',
    label: 'Manual Trading',
    desc: 'Full discretionary control with risk guardrails active.',
  },
];

export const ChartAiPanel: React.FC<ChartAiPanelProps> = ({
  open,
  onClose,
  operatingMode,
  onModeChange,
  snapshot,
  decimals,
}) => {
  if (!open) return null;

  return (
    <aside
      aria-label="Chart AI technical analysis"
      className="w-72 shrink-0 border-l border-[#E2E8F0] dark:border-[#1C293B] bg-white dark:bg-[#0A101C] flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-3 h-9 border-b border-[#E2E8F0] dark:border-[#1C293B] bg-[#F8FAFC] dark:bg-[#0F172A]">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-white">
          <Sparkles className="w-3.5 h-3.5 text-[#059669] dark:text-[#10B981]" />
          <span>Chart Analysis</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chart analysis panel"
          className="p-0.5 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
        {/* Operating Mode */}
        <div className="space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider font-semibold text-[#64748B] dark:text-[#94A3B8]">
            Operating Mode
          </div>
          <div className="space-y-1">
            {MODE_LABELS.map((m) => {
              const active = operatingMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => onModeChange(m.value)}
                  className={`w-full text-left p-2 rounded border transition-colors ${
                    active
                      ? 'border-[#059669] bg-[#059669]/5 dark:bg-[#10B981]/10'
                      : 'border-[#E2E8F0] dark:border-[#1C293B] hover:bg-[#F8FAFC] dark:hover:bg-[#151F30]'
                  }`}
                >
                  <div className="font-semibold text-[#0F172A] dark:text-white">{m.label}</div>
                  <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">{m.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Technical Snapshot */}
        {snapshot ? (
          <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0] dark:border-[#1C293B]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#0F172A] dark:text-white">
                {snapshot.symbol} · {snapshot.timeframe}
              </span>
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                  snapshot.trendBias === 'Bullish'
                    ? 'bg-emerald-50 text-[#059669] dark:bg-emerald-500/15 dark:text-[#10B981]'
                    : snapshot.trendBias === 'Bearish'
                    ? 'bg-red-50 text-[#EF4444] dark:bg-red-500/15 dark:text-red-400'
                    : 'bg-slate-100 text-[#475569] dark:bg-[#1C293B] dark:text-[#94A3B8]'
                }`}
              >
                {snapshot.trendBias}
              </span>
            </div>

            <div className="text-[10px] flex items-center gap-1.5 text-[#64748B] dark:text-[#94A3B8]">
              <Clock className="w-3 h-3 shrink-0" />
              <span className="font-mono">
                {snapshot.dataSource === 'MT5_AUTHENTICATED' ? 'MT5 Live' : 'Preview Only'} ·{' '}
                {new Date(snapshot.generatedAtUtc).toISOString().slice(11, 19)} UTC
              </span>
            </div>

            <p className="text-[11px] leading-relaxed text-[#334155] dark:text-[#CBD5E1] bg-[#F8FAFC] dark:bg-[#151F30] p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B]">
              {snapshot.summary}
            </p>

            <div className="space-y-1.5 text-[11px]">
              <div className="flex flex-col gap-0.5 p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B]">
                <span className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">
                  EMA Structure
                </span>
                <span className="text-[#0F172A] dark:text-[#F8FAFC] font-mono text-[10.5px]">
                  {snapshot.emaAlignment}
                </span>
              </div>

              <div className="flex flex-col gap-0.5 p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B]">
                <span className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">
                  Wilder RSI (14)
                </span>
                <span className="text-[#0F172A] dark:text-[#F8FAFC] font-mono text-[10.5px]">
                  {snapshot.rsiCondition}
                </span>
              </div>

              <div className="flex flex-col gap-0.5 p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B]">
                <span className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">
                  Bollinger Bands (20, 2)
                </span>
                <span className="text-[#0F172A] dark:text-[#F8FAFC] font-mono text-[10.5px]">
                  {snapshot.bollingerState}
                </span>
              </div>

              <div className="flex flex-col gap-0.5 p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B]">
                <span className="text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] font-semibold">
                  Volume
                </span>
                <span className="text-[#0F172A] dark:text-[#F8FAFC] font-mono text-[10.5px]">
                  {snapshot.volumeState}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 font-mono tabular-nums text-[10.5px]">
                <div className="p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B]">
                  <div className="text-[9.5px] font-sans uppercase text-[#64748B] dark:text-[#94A3B8]">Support (20b)</div>
                  <div className="font-semibold text-[#059669] dark:text-[#10B981]">
                    {snapshot.supportLevel.toFixed(decimals)}
                  </div>
                </div>
                <div className="p-2 rounded border border-[#E2E8F0] dark:border-[#1C293B]">
                  <div className="text-[9.5px] font-sans uppercase text-[#64748B] dark:text-[#94A3B8]">Resistance (20b)</div>
                  <div className="font-semibold text-[#EF4444]">
                    {snapshot.resistanceLevel.toFixed(decimals)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[#64748B]">No candles available to analyze.</p>
        )}

        <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#1C293B] flex items-start gap-1.5 text-[10px] text-[#64748B] dark:text-[#94A3B8]">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#059669] mt-0.5" />
          <span>
            Read-only analysis. Chart AI never adds drawings or places orders without explicit user confirmation and server-side risk authorization.
          </span>
        </div>
      </div>
    </aside>
  );
};
