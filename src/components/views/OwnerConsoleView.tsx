import React, { useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { NAV_META } from '../../lib/navigation';
import { Users, Server, Activity, Layers, Search } from 'lucide-react';
import {
  Card,
  KpiCard,
  PageHeader,
  inputBase,
  tableCell,
  tableHeaderCell,
} from '../ui';

export const OwnerConsoleView: React.FC = () => {
  const { auditLogs, mt5Snapshot, strategies, positions, activeTab } = useTrading();
  const [search, setSearch] = useState('');

  const meta = NAV_META[activeTab];
  const terminals = mt5Snapshot?.connections || [];
  const connectedGateways = terminals.filter((t) => t.status === 'CONNECTED').length;
  const activeStrategies = strategies.filter((s) => s.state.includes('Running')).length;

  const filteredLogs = auditLogs.filter(
    (log) =>
      log.action.toLowerCase().includes(search.toLowerCase()) ||
      log.details.toLowerCase().includes(search.toLowerCase()) ||
      log.user.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-8">
      <PageHeader title={meta.title} description={meta.description} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="MT5 Terminals"
          value={`${connectedGateways} / ${terminals.length}`}
          subtext={connectedGateways > 0 ? 'Authenticated live sessions' : 'No live terminal connected'}
          trend={connectedGateways > 0 ? 'positive' : 'negative'}
          icon={<Server className="w-4 h-4" />}
        />
        <KpiCard
          label="REAL Lock State"
          value={mt5Snapshot?.state.realAuthorized ? 'UNLOCKED' : 'LOCKED'}
          subtext={mt5Snapshot?.state.emergencyStop ? 'Emergency Stop ACTIVE' : 'Emergency Stop Clear'}
          trend={mt5Snapshot?.state.realAuthorized || mt5Snapshot?.state.emergencyStop ? 'negative' : 'positive'}
          icon={<Layers className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Strategies"
          value={`${activeStrategies}`}
          subtext={`${positions.length} open MT5 positions`}
          icon={<Activity className="w-4 h-4" />}
        />
        <KpiCard
          label="Audit Events"
          value={`${auditLogs.length}`}
          subtext="Server-side append-only log"
          icon={<Users className="w-4 h-4" />}
        />
      </div>

      {/* Connected Broker Health */}
      <Card padding="none" className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1C293B]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Proprietary MT5 Terminal Fleet
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Genuine registered terminals across tenant workspaces (Protocol v{mt5Snapshot?.protocolVersion || '1.0.0'})
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                <th className={tableHeaderCell}>Broker</th>
                <th className={tableHeaderCell}>Server</th>
                <th className={tableHeaderCell}>Login (Masked)</th>
                <th className={tableHeaderCell}>Mode</th>
                <th className={tableHeaderCell}>Transport</th>
                <th className={`${tableHeaderCell} text-right`}>Latency</th>
                <th className={`${tableHeaderCell} text-right`}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
              {terminals.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No MT5 terminals registered yet. Pair a terminal from Broker Connections.
                  </td>
                </tr>
              ) : (
                terminals.map((t) => (
                  <tr key={t.terminalId} className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35 transition-colors">
                    <td className={`${tableCell} font-medium text-slate-900 dark:text-white`}>
                      {t.broker}
                    </td>
                    <td className={`${tableCell} font-mono`}>{t.server}</td>
                    <td className={`${tableCell} font-mono tabular-nums`}>{t.maskedLogin}</td>
                    <td className={tableCell}>{t.accountMode}</td>
                    <td className={`${tableCell} font-mono text-[11px]`}>{t.transport}</td>
                    <td className={`${tableCell} text-right font-mono tabular-nums`}>
                      {t.status === 'CONNECTED' ? `${t.pingMs} ms` : '—'}
                    </td>
                    <td className={`${tableCell} text-right font-medium`}>
                      <span
                        className={
                          t.status === 'CONNECTED'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : t.status === 'DEGRADED'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {t.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Immutable Audit Trail */}
      <Card padding="none" className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1C293B] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Audit Logs
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {filteredLogs.length} matching records
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter logs..."
              className={`${inputBase} h-9 pl-9`}
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                <th className={tableHeaderCell}>ID</th>
                <th className={tableHeaderCell}>Action</th>
                <th className={tableHeaderCell}>Role</th>
                <th className={tableHeaderCell}>Environment</th>
                <th className={tableHeaderCell}>Details</th>
                <th className={`${tableHeaderCell} text-right`}>Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    No audit events match your filter.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35 transition-colors">
                    <td className={`${tableCell} font-mono text-slate-500 dark:text-slate-400`}>
                      {log.id}
                    </td>
                    <td className={`${tableCell} font-mono font-medium text-slate-900 dark:text-white`}>
                      {log.action}
                    </td>
                    <td className={`${tableCell} capitalize`}>{log.user}</td>
                    <td className={tableCell}>{log.environment}</td>
                    <td className="py-3.5 px-4 text-[13px] text-slate-600 dark:text-slate-300 min-w-[260px]">
                      {log.details}
                    </td>
                    <td className={`${tableCell} text-right font-mono tabular-nums text-slate-500 dark:text-slate-400`}>
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
