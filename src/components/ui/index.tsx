import React from 'react';
import { cn } from '../utils/cn';

/* Reusable Stripe/Mercury/Linear-inspired SaaS UI primitives
   All classes support pure white Light Mode and preserved Dark Mode via Tailwind `dark:` variants. */

export const surfaceCard =
  'bg-white dark:bg-[#151F30] border border-slate-200/90 dark:border-[#26364D] rounded-2xl shadow-[0_8px_30px_rgba(15,35,65,0.045)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.16)]';

export const surfaceSubtle =
  'bg-white/80 dark:bg-[#111A29] border border-slate-200/80 dark:border-[#26364D] rounded-2xl';

export const inputBase =
  'w-full h-10 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#2A3B52] rounded-lg px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15 disabled:bg-slate-50 disabled:dark:bg-[#111A29] disabled:text-slate-500';

export const selectBase =
  'w-full h-10 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#2A3B52] rounded-lg px-3 text-sm text-slate-900 dark:text-slate-100 transition-colors focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15';

export const textareaBase =
  'w-full bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#2A3B52] rounded-lg px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15 resize-none';

export const labelBase =
  'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5';

export const tableHeaderCell =
  'py-3 px-4 text-[12px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#111A29] whitespace-nowrap';

export const tableCell =
  'py-3.5 px-4 text-[13px] text-slate-700 dark:text-slate-300 whitespace-nowrap';

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#15345F] hover:bg-[#0F294D] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-sm font-semibold shadow-sm shadow-[#15345F]/15 transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40';

export const btnSecondary =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-white dark:bg-[#1C293B] hover:bg-slate-50 dark:hover:bg-[#243449] text-[#19365E] dark:text-slate-100 border border-slate-200 dark:border-[#2A3B52] text-sm font-semibold shadow-sm transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/30';

export const btnDanger =
  'inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-white dark:bg-red-950/30 hover:bg-red-50 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/60 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/30';

export const btnDangerSolid =
  'inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40';

export const PageHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ title, description, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200/80 dark:border-[#26364D]">
    <div className="min-w-0">
      <h1 className="text-[26px] font-extrabold tracking-[-0.035em] text-[#122D52] dark:text-white text-balance">
        {title}
      </h1>
      {description && (
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
          {description}
        </p>
      )}
    </div>
    {actions && (
      <div className="flex items-center gap-2.5 flex-wrap shrink-0">
        {actions}
      </div>
    )}
  </div>
);

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}> = ({ children, className, padding = 'md' }) => {
  const padMap = {
    none: '',
    sm: 'p-4',
    md: 'p-5',
    lg: 'p-6',
  };
  return (
    <div className={cn(surfaceCard, padMap[padding], className)}>
      {children}
    </div>
  );
};

export const KpiCard: React.FC<{
  label: string;
  value: string;
  subtext?: string;
  trend?: 'positive' | 'negative' | 'neutral';
  icon?: React.ReactNode;
  valueClassName?: string;
}> = ({ label, value, subtext, trend = 'neutral', icon, valueClassName }) => {
  const subtextColor =
    trend === 'positive'
      ? 'text-emerald-600 dark:text-emerald-400'
      : trend === 'negative'
      ? 'text-red-600 dark:text-red-400'
      : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="bg-white dark:bg-[#151F30] border border-slate-200 dark:border-[#1C293B] rounded-xl p-5 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
          {label}
        </span>
        {icon && (
          <div className="w-9 h-9 rounded-xl bg-[#F0F5FA] dark:bg-[#1C293B] text-[#355477] dark:text-slate-300 ring-1 ring-slate-200/70 dark:ring-[#33445B] flex items-center justify-center shrink-0">
            {icon}
          </div>
        )}
      </div>
      <div>
        <div
          className={cn(
            'text-2xl font-semibold tracking-tight text-slate-900 dark:text-white font-mono tabular-nums',
            valueClassName
          )}
        >
          {value}
        </div>
        {subtext && (
          <p className={cn('text-xs mt-1 tabular-nums', subtextColor)}>
            {subtext}
          </p>
        )}
      </div>
    </div>
  );
};

export const InlineBanner: React.FC<{
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', title, children, action, className }) => {
  const styles = {
    success:
      'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-200',
    warning:
      'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-900 dark:text-amber-200',
    danger:
      'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/50 text-red-900 dark:text-red-200',
    info:
      'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/50 text-blue-900 dark:text-blue-200',
    neutral:
      'bg-slate-50 dark:bg-[#111A29] border-slate-200 dark:border-[#1C293B] text-slate-700 dark:text-slate-300',
  };
  return (
    <div
      className={cn(
        'border rounded-xl px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3',
        styles[tone],
        className
      )}
    >
      <div className="min-w-0">
        {title && <div className="font-semibold text-sm">{title}</div>}
        <div className={cn('text-xs leading-relaxed', title && 'mt-0.5 opacity-90')}>
          {children}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};

export const ProgressBar: React.FC<{
  value: number;
  max: number;
  tone?: 'emerald' | 'amber' | 'red' | 'blue';
  label?: string;
  valueLabel?: string;
}> = ({ value, max, tone = 'emerald', label, valueLabel }) => {
  const pct = Math.min(100, Math.max(0, max > 0 ? (value / max) * 100 : 0));
  const barColor = {
    emerald: 'bg-emerald-600 dark:bg-emerald-500',
    amber: 'bg-amber-500',
    red: 'bg-red-600 dark:bg-red-500',
    blue: 'bg-blue-600 dark:bg-blue-500',
  }[tone];

  return (
    <div className="space-y-1.5">
      {(label || valueLabel) && (
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
          <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
            {valueLabel}
          </span>
        </div>
      )}
      <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-[#1C293B] overflow-hidden">
        <div
          className={cn('h-full rounded-full transition-all duration-300', barColor)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="py-12 px-6 text-center flex flex-col items-center justify-center gap-3">
    <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-[#1C293B] text-slate-400 dark:text-slate-500 flex items-center justify-center">
      {icon}
    </div>
    <div>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
        {description}
      </p>
    </div>
    {action && <div className="mt-1">{action}</div>}
  </div>
);

export const SegmentedControl = <T extends string>({
  options,
  value,
  onChange,
  size = 'sm',
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  size?: 'xs' | 'sm';
}) => (
  <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B]">
    {options.map((opt) => {
      const active = opt.value === value;
      return (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            'rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
            size === 'xs' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs',
            active
              ? 'bg-white dark:bg-[#1C293B] text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          )}
        >
          {opt.label}
        </button>
      );
    })}
  </div>
);
