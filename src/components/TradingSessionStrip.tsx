import React, { useEffect, useMemo, useState } from 'react';
import { Clock3, Globe2 } from 'lucide-react';

type Session = { name: string; zone: string; open: number; close: number };

const SESSIONS: Session[] = [
  { name: 'Sydney', zone: 'Australia/Sydney', open: 8, close: 17 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', open: 9, close: 18 },
  { name: 'London', zone: 'Europe/London', open: 8, close: 17 },
  { name: 'New York', zone: 'America/New_York', open: 8, close: 17 },
];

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

const toLocalPosition = (utcMs: number) => {
  const d = new Date(utcMs);
  return d.getHours() + d.getMinutes() / 60;
};

const sessionWindow = (session: Session, now: Date) => {
  const p = partsInZone(now, session.zone);
  const y = Number(p.year), m = Number(p.month), d = Number(p.day);
  const startUtc = zonedTimeToUtc(y, m, d, session.open, session.zone);
  const endUtc = zonedTimeToUtc(y, m, d, session.close, session.zone);
  const start = toLocalPosition(startUtc);
  const end = toLocalPosition(endUtc);
  const wraps = end <= start;
  return { start, end, wraps };
};

const formatAxisTime = (hour: number) => {
  const h = hour % 24;
  return `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
};

export const TradingSessionStrip: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const states = useMemo(() => SESSIONS.map(session => ({ session, ...getSessionState(session, now), window: sessionWindow(session, now) })), [now]);
  const activeNames = states.filter(item => item.active).map(item => item.session.name);
  const marketOpen = activeNames.length > 0;
  const nextSession = marketOpen ? null : [...states].sort((a, b) => a.remainingSeconds - b.remainingSeconds)[0];
  const overlapActive = activeNames.length > 1;
  const localTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: true }).format(now);
  const currentHour = now.getHours() + now.getMinutes() / 60;
  const axisStart = 0;
  const ticks = Array.from({ length: 13 }, (_, i) => i * 2);

  return (
    <section aria-label="Current forex trading sessions" className="shrink-0 border-b border-[#244563] bg-[#0B2F55] px-3 py-2.5 text-white sm:px-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe2 className="h-4 w-4 text-sky-200" />
          <span className="text-[10px] font-bold uppercase tracking-[0.12em] sm:text-[11px]">Trading Sessions</span>
          <span className="rounded bg-white/10 px-2 py-0.5 text-[9px] text-sky-100">Your local time · {localTime}</span>
        </div>
        <div className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 ${marketOpen ? 'border-emerald-300/40 bg-emerald-400/10' : 'border-amber-300/40 bg-amber-400/10'}`} aria-live="polite">
          <Clock3 className={`h-3.5 w-3.5 ${marketOpen ? 'text-emerald-200' : 'text-amber-200'}`} />
          <span className={`text-[9px] font-extrabold uppercase tracking-wide ${marketOpen ? 'text-emerald-100' : 'text-amber-100'}`}>
            {marketOpen ? (overlapActive ? 'Session overlap active' : 'Forex market open') : 'Forex market closed'}
          </span>
          <span className="text-[9px] font-semibold text-white">
            {marketOpen ? activeNames.join(' + ') : `Next: ${nextSession?.session.name || 'Sydney'} in ${countdown(nextSession?.remainingSeconds || 0)}`}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#082542]/70">
        <div className="min-w-[760px] px-3 py-2">
          <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-2">
            <div className="flex items-end pb-1 text-[9px] font-semibold uppercase tracking-wider text-sky-100/70">Session</div>
            <div className="relative grid grid-cols-12 border-b border-white/20 pb-1">
              {ticks.slice(0, 12).map(hour => (
                <div key={hour} className="text-left text-[9px] font-mono tabular-nums text-sky-100/80">{formatAxisTime(hour)}</div>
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
                  <div className="flex min-w-0 items-center gap-1.5 text-[10px]">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-emerald-300 shadow-[0_0_7px_rgba(110,231,183,.8)]' : 'bg-slate-400'}`} />
                    <span className="truncate font-semibold">{session.name}</span>
                    <span className="ml-auto font-mono text-[9px] tabular-nums text-slate-300">{clock}</span>
                  </div>
                  <div className="relative h-8 border-b border-white/[0.08] bg-[linear-gradient(to_right,rgba(255,255,255,.10)_1px,transparent_1px)]" style={{ backgroundSize: '8.333333% 100%' }}>
                    {segments.map((segment, index) => (
                      <div key={index} className={`absolute top-1.5 h-5 overflow-hidden rounded-sm border ${active ? 'border-emerald-200/70 bg-emerald-400/25' : 'border-sky-200/35 bg-sky-300/15'}`} style={{ left: `${segment.left}%`, width: `${segment.width}%` }}>
                        {active && index === 0 && <div className="h-full rounded-sm bg-emerald-300/60" style={{ width: `${progress}%` }} />}
                      </div>
                    ))}
                    {currentHour >= 0 && <div className="absolute -top-1 bottom-0 z-10 w-px bg-white/90 shadow-[0_0_5px_rgba(255,255,255,.8)]" style={{ left: `${currentHour / 24 * 100}%` }} />}
                  </div>
                  <div className="col-span-2 -mt-1 flex justify-end text-[9px] text-slate-300">
                    {active ? <span className="text-emerald-200">OPEN · closes in {countdown(remainingSeconds)}</span> : <span>CLOSED · opens in {countdown(remainingSeconds)}</span>}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          <div className="mt-1 flex items-center justify-between text-[9px] text-slate-300">
            <span>00:00</span><span>12:00</span><span>24:00</span>
            <span className="text-sky-100/70">Timeline follows your device time zone</span>
          </div>
        </div>
      </div>
    </section>
  );
};
