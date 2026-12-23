import React, { useEffect, useState } from 'react';
import { Clock3, Globe2 } from 'lucide-react';

type Session = { name: string; city: string; zone: string; open: number; close: number };

const SESSIONS: Session[] = [
  { name: 'Sydney', city: 'Sydney', zone: 'Australia/Sydney', open: 8, close: 17 },
  { name: 'Tokyo', city: 'Tokyo', zone: 'Asia/Tokyo', open: 9, close: 18 },
  { name: 'London', city: 'London', zone: 'Europe/London', open: 8, close: 17 },
  { name: 'New York', city: 'New York', zone: 'America/New_York', open: 8, close: 17 },
];

function getSessionState(session: Session, now: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: session.zone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const weekday = parts.find(part => part.type === 'weekday')?.value || '';
  const hour = Number(parts.find(part => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find(part => part.type === 'minute')?.value || 0);
  const isWeekday = !['Sat', 'Sun'].includes(weekday);
  const minutes = hour * 60 + minute;
  const active = isWeekday && minutes >= session.open * 60 && minutes < session.close * 60;
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: session.zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  return { active, clock };
}

export const TradingSessionStrip: React.FC = () => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const states = SESSIONS.map(session => ({ session, ...getSessionState(session, now) }));
  const activeNames = states.filter(item => item.active).map(item => item.session.name);
  const marketOpen = activeNames.length > 0;

  return (
    <section aria-label="Current forex trading sessions" className="shrink-0 border-b border-[#244563] bg-[#0B2F55] px-3 py-2 text-white sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex shrink-0 items-center gap-2 border-r border-white/15 pr-3">
          <Globe2 className="h-4 w-4 text-sky-200" />
          <span className="text-[10px] font-bold uppercase tracking-[0.12em] sm:text-[11px]">Trading Sessions</span>
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
          {states.map(({ session, active, clock }) => (
            <div key={session.name} className={`flex shrink-0 items-center gap-2 rounded-md border px-2.5 py-1 ${active ? 'border-emerald-300/60 bg-emerald-400/15' : 'border-white/10 bg-white/5'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-300 shadow-[0_0_7px_rgba(110,231,183,.8)]' : 'bg-slate-400'}`} />
              <span className="text-[11px] font-semibold">{session.name}</span>
              <span className="font-mono text-[10px] tabular-nums text-slate-300">{clock}</span>
              <span className={`text-[9px] font-bold uppercase tracking-wide ${active ? 'text-emerald-200' : 'text-slate-400'}`}>{active ? 'Open' : 'Closed'}</span>
            </div>
          ))}
        </div>
        <div className="hidden shrink-0 items-center gap-1.5 border-l border-white/15 pl-3 md:flex">
          <Clock3 className="h-3.5 w-3.5 text-sky-200" />
          <span className="text-[10px] font-semibold text-slate-200">{marketOpen ? activeNames.join(' + ') + ' session' + (activeNames.length > 1 ? ' overlap' : '') : 'FX market closed'}</span>
        </div>
      </div>
    </section>
  );
};
