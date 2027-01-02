import React, { useEffect, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { NAV_META } from '../../lib/navigation';
import { Users, Server, Activity, Layers, Search, ShieldCheck, RefreshCw, Ban, Unlock } from 'lucide-react';
import { mt5Client, type AccessSecuritySnapshot } from '../../lib/mt5Client';
import { parseBrokerTelemetrySnapshotInput } from '../../utils/brokerTelemetryInput';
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

const BrokerTelemetryPanel: React.FC = () => {
  const [provider, setProvider] = useState<'ALL' | 'MT5' | 'CTRADER'>('ALL');
  const [accountRef, setAccountRef] = useState('');
  const [history, setHistory] = useState<any>(null);
  const [snapshotJson, setSnapshotJson] = useState('');
  const [validation, setValidation] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await mt5Client.getBrokerTelemetryHistory(provider === 'ALL' ? undefined : provider, accountRef);
      setHistory(result); setValidation(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load broker telemetry history.');
    } finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, []);

  const validateSnapshot = async () => {
    setBusy(true); setError(''); setNotice(''); setValidation(null);
    try {
      const parsed = parseBrokerTelemetrySnapshotInput(snapshotJson);
      if (!parsed.ok) throw new Error(parsed.error);
      const result = await mt5Client.validateBrokerTelemetrySnapshot(parsed.snapshot);
      setValidation(result);
      setNotice('Snapshot comparison completed. The supplied snapshot was not independently verified by the server.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Snapshot JSON is invalid or validation failed.');
    } finally { setBusy(false); }
  };

  const report = history?.report;
  const statusClass = (status: string) => status === 'HEALTHY' || status === 'CONSISTENT'
    ? 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/30'
    : status === 'DEGRADED' || status === 'DIVERGENT'
      ? 'text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/30'
      : 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-950/30';
  const field = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#34465e] dark:bg-[#0b1727] dark:text-white';
  const sample = '{"provider":"MT5","canonicalAccountRef":"account_ref","capturedAtUtc":"2027-01-02T12:00:00.000Z","streams":[{"stream":"HEARTBEAT","observedAtUtc":"2027-01-02T12:00:00.000Z","recordCount":1,"latencyMs":120}]}';

  return <Card padding="lg" className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Broker synchronization telemetry</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Owner-scoped retained history · maximum 500 samples · 30-day retention.</p>
      </div>
      <button type="button" disabled={busy} onClick={() => void load()} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50 dark:border-[#34465e] dark:text-slate-200">
        {busy ? 'Loading…' : 'Refresh history'}
      </button>
    </div>
    <div className="flex flex-wrap gap-2">
      <select aria-label="Telemetry provider" value={provider} onChange={e => setProvider(e.target.value as 'ALL' | 'MT5' | 'CTRADER')} className={field}>
        <option value="ALL">All providers</option><option value="MT5">MT5</option><option value="CTRADER">cTrader</option>
      </select>
      <input aria-label="Canonical account reference filter" value={accountRef} onChange={e => setAccountRef(e.target.value)} placeholder="Canonical account reference (optional)" maxLength={128} className={field + ' min-w-[230px]'} />
      <button type="button" disabled={busy} onClick={() => void load()} className="rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 dark:bg-slate-200 dark:text-slate-900">Apply filters</button>
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-sky-50 p-3 text-sm text-sky-800 dark:bg-sky-950/30 dark:text-sky-200">{notice}</p>}
    {history && <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg bg-slate-50 p-3 dark:bg-[#0b1727]"><p className="text-xs text-slate-500">Samples</p><p className="mt-1 text-xl font-bold dark:text-white">{history.count ?? 0}</p></div>
        <div className="rounded-lg bg-slate-50 p-3 dark:bg-[#0b1727]"><p className="text-xs text-slate-500">Streams</p><p className="mt-1 text-xl font-bold dark:text-white">{report?.streams?.length ?? 0}</p></div>
        <div className="rounded-lg bg-slate-50 p-3 dark:bg-[#0b1727]"><p className="text-xs text-slate-500">Errors</p><p className="mt-1 text-xl font-bold dark:text-white">{report?.errorCount ?? 0}</p></div>
        <div className="rounded-lg bg-slate-50 p-3 dark:bg-[#0b1727]"><p className="text-xs text-slate-500">Warnings</p><p className="mt-1 text-xl font-bold dark:text-white">{report?.warningCount ?? 0}</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={'rounded-full px-3 py-1 font-bold ' + statusClass(report?.status || 'INVALID')}>History: {report?.status || 'UNAVAILABLE'}</span>
        <span className="text-slate-500">Source: owner-submitted persisted telemetry</span>
        {history.truncated && <span className="font-semibold text-amber-700 dark:text-amber-300">History truncated to 500 samples</span>}
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-[#26364b]">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 dark:bg-[#0b1727]"><tr><th className="p-3">Provider / account</th><th className="p-3">Stream</th><th className="p-3">Latest observation</th><th className="p-3 text-right">Age</th><th className="p-3 text-right">Latency p95</th><th className="p-3 text-right">Records</th><th className="p-3">State</th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#26364b]">
            {(report?.streams || []).map((stream: any, index: number) => <tr key={stream.provider + stream.canonicalAccountRef + stream.stream + index}>
              <td className="p-3 dark:text-slate-200">{stream.provider}<small className="block font-mono text-slate-500">{stream.canonicalAccountRef}</small></td>
              <td className="p-3 font-semibold dark:text-white">{stream.stream}</td>
              <td className="p-3 text-slate-500">{new Date(stream.latestObservedAtUtc).toLocaleString()}</td>
              <td className="p-3 text-right tabular-nums dark:text-slate-200">{Math.round((stream.ageMs || 0) / 1000)}s</td>
              <td className="p-3 text-right tabular-nums dark:text-slate-200">{stream.p95LatencyMs == null ? '—' : stream.p95LatencyMs + ' ms'}</td>
              <td className="p-3 text-right tabular-nums dark:text-slate-200">{stream.latestRecordCount ?? '—'}</td>
              <td className={'p-3 font-semibold ' + (stream.stale ? 'text-amber-600' : 'text-emerald-600')}>{stream.stale ? 'STALE' : 'FRESH'}</td>
            </tr>)}
            {(!report?.streams?.length) && <tr><td colSpan={7} className="p-6 text-center text-slate-500">No retained telemetry samples match these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      {!!report?.anomalies?.length && <div className="space-y-2">
        <h3 className="text-sm font-semibold dark:text-white">Detected anomalies ({report.anomalies.length})</h3>
        <div className="max-h-64 space-y-2 overflow-y-auto">
          {report.anomalies.slice(0, 100).map((item: any, index: number) => <div key={item.code + index} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-[#26364b]">
            <div className="flex flex-wrap justify-between gap-2"><b className="dark:text-white">{item.code}</b><span className={item.severity === 'ERROR' ? 'text-rose-600' : 'text-amber-600'}>{item.severity}</span></div>
            <p className="mt-1 text-slate-500">{item.message}</p>
          </div>)}
        </div>
      </div>}
    </>}
    <div className="border-t border-slate-200 pt-4 dark:border-[#26364b]">
      <h3 className="text-sm font-semibold dark:text-white">Explicit snapshot comparison</h3>
      <p className="mt-1 text-xs text-slate-500">Paste a normalized snapshot JSON object and run comparison manually. This does not fetch a broker snapshot. The server cannot verify the snapshot's origin.</p>
      <textarea value={snapshotJson} onChange={e => setSnapshotJson(e.target.value)} rows={5} spellCheck={false} placeholder={sample} className="mt-3 w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs dark:border-[#34465e] dark:bg-[#0b1727] dark:text-slate-200" />
      <button type="button" disabled={busy || !snapshotJson.trim()} onClick={() => void validateSnapshot()} className="mt-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{busy ? 'Comparing…' : 'Validate supplied snapshot'}</button>
      {validation && <div className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-[#26364b]">
        <div className="flex flex-wrap items-center gap-2"><span className={'rounded-full px-3 py-1 text-xs font-bold ' + statusClass(validation.validation?.status || 'INVALID')}>Comparison: {validation.validation?.status || 'UNKNOWN'}</span><span className="text-xs text-slate-500">{validation.validation?.matchedStreams ?? 0} / {validation.validation?.comparedStreams ?? 0} streams matched</span></div>
        <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300">Caller-supplied snapshot · not verified by server · no broker request made.</p>
        {(validation.validation?.issues || []).map((item: any, index: number) => <p key={item.code + index} className="mt-2 text-xs text-slate-600 dark:text-slate-300"><b>{item.code}:</b> {item.message}</p>)}
      </div>}
    </div>
    <p className="text-[11px] text-slate-500">Read-only diagnostics. Automatic collection, broker requests, workers, scheduler, execution and trading readiness are disabled.</p>
  </Card>;
};

const BotFleetDiagnosticsPanel: React.FC = () => {
  const [report, setReport] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = async () => {
    setBusy(true); setError('');
    try { setReport(await mt5Client.getBotFleetDiagnostics()); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load bot fleet diagnostics.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, []);
  const metrics = [
    ['Bots', report?.totalBots ?? 0],
    ['Dormant workers', report?.dormantWorkers ?? 0],
    ['Stale workers', report?.staleWorkers ?? 0],
    ['Pending staged jobs', report?.pendingStagedJobs ?? 0],
    ['Expired jobs', report?.expiredStagedJobs ?? 0],
    ['Invalid jobs', report?.invalidJobs ?? 0],
    ['Recoverable leases', report?.recoverableLeases ?? 0],
    ['Active leases', report?.activeLeases ?? 0]
  ];
  return <Card padding="lg" className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Bot fleet & staged-job diagnostics</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Owner-scoped, read-only inspection of bot records, staged jobs and lease metadata.</p>
      </div>
      <button type="button" onClick={() => void load()} disabled={busy} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50 dark:border-[#34465e] dark:text-slate-200">
        <RefreshCw className="mr-1 inline h-3 w-3" />{busy ? 'Refreshing…' : 'Refresh fleet'}
      </button>
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p>}
    {report && <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {metrics.map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-3 dark:bg-[#0b1727]">
          <p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-bold tabular-nums dark:text-white">{value}</p>
        </div>)}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={'rounded-full px-3 py-1 font-bold ' + (report.status === 'OBSERVABLE' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300')}>Fleet: {report.status}</span>
        {report.truncated && <span className="font-semibold text-amber-700 dark:text-amber-300">Result truncated at configured diagnostic limits</span>}
        <span className="text-slate-500">Worker runtime: disabled · Scheduler: disabled · Execution: disabled</span>
      </div>
      {!!report.blockers?.length && <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
        <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">Fleet-level blockers ({report.blockers.length})</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-800 dark:text-amber-200">{report.blockers.slice(0, 12).map((item: string, index: number) => <li key={index}>{item}</li>)}</ul>
      </div>}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-white">Registered bots ({report.bots?.length ?? 0})</h3>
        {report.bots?.length ? report.bots.map((bot: any, index: number) => <details key={(bot.botId || 'unknown') + index} className="rounded-lg border border-slate-200 p-3 dark:border-[#26364b]">
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800 dark:text-white">{bot.botId || 'Invalid bot identity'} <span className="ml-2 font-normal text-slate-500">Strategy: {bot.strategyId || 'unknown'}</span></span>
            <span className={'rounded-full px-2 py-1 font-bold ' + (bot.workerHealth === 'HEALTHY' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300')}>{bot.workerHealth || 'UNKNOWN'}</span>
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            {[
              ['Pending', bot.pendingStagedJobs], ['Expired', bot.expiredStagedJobs],
              ['Cancelled', bot.cancelledStagedJobs], ['Invalid', bot.invalidJobs],
              ['Active leases', bot.activeLeases], ['Expired leases', bot.expiredLeases],
              ['Recoverable', bot.recoverableLeases]
            ].map(([label, value]) => <div key={label} className="rounded bg-slate-50 p-2 dark:bg-[#0b1727]"><span className="text-slate-500">{label}</span><b className="ml-2 dark:text-white">{value ?? 0}</b></div>)}
          </div>
          {!!bot.blockers?.length && <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-amber-700 dark:text-amber-300">{bot.blockers.map((item: string, i: number) => <li key={i}>{item}</li>)}</ul>}
          {!!bot.jobs?.length && <div className="mt-3 space-y-1">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Recent staged records</p>
            {bot.jobs.slice(0, 10).map((job: any, i: number) => <div key={(job.jobId || 'job') + i} className="flex flex-wrap justify-between gap-2 rounded bg-slate-50 p-2 text-[11px] dark:bg-[#0b1727]">
              <span className="font-mono text-slate-600 dark:text-slate-300">{job.jobId || 'invalid'} · {job.kind || 'unknown'}</span>
              <span className="font-semibold text-slate-700 dark:text-slate-200">{job.state} / lease {job.leaseState}</span>
            </div>)}
          </div>}
        </details>) : <p className="rounded-lg border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500 dark:border-[#34465e]">No registered bot records are available for this Owner.</p>}
      </div>
    </>}
    <p className="text-[11px] text-slate-500">Diagnostics only. No jobs are claimed, dispatched, retried, cancelled or deleted by this panel. No workers or broker execution are started.</p>
  </Card>;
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

      {(activeTab === 'broker_management' || activeTab === 'system_health' || activeTab === 'owner_dashboard') && <BrokerTelemetryPanel />}
      {(activeTab === 'system_health' || activeTab === 'owner_dashboard') && <BotFleetDiagnosticsPanel />}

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
