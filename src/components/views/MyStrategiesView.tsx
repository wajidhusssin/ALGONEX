import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Layers, Trash2, Plus, Search, RefreshCw, ShieldCheck, AlertTriangle, Loader2 } from 'lucide-react';
import { Strategy } from '../../types/trading';
import { youtubeTimestampUrl } from '../../utils/youtubeTimestamp';
import { mt5Client } from '../../lib/mt5Client';
import {
  Card,
  EmptyState,
  PageHeader,
  SegmentedControl,
  btnPrimary,
  btnSecondary,
  inputBase,
} from '../ui';

type ReadinessResult = {
  status: string;
  missingRequirements: string[];
  unsupportedRules: string[];
  eligibleForBacktest: boolean;
  executionEnabled: boolean;
  note: string;
};

type ReadinessState = {
  loading: boolean;
  result?: ReadinessResult;
  error?: string;
};

type BotReadinessResult = {
  status: string;
  preflightReady: boolean;
  blockers: string[];
  checks: Record<string, unknown>;
  brokerEvidence?: { status: string; source: string; ownerSubmittedTelemetryAcceptedAsProof: boolean; checks?: Record<string, boolean>; details?: { symbol?: string | null; historyBars?: number; accountUpdatedAtUtc?: string | null; heartbeatAtUtc?: string | null; lastSyncAtUtc?: string | null }; blockers?: string[]; portfolioRisk?: { status: string; existingRiskPercent: number | null; proposedRiskPercent: number | null; projectedCombinedRiskPercent: number | null; maxCombinedRiskPercent: number; dailyLossPercent: number | null; dailyLossLimitPercent: number | null; observedMaxDrawdownPercent: number | null; maxDrawdownLimitPercent: number | null; equityHistorySnapshotCount: number; equityHistoryMaxGapMs: number | null; equityHistoryHashIntegrity: string; equityHistoryHashVerifiedRows: number; equityHistoryHashLegacyRows: number; equityHistoryHashInvalidRows: number; blockers: string[]; checks: Record<string, boolean> } };
  note: string;
};

type BotReadinessState = { loading: boolean; result?: BotReadinessResult; error?: string };

type BrokerAccountOption = { accountId: string; maskedLogin: string; broker: string; server: string; accountMode: string; currency: string };


export const MyStrategiesView: React.FC = () => {
  const { strategies, deleteStrategy, setActiveTab, userRole } = useTrading();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'draft'>('all');
  const [readinessById, setReadinessById] = useState<Record<string, ReadinessState>>({});
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [snapshotsById, setSnapshotsById] = useState<Record<string, { snapshot: any; matchesCurrent: boolean }>>({});
  const [approvalLoadingId, setApprovalLoadingId] = useState<string | null>(null);
  const [approvalErrorById, setApprovalErrorById] = useState<Record<string, string>>({});
  const [botReadinessById, setBotReadinessById] = useState<Record<string, BotReadinessState>>({});
  const [brokerAccounts, setBrokerAccounts] = useState<BrokerAccountOption[]>([]);
  const [selectedBrokerAccountByStrategy, setSelectedBrokerAccountByStrategy] = useState<Record<string, string>>({});

  const checkReadiness = useCallback(async (strategy: Strategy, token: string): Promise<ReadinessState> => {
    try {
      const response = await fetch('/api/strategies/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ strategy })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Readiness check failed.');
      if (!data.readiness || typeof data.readiness.status !== 'string') {
        throw new Error('The readiness service returned an unexpected response.');
      }
      return { loading: false, result: data.readiness as ReadinessResult };
    } catch (error) {
      return {
        loading: false,
        error: error instanceof Error ? error.message : 'Readiness could not be checked.'
      };
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (strategies.length === 0) {
      setReadinessById({});
      setBotReadinessById({});
      setSnapshotsById({});
      return;
    }

    setReadinessById((previous) => {
      const next: Record<string, ReadinessState> = {};
      strategies.forEach((strategy) => { next[strategy.id] = { loading: true, result: previous[strategy.id]?.result }; });
      return next;
    });
    if (userRole === 'owner') {
      setBotReadinessById((previous) => {
        const next: Record<string, BotReadinessState> = {};
        strategies.forEach((strategy) => { next[strategy.id] = { loading: false, result: previous[strategy.id]?.result as BotReadinessResult | undefined }; });
        return next;
      });
    } else {
      setBotReadinessById({});
    }

    const validateAll = async () => {
      try {
        const role = userRole === 'owner' ? 'OWNER' : 'TRADER';
        const token = await mt5Client.ensureSession(role);
        const results = await Promise.all(strategies.map(async (strategy) => ({
          id: strategy.id,
          state: await checkReadiness(strategy, token)
        })));
        const snapshots = role === 'OWNER'
          ? await Promise.all(strategies.map(async (strategy) => {
              try {
                const result = await mt5Client.getStrategySnapshots(strategy.id);
                return { id: strategy.id, snapshot: result.snapshots?.[0] || null, matchesCurrent: result.latestSnapshotMatchesCurrent === true };
              } catch { return { id: strategy.id, snapshot: null, matchesCurrent: false }; }
            }))
          : [];
        const brokerSnapshot = role === 'OWNER'
          ? await mt5Client.getSnapshot('OWNER').catch(() => null)
          : null;
        if (!cancelled && brokerSnapshot) {
          setBrokerAccounts(brokerSnapshot.accounts.map((account) => ({
            accountId: account.accountId,
            maskedLogin: account.maskedLogin,
            broker: account.broker,
            server: account.server,
            accountMode: account.accountMode,
            currency: account.currency
          })));
        }
        if (cancelled) return;
        setReadinessById((previous) => {
          const next = { ...previous };
          results.forEach(({ id, state }) => { next[id] = state; });
          return next;
        });
        if (role === 'OWNER') {
          setSnapshotsById((previous) => {
            const next = { ...previous };
            snapshots.forEach(({ id, snapshot, matchesCurrent }) => { if (snapshot) next[id] = { snapshot, matchesCurrent }; else delete next[id]; });
            return next;
          });
          setBotReadinessById((previous) => {
            const next: Record<string, BotReadinessState> = { ...previous };
            strategies.forEach((strategy) => { next[strategy.id] = { loading: false }; });
            return next;
          });
        }
      } catch (error) {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : 'Workspace authentication failed.';
        setReadinessById((previous) => {
          const next = { ...previous };
          strategies.forEach((strategy) => { next[strategy.id] = { loading: false, error: message }; });
          return next;
        });
        if (userRole === 'owner') {
          setBotReadinessById((previous) => {
            const next = { ...previous };
            strategies.forEach((strategy) => { next[strategy.id] = { loading: false, error: message }; });
            return next;
          });
        }
      }
    };

    void validateAll();
    return () => { cancelled = true; };
  }, [strategies, checkReadiness, refreshVersion, userRole]);

  const filtered = useMemo(() => strategies.filter((s) => {
    const matchesSearch =
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.instrument.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (filter === 'draft') return s.state === 'Draft' || s.state === 'Paused' || s.state === 'Stopped';
    return true;
  }), [strategies, search, filter]);

  const refreshReadiness = () => setRefreshVersion((version) => version + 1);

  const approveSnapshot = async (strategyId: string) => {
    setApprovalLoadingId(strategyId);
    setApprovalErrorById((previous) => ({ ...previous, [strategyId]: '' }));
    try {
      const result = await mt5Client.approveStrategySnapshot(strategyId);
      setSnapshotsById((previous) => ({ ...previous, [strategyId]: { snapshot: result.snapshot, matchesCurrent: true } }));
    } catch (error) {
      setApprovalErrorById((previous) => ({ ...previous, [strategyId]: error instanceof Error ? error.message : 'Owner approval failed.' }));
    } finally {
      setApprovalLoadingId(null);
      setRefreshVersion((version) => version + 1);
    }
  };

  const runBotPreflight = async (strategyId: string) => {
    const snapshot = snapshotsById[strategyId];
    const accountId = selectedBrokerAccountByStrategy[strategyId];
    if (!snapshot?.snapshot?.snapshotId || !snapshot.matchesCurrent || !accountId) return;
    setBotReadinessById((previous) => ({ ...previous, [strategyId]: { loading: true } }));
    try {
      const report = await mt5Client.assessStrategyBotReadiness(strategyId, snapshot.snapshot.snapshotId, accountId);
      setBotReadinessById((previous) => ({ ...previous, [strategyId]: { loading: false, result: report as BotReadinessResult } }));
    } catch (error) {
      setBotReadinessById((previous) => ({ ...previous, [strategyId]: { loading: false, error: error instanceof Error ? error.message : 'Bot readiness preflight failed.' } }));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Strategies"
        description="Manage saved strategy drafts and review their completeness. A readiness result is not strategy approval, proof of profitability, or permission to trade."
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={refreshReadiness} className={btnSecondary} disabled={strategies.length === 0}>
              <RefreshCw className="w-4 h-4" />
              <span>Refresh readiness</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('strategy_builder')}
              className={btnPrimary}
            >
              <Plus className="w-4 h-4" />
              <span>New Strategy</span>
            </button>
          </div>
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `All (${strategies.length})` },
            {
              value: 'draft',
              label: `Saved drafts (${strategies.filter((s) => s.state === 'Draft' || s.state === 'Paused' || s.state === 'Stopped').length})`,
            },
          ]}
        />
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search strategies..."
            className={`${inputBase} h-9 pl-9`}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Layers className="w-5 h-5" />}
            title="No strategies found"
            description="Create a strategy from source material or save a draft in Strategy Builder."
            action={
              <button
                type="button"
                onClick={() => setActiveTab('strategy_builder')}
                className={btnPrimary}
              >
                Create Strategy
              </button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filtered.map((s) => {
            const readinessState = readinessById[s.id];
            const readiness = readinessState?.result;
            const isIncomplete = readiness?.status === 'INCOMPLETE';
            return (
              <Card key={s.id} padding="lg" className="flex flex-col justify-between gap-5">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {s.instrument} · {s.timeframe} · {s.rules.riskPercent}% risk
                    </div>
                    <span className="text-xs font-semibold whitespace-nowrap text-slate-500 dark:text-slate-400">
                      {s.state}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {s.name}
                  </h3>
                  {s.sourceEvidence?.length ? (
                    <details className="rounded-lg border border-slate-200 dark:border-[#263449] p-3">
                      <summary className="cursor-pointer text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        Saved source evidence ({s.sourceEvidence.length} excerpts)
                      </summary>
                      {s.sourceTitle && <p className="mt-2 text-xs text-slate-500">Source: {s.sourceTitle}</p>}
                      {s.sourceKind === 'youtube' && s.sourceUrl && <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-emerald-700 dark:text-emerald-400 underline">Open original YouTube video ↗</a>}
                      <div className="mt-3 space-y-3">
                        {s.sourceEvidence.map((item) => (
                          <article key={item.id} className="space-y-1 text-xs">
                            <p className="font-semibold text-slate-700 dark:text-slate-200">{item.id} · {s.sourceKind === 'youtube' && s.sourceUrl && youtubeTimestampUrl(s.sourceUrl, item.locator) ? <a href={youtubeTimestampUrl(s.sourceUrl, item.locator)!} target="_blank" rel="noopener noreferrer" className="underline">{item.locator} · Open video ↗</a> : item.locator}</p>
                            <p className="text-slate-600 dark:text-slate-300">Rule: {item.rule}</p>
                            <blockquote className="border-l-2 border-emerald-500 pl-2 text-slate-500 dark:text-slate-400">“{item.quote}”</blockquote>
                          </article>
                        ))}
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">Evidence excerpts preserve source traceability; they do not prove that a rule was interpreted correctly.</p>
                      </div>
                    </details>
                  ) : null}
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {s.description}
                  </p>
                </div>

                <section className="rounded-xl border border-slate-200 dark:border-[#263449] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                      <ShieldCheck className="w-4 h-4 text-sky-500" />
                      Strategy readiness
                    </div>
                    {readinessState?.loading ? (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking</span>
                    ) : readiness ? (
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${isIncomplete ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300'}`}>
                        {readiness.status.replaceAll('_', ' ')}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">Not checked</span>
                    )}
                  </div>
                  {readiness?.missingRequirements?.length ? (
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      <b>Missing requirements</b>
                      <ul className="list-disc pl-5 mt-1 space-y-1">{readiness.missingRequirements.map((item, index) => <li key={`missing-${index}`}>{item}</li>)}</ul>
                    </div>
                  ) : null}
                  {readiness?.unsupportedRules?.length ? (
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      <b>Rules needing review</b>
                      <ul className="list-disc pl-5 mt-1 space-y-1">{readiness.unsupportedRules.map((item, index) => <li key={`unsupported-${index}`}>{item}</li>)}</ul>
                    </div>
                  ) : null}
                  {readinessState?.error && <p className="text-xs text-red-600 dark:text-red-400"><AlertTriangle className="inline w-3.5 h-3.5 mr-1" />{readinessState.error}</p>}
                  {readiness?.note && <p className="text-[11px] leading-relaxed text-slate-500">{readiness.note}</p>}
                  <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    Backtesting: disabled · Bot execution: disabled
                  </p>
                </section>

                {userRole === 'owner' && <section className="rounded-xl border border-slate-200 dark:border-[#263449] p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                      <ShieldCheck className="w-4 h-4 text-indigo-500" /> Strategy-to-bot preflight
                    </div>
                    {botReadinessById[s.id]?.loading
                      ? <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking</span>
                      : botReadinessById[s.id]?.result
                        ? <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${botReadinessById[s.id].result?.preflightReady ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'}`}>
                            {botReadinessById[s.id].result?.status.replaceAll('_', ' ')}
                          </span>
                        : <span className="text-xs text-slate-500">Not assessed</span>}
                  </div>
                  {botReadinessById[s.id]?.result && <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      <div className="rounded-lg bg-slate-50 dark:bg-[#0b1727] p-2"><span className="text-slate-500">Strategy rules</span><b className="block mt-1">{botReadinessById[s.id].result?.checks.strategyRulesReady ? 'Ready' : 'Review needed'}</b></div>
                      <div className="rounded-lg bg-slate-50 dark:bg-[#0b1727] p-2"><span className="text-slate-500">Approval binding</span><b className="block mt-1">{botReadinessById[s.id].result?.checks.approvedSnapshotBound ? 'Verified' : 'Blocked'}</b></div>
                      <div className="rounded-lg bg-slate-50 dark:bg-[#0b1727] p-2"><span className="text-slate-500">Worker state</span><b className="block mt-1">{String(botReadinessById[s.id].result?.checks.workerHealth || 'UNKNOWN')}</b></div>
                    </div>
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20 p-3">
                      <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">Broker evidence: {botReadinessById[s.id].result?.brokerEvidence?.status || 'NOT VERIFIED'}</p>
                      <p className="text-[11px] mt-1 text-amber-700 dark:text-amber-300">The panel inspects only authenticated MT5 state already stored by the server. It does not poll the terminal. Portfolio-risk approval remains a separate blocked gate.</p>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      {[
                        ['Account', 'brokerAccountConnected'],
                        ['Freshness', 'brokerAccountFresh'],
                        ['Symbol map', 'symbolMappingVerified'],
                        ['Symbol data', 'symbolMetadataFresh'],
                        ['Live quote', 'quoteFresh'],
                        ['History', 'historicalDataReady'],
                        ['Portfolio risk', 'portfolioRiskReady']
                      ].map(([label, key]) => <div key={key} className="rounded-lg bg-slate-50 p-2 dark:bg-[#0b1727]">
                        <span className="text-slate-500">{label}</span>
                        <b className={`block mt-1 ${botReadinessById[s.id].result?.checks[key] ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-300'}`}>{botReadinessById[s.id].result?.checks[key] ? 'Verified' : 'Blocked'}</b>
                      </div>)}
                    </div>
                    {botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk && <div className="rounded-lg border border-slate-200 p-3 dark:border-[#263449] space-y-2">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Portfolio risk assessment · {botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.status.replaceAll('_', ' ')}</p>
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div><span className="text-slate-500">Existing risk</span><b className="block mt-1">{typeof botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.existingRiskPercent === 'number' ? botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.existingRiskPercent?.toFixed(2) + '%' : 'Unknown'}</b></div>
                        <div><span className="text-slate-500">Strategy risk</span><b className="block mt-1">{typeof botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.proposedRiskPercent === 'number' ? botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.proposedRiskPercent?.toFixed(2) + '%' : 'Unknown'}</b></div>
                        <div><span className="text-slate-500">Combined / cap</span><b className="block mt-1">{typeof botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.projectedCombinedRiskPercent === 'number' ? botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.projectedCombinedRiskPercent?.toFixed(2) + '%' : 'Unknown'} / {botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.maxCombinedRiskPercent}%</b></div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div><span className="text-slate-500">Daily equity loss / limit</span><b className="block mt-1">{typeof botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.dailyLossPercent === 'number' ? botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.dailyLossPercent?.toFixed(2) + '%' : 'Unverified'} / {botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.dailyLossLimitPercent ?? '—'}%</b></div>
                        <div><span className="text-slate-500">Observed drawdown / limit</span><b className="block mt-1">{typeof botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.observedMaxDrawdownPercent === 'number' ? botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.observedMaxDrawdownPercent?.toFixed(2) + '%' : 'Unverified'} / {botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.maxDrawdownLimitPercent ?? '—'}%</b></div>
                      </div>
                      <p className="text-[10px] text-slate-500">Equity samples: {botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.equityHistorySnapshotCount ?? 0} · Hash chain: {botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.equityHistoryHashIntegrity ?? 'UNAVAILABLE'} · Maximum observed sampling gap: {typeof botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.equityHistoryMaxGapMs === 'number' ? Math.round(botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.equityHistoryMaxGapMs! / 1000) + 's' : 'unknown'}</p>
                      {!!botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.blockers?.length && <ul className="list-disc pl-5 text-[11px] text-amber-700 dark:text-amber-300">{botReadinessById[s.id].result?.brokerEvidence?.portfolioRisk?.blockers.slice(0, 4).map((item, index) => <li key={index}>{item}</li>)}</ul>}
                    </div>}
                    {botReadinessById[s.id].result?.brokerEvidence?.details && <p className="text-[11px] text-slate-500">Symbol: {botReadinessById[s.id].result?.brokerEvidence?.details?.symbol || '—'} · Valid history bars: {botReadinessById[s.id].result?.brokerEvidence?.details?.historyBars || 0}</p>}
                    {!!botReadinessById[s.id].result?.blockers?.length && <div className="space-y-1">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Remaining blockers ({botReadinessById[s.id].result?.blockers.length})</p>
                      <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-300">{botReadinessById[s.id].result?.blockers.slice(0, 8).map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </div>}
                  </>}
                  {botReadinessById[s.id]?.error && <p className="text-xs text-amber-700 dark:text-amber-300"><AlertTriangle className="inline w-3.5 h-3.5 mr-1" />{botReadinessById[s.id].error}</p>}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">Authenticated MT5 account</label>
                    <select value={selectedBrokerAccountByStrategy[s.id] || ''} onChange={(event) => setSelectedBrokerAccountByStrategy((previous) => ({ ...previous, [s.id]: event.target.value }))} className={inputBase + ' w-full'}>
                      <option value="">Select account for this assessment</option>
                      {brokerAccounts.map((account) => <option key={account.accountId} value={account.accountId}>{account.broker} · {account.maskedLogin} · {account.server} · {account.accountMode}</option>)}
                    </select>
                    {!brokerAccounts.length && <p className="text-[11px] text-amber-700 dark:text-amber-300">No authenticated MT5 account is currently available. Connect and synchronize a terminal before assessing broker evidence.</p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-500">Read-only assessment · no worker, scheduler, backtest or trading is enabled.</p>
                    <button type="button" onClick={() => void runBotPreflight(s.id)} disabled={!snapshotsById[s.id]?.matchesCurrent || !selectedBrokerAccountByStrategy[s.id] || botReadinessById[s.id]?.loading} className={btnSecondary}>
                      {botReadinessById[s.id]?.loading ? 'Checking…' : 'Refresh bot preflight'}
                    </button>
                  </div>
                </section>}

                <div className="grid grid-cols-3 gap-4 py-3.5 border-y border-slate-100 dark:border-[#1C293B] text-left">
                  <div><div className="text-[11px] text-slate-500 dark:text-slate-400">Backtest</div><div className="text-sm font-semibold text-slate-600 dark:text-slate-300 mt-0.5">Not run</div></div>
                  <div><div className="text-[11px] text-slate-500 dark:text-slate-400">Performance</div><div className="text-sm font-semibold text-slate-600 dark:text-slate-300 mt-0.5">No verified data</div></div>
                  <div><div className="text-[11px] text-slate-500 dark:text-slate-400">Execution</div><div className="text-sm font-semibold text-slate-600 dark:text-slate-300 mt-0.5">Disabled</div></div>
                </div>

                {userRole === 'owner' && snapshotsById[s.id] && <p className={`text-[11px] ${snapshotsById[s.id].matchesCurrent ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>{snapshotsById[s.id].matchesCurrent ? 'Current saved version is owner-approved' : 'Latest approval is for an older strategy version; re-approval is required for this draft'} · snapshot {String(snapshotsById[s.id].snapshot.snapshotId).slice(0, 16)}… · backtesting and execution remain disabled</p>}
                {userRole === 'owner' && readiness?.status === 'RULES_REVIEW_REQUIRED' && <div className="space-y-1">
                  <button type="button" onClick={() => approveSnapshot(s.id)} disabled={approvalLoadingId === s.id} className={btnSecondary}>
                    {approvalLoadingId === s.id ? 'Approving…' : 'Approve current saved version'}
                  </button>
                  <p className="text-[11px] text-slate-500">This records your approval of this exact strategy version only. It does not run a backtest or enable trading.</p>
                  {approvalErrorById[s.id] && <p className="text-xs text-red-600 dark:text-red-400">{approvalErrorById[s.id]}</p>}
                </div>}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs font-semibold text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-300">
                      Bot runtime not connected
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('backtesting')}
                      className={btnSecondary}
                    >
                      Backtest
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => deleteStrategy(s.id)}
                    aria-label={`Delete ${s.name}`}
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
