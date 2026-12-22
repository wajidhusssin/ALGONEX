import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, RefreshCw, Search, Newspaper, ExternalLink, Clock3, AlertTriangle } from 'lucide-react';
import { Card, PageHeader } from '../ui';

type EventItem = { title: string; country: string; date: string; impact: 'High' | 'Medium' | 'Low' | 'Holiday'; actual: string; forecast: string; previous: string; url?: string };
type CalendarResponse = { events: EventItem[]; updatedAt: string; source?: string; error?: string };
type NewsItem = { title: string; link: string; source: string; publishedAt: string; summary: string };

const impactStyle: Record<string, string> = {
  High: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  Medium: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300',
  Low: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  Holiday: 'bg-slate-100 text-slate-600 dark:bg-slate-700/50 dark:text-slate-300'
};
const eventTime = (value: string, timeZone: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString([], { timeZone, hour: '2-digit', minute: '2-digit' });
};
const dateKeyInZone = (value: Date | number, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || '';
  return part('year') + '-' + part('month') + '-' + part('day');
};
const dateLabelInZone = (value: string, timeZone: string) => new Date(value).toLocaleDateString([], { timeZone, weekday: 'long', month: 'short', day: 'numeric' });

export const EconomicCalendarView: React.FC = () => {
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [news, setNews] = useState<NewsItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [impact, setImpact] = useState('All');
  const [currency, setCurrency] = useState('All');
  const [period, setPeriod] = useState('This Week');
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(Date.now());
  const [clockRegion, setClockRegion] = useState(() => typeof window !== 'undefined' ? window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai' : 'Asia/Dubai');
  const [loadError, setLoadError] = useState('');
  const [alertsEnabled, setAlertsEnabled] = useState(() => typeof window !== 'undefined' && window.localStorage.getItem('algonex-calendar-alerts') === 'enabled');
  const [alertMinutes, setAlertMinutes] = useState(() => {
    if (typeof window === 'undefined') return 10;
    const saved = Number(window.localStorage.getItem('algonex-calendar-alert-minutes') || 10);
    return [1, 5, 10, 15, 30, 60].includes(saved) ? saved : 10;
  });
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(() => typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported');

  const enableNewsAlerts = async () => {
    if (!('Notification' in window)) { setNotificationPermission('unsupported'); return; }
    const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    setNotificationPermission(permission);
    if (permission === 'granted') {
      window.localStorage.setItem('algonex-calendar-alerts', 'enabled');
      setAlertsEnabled(true);
    }
  };

  const updateAlertMinutes = (value: number) => {
    setAlertMinutes(value);
    window.localStorage.setItem('algonex-calendar-alert-minutes', String(value));
  };

  const disableNewsAlerts = () => {
    window.localStorage.setItem('algonex-calendar-alerts', 'disabled');
    setAlertsEnabled(false);
  };

  const load = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [calendarResponse, newsResponse] = await Promise.all([
        fetch('/api/market-intelligence/calendar', { cache: 'no-store' }),
        fetch('/api/market-intelligence/news', { cache: 'no-store' }).catch(() => null)
      ]);
      const calendar = await calendarResponse.json();
      if (!calendarResponse.ok) throw new Error(calendar.error || 'Economic calendar is temporarily unavailable.');
      if (!Array.isArray(calendar.events)) throw new Error('Calendar provider returned invalid event data.');
      setData(calendar);
      if (newsResponse?.ok) {
        const newsData = await newsResponse.json();
        setNews(newsData.items?.[0] || null);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to load calendar.';
      setLoadError(message);
      setData({ events: [], updatedAt: new Date().toISOString(), error: message });
    } finally { setLoading(false); }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    const syncRegion = (event?: Event) => {
      const selected = (event as CustomEvent<string> | undefined)?.detail || window.localStorage.getItem('algonex-session-region') || 'Asia/Dubai';
      setClockRegion(selected);
    };
    window.addEventListener('algonex-region-change', syncRegion);
    window.addEventListener('storage', syncRegion);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('algonex-region-change', syncRegion);
      window.removeEventListener('storage', syncRegion);
    };
  }, []);

  // Browser alerts fire once per event, within the user-selected lead time.
  // The browser must remain open and notification permission must be granted.
  useEffect(() => {
    if (!alertsEnabled || notificationPermission !== 'granted' || !data?.events?.length) return;
    const sentKey = 'algonex-calendar-alerts-sent';
    let sent: string[] = [];
    try { sent = JSON.parse(window.localStorage.getItem(sentKey) || '[]'); } catch { sent = []; }
    const sentSet = new Set(sent);
    const newlySent: string[] = [];
    for (const event of data.events) {
      if (event.impact !== 'High' && event.impact !== 'Medium') continue;
      const eventAt = new Date(event.date).getTime();
      const remaining = eventAt - now;
      const key = event.title + '|' + event.country + '|' + event.date + '|' + alertMinutes;
      if (!Number.isFinite(eventAt) || remaining <= 0 || remaining > alertMinutes * 60 * 1000 || sentSet.has(key)) continue;
      const minutes = Math.max(1, Math.ceil(remaining / 60000));
      new Notification(event.impact + ' impact news in ' + minutes + ' min', {
        body: event.country + ' · ' + event.title + ' · ' + eventTime(event.date, clockRegion),
        tag: 'algonex-' + key,
        requireInteraction: event.impact === 'High'
      });
      sentSet.add(key);
      newlySent.push(key);
    }
    if (newlySent.length) window.localStorage.setItem(sentKey, JSON.stringify([...sentSet].slice(-500)));
  }, [data, alertsEnabled, notificationPermission, now, clockRegion, alertMinutes]);

  const currencies = useMemo(() => ['All', ...Array.from(new Set((data?.events || []).map((event) => event.country))).sort()], [data]);
  const filtered = useMemo(() => (data?.events || []).filter((event) => {
    const eventDay = dateKeyInZone(new Date(event.date), clockRegion);
    const today = dateKeyInZone(now, clockRegion);
    const dayParts = today.split('-').map(Number);
    const nextDay = (offset: number) => {
      const d = new Date(Date.UTC(dayParts[0], dayParts[1] - 1, dayParts[2] + offset));
      return d.toISOString().slice(0, 10);
    };
    const tomorrow = nextDay(1);
    const dayAfterTomorrow = nextDay(2);
    const weekEnd = nextDay(7);
    const afterStart = period === 'Tomorrow' ? eventDay >= tomorrow : eventDay >= today;
    const beforeEnd = period === 'Tomorrow' ? eventDay < dayAfterTomorrow : period === 'This Week' ? eventDay < weekEnd : eventDay < tomorrow;
    return (period === 'All' || (afterStart && beforeEnd)) &&
      (impact === 'All' || event.impact === impact) &&
      (currency === 'All' || event.country === currency) &&
      (!query || (event.title + ' ' + event.country).toLowerCase().includes(query.toLowerCase()));
  }).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()), [data, impact, currency, period, query, now, clockRegion]);

  const grouped = useMemo(() => filtered.reduce<Record<string, EventItem[]>>((acc, event) => {
    const key = dateLabelInZone(event.date, clockRegion);
    (acc[key] ||= []).push(event); return acc;
  }, {}), [filtered, clockRegion]);

  return <div className="space-y-5">
    <PageHeader title="Economic Calendar" description="Forex Factory-style event schedule · central banks, inflation, employment and growth releases" actions={<div className="flex flex-wrap items-center gap-2"><button onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-[#29364A] px-3 py-2 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-[#172235]">{loading ? <RefreshCw className="w-4 h-4 animate-spin"/> : <RefreshCw className="w-4 h-4"/>} Refresh</button>{alertsEnabled ? <button onClick={disableNewsAlerts} className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 dark:border-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">Alerts ON · {alertMinutes} min</button> : <button onClick={() => void enableNewsAlerts()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50 dark:border-[#29364A] dark:hover:bg-[#172235]">Enable alerts</button>}</div>} />
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <label htmlFor="calendar-alert-lead" className="font-semibold text-slate-600 dark:text-slate-300">Alert before news:</label>
      <select id="calendar-alert-lead" value={alertMinutes} onChange={(event) => updateAlertMinutes(Number(event.target.value))} className="rounded-lg border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#0B1422] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
        <option value={1}>1 minute</option><option value={5}>5 minutes</option><option value={10}>10 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>1 hour</option>
      </select>
      {alertsEnabled && <span className="text-emerald-700 dark:text-emerald-300">High and Medium alerts enabled · {alertMinutes} min before. Keep ALGONEX open.</span>}
    </div>{notificationPermission === 'denied' && <p className="text-xs text-amber-600">Browser notifications are blocked. Allow notifications for ALGONEX in your browser site settings.</p>}{notificationPermission === 'unsupported' && <p className="text-xs text-amber-600">This browser does not support desktop notifications.</p>}
    {news && <Card padding="none" className="overflow-hidden">
      <div className="flex items-center gap-2 bg-[#10233F] px-4 py-2 text-white"><Newspaper className="w-4 h-4"/><span className="text-xs font-bold uppercase tracking-wider">More News / Hot Story</span><span className="ml-auto text-[10px] text-slate-300">{news.source}</span></div>
      <div className="p-4"><a href={news.link} target="_blank" rel="noreferrer" className="font-bold text-slate-900 dark:text-white hover:text-emerald-600">{news.title} <ExternalLink className="inline w-3 h-3"/></a><p className="mt-1 text-xs text-slate-500">{news.summary}</p></div>
    </Card>}
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {(['High', 'Medium', 'Low', 'All'] as const).map((level) => <button key={level} onClick={() => setImpact(level)} className={`rounded-xl border p-3 text-left transition-colors ${impact === level ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/10' : 'border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#111B2B]'}`}><div className="text-[11px] font-semibold text-slate-500">{level === 'All' ? 'ALL EVENTS' : level.toUpperCase() + ' IMPACT'}</div><div className="mt-1 text-xl font-bold tabular-nums text-slate-900 dark:text-white">{level === 'All' ? (data?.events.length || 0) : (data?.events.filter((event) => event.impact === level).length || 0)}</div></button>)}
    </div>
    <Card padding="none" className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-[#29364A] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><CalendarDays className="w-5 h-5 text-emerald-600"/><h2 className="font-bold">Economic Events</h2><span className="text-xs text-slate-500">{filtered.length} results</span></div><div className="flex items-center gap-1 text-xs text-slate-500"><Clock3 className="w-3.5 h-3.5"/> Times shown in selected zone: {clockRegion}</div></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search event or currency" className="w-full rounded-lg border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#0B1422] pl-9 pr-3 py-2 text-sm outline-none focus:border-emerald-500"/></div>
          <select value={period} onChange={(e) => setPeriod(e.target.value)} className="rounded-lg border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#0B1422] px-3 py-2 text-sm"><option>Today</option><option>Tomorrow</option><option>This Week</option><option>All</option></select>
          <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="rounded-lg border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#0B1422] px-3 py-2 text-sm">{currencies.map((item) => <option key={item}>{item}</option>)}</select>
          <select value={impact} onChange={(e) => setImpact(e.target.value)} className="rounded-lg border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#0B1422] px-3 py-2 text-sm"><option>All</option><option>High</option><option>Medium</option><option>Low</option><option>Holiday</option></select>
        </div>
      </div>
      {loading && !data ? <div className="p-10 text-center text-sm text-slate-500"><RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin"/>Loading economic events…</div> : (loadError || (data?.error && !data.events.length)) ? <div className="p-8 text-center"><AlertTriangle className="mx-auto mb-2 h-6 w-6 text-amber-500"/><p className="text-sm text-slate-600 dark:text-slate-300">{loadError || data?.error}</p><button onClick={() => void load()} className="mt-3 text-sm font-semibold text-emerald-600">Try again</button></div> : Object.keys(grouped).length === 0 ? <div className="p-8 text-center text-sm text-slate-500">No events match these filters.</div> :
      <><div className="space-y-2 p-2 sm:hidden">{Object.entries(grouped).flatMap(([day, events]) => events.map((event, index) => <article key={event.title + event.date + index} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-[#29364A] dark:bg-[#111B2B]"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{day} · {eventTime(event.date, clockRegion)}</div><div className="mt-1 break-words text-sm font-semibold text-slate-900 dark:text-white">{event.url ? <a href={event.url} target="_blank" rel="noreferrer">{event.title} <ExternalLink className="inline h-3 w-3"/></a> : event.title}</div></div><span className={"shrink-0 rounded px-2 py-1 text-[10px] font-bold " + impactStyle[event.impact]}>{event.impact}</span></div><div className="mt-3 grid grid-cols-4 gap-2 border-t border-slate-100 pt-2 dark:border-[#253247]"><div><div className="text-[9px] uppercase text-slate-400">Currency</div><div className="text-xs font-bold text-slate-800 dark:text-slate-100">{event.country}</div></div><div><div className="text-[9px] uppercase text-slate-400">Actual</div><div className="break-words text-xs font-semibold text-slate-900 dark:text-white">{event.actual || "—"}</div></div><div><div className="text-[9px] uppercase text-slate-400">Forecast</div><div className="break-words text-xs text-slate-600 dark:text-slate-300">{event.forecast || "—"}</div></div><div><div className="text-[9px] uppercase text-slate-400">Previous</div><div className="break-words text-xs text-slate-600 dark:text-slate-300">{event.previous || "—"}</div></div></div></article>))}</div>
      <div className="hidden sm:block overflow-x-auto"><table className="w-full min-w-[760px] text-sm">
        <thead className="bg-[#10233F] text-white"><tr className="text-left text-[11px] uppercase tracking-wide"><th className="px-4 py-3">Time</th><th className="px-3 py-3">Currency</th><th className="px-3 py-3">Impact</th><th className="px-3 py-3 min-w-[250px]">Event</th><th className="px-3 py-3">Actual</th><th className="px-3 py-3">Forecast</th><th className="px-3 py-3">Previous</th></tr></thead>
        {Object.entries(grouped).map(([day, events]) => <tbody key={day} className="divide-y divide-slate-100 dark:divide-[#253247]"><tr className="bg-slate-100 dark:bg-[#172337]"><td colSpan={7} className="px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200">{day}</td></tr>{events.map((event, index) => <tr key={event.title + event.date + index} className="hover:bg-slate-50 dark:hover:bg-[#142033]"><td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">{eventTime(event.date, clockRegion)}</td><td className="px-3 py-3 font-bold text-slate-800 dark:text-slate-100">{event.country}</td><td className="px-3 py-3"><span className={`rounded px-2 py-1 text-[10px] font-bold ${impactStyle[event.impact]}`}>{event.impact}</span></td><td className="px-3 py-3 font-medium text-slate-800 dark:text-slate-100">{event.url ? <a href={event.url} target="_blank" rel="noreferrer" className="hover:text-emerald-600">{event.title} <ExternalLink className="inline h-3 w-3"/></a> : event.title}</td><td className="px-3 py-3 font-semibold text-slate-900 dark:text-white">{event.actual || '—'}</td><td className="px-3 py-3 text-slate-600 dark:text-slate-300">{event.forecast || '—'}</td><td className="px-3 py-3 text-slate-600 dark:text-slate-300">{event.previous || '—'}</td></tr>)}</tbody>)}
      </table></div></>}
      <div className="border-t border-slate-200 dark:border-[#29364A] px-4 py-3 text-[11px] text-slate-500">Source: {data?.source || 'Forex Factory calendar feed'} · Updated {data?.updatedAt ? new Date(data.updatedAt).toLocaleTimeString([], { timeZone: clockRegion }) : '—'}. Event times follow your selected regional timezone ({clockRegion}). Data may be revised; verify high-impact releases with the original source before trading.</div>
    </Card>
  </div>;
};
