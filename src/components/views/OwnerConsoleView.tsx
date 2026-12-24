import React, { useEffect, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { NAV_META } from '../../lib/navigation';
import { Users, Server, Activity, Layers, Search, ShieldCheck, RefreshCw, Ban, Unlock } from 'lucide-react';
import { mt5Client, type AccessSecuritySnapshot } from '../../lib/mt5Client';
import {
  Card,
  KpiCard,
  PageHeader,
  inputBase,
  tableCell,
  tableHeaderCell,
} from '../ui';

const SecurityAccessPanel: React.FC = () => {
  const [data, setData] = useState<AccessSecuritySnapshot | null>(null);
  const [ip, setIp] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = async () => { try { setData(await mt5Client.getAccessSecurity()); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load access rules.'); } };
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 15000); return () => window.clearInterval(timer); }, []);
  const run = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(message); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Security action failed.'); }
    finally { setBusy(false); }
  };
  const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#34465e] dark:bg-[#0b1727] dark:text-white';
  const btn = 'rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50';
  const currentOwnerIp = data?.sessions.find(x => x.sessionId === mt5Client.getSessionId())?.ipAddress;
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-[#26364b] dark:bg-[#111d2e]">
      <div className="flex items-center gap-3"><ShieldCheck className="h-6 w-6 text-emerald-600" /><div><h2 className="font-bold text-slate-900 dark:text-white">Server-enforced access protection</h2><p className="text-xs text-slate-500">IP rules, active sessions, and immediate revocation.</p><p className="mt-1 text-xs font-mono text-slate-600 dark:text-slate-300">Your verified IP: {data?.currentIp || 'Checking…'}</p></div></div>
      <div className="flex gap-2"><button className={btn + ' border border-slate-300 text-slate-700 dark:text-slate-200'} onClick={() => void load()}><RefreshCw className="mr-1 inline h-3 w-3" />Refresh</button><button className={btn + ' bg-rose-600 text-white'} disabled={busy} onClick={() => { if (window.confirm('Revoke all other active sessions? Your current Owner session is kept active.')) void run(() => mt5Client.revokeAllAccessSessions(), 'Other sessions revoked.'); }}>Revoke all other sessions</button></div>
    </div>
    {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p>}
    {notice && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p>}
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#26364b] dark:bg-[#111d2e]">
        <h3 className="mb-2 font-bold text-slate-900 dark:text-white">Block IP address</h3><p className="mb-3 text-xs text-slate-500">New access is denied and active sessions from this IP are revoked.</p>
        <input className={field + ' mb-2'} value={ip} onChange={e => setIp(e.target.value)} placeholder="IPv4 or IPv6 address" />
        <input className={field + ' mb-2'} value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason (optional)" maxLength={240} />
        <button className={btn + ' bg-rose-600 text-white'} disabled={busy || !ip.trim()} onClick={() => void run(async () => { await mt5Client.blockAccessIp(ip.trim(), reason.trim() || 'Blocked by Owner'); setIp(''); setReason(''); }, 'IP blocked and sessions revoked.') }><Ban className="mr-1 inline h-3 w-3" />Block immediately</button>
        <h4 className="mt-4 text-xs font-bold uppercase text-slate-500">Blocked IPs</h4>
        {data?.blockedIps.map(rule => <div key={rule.ipAddress} className="flex items-center justify-between gap-2 border-b border-slate-100 py-2 dark:border-[#26364b]"><span className="font-mono text-sm dark:text-white">{rule.ipAddress}<small className="block text-slate-500">{rule.reason}</small></span><button className={btn + ' border border-slate-300 dark:text-slate-200'} disabled={busy} onClick={() => void run(() => mt5Client.unblockAccessIp(rule.ipAddress), 'IP unblocked.')}><Unlock className="mr-1 inline h-3 w-3" />Unblock</button></div>)}
        {!data?.blockedIps.length && <p className="mt-2 text-xs text-slate-500">No blocked IPs.</p>}
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#26364b] dark:bg-[#111d2e]">
        <h3 className="mb-2 font-bold text-slate-900 dark:text-white">Trusted IP allowlist</h3><p className="mb-3 text-xs text-slate-500">Trusted-only mode is OFF by default. Add your current IP before enabling it.</p>
        <input className={field + ' mb-2'} value={ip} onChange={e => setIp(e.target.value)} placeholder="IPv4 or IPv6 address" />
        <button className={btn + ' bg-[#174a7e] text-white'} disabled={busy || !ip.trim()} onClick={() => void run(async () => { await mt5Client.addTrustedAccessIp(ip.trim(), 'Trusted by Owner'); setIp(''); }, 'Trusted IP added.')}>Add trusted IP</button>
        <div className="my-3 flex items-center justify-between rounded-lg bg-slate-50 p-3 dark:bg-[#0b1727]"><div><b className="text-sm dark:text-white">Trusted-only enforcement</b><p className="text-xs text-slate-500">{data?.trustedIpEnforcement ? 'Enabled' : 'Disabled'}</p></div><button className={btn + ' bg-[#174a7e] text-white'} disabled={busy} onClick={() => void run(() => mt5Client.setTrustedIpPolicy(!data?.trustedIpEnforcement), 'Trusted-IP policy updated.')}>{data?.trustedIpEnforcement ? 'Disable' : 'Enable'}</button></div>
        {data?.trustedIps.map(rule => <div key={rule.ipAddress} className="flex justify-between border-b border-slate-100 py-2 font-mono text-sm dark:border-[#26364b] dark:text-white"><span>{rule.ipAddress}</span><button className={btn + ' border border-slate-300 dark:text-slate-200'} disabled={busy} onClick={() => void run(() => mt5Client.removeTrustedAccessIp(rule.ipAddress), 'Trusted IP removed.')}>Remove</button></div>)}
        {!data?.trustedIps.length && <p className="text-xs text-slate-500">No trusted IPs.</p>}
      </section>
    </div>
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#26364b] dark:bg-[#111d2e]">
      <div className="border-b border-slate-200 p-4 dark:border-[#26364b]"><h3 className="font-bold text-slate-900 dark:text-white">Active sessions ({data?.sessions.length || 0})</h3><p className="text-xs text-slate-500">Token values are never exposed.</p></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500 dark:bg-[#0b1727]"><tr><th className="p-3">User</th><th className="p-3">IP</th><th className="p-3">Device</th><th className="p-3">Last active</th><th className="p-3 text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-[#26364b]">
      {data?.sessions.map(session => <tr key={session.sessionId}><td className="p-3 dark:text-white">{session.displayName}<small className="block text-slate-500">{session.role}</small></td><td className="p-3 font-mono text-xs dark:text-slate-300">{session.ipAddress}</td><td className="max-w-[230px] truncate p-3 text-xs text-slate-500" title={session.userAgent}>{session.userAgent}</td><td className="p-3 text-xs text-slate-500">{new Date(session.lastSeenAtUtc).toLocaleString()}</td><td className="p-3 text-right"><button className={btn + ' bg-rose-600 text-white'} disabled={busy || session.sessionId === mt5Client.getSessionId()} title={session.sessionId === mt5Client.getSessionId() ? 'Current Owner session is protected' : 'Revoke this session'} onClick={() => void run(() => mt5Client.revokeAccessSession(session.sessionId), 'Session revoked.')}>Revoke</button><button className={btn + ' ml-2 border border-slate-300 dark:text-slate-200'} disabled={busy || session.ipAddress === currentOwnerIp} title={session.ipAddress === currentOwnerIp ? 'Blocking your current Owner IP is disabled' : 'Block this IP'} onClick={() => void run(() => mt5Client.blockAccessIp(session.ipAddress, 'Blocked from active session list'), 'IP blocked and matching sessions revoked.')}>Block IP</button><button className={btn + ' ml-2 border border-slate-300 dark:text-slate-200'} disabled={busy} onClick={() => void run(() => mt5Client.revokeSessionsByIp(session.ipAddress), 'Other sessions from this IP revoked.')}>Revoke IP sessions</button></td></tr>)}
      {!data?.sessions.length && <tr><td colSpan={5} className="p-8 text-center text-slate-500">No active sessions.</td></tr>}
      </tbody></table></div>
    </section>
    <p className="text-xs text-slate-500">IP addresses may be shared by offices, households, VPNs, and mobile carriers. Blocking affects all users behind that IP. IP geolocation is not used for identity checks. Configure persistent hosting storage to retain rules across instance replacement.</p>
  </div>;
};

const OwnerPasswordPanel: React.FC = () => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (newPassword.length < 12) { setError('New password must contain at least 12 characters.'); return; }
    if (newPassword !== confirmPassword) { setError('New password and confirmation do not match.'); return; }
    setBusy(true);
    try {
      await mt5Client.changeOwnerPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice('Owner password updated and securely saved in PostgreSQL.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update Owner password.');
    } finally { setBusy(false); }
  };
  const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-[#34465e] dark:bg-[#0b1727] dark:text-white';
  return <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#26364b] dark:bg-[#111d2e]">
    <div className="mb-3 flex items-center gap-3"><ShieldCheck className="h-6 w-6 text-emerald-600" /><div><h2 className="font-bold text-slate-900 dark:text-white">Owner Password</h2><p className="text-xs text-slate-500">Change your Owner login password. The secure hash is stored in PostgreSQL.</p></div></div>
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-3">
      <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Current password<input required type="password" autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} className={field + ' mt-1'} /></label>
      <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">New password (12+ characters)<input required minLength={12} maxLength={256} type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className={field + ' mt-1'} /></label>
      <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Confirm new password<input required minLength={12} maxLength={256} type="password" autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} className={field + ' mt-1'} /></label>
      <div className="md:col-span-3 flex flex-wrap items-center gap-3"><button type="submit" disabled={busy || !currentPassword || !newPassword || !confirmPassword} className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50">{busy ? 'Updating…' : 'Update Owner Password'}</button><span className="text-xs text-slate-500">Minimum 12 characters. Your current password is required.</span></div>
    </form>
    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p>}
    {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p>}
  </section>;
};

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

  if (activeTab === 'security_permissions') return <div className="space-y-6"><PageHeader title={meta.title} description={meta.description} /><SecurityAccessPanel /></div>;

  return (
    <div className="space-y-8">
      <PageHeader title={meta.title} description={meta.description} />

      <OwnerPasswordPanel />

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
