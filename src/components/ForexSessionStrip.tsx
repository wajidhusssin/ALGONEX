import React, { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';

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
const dubaiMinutes = (time: number) => {
  const p = parts(new Date(time), 'Asia/Dubai');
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
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const rows = SESSIONS.map((session) => {
    const state = sessionState(session, now);
    const openMinute = dubaiMinutes(state.open);
    let closeMinute = dubaiMinutes(state.close);
    if (closeMinute <= openMinute) closeMinute += 1440;
    return { session, ...state, openMinute, closeMinute };
  });
  const active = rows.filter((row) => row.isOpen);
  const next = rows.filter((row) => !row.isOpen).sort((a, b) => a.nextOpen - b.nextOpen)[0];
  const currentMinute = dubaiMinutes(now.getTime());
  const hourLabels = Array.from({ length: 9 }, (_, i) => i * 3);
  return <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-[#111c2c]">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-[#17263a]">
      <div className="flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"><Activity className="h-4 w-4"/></span><div><h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">FOREX MARKET SESSIONS</h2><p className="text-[10px] text-slate-500 dark:text-slate-400">Global market hours · Live session clock</p></div></div>
      <div className="text-right"><div className="font-mono text-sm font-bold tabular-nums text-slate-800 dark:text-slate-100">{dubaiTime(now.getTime())} <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">GST</span></div><div className="text-[10px] text-slate-500 dark:text-slate-400">Dubai time (UTC+4)</div></div>
    </div>
    <div className="px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-medium text-slate-500 dark:text-slate-400"><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-emerald-500"/> Open session</span><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-slate-300 dark:bg-slate-600"/> Closed hours</span><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 w-px bg-rose-500"/> Current Dubai time</span></div>
      <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-2">
        <div className="h-6"/>
        <div className="relative h-6 border-b border-slate-200 dark:border-slate-700">{hourLabels.map((hour) => <span key={hour} className="absolute top-0 -translate-x-1/2 font-mono text-[9px] text-slate-500 dark:text-slate-400" style={{ left: (hour / 24 * 100) + '%' }}>{String(hour).padStart(2, '0')}:00</span>)}</div>
        {rows.map((row) => <React.Fragment key={row.session.name}>
          <div className="flex h-11 items-center text-[11px] font-bold text-slate-700 dark:text-slate-200">{row.session.name}</div>
          <div className="relative my-1 h-9 overflow-hidden rounded-sm border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80">
            {Array.from({ length: 8 }, (_, i) => <span key={i} className="absolute inset-y-0 border-l border-slate-200/80 dark:border-slate-600/60" style={{ left: (i * 12.5) + '%' }}/>)}
            <div className={row.isOpen ? 'absolute inset-y-1 rounded-sm border border-emerald-600 bg-emerald-500/90 shadow-sm' : 'absolute inset-y-1 rounded-sm border border-sky-500/40 bg-sky-400/35 dark:border-sky-400/30 dark:bg-sky-400/20'} style={{ left: (row.openMinute / 1440 * 100) + '%', width: (Math.min(row.closeMinute, 1440) - row.openMinute) / 1440 * 100 + '%' }}/>
            {row.closeMinute > 1440 && <div className={row.isOpen ? 'absolute inset-y-1 left-0 rounded-sm border border-emerald-600 bg-emerald-500/90' : 'absolute inset-y-1 left-0 rounded-sm border border-sky-500/40 bg-sky-400/35 dark:border-sky-400/30 dark:bg-sky-400/20'} style={{ width: ((row.closeMinute - 1440) / 1440 * 100) + '%' }}/>}
            <div className="absolute inset-y-0 z-10 w-px bg-rose-500 shadow-[0_0_5px_rgba(244,63,94,.7)]" style={{ left: (currentMinute / 1440 * 100) + '%' }}/>
            <span className="absolute inset-y-0 left-2 z-20 flex items-center text-[9px] font-semibold text-slate-700 dark:text-slate-100">{dubaiTime(row.open)}–{dubaiTime(row.close)}</span>
          </div>
        </React.Fragment>)}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{rows.map((row) => <div key={row.session.name} className="flex items-center justify-between rounded-md border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800/35"><span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">{row.session.name}</span><span className={row.isOpen ? 'text-[9px] font-bold text-emerald-600 dark:text-emerald-400' : 'text-[9px] font-semibold text-slate-400 dark:text-slate-500'}>{row.isOpen ? '● OPEN' : 'CLOSED'}</span></div>)}</div>
      <p className="mt-3 text-[10px] text-slate-500 dark:text-slate-400">{active.length ? 'Active now: ' + active.map((r) => r.session.name).join(' + ') : 'All main sessions closed'}{next ? ' · Next: ' + next.session.name + ' in ' + countdown(next.nextOpen - now.getTime()) : ''}. Times shown in Dubai GST; indicative market-centre hours, broker hours may differ.</p>
    </div>
  </section>;
};