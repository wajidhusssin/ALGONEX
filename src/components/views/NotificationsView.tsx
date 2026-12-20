import React from 'react';
import { useTrading } from '../../context/TradingContext';
import { BellRing } from 'lucide-react';
import { Card, EmptyState, PageHeader, btnSecondary } from '../ui';
import { cn } from '../utils/cn';

export const NotificationsView: React.FC = () => {
  const { notifications, markNotificationRead } = useTrading();
  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAllRead = () => {
    notifications.filter((n) => !n.read).forEach((n) => markNotificationRead(n.id));
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Notifications"
        description="Execution confirmations, risk threshold warnings, and environment changes."
        actions={
          unreadCount > 0 ? (
            <button type="button" onClick={markAllRead} className={btnSecondary}>
              Mark all read
            </button>
          ) : undefined
        }
      />

      <Card padding="none" className="overflow-hidden">
        {notifications.length === 0 ? (
          <EmptyState
            icon={<BellRing className="w-5 h-5" />}
            title="All caught up"
            description="New execution confirmations and risk alerts will appear here."
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#1C293B]">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={cn(
                  'px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors',
                  n.read
                    ? 'bg-white dark:bg-[#151F30]'
                    : 'bg-emerald-50/40 dark:bg-emerald-500/8'
                )}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {n.title}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                    {n.message}
                  </p>
                  <div className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 mt-1">
                    {new Date(n.timestamp).toLocaleString()}
                  </div>
                </div>
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => markNotificationRead(n.id)}
                    className={`${btnSecondary} h-8 px-3 text-xs`}
                  >
                    Mark read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
