import React, { useEffect, useState } from 'react';
import { Clock3, Globe2 } from 'lucide-react';

type Session = { name: string; zone: string; open: number; close: number };

const SESSIONS: Session[] = [
  { name: 'Sydney', zone: 'Australia/Sydney', open: 8, close: 17 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', open: 9, close: 18 },
  { name: 'London', zone: 'Europe/London', open: 8, close: 17 },
  { name: 'New York', zone: 'America/New_York', open: 8, close: 17 },
];

function getSessionState(session: Session, now: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: session.zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const weekday = parts.find(part => part.type === 'weekday')?.value || '';
  const hour = Number(parts.find(part => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find(part => part.type === 'minute')?.value || 0);
  const minutes = hour * 60 + minute;
  const isWeekday = !['Sat', 'Sun'].includes(weekday);
  const active = isWeekday && minutes >= session.open * 60 && minutes < session.close * 60;

  // Countdown to the next session boundary, using the session's own local calendar.
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: session.zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const year = Number(dateParts.find(part => part.type === 'year')?.value);
  const month = Number(dateParts.find(part => part.type === 'month')?.value);
  const day = Number(dateParts.find(part => part.type === 'day')?.value);
  const localDate = new Date(Date.UTC(year, month - 1, day));
  const targetMinutes = active ? session.close * 60 : session.open * 60;
  let daysAhead = 0;
  if (!active) {
    if (isWeekday && minutes < targetMinutes) daysAhead = 0;
    else {
      daysAhead = 1;
      while (daysAhead < 7) {
        const candidate = new Date(localDate.getTime() + daysAhead * 86400000);
        const weekdayIndex = candidate.getUTCDay();
        if (weekdayIndex !== 0 && weekdayIndex !== 6) break;
        daysAhead++;
      }
    }
  }
  const remainingSeconds = Math.max(0, ((daysAhead * 1440 + targetMinutes - minutes) * 60) - now.getSeconds());
  const elapsed = Math.max(0, minutes - session.open * 60);
  const progress = active ? Math.min(100, (elapsed / ((session.close - session.open) * 60)) * 100) : 0;
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: session.zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return { active, clock, remainingSeconds, progress };
}

function countdown(seconds: number) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return days > 0 ? `${days}d ${String(hours).padStart(2, '0')}h` : `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const TradingSessionStrip: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const states = SESSIONS.map(session => ({ session, ...getSessionState(session, now) }));
  const activeNames = states.filter(item => item.active).map(item => item.session.name);
  const marketOpen = activeNames.length > 0;
  const nextSession = marketOpen ? null : [...states].sort((a, b) => a.remainingSeconds - b.remainingSeconds)[0];
  const overlapActive = activeNames.length > 1;

  return (
    <section aria-label="Current forex trading sessions" className="shrink-0 border-b border-[#244563] bg-[#0B2F55] px-3 py-2 text-white sm:px-5">
      <div className="flex min-w-0 flex-col gap-2 xl:flex-row xl:items-center xl:gap-3">
        <div className="flex shrink-0 items-center gap-2 xl:border-r xl:border-white/15 xl:pr-3">
          <Globe2 className="h-4 w-4 text-sky-200" />
          <span className="text-[10px] font-bold uppercase tracking-[0.12em] sm:text-[11px]">Trading Sessions</span>
        </div>
        <div className="grid w-full min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {states.map(({ session, active, clock, remainingSeconds, progress }) => (
            <div key={session.name} className={`min-w-0 overflow-hidden rounded-md border px-2.5 py-2 ${active ? 'border-emerald-300/60 bg-emerald-400/10' : 'border-white/10 bg-white/5'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-emerald-300 shadow-[0_0_7px_rgba(110,231,183,.8)]' : 'bg-slate-400'}`} />
                  <span className="text-[11px] font-semibold">{session.name}</span>
                  <span className="font-mono text-[10px] tabular-nums text-slate-300">{clock}</span>
                </div>
                <span className={`shrink-0 text-[9px] font-bold uppercase ${active ? 'text-emerald-200' : 'text-slate-400'}`}>{active ? 'OPEN' : 'CLOSED'}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-label={`${session.name} session progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
                <div className={`h-full rounded-full transition-[width] duration-700 ${active ? 'bg-emerald-300' : 'bg-sky-400/70'}`} style={{ width: `${active ? progress : 0}%` }} />
              </div>
              <div className="mt-1 flex items-center justify-between gap-1 text-[9px] text-slate-300">
                <span>{active ? 'Closes in' : 'Opens in'}</span>
                <span className="font-mono font-semibold tabular-nums text-white">{countdown(remainingSeconds)}</span>
              </div>
            </div>
          ))}
        </div>
        <div className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2.5 py-2 ${marketOpen ? 'border-emerald-300/40 bg-emerald-400/10' : 'border-amber-300/40 bg-amber-400/10'}`} aria-live="polite">
          <Clock3 className={`h-3.5 w-3.5 shrink-0 ${marketOpen ? 'text-emerald-200' : 'text-amber-200'}`} />
          <span className={`text-[10px] font-extrabold uppercase tracking-wide ${marketOpen ? 'text-emerald-100' : 'text-amber-100'}`}>
            {marketOpen ? (overlapActive ? 'Session overlap active' : 'Forex market open') : 'Forex market closed'}
          </span>
          <span className="min-w-0 break-words text-[10px] font-semibold text-white">
            {marketOpen ? activeNames.join(' + ') + (overlapActive ? ' are trading simultaneously' : ' session is currently active') : `Next: ${nextSession?.session.name || 'Sydney'} opens in ${countdown(nextSession?.remainingSeconds || 0)}`}
          </span>
        </div>
      </div>
    </section>
  );
};
