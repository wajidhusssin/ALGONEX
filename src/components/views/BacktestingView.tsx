import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock3, Database, LockKeyhole, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import { mt5Client } from '../../lib/mt5Client';
import { Card, InlineBanner, PageHeader, inputBase, labelBase, selectBase, btnPrimary, btnSecondary } from '../ui';

type CTraderAccount = {
  accountId: string;
  login: string | null;
  brokerName: string | null;
  environment: 'DEMO' | 'REAL';
  accountCurrency?: { ready: boolean; currencyCode: string | null; assetName: string | null; reason: string };
};

type CostForm = {
  spreadPips: string;
  commissionPerLot: string;
  commissionBasis: 'PER_SIDE' | 'ROUND_TURN';
  slippagePips: string;
  source: string;
  observedAtLocal: string;
};

const localDateValue = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
const dateTimeLocalValue = (date: Date) => {
  const datePart = localDateValue(date);
  const timePart = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${datePart}T${timePart}`;
};
const initialCostForm: CostForm = {
  spreadPips: '',
  commissionPerLot: '',
  commissionBasis: 'ROUND_TURN',
  slippagePips: '',
  source: '',
  observedAtLocal: ''
};

export const BacktestingView: React.FC = () => {
  const { strategies, userRole } = useTrading();
  const role: 'OWNER' | 'TRADER' = userRole === 'owner' ? 'OWNER' : 'TRADER';
  const [accounts, setAccounts] = useState<CTraderAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedStrategyId, setSelectedStrategyId] = useState(strategies[0]?.id || '');
  const [snapshotsByStrategy, setSnapshotsByStrategy] = useState<Record<string, any>>({});
  const [snapshotCurrentByStrategy, setSnapshotCurrentByStrategy] = useState<Record<string, boolean>>({});
  const [symbol, setSymbol] = useState(strategies[0]?.instrument || 'EURUSD');
  const [timeframe, setTimeframe] = useState(strategies[0]?.botSettings?.executionTimeframe || 'M5');
  const [startDate, setStartDate] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() - 30);
    return localDateValue(date);
  });
  const [endDate, setEndDate] = useState(() => localDateValue(new Date()));
  const [initialCapital, setInitialCapital] = useState('');
  const [costForm, setCostForm] = useState<CostForm>(initialCostForm);
  const [savedCosts, setSavedCosts] = useState<any>(null);
  const [confirmCosts, setConfirmCosts] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingCosts, setSavingCosts] = useState(false);
  const [checkingHistory, setCheckingHistory] = useState(false);
  const [historyCheck, setHistoryCheck] = useState<any>(null);
  const [checkingSpread, setCheckingSpread] = useState(false);
  const [spreadAnalysis, setSpreadAnalysis] = useState<any>(null);
  const [spreadError, setSpreadError] = useState('');
  const [snapshotBindingCheck, setSnapshotBindingCheck] = useState<any>(null);
  const [integrityCheck, setIntegrityCheck] = useState<any>(null);
  const [checkingIntegrity, setCheckingIntegrity] = useState(false);
  const [reportHistory, setReportHistory] = useState<any[]>([]);
  const [reportHistoryTruncated, setReportHistoryTruncated] = useState(false);
  const [nextReportHistoryCursor, setNextReportHistoryCursor] = useState<{ createdAtUtc: string; runId: string } | null>(null);
  const [reportHistoryLimitReached, setReportHistoryLimitReached] = useState(false);
  const [loadingReportHistory, setLoadingReportHistory] = useState(false);
  const [reportHistoryError, setReportHistoryError] = useState('');
  const [expandedReportDetails, setExpandedReportDetails] = useState<Record<string, any>>({});
  const [loadingReportDetailId, setLoadingReportDetailId] = useState<string | null>(null);
  const [checkingSnapshotBinding, setCheckingSnapshotBinding] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  const selectedStrategy = strategies.find(strategy => strategy.id === selectedStrategyId);
  const selectedAccount = accounts.find(account => account.accountId === selectedAccountId);
  const accountCurrency = selectedAccount?.accountCurrency?.ready ? selectedAccount.accountCurrency.currencyCode : null;
  const approvedSnapshot = snapshotsByStrategy[selectedStrategyId] || null;
  const approvedSnapshotMatchesCurrent = snapshotCurrentByStrategy[selectedStrategyId] === true;
  const savedCostAgeMs = savedCosts?.observedAtUtc ? Date.now() - Date.parse(savedCosts.observedAtUtc) : NaN;
  const savedCostIsFresh = Number.isFinite(savedCostAgeMs) && savedCostAgeMs >= 0 && savedCostAgeMs <= 24 * 60 * 60 * 1000;
  const strategyIds = useMemo(() => strategies.map(strategy => strategy.id).join('|'), [strategies]);
  const activeRoleRef = React.useRef(role);
  const activeStrategyIdRef = React.useRef(selectedStrategyId);
  activeRoleRef.current = role;
  activeStrategyIdRef.current = selectedStrategyId;

  const request = useCallback(async (path: string, method = 'GET', body?: Record<string, unknown>) => {
    let token = await mt5Client.ensureSession(role);
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      if (attempt === 0 && response.status === 401) {
        mt5Client.clearSession();
        token = await mt5Client.ensureSession(role);
        continue;
      }
      if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status})`);
      return data;
    }
    throw new Error('Workspace session could not be renewed. Sign in again.');
  }, [role]);

  const refreshSetup = useCallback(async () => {
    if (role !== 'OWNER') {
      setMessage({ tone: 'error', text: 'Owner access is required to prepare approved backtest inputs.' });
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const result = await request('/api/ctrader/oauth/accounts/discover', 'POST');
      const discovered = Array.isArray(result.accounts) ? result.accounts as CTraderAccount[] : [];
      setAccounts(discovered);
      setSelectedAccountId(previous => previous && discovered.some(account => account.accountId === previous)
        ? previous : discovered.find(account => account.environment === 'DEMO')?.accountId || discovered[0]?.accountId || '');
      const snapshots = await Promise.all(strategies.map(async strategy => {
        try {
          const data = await mt5Client.getStrategySnapshots(strategy.id);
          return { id: strategy.id, snapshot: data.snapshots?.[0] || null, matchesCurrent: data.latestSnapshotMatchesCurrent === true };
        } catch { return { id: strategy.id, snapshot: null, matchesCurrent: false }; }
      }));
      setSnapshotsByStrategy(Object.fromEntries(snapshots.filter(item => item.snapshot).map(item => [item.id, item.snapshot])));
      setSnapshotCurrentByStrategy(Object.fromEntries(snapshots.map(item => [item.id, item.matchesCurrent])));
      setMessage({ tone: 'success', text: `Loaded ${discovered.length} cTrader account(s) and approved strategy snapshots. Account data remains read-only.` });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Could not load backtest preparation data.' });
    } finally {
      setLoading(false);
    }
  }, [role, request, strategyIds]);

  useEffect(() => { void refreshSetup(); }, [refreshSetup]);

  useEffect(() => { setHistoryCheck(null); setSpreadAnalysis(null); setSpreadError(''); }, [selectedAccountId, symbol, timeframe, startDate, endDate]);
  useEffect(() => { setSnapshotBindingCheck(null); }, [selectedStrategyId, approvedSnapshot?.snapshotId]);
  useEffect(() => { setIntegrityCheck(null); }, [selectedStrategyId, role]);
  useEffect(() => { setReportHistory([]); setReportHistoryTruncated(false); setNextReportHistoryCursor(null); setReportHistoryLimitReached(false); setReportHistoryError(''); }, [selectedStrategyId, role]);
  useEffect(() => { setExpandedReportDetails({}); setLoadingReportDetailId(null); }, [selectedStrategyId, role]);

  useEffect(() => {
    if (!selectedStrategy) return;
    setSymbol(selectedStrategy.instrument || '');
    setTimeframe(selectedStrategy.botSettings?.executionTimeframe || selectedStrategy.timeframe || 'M5');
  }, [selectedStrategyId, strategyIds]);

  useEffect(() => {
    if (!selectedAccount || !symbol || role !== 'OWNER') {
      setSavedCosts(null);
      return;
    }
    let cancelled = false;
    const loadCosts = async () => {
      try {
        const query = new URLSearchParams({
          accountId: selectedAccount.accountId,
          environment: selectedAccount.environment,
          symbol: symbol.trim().toUpperCase()
        });
        const data = await request(`/api/ctrader/oauth/market/backtest-costs?${query.toString()}`);
        if (cancelled) return;
        const record = data.assumptions;
        setSavedCosts(record);
        if (record) {
          setCostForm({
            spreadPips: String(record.spreadPips),
            commissionPerLot: String(record.commissionPerLot),
            commissionBasis: record.commissionBasis,
            slippagePips: String(record.slippagePips),
            source: record.source,
            observedAtLocal: dateTimeLocalValue(new Date(record.observedAtUtc))
          });
        } else {
          setCostForm(initialCostForm);
        }
        setConfirmCosts(false);
      } catch (error) {
        if (!cancelled) setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Could not load saved cost assumptions.' });
      }
    };
    void loadCosts();
    return () => { cancelled = true; };
  }, [selectedAccountId, symbol, role, request]);

  const verifySnapshotBinding = async () => {
    if (role !== 'OWNER' || !selectedStrategyId || !approvedSnapshot?.snapshotId || !approvedSnapshotMatchesCurrent) {
      setSnapshotBindingCheck({ ready: false, error: 'A current-version owner-approved snapshot is required.' });
      return;
    }
    setCheckingSnapshotBinding(true);
    setSnapshotBindingCheck(null);
    try {
      const result = await request('/api/strategies/backtest', 'POST', {
        strategyId: selectedStrategyId,
        snapshotId: approvedSnapshot.snapshotId
      });
      setSnapshotBindingCheck({ ready: result.preflightOnly === true, binding: result.binding, message: result.message });
    } catch (error) {
      setSnapshotBindingCheck({ ready: false, error: error instanceof Error ? error.message : 'Snapshot binding verification failed.' });
    } finally {
      setCheckingSnapshotBinding(false);
    }
  };

  const loadPersistedReportDetail = async (runId: string) => {
    if (role !== 'OWNER' || !selectedStrategyId || !/^[1-9][0-9]{0,18}$/.test(runId)) return;
    if (expandedReportDetails[runId]) {
      setExpandedReportDetails(previous => { const next = { ...previous }; delete next[runId]; return next; });
      return;
    }
    setLoadingReportDetailId(runId);
    try {
      const result = await request('/api/strategies/' + encodeURIComponent(selectedStrategyId) + '/backtest-reports/' + encodeURIComponent(runId));
      if (activeRoleRef.current !== 'OWNER' || activeStrategyIdRef.current !== selectedStrategyId) return;
      if (result.readOnly !== true || result.integrityValid !== true || result.evidenceValid !== true || result.executionEnabled !== false || result.backtestingEnabled !== false || !result.report) {
        throw new Error('Report detail response did not satisfy the verified read-only safety contract.');
      }
      setExpandedReportDetails(previous => ({ ...previous, [runId]: { ...result.report, approvedSnapshot: result.approvedSnapshot } }));
    } catch (error) {
      if (activeRoleRef.current !== 'OWNER' || activeStrategyIdRef.current !== selectedStrategyId) return;
      setReportHistoryError(error instanceof Error ? error.message : 'Report details could not be loaded or verified.');
    } finally {
      setLoadingReportDetailId(null);
    }
  };
  const loadPersistedReportHistory = async (cursor: { createdAtUtc: string; runId: string } | null = null) => {
    if (role !== 'OWNER' || !selectedStrategyId) {
      setReportHistoryError('Owner access and a selected strategy are required.');
      return;
    }
    setLoadingReportHistory(true);
    setReportHistoryError('');
    try {
      const cursorQuery = cursor
        ? '&cursorCreatedAt=' + encodeURIComponent(cursor.createdAtUtc) + '&cursorRunId=' + encodeURIComponent(cursor.runId)
        : '';
      const result = await request('/api/strategies/' + encodeURIComponent(selectedStrategyId) + '/backtest-reports?limit=20' + cursorQuery);
      if (activeRoleRef.current !== 'OWNER' || activeStrategyIdRef.current !== selectedStrategyId) return;
      if (result.readOnly !== true || result.executionEnabled !== false || result.backtestingEnabled !== false ||
          result.paginationMode !== (cursor ? 'cursor' : 'offset') || !Array.isArray(result.reports)) {
        throw new Error('Report history response did not satisfy the bounded read-only pagination contract.');
      }
      const nextCursor = result.nextCursor;
      if (nextCursor !== null && nextCursor !== undefined &&
          (typeof nextCursor.createdAtUtc !== 'string' ||
           !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(nextCursor.createdAtUtc) ||
           !Number.isFinite(new Date(nextCursor.createdAtUtc).getTime()) ||
           new Date(nextCursor.createdAtUtc).toISOString() !== nextCursor.createdAtUtc ||
           typeof nextCursor.runId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(nextCursor.runId))) {
        throw new Error('Report history returned an invalid continuation cursor.');
      }
      if (typeof result.truncated !== 'boolean' || (result.truncated && !nextCursor) || (!result.truncated && nextCursor)) {
        throw new Error('Report history continuation state is inconsistent.');
      }
      setReportHistory(previous => cursor === null
        ? result.reports
        : [...previous, ...result.reports.filter((report: any) => !previous.some(existing => existing.runId === report.runId))]);
      setReportHistoryTruncated(result.truncated === true);
      setNextReportHistoryCursor(nextCursor || null);
      setReportHistoryLimitReached(false);
    } catch (error) {
      if (activeRoleRef.current !== 'OWNER' || activeStrategyIdRef.current !== selectedStrategyId) return;
      if (cursor === null) {
        setReportHistory([]);
        setNextReportHistoryCursor(null);
      }
      setReportHistoryError(error instanceof Error ? error.message : 'Persisted report history could not be loaded.');
    } finally {
      setLoadingReportHistory(false);
    }
  };
  const verifyPersistedReports = async () => {
    if (role !== 'OWNER' || !selectedStrategyId) {
      setIntegrityCheck({ integrityValid: false, errors: ['Owner access and a selected strategy are required.'] });
      return;
    }
    setCheckingIntegrity(true);
    setIntegrityCheck(null);
    try {
      const result = await request('/api/strategies/' + encodeURIComponent(selectedStrategyId) + '/backtest-reports/integrity');
      if (activeRoleRef.current !== 'OWNER' || activeStrategyIdRef.current !== selectedStrategyId) return;
      if (result.readOnly !== true || result.executionEnabled !== false || result.backtestingEnabled !== false) {
        throw new Error('Integrity verification response did not satisfy the read-only safety contract.');
      }
      setIntegrityCheck(result);
    } catch (error) {
      if (activeRoleRef.current !== 'OWNER' || activeStrategyIdRef.current !== selectedStrategyId) return;
      setIntegrityCheck({ integrityValid: false, errors: [error instanceof Error ? error.message : 'Persisted report integrity verification failed.'] });
    } finally {
      setCheckingIntegrity(false);
    }
  };
  const checkBrokerHistory = async () => {
    if (!selectedAccount || !validRange || !symbol || !timeframe) {
      setMessage({ tone: 'error', text: 'Select a cTrader account, symbol and valid date range first.' });
      return;
    }
    setCheckingHistory(true);
    setHistoryCheck(null);
    setMessage(null);
    try {
      const data = await request('/api/ctrader/oauth/market/backtest-preflight', 'POST', {
        accountId: selectedAccount.accountId,
        environment: selectedAccount.environment,
        symbol: symbol.trim().toUpperCase(),
        timeframe,
        requestedStart: requestedStartMs,
        requestedEnd: requestedEndMs
      });
      setHistoryCheck(data);
      setMessage({ tone: data.ready ? 'success' : 'info', text: data.ready ? 'Broker history, valuation and volume metadata passed preflight. Simulation remains locked.' : 'Broker data was returned, but one or more readiness checks did not pass.' });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Broker history preflight failed.' });
    } finally {
      setCheckingHistory(false);
    }
  };

  const inspectHistoricalSpread = async () => {
    if (role !== 'OWNER' || !selectedAccount || !symbol || !validRange) {
      setSpreadError('Select an owner account, broker symbol and valid date range first.');
      return;
    }
    setCheckingSpread(true);
    setSpreadAnalysis(null);
    setSpreadError('');
    try {
      const data = await request('/api/ctrader/oauth/market/historical-spread', 'POST', {
        accountId: selectedAccount.accountId,
        environment: selectedAccount.environment,
        symbol: symbol.trim().toUpperCase(),
        fromTimestamp: requestedStartMs,
        toTimestamp: requestedEndMs
      });
      if (data.backtestingEnabled !== false || data.executionEnabled !== false || data.rawQuotesReturned !== false) {
        throw new Error('The broker response did not satisfy the read-only spread-analysis contract.');
      }
      setSpreadAnalysis(data);
    } catch (error) {
      setSpreadError(error instanceof Error ? error.message : 'Historical spread analysis failed.');
    } finally {
      setCheckingSpread(false);
    }
  };

  const saveCosts = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedAccount || !accountCurrency) {
      setMessage({ tone: 'error', text: 'Select an account with a broker-resolved currency first.' });
      return;
    }
    if (!confirmCosts) {
      setMessage({ tone: 'error', text: 'Confirm that these are the cost assumptions you approve for this account and symbol.' });
      return;
    }
    const numericCosts = [
      ['spread', costForm.spreadPips],
      ['commission per lot', costForm.commissionPerLot],
      ['slippage per side', costForm.slippagePips]
    ] as const;
    for (const [label, rawValue] of numericCosts) {
      if (!rawValue.trim() || !Number.isFinite(Number(rawValue)) || Number(rawValue) < 0) {
        setMessage({ tone: 'error', text: `Enter a valid non-negative ${label} value. Enter 0 only when the broker evidence confirms zero.` });
        return;
      }
    }
    const observedAt = new Date(costForm.observedAtLocal);
    if (!Number.isFinite(observedAt.getTime())) {
      setMessage({ tone: 'error', text: 'Enter when these cost assumptions were observed.' });
      return;
    }
    setSavingCosts(true);
    setMessage(null);
    try {
      const data = await request('/api/ctrader/oauth/market/backtest-costs', 'POST', {
        accountId: selectedAccount.accountId,
        environment: selectedAccount.environment,
        symbol: symbol.trim().toUpperCase(),
        confirmApproval: true,
        costs: {
          spreadPips: Number(costForm.spreadPips),
          commissionPerLot: Number(costForm.commissionPerLot),
          commissionCurrency: accountCurrency,
          commissionBasis: costForm.commissionBasis,
          slippagePips: Number(costForm.slippagePips),
          source: costForm.source,
          observedAtUtc: observedAt.toISOString()
        }
      });
      setSavedCosts(data.assumptions);
      setConfirmCosts(false);
      setMessage({ tone: 'success', text: 'Cost assumptions saved and Owner-approved for this account, environment and symbol.' });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Cost assumptions could not be saved.' });
    } finally {
      setSavingCosts(false);
    }
  };

  const requestedStartMs = startDate ? new Date(`${startDate}T00:00:00`).getTime() : NaN;
  const requestedEndMs = endDate ? Math.min(new Date(`${endDate}T23:59:59.999`).getTime(), Date.now()) : NaN;
  const validRange = Number.isFinite(requestedStartMs) && Number.isFinite(requestedEndMs) && requestedEndMs > requestedStartMs && requestedEndMs - requestedStartMs <= 180 * 24 * 60 * 60 * 1000;
  const canPrepare = Boolean(role === 'OWNER' && selectedAccount && accountCurrency && selectedStrategy && approvedSnapshot && approvedSnapshotMatchesCurrent && savedCosts && savedCostIsFresh && validRange && Number(initialCapital) > 0);
  const currencyWarning = selectedAccount && !accountCurrency ? selectedAccount.accountCurrency?.reason || 'Broker account currency is unresolved.' : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Backtesting"
        description="Prepare approved strategy, broker history and owner-confirmed costs. Simulation remains locked until final integration review."
      />

      <InlineBanner tone="warning" title="Offline backtest execution is still locked">
        The deterministic Forex simulator and broker-data route are deployed, but the execution feature flag remains off. This screen lets the Owner prepare and save verified inputs; it does not run simulations or place orders.
      </InlineBanner>

      {message && <InlineBanner tone={message.tone === 'success' ? 'success' : message.tone === 'error' ? 'warning' : 'info'} title={message.tone === 'success' ? 'Saved' : message.tone === 'error' ? 'Action needed' : 'Information'}>{message.text}</InlineBanner>}

      <div className="flex justify-end">
        <button type="button" onClick={() => void refreshSetup()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#33465F] dark:text-slate-200 dark:hover:bg-[#1A2A40]">
          {loading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh broker accounts and snapshots
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <Card padding="lg" className="space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-sky-600" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Approved strategy and data range</h2>
          </div>
          {role !== 'OWNER' && <p className="text-sm text-amber-700 dark:text-amber-300">Sign in with the Owner role to prepare backtest inputs.</p>}
          <div>
            <label className={labelBase} htmlFor="bt-strategy">Saved strategy</label>
            <select id="bt-strategy" value={selectedStrategyId} onChange={event => setSelectedStrategyId(event.target.value)} className={selectBase}>
              <option value="">Select strategy</option>
              {strategies.map(strategy => <option key={strategy.id} value={strategy.id}>{strategy.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelBase} htmlFor="bt-account">cTrader account</label>
            <select id="bt-account" value={selectedAccountId} onChange={event => setSelectedAccountId(event.target.value)} className={selectBase}>
              <option value="">Select discovered account</option>
              {accounts.map(account => <option key={account.accountId} value={account.accountId}>{account.brokerName || 'cTrader'} · {account.environment} · {account.login || account.accountId}</option>)}
            </select>
            {accountCurrency && <p className="mt-1 text-xs text-slate-500">Broker-resolved account currency: <strong>{accountCurrency}</strong></p>}
            {currencyWarning && <p className="mt-1 text-xs text-amber-600 dark:text-amber-300">{currencyWarning}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelBase} htmlFor="bt-symbol">Broker symbol</label>
              <input id="bt-symbol" value={symbol} readOnly className={inputBase} />
            </div>
            <div>
              <label className={labelBase} htmlFor="bt-timeframe">Execution timeframe</label>
              <input id="bt-timeframe" value={timeframe} readOnly className={inputBase} />
            </div>
          </div>
          <div>
            <label className={labelBase} htmlFor="bt-snapshot">Immutable approved snapshot</label>
            <input id="bt-snapshot" value={approvedSnapshot?.snapshotId || ''} readOnly placeholder="Approve a strategy version in My Strategies first" className={inputBase} />
            {approvedSnapshot && approvedSnapshotMatchesCurrent ? <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">Current saved version is owner-approved on {new Date(approvedSnapshot.approval.approvedAtUtc).toLocaleString()}.</p> : approvedSnapshot ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-300">The latest approved snapshot belongs to an older version. Re-approve the current saved version in My Strategies before preparing a backtest.</p> : <p className="mt-1 text-xs text-amber-600 dark:text-amber-300">No approved snapshot found. Open My Strategies and approve a complete saved version.</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelBase} htmlFor="bt-start">History start</label>
              <input id="bt-start" type="date" value={startDate} onChange={event => setStartDate(event.target.value)} className={inputBase} />
            </div>
            <div>
              <label className={labelBase} htmlFor="bt-end">History end</label>
              <input id="bt-end" type="date" value={endDate} onChange={event => setEndDate(event.target.value)} className={inputBase} />
            </div>
          </div>
          <div>
            <label className={labelBase} htmlFor="bt-capital">Initial capital ({accountCurrency || 'account currency'})</label>
            <input id="bt-capital" type="number" min="1" step="0.01" value={initialCapital} onChange={event => setInitialCapital(event.target.value)} placeholder="Enter the capital to simulate" className={inputBase} />
          </div>
          <p className="text-xs text-slate-500">Maximum range: 180 days. The broker must confirm full candle coverage; missing or forming candles block a run.</p>
          <div className="rounded-xl border border-slate-200 p-3 dark:border-[#26364B]">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100"><LockKeyhole className="h-4 w-4" /> Run remains disabled</div>
            <p className="mt-1 text-xs text-slate-500">Strategy approval, data readiness, account metadata and costs must all pass. Even when ready, no DEMO or REAL orders are submitted.</p>
            <button type="button" onClick={() => void checkBrokerHistory()} disabled={checkingHistory || !selectedAccount || !validRange || !symbol || !timeframe} className={`${btnPrimary} mt-3 w-full disabled:opacity-50`}>{checkingHistory ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />} Check broker history and metadata</button>
            <button type="button" onClick={() => void verifySnapshotBinding()} disabled={checkingSnapshotBinding || role !== 'OWNER' || !approvedSnapshot || !approvedSnapshotMatchesCurrent} className={`${btnPrimary} mt-2 w-full disabled:opacity-50`}>{checkingSnapshotBinding ? <RefreshCw className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Verify exact approved snapshot</button>
            {snapshotBindingCheck && <div role="status" className={`mt-2 rounded-lg border p-3 text-xs ${snapshotBindingCheck.ready ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-300'}`}>
              <p className="font-semibold">{snapshotBindingCheck.ready ? 'Exact snapshot binding verified' : 'Snapshot binding not verified'}</p>
              <p className="mt-1">{snapshotBindingCheck.message || snapshotBindingCheck.error}</p>
              {snapshotBindingCheck.binding?.snapshotId && <p className="mt-1 break-all font-mono">Snapshot: {snapshotBindingCheck.binding.snapshotId}</p>}
              <p className="mt-1">Preflight only. Backtesting and execution remain disabled; no simulation was run.</p>
            </div>}
            <button type="button" disabled className={`${btnPrimary} mt-2 w-full opacity-50`}>Backtest locked pending final review</button>
            {historyCheck && <div className="mt-3 rounded-lg border border-slate-200 p-3 text-xs dark:border-[#26364B]">
              <p className="font-semibold text-slate-800 dark:text-slate-100">Broker preflight: {historyCheck.ready ? 'All checks passed' : 'Readiness checks incomplete'}</p>
              <p className="mt-1 text-slate-500">{historyCheck.history?.completedCandleCount ?? 0} completed / {historyCheck.history?.candleCount ?? 0} received candles · {historyCheck.history?.source || 'cTrader'} · {historyCheck.history?.timeframe || timeframe}</p>
              <p className="mt-1 text-slate-500">History pages: {historyCheck.history?.pagesUsed ?? '—'} / {historyCheck.history?.pageLimit ?? '—'} · Estimated: {historyCheck.history?.estimatedRequiredPages ?? '—'} · Forming candles excluded: {historyCheck.history?.excludedFormingCandleCount ?? '—'}</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <span className={historyCheck.checks?.historyReady ? 'text-emerald-600' : 'text-amber-600'}>History {historyCheck.checks?.historyReady ? '✓' : '—'}</span>
                <span className={historyCheck.checks?.valuationReady ? 'text-emerald-600' : 'text-amber-600'}>Valuation {historyCheck.checks?.valuationReady ? '✓' : '—'}</span>
                <span className={historyCheck.checks?.volumeReady ? 'text-emerald-600' : 'text-amber-600'}>Volume {historyCheck.checks?.volumeReady ? '✓' : '—'}</span>
              </div>
              <p className="mt-2 text-slate-500">Instrument: {historyCheck.instrument?.instrumentType || 'unresolved'} · Account currency: {historyCheck.instrument?.accountCurrency || 'unresolved'} · Read-only</p>
              {Array.isArray(historyCheck.checks?.historyErrors) && historyCheck.checks.historyErrors.length > 0 && <ul className="mt-2 list-disc pl-4 text-amber-600">{historyCheck.checks.historyErrors.map((error: string, index: number) => <li key={index}>{error}</li>)}</ul>}
            </div>}
          </div>
        </Card>

        <Card padding="lg" className="space-y-4">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-sky-600" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Owner-approved execution costs</h2>
          </div>
          <p className="text-xs leading-5 text-slate-500">Enter the fixed assumptions you observed from your broker. Your approval and evidence description are owner-attested; ALGONEX does not independently verify the broker document or quote. Cost fields start blank: an empty field is never treated as zero. Enter 0 only when your evidence confirms zero. Costs are saved separately for each account, environment and symbol and become stale after 24 hours.</p>
          <form onSubmit={saveCosts} className="space-y-3">
            <div>
              <label className={labelBase} htmlFor="bt-spread">Spread (pips)</label>
              <input id="bt-spread" type="number" min="0" step="0.01" required value={costForm.spreadPips} onChange={event => setCostForm(previous => ({ ...previous, spreadPips: event.target.value }))} className={inputBase} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelBase} htmlFor="bt-commission">Commission per lot</label>
                <input id="bt-commission" type="number" min="0" step="0.01" required value={costForm.commissionPerLot} onChange={event => setCostForm(previous => ({ ...previous, commissionPerLot: event.target.value }))} className={inputBase} />
              </div>
              <div>
                <label className={labelBase} htmlFor="bt-commission-basis">Commission basis</label>
                <select id="bt-commission-basis" value={costForm.commissionBasis} onChange={event => setCostForm(previous => ({ ...previous, commissionBasis: event.target.value as CostForm['commissionBasis'] }))} className={selectBase}>
                  <option value="ROUND_TURN">Round turn</option>
                  <option value="PER_SIDE">Per side</option>
                </select>
              </div>
            </div>
            <p className="text-xs text-slate-500">Commission currency is fixed to the broker-resolved account currency: <strong>{accountCurrency || 'unresolved'}</strong>.</p>
            <div>
              <label className={labelBase} htmlFor="bt-slippage">Slippage per side (pips)</label>
              <input id="bt-slippage" type="number" min="0" step="0.01" required value={costForm.slippagePips} onChange={event => setCostForm(previous => ({ ...previous, slippagePips: event.target.value }))} className={inputBase} />
            </div>
            <div>
              <label className={labelBase} htmlFor="bt-cost-source">Source / evidence</label>
              <input id="bt-cost-source" value={costForm.source} onChange={event => setCostForm(previous => ({ ...previous, source: event.target.value }))} placeholder="Broker tariff, commission schedule or observed quote" className={inputBase} />
            </div>
            <div>
              <label className={labelBase} htmlFor="bt-cost-observed">When were these costs observed?</label>
              <input id="bt-cost-observed" type="datetime-local" value={costForm.observedAtLocal} onChange={event => setCostForm(previous => ({ ...previous, observedAtLocal: event.target.value }))} className={inputBase} />
            </div>
            {savedCosts && <div className={`rounded-lg border p-3 text-xs ${savedCostIsFresh ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-300'}`}>
              <div className="flex items-center gap-2 font-semibold">{savedCostIsFresh ? <CheckCircle2 className="h-4 w-4" /> : <Clock3 className="h-4 w-4" />}{savedCostIsFresh ? 'Saved Owner-approved costs are fresh' : 'Saved cost assumptions are stale'}</div>
              <p className="mt-1">Observed: {new Date(savedCosts.observedAtUtc).toLocaleString()} · Approved: {new Date(savedCosts.approvedAtUtc).toLocaleString()}</p>
            </div>}
            <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input type="checkbox" checked={confirmCosts} onChange={event => setConfirmCosts(event.target.checked)} className="mt-0.5" />
              I confirm these costs and their source for this exact cTrader account, environment and symbol.
            </label>
            <button type="submit" disabled={savingCosts || !selectedAccount || !accountCurrency || !confirmCosts} className={`${btnPrimary} w-full`}>
              {savingCosts ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save and approve cost assumptions
            </button>
          </form>
          <InlineBanner tone="info" title="Execution remains disabled">
            These saved assumptions are only preparation data. The simulation feature flag is off; no backtest is run and no order is sent to cTrader.
          </InlineBanner>
          <InlineBanner tone="warning" title="Historical price-side data is not identified">
            Historical inputs are cTrader broker trendbar OHLC. The current adapter does not identify separate historical bid and ask candle series. Combined with fixed spread/slippage assumptions, this is not bid/ask-side execution replay or a reconstruction of historical fills.
          </InlineBanner>
          <InlineBanner tone="warning" title="Flat spread and slippage assumptions">
            The current offline Forex model applies the single spread and slippage values entered above to each simulated trade. It does not replay historical bid/ask spreads, variable liquidity, market impact or tick-by-tick fills. Results using these inputs are cost-sensitivity estimates, not a reconstruction of historical execution.
          </InlineBanner>
          <InlineBanner tone="warning" title="Overnight financing is not modeled">
            The current offline Forex engine blocks any position carried across a UTC day boundary. Swap rates, triple-rollover rules and broker holiday calendars are not modeled, so overnight strategies cannot produce an eligible result.
          </InlineBanner>
        </Card>
      </div>

      <Card padding="lg" className="space-y-4">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5 text-sky-600" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Historical bid/ask spread analysis</h3>
        </div>
        <p className="text-xs leading-5 text-slate-500">Inspect synchronized historical broker bid and ask updates for the selected account, symbol and date range. This is a read-only diagnostic; it does not run a backtest or establish executable fills.</p>
        <button type="button" onClick={() => void inspectHistoricalSpread()} disabled={checkingSpread || role !== 'OWNER' || !selectedAccount || !validRange || !symbol} className={`${btnPrimary} w-full sm:w-auto disabled:opacity-50`}>
          {checkingSpread ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
          Analyze historical bid/ask spreads
        </button>
        {spreadError && <InlineBanner tone="warning" title="Spread analysis unavailable">{spreadError}</InlineBanner>}
        {spreadAnalysis?.summary && <div className="rounded-xl border border-slate-200 p-4 dark:border-[#26364B]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">{spreadAnalysis.symbol} · {spreadAnalysis.environment}</p>
            <span className="text-xs text-slate-500">{spreadAnalysis.summary.quoteCount.toLocaleString()} synchronized quotes</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ['Minimum', spreadAnalysis.summary.spreadPriceUnits.minimum],
              ['Mean', spreadAnalysis.summary.spreadPriceUnits.mean],
              ['Median', spreadAnalysis.summary.spreadPriceUnits.median],
              ['P90', spreadAnalysis.summary.spreadPriceUnits.p90],
              ['P95', spreadAnalysis.summary.spreadPriceUnits.p95],
              ['Maximum', spreadAnalysis.summary.spreadPriceUnits.maximum]
            ].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-2 dark:bg-[#142238]">
              <p className="text-[11px] text-slate-500">{label}</p>
              <p className="mt-1 break-all text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{Number(value).toFixed(8)}</p>
            </div>)}
          </div>
          <p className="mt-3 text-xs text-slate-500">Bid ticks: {spreadAnalysis.bidTickCount.toLocaleString()} · Ask ticks: {spreadAnalysis.askTickCount.toLocaleString()} · API requests: {spreadAnalysis.requestCount} · Bid/ask timestamp skew median / P90 / maximum: {spreadAnalysis.summary.sideSkewMs?.median ?? 'N/A'} / {spreadAnalysis.summary.sideSkewMs?.p90 ?? 'N/A'} / {spreadAnalysis.summary.maxObservedSideSkewMs} ms.</p>
          <p className="mt-1 text-xs text-slate-500">Raw bid tick intervals — median / P90 / maximum: {spreadAnalysis.bidTickCadence?.intervalMs?.median ?? 'N/A'} / {spreadAnalysis.bidTickCadence?.intervalMs?.p90 ?? 'N/A'} / {spreadAnalysis.bidTickCadence?.intervalMs?.maximum ?? 'N/A'} ms · Raw ask tick intervals: {spreadAnalysis.askTickCadence?.intervalMs?.median ?? 'N/A'} / {spreadAnalysis.askTickCadence?.intervalMs?.p90 ?? 'N/A'} / {spreadAnalysis.askTickCadence?.intervalMs?.maximum ?? 'N/A'} ms.</p>
          <p className="mt-1 text-xs text-slate-500">Independent raw-side cadence is event-weighted. It describes update spacing only and does not prove continuous quote coverage or executable liquidity.</p>
          <p className="mt-1 text-xs text-slate-500">Raw-side gaps over 1s / 5s / 30s / 60s — bid: {spreadAnalysis.bidTickCadence?.longGapCounts?.over1Second ?? 'N/A'} / {spreadAnalysis.bidTickCadence?.longGapCounts?.over5Seconds ?? 'N/A'} / {spreadAnalysis.bidTickCadence?.longGapCounts?.over30Seconds ?? 'N/A'} / {spreadAnalysis.bidTickCadence?.longGapCounts?.over60Seconds ?? 'N/A'} · ask: {spreadAnalysis.askTickCadence?.longGapCounts?.over1Second ?? 'N/A'} / {spreadAnalysis.askTickCadence?.longGapCounts?.over5Seconds ?? 'N/A'} / {spreadAnalysis.askTickCadence?.longGapCounts?.over30Seconds ?? 'N/A'} / {spreadAnalysis.askTickCadence?.longGapCounts?.over60Seconds ?? 'N/A'}.</p>
          <p className="mt-1 text-xs text-slate-500">Longest raw-side gap — bid: {spreadAnalysis.bidTickCadence?.longestGap ? `${spreadAnalysis.bidTickCadence.longestGap.durationMs.toLocaleString()} ms (${new Date(spreadAnalysis.bidTickCadence.longestGap.fromTimestamp).toLocaleString()} → ${new Date(spreadAnalysis.bidTickCadence.longestGap.toTimestamp).toLocaleString()})` : 'N/A'} · ask: {spreadAnalysis.askTickCadence?.longestGap ? `${spreadAnalysis.askTickCadence.longestGap.durationMs.toLocaleString()} ms (${new Date(spreadAnalysis.askTickCadence.longestGap.fromTimestamp).toLocaleString()} → ${new Date(spreadAnalysis.askTickCadence.longestGap.toTimestamp).toLocaleString()})` : 'N/A'}.</p>
          <p className="mt-2 text-xs text-slate-500">Observation span: {(spreadAnalysis.summary.observationSpanMs / 3_600_000).toFixed(2)} hours · Quote interval median / P90 / maximum: {spreadAnalysis.summary.quoteIntervalMs?.median ?? 'N/A'} / {spreadAnalysis.summary.quoteIntervalMs?.p90 ?? 'N/A'} / {spreadAnalysis.summary.quoteIntervalMs?.maximum ?? 'N/A'} ms.</p>
          <p className="mt-1 text-xs text-slate-500">Timestamp skew is the age difference between the last bid and ask updates at each reconstructed quote; it is a freshness proxy for the older side, not proof of exchange-time simultaneity.</p>
          <p className="mt-1 text-xs text-slate-500">Older side at reconstructed quotes — bid: {spreadAnalysis.summary.olderSideCounts?.BID ?? 'N/A'} · ask: {spreadAnalysis.summary.olderSideCounts?.ASK ?? 'N/A'} · same timestamp: {spreadAnalysis.summary.olderSideCounts?.SAME_TIMESTAMP ?? 'N/A'}. Direction counts are event-weighted diagnostics, not duration-weighted exposure.</p>
          {spreadAnalysis.utcBandSpreadPips && <div className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-[#26364B]">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Spread by fixed UTC clock band (broker pips)</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {spreadAnalysis.utcBandSpreadPips.map((band: any) => <div key={band.id} className="rounded-lg bg-slate-50 p-2 dark:bg-[#142238]">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{band.label}</p>
                <p className="mt-1 text-xs text-slate-500">Quotes: {band.quoteCount.toLocaleString()} across {band.observedUtcDateCount} UTC date(s) · Median: {band.spreadPips?.median ?? 'N/A'} · P90: {band.spreadPips?.p90 ?? 'N/A'} pips</p>
              </div>)}
            </div>
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{spreadAnalysis.summary.utcBandSpread.note}</p>
          </div>}
          <p className="mt-1 text-xs text-slate-500">First observed quote: {new Date(spreadAnalysis.summary.firstQuoteTimestamp).toLocaleString()} · Last observed quote: {new Date(spreadAnalysis.summary.lastQuoteTimestamp).toLocaleString()}.</p>
          <p className="mt-1 text-xs text-slate-500">Requested-window boundary gaps — start: {Math.max(0, spreadAnalysis.summary.firstQuoteTimestamp - spreadAnalysis.requestedStart).toLocaleString()} ms · end: {Math.max(0, spreadAnalysis.requestedEnd - spreadAnalysis.summary.lastQuoteTimestamp).toLocaleString()} ms. These are distances to the first/last observed quotes, not proof that quotes should exist throughout those periods.</p>
          <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">Sampling is event-weighted, not time-weighted. Quote counts and percentiles do not prove continuous market coverage or represent time-at-spread.</p>
          {spreadAnalysis.spreadPips && <div className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-[#26364B]">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Observed spread in broker pips</p>
            <p className="mt-1 text-xs text-slate-500">Median: {spreadAnalysis.spreadPips.median} · P90: {spreadAnalysis.spreadPips.p90} · P95: {spreadAnalysis.spreadPips.p95} · Pip size: {spreadAnalysis.pipSize}</p>
            {spreadAnalysis.approvedSpreadComparison?.available ? <div className="mt-2 text-xs">
              <p className="font-semibold text-slate-800 dark:text-slate-100">Compared with your approved fixed spread: {spreadAnalysis.approvedSpreadComparison.ownerApprovedSpreadPips} pips</p>
              <p className={spreadAnalysis.approvedSpreadComparison.p90ExceedsApproved ? 'mt-1 font-semibold text-amber-700 dark:text-amber-300' : 'mt-1 text-slate-500'}>
                Observed P90 {spreadAnalysis.approvedSpreadComparison.p90ExceedsApproved ? 'exceeds' : 'does not exceed'} the saved assumption. Median {spreadAnalysis.approvedSpreadComparison.medianExceedsApproved ? 'also exceeds' : 'does not exceed'} it.
              </p>
              <p className="mt-1 text-slate-500">{spreadAnalysis.approvedSpreadComparison.note}</p>
            </div> : <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{spreadAnalysis.approvedSpreadComparison?.reason || 'No fresh approved spread assumption is available for comparison.'}</p>}
          </div>}
          <p className="mt-2 text-xs text-slate-500">{spreadAnalysis.summary.note}</p>
          <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300">Historical spread diagnostics only. Backtesting and execution remain disabled.</p>
        </div>}
      </Card>

      <Card padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-sky-600" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Saved backtest report history</h3>
          </div>
          <button type="button" onClick={() => void loadPersistedReportHistory()} disabled={loadingReportHistory || role !== "OWNER" || !selectedStrategyId} className={`${btnPrimary} disabled:opacity-50`}>
            {loadingReportHistory ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
            Load saved reports
          </button>
        </div>
        <p className="text-xs leading-5 text-slate-500">Browse saved reports for the selected strategy in stable cursor-based pages of 20. Reports are not generated here; this screen does not start a simulation or place orders.</p>
        {role === 'OWNER' && reportHistoryError && <InlineBanner tone="warning" title="Report history unavailable">{reportHistoryError}</InlineBanner>}
        {role === 'OWNER' && !reportHistoryError && reportHistory.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 p-4 text-xs text-slate-500 dark:border-[#26364B]">No saved reports loaded. Select “Load saved reports” to check the owner-only report archive.</p>}
        {role === 'OWNER' && reportHistory.length > 0 && <div className="space-y-3">
          {reportHistory.map((report: any) => {
            const metrics = report.result?.metrics || {};
            const money = (value: unknown) => Number.isFinite(Number(value)) ? Number(value).toFixed(2) : "—";
            return <div key={report.runId} className="rounded-xl border border-slate-200 p-3 dark:border-[#26364B]">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{report.symbol} · {report.timeframe} · {report.environment}</p>
                  <p className="mt-1 text-[11px] text-slate-500">Run #{report.runId} · {report.accountCurrency} · {new Date(report.createdAtUtc).toLocaleString()}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600 dark:bg-[#142238] dark:text-slate-300">Read only</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[
                  ["Net profit", money(metrics.netProfit)],
                  ["Return", Number.isFinite(Number(metrics.returnPercent)) ? `${money(metrics.returnPercent)}%` : "—"],
                  ["Max drawdown", Number.isFinite(Number(metrics.maxDrawdownPercent)) ? `${money(metrics.maxDrawdownPercent)}%` : "—"],
                  ["Win rate", Number.isFinite(Number(metrics.winRatePercent)) ? `${money(metrics.winRatePercent)}%` : "—"],
                  ["Closed trades", Number.isFinite(Number(metrics.tradeCount)) ? Number(metrics.tradeCount).toLocaleString() : "—"]
                ].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-2 dark:bg-[#142238]">
                  <p className="text-[10px] text-slate-500">{label}</p>
                  <p className="mt-1 break-all text-xs font-semibold tabular-nums text-slate-900 dark:text-white">{value}</p>
                </div>)}
              </div>
              <p className="mt-2 break-all text-[10px] text-slate-500">Approved snapshot: {report.snapshotId} · Strategy content: {report.strategyContentHash}</p>
              <button type="button" onClick={() => void loadPersistedReportDetail(report.runId)} disabled={loadingReportDetailId === report.runId} className={`${btnSecondary} mt-3 w-full sm:w-auto disabled:opacity-50`}>
                {loadingReportDetailId === report.runId ? <RefreshCw className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                {expandedReportDetails[report.runId] ? "Hide verified trade details" : "Inspect verified trade details"}
              </button>
              {expandedReportDetails[report.runId] && <div className="mt-3 space-y-3 rounded-lg bg-slate-50 p-3 dark:bg-[#142238]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Verified report details</p>
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">Owner chain verified · read only</span>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                  <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Approved strategy evidence verified</p>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{expandedReportDetails[report.runId].approvedSnapshot?.strategyName} · Owner approved {expandedReportDetails[report.runId].approvedSnapshot?.approvedAtUtc ? new Date(expandedReportDetails[report.runId].approvedSnapshot.approvedAtUtc).toLocaleString() : "—"}</p>
                  <p className="mt-1 break-all text-[10px] text-slate-500">Approval fingerprint: {expandedReportDetails[report.runId].approvedSnapshot?.approvalHash}</p>
                  <p className="mt-1 text-[10px] text-slate-500">The persisted report snapshot ID and strategy content hash match the immutable owner-approved snapshot.</p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ["Initial capital", `${expandedReportDetails[report.runId].accountCurrency} ${Number(expandedReportDetails[report.runId].initialCapital).toFixed(2)}`],
                    ["Ending equity", `${expandedReportDetails[report.runId].accountCurrency} ${Number(expandedReportDetails[report.runId].result?.metrics?.endingEquity ?? 0).toFixed(2)}`],
                    ["Expectancy / trade", Number.isFinite(Number(expandedReportDetails[report.runId].result?.metrics?.expectancyPerTrade)) ? Number(expandedReportDetails[report.runId].result.metrics.expectancyPerTrade).toFixed(2) : "—"],
                    ["Total costs", Number.isFinite(Number(expandedReportDetails[report.runId].result?.metrics?.costs)) ? Number(expandedReportDetails[report.runId].result.metrics.costs).toFixed(2) : "—"]
                  ].map(([label, value]) => <div key={label} className="rounded-lg bg-white p-2 dark:bg-[#0B1728]">
                    <p className="text-[10px] text-slate-500">{label}</p>
                    <p className="mt-1 break-all text-xs font-semibold text-slate-900 dark:text-white">{value}</p>
                  </div>)}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-[11px]">
                    <thead><tr className="border-b border-slate-200 text-slate-500 dark:border-[#26364B]"><th className="py-2 pr-3">#</th><th className="py-2 pr-3">Direction</th><th className="py-2 pr-3">Entry → Exit</th><th className="py-2 pr-3">Volume</th><th className="py-2 pr-3">Gross P/L</th><th className="py-2 pr-3">Costs</th><th className="py-2">Net P/L</th></tr></thead>
                    <tbody>{(expandedReportDetails[report.runId].result?.trades || []).slice(0, 100).map((trade: any, index: number) => {
                      const costs = Number(trade.spreadCost || 0) + Number(trade.commissionCost || 0) + Number(trade.slippageCost || 0);
                      return <tr key={`${trade.entryTime}-${trade.exitTime}-${index}`} className="border-b border-slate-100 dark:border-[#26364B]">
                        <td className="py-2 pr-3 text-slate-500">{index + 1}</td><td className="py-2 pr-3 font-semibold text-slate-800 dark:text-slate-100">{trade.direction}</td>
                        <td className="py-2 pr-3 tabular-nums">{Number(trade.entryPrice).toFixed(5)} → {Number(trade.exitPrice).toFixed(5)}</td>
                        <td className="py-2 pr-3 tabular-nums">{Number(trade.volumeLots).toFixed(2)}</td>
                        <td className="py-2 pr-3 tabular-nums">{Number(trade.grossPnl).toFixed(2)}</td><td className="py-2 pr-3 tabular-nums">{costs.toFixed(2)}</td>
                        <td className="py-2 tabular-nums font-semibold">{(Number(trade.grossPnl) - costs).toFixed(2)}</td>
                      </tr>;
                    })}</tbody>
                  </table>
                </div>
                {(expandedReportDetails[report.runId].result?.trades || []).length > 100 && <p className="text-[10px] text-slate-500">Showing the first 100 of {(expandedReportDetails[report.runId].result?.trades || []).length} verified trades in this view.</p>}
                <p className="text-[10px] text-slate-500">Trade rows are returned only after the full persisted Owner integrity chain verifies. Historical simulation results do not predict future outcomes.</p>
              </div>}
            </div>;
          })}
          {role === 'OWNER' && reportHistoryLimitReached && <p className="text-[11px] text-amber-700 dark:text-amber-300">The bounded archive view has reached its pagination limit; older reports are not available in this screen.</p>}
          {reportHistoryTruncated && nextReportHistoryCursor !== null && <button type="button" onClick={() => void loadPersistedReportHistory(nextReportHistoryCursor)} disabled={loadingReportHistory} className={`${btnSecondary} w-full disabled:opacity-50`}>
            {loadingReportHistory ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}
            Load older reports
          </button>}
        </div>}
        <p className="text-[11px] text-slate-500">Stored metrics are historical report data, not a forecast or a guarantee of future performance.</p>
      </Card>
      <Card padding="lg" className="space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-sky-600" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Persisted backtest report integrity</h3>
        </div>
        <p className="text-xs leading-5 text-slate-500">
          Verify the immutable report hash chain stored for your Owner workspace. The server checks persisted report contents, predecessor hashes, owner identity and missing ledger entries. This checks existing records only; it does not run a backtest.
        </p>
        <button type="button" onClick={() => void verifyPersistedReports()} disabled={checkingIntegrity || role !== "OWNER" || !selectedStrategyId} className={`${btnPrimary} w-full sm:w-auto disabled:opacity-50`}>
          {checkingIntegrity ? <RefreshCw className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          Verify persisted report integrity
        </button>
        {role === 'OWNER' && integrityCheck && <div className={`rounded-xl border p-4 ${integrityCheck.integrityValid ? "border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/20" : "border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/20"}`}>
          <div className="flex items-center gap-2">
            {integrityCheck.integrityValid ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <LockKeyhole className="h-4 w-4 text-amber-600" />}
            <p className={`text-sm font-semibold ${integrityCheck.integrityValid ? "text-emerald-800 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300"}`}>
              {integrityCheck.integrityValid ? "Persisted integrity chain verified" : "Integrity verification failed or is unavailable"}
            </p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Owner-chain records", integrityCheck.ownerChainRecords ?? 0],
              ["Verified records", integrityCheck.checkedOwnerChainRecords ?? 0],
              ["Strategy reports", integrityCheck.strategyReportCount ?? 0],
              ["Missing ledger entries", integrityCheck.ownerReportsMissingIntegrity ?? "—"]
            ].map(([label, value]) => <div key={label} className="rounded-lg bg-white/70 p-2 dark:bg-[#142238]">
              <p className="text-[11px] text-slate-500">{label}</p>
              <p className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{value}</p>
            </div>)}
          </div>
          {integrityCheck.latestIntegrityHash && <p className="mt-3 break-all text-[11px] text-slate-500">Latest chain hash: {integrityCheck.latestIntegrityHash}</p>}
          {Array.isArray(integrityCheck.errors) && integrityCheck.errors.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-amber-800 dark:text-amber-300">
            {integrityCheck.errors.map((error: string, index: number) => <li key={`${index}-${error}`}>{error}</li>)}
          </ul>}
          <p className="mt-3 text-[11px] text-slate-500">Read-only verification · Simulation: {integrityCheck.simulationEnabled === false ? "disabled" : "not confirmed"} · Backtesting: {integrityCheck.backtestingEnabled === false ? "disabled" : "not confirmed"} · Execution: {integrityCheck.executionEnabled === false ? "disabled" : "not confirmed"}.</p>
        </div>}
        <InlineBanner tone="info" title="Integrity verification is read-only">
          A valid chain establishes that stored report data matches its recorded hashes. It does not establish that market data, strategy assumptions or simulated performance are economically accurate.
        </InlineBanner>
      </Card>
      <Card padding="lg" className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Preparation checklist</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><CheckCircle2 className={`h-4 w-4 ${approvedSnapshot && approvedSnapshotMatchesCurrent ? 'text-emerald-600' : 'text-slate-400'}`} /> Current-version Owner-approved strategy snapshot</div>
          <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><CheckCircle2 className={`h-4 w-4 ${selectedAccount && accountCurrency ? 'text-emerald-600' : 'text-slate-400'}`} /> cTrader account and broker currency</div>
          <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><CheckCircle2 className={`h-4 w-4 ${savedCosts && savedCostIsFresh ? 'text-emerald-600' : 'text-slate-400'}`} /> Fresh Owner-approved execution costs</div>
          <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><CheckCircle2 className={`h-4 w-4 ${validRange && Number(initialCapital) > 0 ? 'text-emerald-600' : 'text-slate-400'}`} /> Explicit capital and historical date range</div>
        </div>
        <p className="text-[11px] text-slate-500">Preparation complete: {canPrepare ? 'inputs are present; broker candle completeness and final review still required' : 'complete the items above first'}.</p>
      </Card>
    </div>
  );
};
