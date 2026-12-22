import React, { useState, useEffect } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Sun, Moon, Check, Palette, Monitor, Globe2 } from 'lucide-react';
import { Card, PageHeader, labelBase, selectBase } from '../ui';
import { cn } from '../utils/cn';

const palettes = [
  { id: 'emerald', name: 'Emerald', note: 'Classic trading green', color: '#059669', soft: '#ECFDF5' },
  { id: 'ocean', name: 'Ocean Blue', note: 'Institutional blue', color: '#2563EB', soft: '#EFF6FF' },
  { id: 'indigo', name: 'Royal Indigo', note: 'Refined indigo accent', color: '#6366F1', soft: '#EEF2FF' },
  { id: 'teal', name: 'Deep Teal', note: 'Calm, modern teal', color: '#0D9488', soft: '#F0FDFA' },
  { id: 'amber', name: 'Gold', note: 'Subtle premium gold', color: '#B7791F', soft: '#FFFBEB' },
  { id: 'slate', name: 'Graphite', note: 'Minimal neutral tone', color: '#475569', soft: '#F1F5F9' },
] as const;

export const SettingsView: React.FC = () => {
  const { theme, toggleTheme } = useTrading();
  const [accent, setAccent] = useState(() => localStorage.getItem('algonex-accent-theme') || 'emerald');
  const [timezone, setTimezone] = useState(
    () => localStorage.getItem('cabnexa_timezone') || 'UTC'
  );

  useEffect(() => {
    document.documentElement.dataset.accent = accent;
    localStorage.setItem('algonex-accent-theme', accent);
  }, [accent]);

  useEffect(() => {
    localStorage.setItem('cabnexa_timezone', timezone);
  }, [timezone]);

  const setMode = (target: 'light' | 'dark') => {
    if (theme !== target) toggleTheme();
  };

  return (
    <div className="space-y-6 w-full min-w-0">
      <PageHeader title="Settings" description="Personalize your trading workspace with professional display themes and regional preferences." />

      <Card padding="lg" className="space-y-5">
        <div className="pb-3 border-b border-slate-200 dark:border-[#1C293B]">
          <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-[var(--brand)]" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Display mode</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Choose a comfortable workspace brightness. Your selection is saved automatically.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {(['light', 'dark'] as const).map((mode) => (
            <button key={mode} type="button" onClick={() => setMode(mode)} aria-pressed={theme === mode}
              className={cn('p-4 rounded-xl border text-left transition-all space-y-3', theme === mode ? 'border-[var(--brand)] ring-2 ring-[var(--brand)]/15 bg-[var(--brand)]/5' : 'border-slate-200 dark:border-[#2A3B52] hover:border-slate-400 dark:hover:border-slate-500')}>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  {mode === 'light' ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4 text-slate-500 dark:text-slate-300" />}
                  {mode === 'light' ? 'Professional Light' : 'Midnight Dark'}
                </span>
                {theme === mode && <span className="w-5 h-5 rounded-full bg-[var(--brand)] text-white flex items-center justify-center"><Check className="w-3 h-3" /></span>}
              </div>
              <div className={cn('h-20 rounded-lg border p-2.5 flex gap-2', mode === 'light' ? 'bg-white border-slate-200' : 'bg-[#0B1220] border-slate-700')}>
                <div className={cn('w-9 rounded', mode === 'light' ? 'bg-slate-100' : 'bg-[#111c2c]')} />
                <div className="flex-1 space-y-2 pt-1">
                  <div className={cn('h-2 w-1/2 rounded', mode === 'light' ? 'bg-slate-200' : 'bg-slate-700')} />
                  <div className="h-5 w-full rounded" style={{ backgroundColor: palettes.find(p => p.id === accent)?.color, opacity: .22 }} />
                  <div className={cn('h-2 w-2/3 rounded', mode === 'light' ? 'bg-slate-100' : 'bg-slate-800')} />
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{mode === 'light' ? 'Bright white surfaces, crisp typography and clear contrast.' : 'Deep navy surfaces with restrained contrast for low-light trading.'}</p>
            </button>
          ))}
        </div>
      </Card>

      <Card padding="lg" className="space-y-5">
        <div className="pb-3 border-b border-slate-200 dark:border-[#1C293B]">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--brand)]" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Professional color themes</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Select an accent palette for buttons, highlights and key interface elements. Works with both display modes.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {palettes.map((p) => (
            <button key={p.id} type="button" onClick={() => setAccent(p.id)} aria-pressed={accent === p.id}
              className={cn('flex items-center gap-3 rounded-xl border p-3 text-left transition-all', accent === p.id ? 'border-[var(--brand)] ring-2 ring-[var(--brand)]/15 bg-[var(--brand)]/5' : 'border-slate-200 dark:border-[#2A3B52] hover:border-slate-400 dark:hover:border-slate-500')}>
              <span className="w-10 h-10 rounded-lg shadow-sm border border-black/5 flex items-center justify-center" style={{ backgroundColor: p.soft }}>
                <span className="w-5 h-5 rounded-full" style={{ backgroundColor: p.color }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-slate-900 dark:text-white">{p.name}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">{p.note}</span>
              </span>
              {accent === p.id && <Check className="w-4 h-4 text-[var(--brand)] shrink-0" />}
            </button>
          ))}
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-[#111A29] border border-slate-200 dark:border-[#26374D] px-3 py-2.5 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: palettes.find(p => p.id === accent)?.color }} />
          <span className="text-xs text-slate-600 dark:text-slate-300">Selected: <strong>{palettes.find(p => p.id === accent)?.name || 'Emerald'}</strong> · applies across supported interface accents.</span>
        </div>
      </Card>

      <Card padding="lg" className="space-y-4">
        <div className="pb-3 border-b border-slate-200 dark:border-[#1C293B]">
          <div className="flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-[var(--brand)]" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Regional settings</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Display timezone for timestamps and execution records.</p>
        </div>
        <div className="max-w-xs">
          <label className={labelBase} htmlFor="pref-tz">Preferred timezone</label>
          <select id="pref-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)} className={selectBase}>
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
