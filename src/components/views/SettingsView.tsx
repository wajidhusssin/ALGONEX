import React, { useState, useEffect } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Sun, Moon, Check } from 'lucide-react';
import { Card, PageHeader, labelBase, selectBase } from '../ui';
import { cn } from '../utils/cn';

export const SettingsView: React.FC = () => {
  const { theme, toggleTheme } = useTrading();
  const [timezone, setTimezone] = useState(
    () => localStorage.getItem('cabnexa_timezone') || 'UTC'
  );

  useEffect(() => {
    localStorage.setItem('cabnexa_timezone', timezone);
  }, [timezone]);

  const setMode = (target: 'light' | 'dark') => {
    if (theme !== target) toggleTheme();
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Settings"
        description="Manage workspace appearance and regional display preferences."
      />

      <Card padding="lg" className="space-y-5">
        <div className="pb-3 border-b border-slate-200 dark:border-[#1C293B]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Appearance
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Light Mode is the default theme. Your preference is saved automatically in this browser.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => setMode('light')}
            className={cn(
              'p-4 rounded-xl border text-left transition-colors cursor-pointer space-y-3',
              theme === 'light'
                ? 'border-emerald-600 bg-emerald-50/40'
                : 'border-slate-200 dark:border-[#2A3B52] bg-white dark:bg-[#111A29] hover:border-slate-300 dark:hover:border-slate-600'
            )}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Sun className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Light Mode
              </span>
              {theme === 'light' && (
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                  <Check className="w-3 h-3" />
                </span>
              )}
            </div>
            <div className="h-14 rounded-lg border border-slate-200 bg-white p-2 flex gap-2">
              <div className="w-8 rounded bg-slate-100 border border-slate-200" />
              <div className="flex-1 space-y-1.5 py-0.5">
                <div className="h-2 w-1/2 rounded bg-slate-200" />
                <div className="h-2 w-3/4 rounded bg-emerald-100" />
                <div className="h-2 w-2/5 rounded bg-slate-100" />
              </div>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pure white workspace with crisp slate typography and emerald accents.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setMode('dark')}
            className={cn(
              'p-4 rounded-xl border text-left transition-colors cursor-pointer space-y-3',
              theme === 'dark'
                ? 'border-emerald-500 bg-emerald-500/10'
                : 'border-slate-200 dark:border-[#2A3B52] bg-white dark:bg-[#111A29] hover:border-slate-300 dark:hover:border-slate-600'
            )}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Moon className="w-4 h-4 text-slate-500 dark:text-emerald-400" />
                Dark Mode
              </span>
              {theme === 'dark' && (
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                  <Check className="w-3 h-3" />
                </span>
              )}
            </div>
            <div className="h-14 rounded-lg border border-slate-800 bg-[#0B1220] p-2 flex gap-2">
              <div className="w-8 rounded bg-[#0A101C] border border-slate-800" />
              <div className="flex-1 space-y-1.5 py-0.5">
                <div className="h-2 w-1/2 rounded bg-slate-700" />
                <div className="h-2 w-3/4 rounded bg-emerald-900" />
                <div className="h-2 w-2/5 rounded bg-slate-800" />
              </div>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Deep navy trading environment designed for low-light sessions.
            </p>
          </button>
        </div>
      </Card>

      <Card padding="lg" className="space-y-4">
        <div className="pb-3 border-b border-slate-200 dark:border-[#1C293B]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Regional Settings
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Display timezone for timestamps and execution records.
          </p>
        </div>
        <div className="max-w-xs">
          <label className={labelBase} htmlFor="pref-tz">
            Preferred Timezone
          </label>
          <select
            id="pref-tz"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className={selectBase}
          >
            <option value="UTC">UTC (Coordinated Universal Time)</option>
            <option value="EST">EST (Eastern Standard Time)</option>
            <option value="GMT">GMT (Greenwich Mean Time)</option>
            <option value="GST">GST (Gulf Standard Time)</option>
          </select>
        </div>
      </Card>
    </div>
  );
};
