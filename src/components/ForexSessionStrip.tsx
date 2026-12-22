import React, { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { Card } from './ui';

type Session = { name: string; zone: string; openHour: number; closeHour: number };
const SESSIONS: Session[] = [
  { name: 'Sydney', zone: 'Australia/Sydney', openHour: 7, closeHour: 16 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', openHour: 9, closeHour: 18 },
  { name: 'London', zone: 'Europe/London', openHour: 8, closeHour: 17 },
  { name: 'New York', zone: 'America/New_York', openHour: 8, closeHour: 17 }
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
const dubaiTime = (time: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(time));
const countdown = (ms: number) => {
  const mins = Math.max(0, Math.floor(ms / 60000));
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const minutes = mins % 60;
  return (days ? days + 'd ' : '') + hours + 'h ' + minutes + 'm';
};

export const ForexSessionStrip: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const rows = SESSIONS.map((session) => ({ session, ...sessionState(session, now) }));
  const active = rows.filter((row) => row.isOpen);
  const next = rows.filter((row) => !row.isOpen).sort((a, b) => a.nextOpen - b.nextOpen)[0];
  return <Card padding="md">
    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
      <div className="flex items-center gap-2"><Activity className="w-4 h-4 text-emerald-600"/><h2 className="text-sm font-semibold text-slate-900 dark:text-white">Forex session times</h2></div>
      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Dubai time {dubaiTime(now.getTime())} GST</span>
    </div>
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
      {rows.map((row) => <div key={row.session.name} className="rounded-lg border border-slate-200 dark:border-[#29364A] px-3 py-2">
        <div className="flex items-center justify-between gap-1"><span className="text-xs font-semibold text-slate-900 dark:text-white">{row.session.name}</span><span className={row.isOpen ? 'text-[9px] font-bold text-emerald-600 dark:text-emerald-400' : 'text-[9px] font-semibold text-slate-400'}>{row.isOpen ? '● OPEN' : 'CLOSED'}</span></div>
        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{dubaiTime(row.open)} – {dubaiTime(row.close)}</div>
        {!row.isOpen && <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">Opens in {countdown(row.nextOpen - now.getTime())}</div>}
      </div>)}
    </div>
    <p className="mt-2 text-[10px] text-slate-500 dark:text-slate-400">{active.length ? 'Active now: ' + active.map((r) => r.session.name).join(' + ') : 'All main sessions closed'}{next ? ' · Next: ' + next.session.name + ' in ' + countdown(next.nextOpen - now.getTime()) : ''}. Indicative market-centre hours; broker hours may differ.</p>
  </Card>;
};
