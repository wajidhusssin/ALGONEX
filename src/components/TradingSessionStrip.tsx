import React, { useEffect, useMemo, useState } from 'react';
import { Clock3, Globe2 } from 'lucide-react';

type Session = { name: string; zone: string; open: number; close: number };

const SESSIONS: Session[] = [
  { name: 'Sydney', zone: 'Australia/Sydney', open: 8, close: 17 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', open: 9, close: 18 },
  { name: 'London', zone: 'Europe/London', open: 8, close: 17 },
  { name: 'New York', zone: 'America/New_York', open: 8, close: 17 },
];

const REGION_LABELS: Record<string, string> = {
  'Asia/Dubai': 'Dubai · GST',
  'Europe/London': 'London · UK',
  'America/New_York': 'New York · ET',
  'America/Los_Angeles': 'Los Angeles · PT',
  'Asia/Tokyo': 'Tokyo · JST',
  'Asia/Singapore': 'Singapore · SGT',
  'Asia/Hong_Kong': 'Hong Kong · HKT',
  'Australia/Sydney': 'Sydney · AEDT',
  'Asia/Karachi': 'Karachi · PKT',
  'Asia/Kolkata': 'Mumbai · IST',
  'Europe/Berlin': 'Frankfurt · CET',
  'America/Toronto': 'Toronto · ET',
  UTC: 'UTC',
};

const partsInZone = (date: Date, zone: string) => Object.fromEntries(
  new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value])
);

const zonedTimeToUtc = (year: number, month: number, day: number, hour: number, zone: string) => {
  const target = Date.UTC(year, month - 1, day, hour);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = partsInZone(new Date(guess), zone);
    const represented = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
    guess += target - represented;
  }
  return guess;
};

const getSessionState = (session: Session, now: Date) => {
  const p = partsInZone(now, session.zone);
  const minuteOfDay = Number(p.hour) * 60 + Number(p.minute);
  const weekday = !['Sat', 'Sun'].includes(p.weekday);
  const active = weekday && minuteOfDay >= session.open * 60 && minuteOfDay < session.close * 60;
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: session.zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const y = Number(p.year), m = Number(p.month), d = Number(p.day);
  const target = active ? session.close : session.open;
  let targetDay = new Date(Date.UTC(y, m - 1, d));
  if (!active && (!weekday || minuteOfDay >= target * 60)) {
    do { targetDay = new Date(targetDay.getTime() + 86400000); }
    while ([0, 6].includes(targetDay.getUTCDay()));
  }
  const remainingSeconds = Math.max(0, Math.floor((zonedTimeToUtc(targetDay.getUTCFullYear(), targetDay.getUTCMonth() + 1, targetDay.getUTCDate(), target, session.zone) - now.getTime()) / 1000));
  const progress = active ? Math.min(100, ((minuteOfDay - session.open * 60) / ((session.close - session.open) * 60)) * 100) : 0;
  return { active, clock, remainingSeconds, progress };
};

const countdown = (seconds: number) => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return days ? `${days}d ${String(hours).padStart(2, '0')}h` : `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const positionInZone = (utcMs: number, zone: string) => {
  const p = partsInZone(new Date(utcMs), zone);
  return Number(p.hour) + Number(p.minute) / 60 + Number(p.second) / 3600;
};

const sessionWindow = (session: Session, now: Date, displayZone: string) => {
  const p = partsInZone(now, session.zone);
  const y = Number(p.year), m = Number(p.month), d = Number(p.day);
  const startUtc = zonedTimeToUtc(y, m, d, session.open, session.zone);
  const endUtc = zonedTimeToUtc(y, m, d, session.close, session.zone);
  const start = positionInZone(startUtc, displayZone);
  const end = positionInZone(endUtc, displayZone);
  return { start, end, wraps: end <= start };
};

const formatAxisTime = (hour: number, zone: string, now: Date) => {
  const p = partsInZone(now, zone);
  const date = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), hour));
  return new Intl.DateTimeFormat('en', { timeZone: 'UTC', hour: 'numeric', hour12: true }).format(date).toLowerCase();
};

export const TradingSessionStrip: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  const [region, setRegion] = useState(() => window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    const syncRegion = (event?: Event) => {
      const selected = (event as CustomEvent<string> | undefined)?.detail || window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai';
      setRegion(selected);
    };
    window.addEventListener('algonex-region-change', syncRegion);
    window.addEventListener('storage', syncRegion);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('algonex-region-change', syncRegion);
      window.removeEventListener('storage', syncRegion);
    };
  }, []);

  const states = useMemo(() => SESSIONS.map(session => ({
    session,
    ...getSessionState(session, now),
    window: sessionWindow(session, now, region),
  })), [now, region]);
  const activeNames = states.filter(item => item.active).map(item => item.session.name);
  const marketOpen = activeNames.length > 0;
  const nextSession = marketOpen ? null : [...states].sort((a, b) => a.remainingSeconds - b.remainingSeconds)[0];
  const overlapActive = activeNames.length > 1;
  const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: region, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const currentHour = positionInZone(now.getTime(), region);
  const ticks = Array.from({ length: 12 }, (_, i) => i * 2);
  const regionLabel = REGION_LABELS[region] || region;

  return (
    <section aria-label="Current forex trading sessions" className="mx-auto w-full min-w-0 shrink-0 border-b border-sky-200 bg-gradient-to-r from-[#F8FBFF] via-[#EEF5FC] to-[#E5EFF9] px-2 py-1 text-slate-800 shadow-sm sm:w-[88%] sm:px-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
        <div className="flex items-center gap-1.5">
          <Globe2 className="h-3.5 w-3.5 text-sky-700" />
          <span className="text-sm font-black uppercase tracking-[0.10em] text-slate-800">Trading Sessions</span>
          <span className="rounded-md border border-slate-300 bg-white/80 px-1.5 py-0.5 text-xs font-extrabold text-slate-800">{regionLabel} · {localTime}</span>
        </div>
        <div className={`flex items-center gap-1.5 rounded-md border px-2 py-1 ${marketOpen ? 'border-emerald-300 bg-emerald-50' : 'border-amber-300 bg-amber-50'}`} aria-live="polite">
          <Clock3 className={`h-3 w-3 ${marketOpen ? 'text-emerald-700' : 'text-amber-700'}`} />
          <span className={`text-xs font-black uppercase tracking-wide text-slate-800`}>
            {marketOpen ? (overlapActive ? 'Session overlap active' : 'Forex market open') : 'Forex market closed'}
          </span>
          <span className="text-xs font-black text-slate-800">
            {marketOpen ? activeNames.join(' + ') : `Next: ${nextSession?.session.name || 'Sydney'} in ${countdown(nextSession?.remainingSeconds || 0)}`}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border border-sky-200/20 bg-white/90 shadow-inner">
        <div className="min-w-[680px] px-2.5 py-1.5">
          <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-2">
            <div className="flex items-end pb-0.5 text-xs font-black uppercase tracking-wider text-slate-800">Session</div>
            <div className="relative grid grid-cols-12 border-b border-slate-300 pb-0.5">
              {ticks.map(hour => (
                <div key={hour} className="text-left text-[11px] font-extrabold font-mono tabular-nums text-slate-800">{formatAxisTime(hour, region, now)}</div>
              ))}
            </div>
            {states.map(({ session, active, clock, remainingSeconds, progress, window }) => {
              const left = window.start / 24 * 100;
              const width = (session.close - session.open) / 24 * 100;
              const segments = window.wraps
                ? [{ left, width: 100 - left }, { left: 0, width: window.end / 24 * 100 }]
                : [{ left, width }];
              return (
                <React.Fragment key={session.name}>
                  <div className="flex min-w-0 items-center gap-1 text-xs font-extrabold text-slate-800">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-emerald-300 shadow-[0_0_7px_rgba(110,231,183,.8)]' : 'bg-slate-400'}`} />
                    <span className="truncate text-xs font-black text-slate-800">{session.name}</span>
                    <span className="ml-auto font-mono text-[11px] font-extrabold tabular-nums text-slate-800">{clock}</span>
                  </div>
                  <div className="relative h-7 border-b border-slate-200 bg-[linear-gradient(to_right,rgba(100,116,139,.18)_1px,transparent_1px)]" style={{ backgroundSize: '8.333333% 100%' }}>
                    {segments.map((segment, index) => (
                      <div key={index} className={`absolute top-1 h-5 overflow-hidden rounded-sm border shadow-sm ${active ? 'border-emerald-500/70 bg-emerald-100 shadow-emerald-400/10' : 'border-sky-400/60 bg-sky-100'}`} style={{ left: `${segment.left}%`, width: `${segment.width}%` }}>
                        {active && index === 0 && <div className="h-full rounded-sm bg-emerald-400/70" style={{ width: `${progress}%` }} />}
                      </div>
                    ))}
                    <div className="absolute -top-1 bottom-0 z-10 w-px bg-sky-700 shadow-[0_0_5px_rgba(14,116,144,.35)]" style={{ left: `${currentHour / 24 * 100}%` }} />
                  </div>
                  <div className="col-span-2 -mt-0.5 flex justify-end text-[11px] font-extrabold text-slate-800">
                    {active ? <span className="font-extrabold text-slate-800">OPEN · closes in {countdown(remainingSeconds)}</span> : <span>CLOSED · opens in {countdown(remainingSeconds)}</span>}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] font-extrabold text-slate-800">
            <span>00:00</span><span>12:00</span><span>24:00</span>
            <span className="font-bold text-slate-800">All times: {regionLabel}</span>
          </div>
        </div>
      </div>
    </section>
  );
};
