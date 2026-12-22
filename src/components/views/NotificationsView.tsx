import React, { useEffect, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { BellRing, Plus, Trash2, Crosshair } from 'lucide-react';
import { Card, EmptyState, PageHeader, btnSecondary } from '../ui';
import { cn } from '../utils/cn';

type PriceAlert = { id: string; symbol: string; direction: 'above' | 'below'; target: number; enabled: boolean; triggered: boolean };
const ALERTS_KEY = 'algonex_price_alerts_v1';

export const NotificationsView: React.FC = () => {
  const { notifications, markNotificationRead, marketPrices, addNotification } = useTrading();
  const [alerts, setAlerts] = useState<PriceAlert[]>(() => {
    try { return JSON.parse(localStorage.getItem(ALERTS_KEY) || '[]'); } catch { return []; }
  });
  const [symbol, setSymbol] = useState('');
  const [direction, setDirection] = useState<'above' | 'below'>('above');
  const [target, setTarget] = useState('');
  const unreadCount = notifications.filter((n) => !n.read).length;
  useEffect(() => { localStorage.setItem(ALERTS_KEY, JSON.stringify(alerts)); }, [alerts]);

  useEffect(() => {
    if (!marketPrices.length) return;
    const crossedAlerts = alerts.filter((alert) => {
      if (!alert.enabled || alert.triggered) return false;
      const quote = marketPrices.find((item) => item.symbol === alert.symbol);
      if (!quote) return false;
      const price = alert.direction === 'above' ? quote.bid : quote.ask;
      return alert.direction === 'above' ? price >= alert.target : price <= alert.target;
    });
    if (crossedAlerts.length) {
      setAlerts((current) => current.map((alert) => crossedAlerts.some((item) => item.id === alert.id) ? { ...alert, triggered: true } : alert));
      crossedAlerts.forEach((alert) => addNotification({
        title: 'Price alert triggered',
        message: `${alert.symbol} ${alert.direction === 'above' ? 'reached or exceeded' : 'fell to or below'} ${alert.target} on the authenticated broker quote.`,
        type: 'warning'
      }));
    }
  }, [marketPrices, alerts, addNotification]);

  const markAllRead = () => notifications.filter((n) => !n.read).forEach((n) => markNotificationRead(n.id));
  const addAlert = (event: React.FormEvent) => {
    event.preventDefault();
    const value = Number(target);
    if (!symbol || !Number.isFinite(value) || value <= 0) return;
    setAlerts((current) => [{ id: `alert-${Date.now()}`, symbol, direction, target: value, enabled: true, triggered: false }, ...current]);
    setTarget('');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader title="Notifications" description="Broker-confirmed trade events, price alerts and platform warnings." actions={unreadCount > 0 ? <button type="button" onClick={markAllRead} className={btnSecondary}>Mark all read</button> : undefined} />
      <Card padding="lg">
        <div className="flex items-center gap-2 mb-3"><Crosshair className="w-5 h-5 text-emerald-600"/><h2 className="text-base font-semibold text-slate-900 dark:text-white">Price alerts</h2></div>
        <form onSubmit={addAlert} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <select required value={symbol} onChange={(e) => setSymbol(e.target.value)} className="rounded-lg border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#0B1220] px-3 py-2 text-sm text-slate-800 dark:text-white">
            <option value="">Select symbol</option>{marketPrices.map((quote) => <option key={quote.symbol} value={quote.symbol}>{quote.symbol}</option>)}
          </select>
          <select value={direction} onChange={(e) => setDirection(e.target.value as 'above' | 'below')} className="rounded-lg border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#0B1220] px-3 py-2 text-sm text-slate-800 dark:text-white"><option value="above">Price rises above</option><option value="below">Price falls below</option></select>
          <input required type="number" min="0" step="any" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Target price" className="rounded-lg border border-slate-200 dark:border-[#29364A] bg-white dark:bg-[#0B1220] px-3 py-2 text-sm text-slate-800 dark:text-white"/>
          <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700"><Plus className="w-4 h-4"/> Add alert</button>
        </form>
        {!marketPrices.length && <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">Connect an authenticated MT5 terminal to create alerts from live broker quotes.</p>}
        <div className="mt-4 divide-y divide-slate-100 dark:divide-[#1C293B]">
          {alerts.map((alert) => <div key={alert.id} className="flex items-center justify-between gap-3 py-3">
            <div><div className="text-sm font-medium text-slate-900 dark:text-white">{alert.symbol} {alert.direction === 'above' ? '≥' : '≤'} {alert.target}</div><div className="text-xs text-slate-500">{alert.triggered ? 'Triggered' : alert.enabled ? 'Watching live broker quote' : 'Paused'}</div></div>
            <div className="flex items-center gap-2"><button type="button" onClick={() => setAlerts((current) => current.map((item) => item.id === alert.id ? { ...item, enabled: !item.enabled, triggered: false } : item))} className={btnSecondary}>{alert.enabled ? 'Pause' : 'Resume'}</button><button type="button" aria-label="Delete price alert" onClick={() => setAlerts((current) => current.filter((item) => item.id !== alert.id))} className="p-2 text-slate-400 hover:text-red-600"><Trash2 className="w-4 h-4"/></button></div>
          </div>)}
          {!alerts.length && <p className="py-4 text-xs text-slate-500">No price alerts created yet.</p>}
        </div>
      </Card>
      <Card padding="none" className="overflow-hidden">
        {notifications.length === 0 ? <EmptyState icon={<BellRing className="w-5 h-5"/>} title="All caught up" description="Broker-confirmed trade opens and closes, plus risk and environment alerts, will appear here."/> : <div className="divide-y divide-slate-100 dark:divide-[#1C293B]">
          {notifications.map((n) => <div key={n.id} className={cn('px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3', n.read ? 'bg-white dark:bg-[#151F30]' : 'bg-emerald-50/40 dark:bg-emerald-500/8')}>
            <div className="min-w-0"><div className="text-sm font-semibold text-slate-900 dark:text-white">{n.title}</div><p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">{n.message}</p><div className="text-[11px] font-mono text-slate-400 mt-1">{new Date(n.timestamp).toLocaleString()}</div></div>
            {!n.read && <button type="button" onClick={() => markNotificationRead(n.id)} className={`${btnSecondary} h-8 px-3 text-xs`}>Mark read</button>}
          </div>)}
        </div>}
      </Card>
    </div>
  );
};
