import React, { useEffect, useState } from 'react';
import { Activity, Globe2 } from 'lucide-react';

type Session = { name: string; zone: string; openHour: number; closeHour: number };
const SESSIONS: Session[] = [
  { name: 'Sydney', zone: 'Australia/Sydney', openHour: 8, closeHour: 17 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', openHour: 9, closeHour: 18 },
  { name: 'London', zone: 'Europe/London', openHour: 8, closeHour: 17 },
  { name: 'New York', zone: 'America/New_York', openHour: 8, closeHour: 17 }
];
const REGIONS = [
  { label: 'Dubai (GST)', zone: 'Asia/Dubai' },
  { label: 'London (UK)', zone: 'Europe/London' },
  { label: 'New York (US Eastern)', zone: 'America/New_York' },
  { label: 'Los Angeles (US Pacific)', zone: 'America/Los_Angeles' },
  { label: 'Tokyo (Japan)', zone: 'Asia/Tokyo' },
  { label: 'Singapore', zone: 'Asia/Singapore' },
  { label: 'Hong Kong', zone: 'Asia/Hong_Kong' },
  { label: 'Sydney (Australia)', zone: 'Australia/Sydney' },
  { label: 'Karachi (Pakistan)', zone: 'Asia/Karachi' },
  { label: 'Mumbai (India)', zone: 'Asia/Kolkata' },
  { label: 'Frankfurt (Germany)', zone: 'Europe/Berlin' },
  { label: 'Toronto (Canada Eastern)', zone: 'America/Toronto' },
  { label: 'UTC', zone: 'UTC' }
];
const parts = (date: Date, zone: string) => {
  const values = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  return Object.fromEntries(values.map((p) => [p.type, Number(p.value)])) as Record<string, number>;
};
const zonedHour = (year: number, month: number, day: number, hour: number, zone: string) => {
  const target = Date.UTC(year, month - 1, day, hour);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess), zone);
    guess += target - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  return guess;
};
const sessionState = (session: Session, now: Date) => {
  const local = parts(now, session.zone);
  const noon = zonedHour(local.year, local.month, local.day, 12, session.zone);
  const weekday = new Date(noon).getUTCDay();
  const open = zonedHour(local.year, local.month, local.day, session.openHour, session.zone);
  const close = zonedHour(local.year, local.month, local.day, session.closeHour, session.zone);
  const isOpen = weekday >= 1 && weekday <= 5 && now.getTime() >= open && now.getTime() < close;
  let nextOpen = open;
  if (!isOpen && (now.getTime() >= open || weekday === 0 || weekday === 6)) {
    for (let d = 1; d <= 3; d++) {
      const candidate = new Date(Date.UTC(local.year, local.month - 1, local.day + d, 12));
      if (candidate.getUTCDay() >= 1 && candidate.getUTCDay() <= 5) {
        nextOpen = zonedHour(candidate.getUTCFullYear(), candidate.getUTCMonth() + 1, candidate.getUTCDate(), session.openHour, session.zone);
        break;
      }
    }
  }
  return { isOpen, open, close, nextOpen };
};
const regionTime = (time: number, zone: string) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(time));
const regionMinutes = (time: number, zone: string) => {
  const p = parts(new Date(time), zone);
  return p.hour * 60 + p.minute;
};
const countdown = (ms: number) => {
  const mins = Math.max(0, Math.floor(ms / 60000));
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const minutes = mins % 60;
  return (days ? days + 'd ' : '') + hours + 'h ' + minutes + 'm';
};

export const ForexSessionStrip: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  const [region, setRegion] = useState(() => window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai');
  const regionLabel = REGIONS.find((item) => item.zone === region)?.label || 'Selected region';
  const changeRegion = (zone: string) => {
    setRegion(zone);
    window.localStorage.setItem('algonex-session-region', zone);
    window.dispatchEvent(new CustomEvent('algonex-region-change', { detail: zone }));
  };
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const rows = SESSIONS.map((session) => ({ session, ...sessionState(session, now) }));
  const active = rows.filter((row) => row.isOpen);
  const next = rows.filter((row) => !row.isOpen).sort((a, b) => a.nextOpen - b.nextOpen)[0];
  return <section className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm dark:border-slate-700 dark:bg-[#111c2c]">
    <div className="flex shrink-0 items-center gap-2">
      <span className="flex h-7 w-7 items-center justify-center rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"><Activity className="h-3.5 w-3.5"/></span>
      <span className="whitespace-nowrap text-[11px] font-extrabold tracking-wide text-slate-900 dark:text-slate-100">FOREX MARKET SESSIONS</span>
    </div>
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
      {rows.map((row) => <div key={row.session.name} className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200">{row.session.name}</span>
        <span className="font-mono text-[9px] text-slate-500 dark:text-slate-400">{regionTime(row.open, region)}–{regionTime(row.close, region)}</span>
        <span className={row.isOpen ? 'rounded px-1.5 py-0.5 text-[8px] font-extrabold text-emerald-700 bg-emerald-100 dark:bg-emerald-400/15 dark:text-emerald-300' : 'rounded px-1.5 py-0.5 text-[8px] font-bold text-slate-500 bg-slate-100 dark:bg-slate-700 dark:text-slate-300'}>{row.isOpen ? 'OPEN' : 'CLOSED'}</span>
      </div>)}
    </div>
    <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
      <label className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[9px] font-semibold text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"><Globe2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400"/><span className="sr-only">Select your region</span><select aria-label="Select your region for session times" value={region} onChange={(event) => changeRegion(event.target.value)} className="max-w-[125px] bg-transparent text-[9px] font-semibold outline-none"><option value="Asia/Dubai">Dubai (GST)</option>{REGIONS.filter((item) => item.zone !== 'Asia/Dubai').map((item) => <option key={item.zone} value={item.zone}>{item.label}</option>)}</select></label>
      <span className="whitespace-nowrap font-mono text-[11px] font-bold tabular-nums text-slate-800 dark:text-slate-100">{regionTime(now.getTime(), region)} <span className="text-[9px] font-semibold text-slate-500">{regionLabel}</span></span>
    </div>
    <div className="w-full border-t border-slate-100 pt-1 text-[9px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
      {active.length ? 'Active: ' + active.map((r) => r.session.name).join(' + ') : 'All main sessions closed'}{next ? ' · Next: ' + next.session.name + ' in ' + countdown(next.nextOpen - now.getTime()) : ''} · Indicative market hours; broker hours may differ.
    </div>
  </section>;
};