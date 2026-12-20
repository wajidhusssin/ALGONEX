import React, { useState, useRef, useEffect } from 'react';
import { Activity, Eye, EyeOff, Plus, Trash2, X } from 'lucide-react';
import {
  INDICATOR_CATALOG,
  type IndicatorConfig,
  type IndicatorKind,
  type PriceSource,
} from '../../lib/chartIndicators';

interface IndicatorMenuProps {
  indicators: IndicatorConfig[];
  onAdd: (kind: IndicatorKind) => void;
  onUpdate: (id: string, patch: Partial<IndicatorConfig>) => void;
  onRemove: (id: string) => void;
}

const PRICE_SOURCES: Array<{ value: PriceSource; label: string }> = [
  { value: 'close', label: 'Close' },
  { value: 'open', label: 'Open' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
  { value: 'hl2', label: 'HL/2' },
  { value: 'hlc3', label: 'HLC/3' },
];

export const IndicatorMenu: React.FC<IndicatorMenuProps> = ({
  indicators,
  onAdd,
  onUpdate,
  onRemove,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const activeCount = indicators.filter((i) => i.enabled).length;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`h-7 px-2.5 rounded border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
          open
            ? 'bg-[#059669]/10 border-[#059669]/40 text-[#059669] dark:text-[#10B981]'
            : 'bg-white dark:bg-[#151F30] border-[#E2E8F0] dark:border-[#2A3B52] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#F8FAFC] dark:hover:bg-[#1C293B]'
        }`}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <Activity className="w-3.5 h-3.5" />
        <span>Indicators</span>
        <span className="font-mono text-[10px] tabular-nums text-[#64748B] dark:text-[#94A3B8]">
          ({activeCount})
        </span>
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 w-[340px] max-w-[92vw] z-40 rounded-lg border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] shadow-lg overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-[#E2E8F0] dark:border-[#1C293B] bg-[#F8FAFC] dark:bg-[#0F172A]">
            <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
              Indicators (5 Approved)
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-0.5 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white"
              aria-label="Close indicators menu"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Add catalog */}
          <div className="p-2.5 border-b border-[#E2E8F0] dark:border-[#1C293B] space-y-1">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#64748B] dark:text-[#94A3B8] px-1">
              Add Indicator
            </div>
            <div className="grid grid-cols-1 gap-1">
              {INDICATOR_CATALOG.map((item) => {
                const alreadySingle =
                  (item.kind === 'volume' || item.kind === 'rsi') &&
                  indicators.some((i) => i.kind === item.kind);
                return (
                  <button
                    key={item.kind}
                    type="button"
                    disabled={alreadySingle}
                    onClick={() => onAdd(item.kind)}
                    className={`w-full flex items-center justify-between px-2 py-1.5 rounded text-left text-xs transition-colors ${
                      alreadySingle
                        ? 'opacity-45 cursor-not-allowed text-[#64748B]'
                        : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1C293B] text-[#0F172A] dark:text-[#F8FAFC]'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-medium">{item.name}</span>
                      <span className="ml-1.5 text-[10px] font-mono text-[#64748B] dark:text-[#94A3B8]">
                        ({item.shortName})
                      </span>
                      <p className="text-[10px] text-[#64748B] dark:text-[#94A3B8] truncate">
                        {item.description}
                      </p>
                    </div>
                    <Plus className="w-3.5 h-3.5 shrink-0 text-[#059669] dark:text-[#10B981]" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active instances */}
          <div className="max-h-64 overflow-y-auto p-2.5 space-y-2">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#64748B] dark:text-[#94A3B8] px-1">
              Active on Chart ({indicators.length})
            </div>
            {indicators.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] px-1 py-2">
                No indicators applied. Add one above.
              </p>
            ) : (
              indicators.map((ind) => (
                <div
                  key={ind.id}
                  className="p-2 rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-[#F8FAFC] dark:bg-[#0F172A] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: ind.color }}
                      />
                      <span className="text-xs font-medium text-[#0F172A] dark:text-white truncate">
                        {ind.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onUpdate(ind.id, { enabled: !ind.enabled })}
                        title={ind.enabled ? 'Hide indicator' : 'Show indicator'}
                        className="p-1 rounded text-[#475569] dark:text-[#94A3B8] hover:bg-white dark:hover:bg-[#1C293B]"
                      >
                        {ind.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemove(ind.id)}
                        title="Remove indicator"
                        className="p-1 rounded text-[#64748B] hover:text-[#EF4444] hover:bg-white dark:hover:bg-[#1C293B]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {ind.kind !== 'volume' && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <label className="flex items-center gap-1 text-[#475569] dark:text-[#94A3B8]">
                        <span>Period</span>
                        <input
                          type="number"
                          min={ind.kind === 'ema' || ind.kind === 'sma' ? 2 : 2}
                          max={200}
                          value={ind.period}
                          onChange={(e) => {
                            const val = Math.max(2, Math.min(200, Number(e.target.value) || ind.period));
                            onUpdate(ind.id, {
                              period: val,
                              label:
                                ind.kind === 'bb'
                                  ? `BB (${val}, ${ind.stdDev ?? 2})`
                                  : `${ind.kind.toUpperCase()} ${val}`,
                            });
                          }}
                          className="w-14 h-6 px-1.5 rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] text-[#0F172A] dark:text-white font-mono tabular-nums"
                        />
                      </label>

                      {ind.kind === 'bb' && (
                        <label className="flex items-center gap-1 text-[#475569] dark:text-[#94A3B8]">
                          <span>Std</span>
                          <input
                            type="number"
                            min={0.5}
                            max={4}
                            step={0.5}
                            value={ind.stdDev ?? 2}
                            onChange={(e) => {
                              const val = Math.max(0.5, Math.min(4, Number(e.target.value) || 2));
                              onUpdate(ind.id, {
                                stdDev: val,
                                label: `BB (${ind.period}, ${val})`,
                              });
                            }}
                            className="w-14 h-6 px-1.5 rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] text-[#0F172A] dark:text-white font-mono tabular-nums"
                          />
                        </label>
                      )}

                      <label className="flex items-center gap-1 text-[#475569] dark:text-[#94A3B8]">
                        <span>Src</span>
                        <select
                          value={ind.source}
                          onChange={(e) => onUpdate(ind.id, { source: e.target.value as PriceSource })}
                          className="h-6 px-1 rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] text-[#0F172A] dark:text-white text-[11px]"
                        >
                          {PRICE_SOURCES.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
