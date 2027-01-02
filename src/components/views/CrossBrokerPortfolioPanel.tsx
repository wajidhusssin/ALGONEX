import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { mt5Client } from '../../lib/mt5Client';
import { useTrading } from '../../context/TradingContext';

type CTraderAccount = {
  accountId: string;
  login: string | null;
  brokerName: string | null;
  environment: 'DEMO' | 'REAL';
  accountCurrency?: { ready: boolean; currencyCode: string | null; assetName: string | null; reason: string };
};
type Mapping = {
  portfolio_ref: string;
  mt5_account_id: string;
  mt5_terminal_id: string;
  ctrader_account_id: string;
  ctrader_environment: 'DEMO' | 'REAL';
  account_currency: string;
  mt5_terminal_registered_at?: string | null;
  ctrader_connection_created_at?: string | null;
  verified_at: string;
};
type Assessment = {
  ready: boolean;
  blockers: string[];
  combinedRisk?: { ready: boolean; currencies?: Array<{ currency: string; grossStopRisk: number; buyRisk: number; sellRisk: number; mt5Risk: number; ctraderRisk: number }> };
  brokerReadiness?: Record<string, { ready: boolean; inventoryFreshness?: { ready: boolean; reason?: string; maxObservedAgeMs?: number | null; snapshotSkewMs?: number | null } }>;
  readOnly: true;
  tradingEnabled: false;
  executionEnabled: false;
};

const inputClass = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white';
const labelClass = 'block text-xs font-semibold text-slate-600 dark:text-slate-300';

export const CrossBrokerPortfolioPanel: React.FC = () => {
  const { userRole, mt5Snapshot, mt5Error, refreshMt5Snapshot, strategies } = useTrading();
  const [accounts, setAccounts] = useState<CTraderAccount[]>([]);
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [portfolioRef, setPortfolioRef] = useState('primary');
  const [mt5AccountId, setMt5AccountId] = useState('');
  const [ctraderAccountId, setCtraderAccountId] = useState('');
  const [environment, setEnvironment] = useState<'DEMO' | 'REAL'>('DEMO');
  const [strategyId, setStrategyId] = useState('');
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [busy, setBusy] = useState<'refresh' | 'save' | 'assess' | 'delete' | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  const request = useCallback(async (path: string, method = 'GET', body?: Record<string, unknown>) => {
    const token = await mt5Client.ensureSession('OWNER');
    const response = await fetch(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status})`);
    return data;
  }, []);

  const refresh = useCallback(async () => {
    setBusy('refresh');
    setMessage(null);
    try {
      await refreshMt5Snapshot();
      const [mappingResult, accountResult] = await Promise.all([
        request('/api/ctrader/portfolio/cross-broker-mappings'),
        request('/api/ctrader/oauth/accounts/discover', 'POST')
      ]);
      setMappings(Array.isArray(mappingResult.mappings) ? mappingResult.mappings : []);
      const discovered = Array.isArray(accountResult.accounts) ? accountResult.accounts as CTraderAccount[] : [];
      setAccounts(discovered);
      if (!mt5AccountId) setMt5AccountId(mt5Snapshot?.accounts?.[0]?.accountId || '');
      if (!ctraderAccountId) {
        const preferred = discovered.find((account) => account.environment === 'DEMO') || discovered[0];
        if (preferred) {
          setCtraderAccountId(preferred.accountId);
          setEnvironment(preferred.environment);
        }
      }
      setMessage({ tone: 'success', text: 'Broker account evidence refreshed. Mapping and risk assessment remain read-only.' });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Could not refresh broker evidence.' });
    } finally {
      setBusy(null);
    }
  }, [mt5AccountId, ctraderAccountId, mt5Snapshot, refreshMt5Snapshot, request]);

  useEffect(() => {
    if (userRole === 'owner' && mt5Client.hasOwnerSession()) void refresh();
  }, [userRole, refresh]);

  useEffect(() => {
    if (!mt5AccountId && mt5Snapshot?.accounts?.length) setMt5AccountId(mt5Snapshot.accounts[0].accountId);
  }, [mt5AccountId, mt5Snapshot]);

  useEffect(() => {
    if (mt5Error) setMessage({ tone: 'error', text: 'MT5 account evidence could not be refreshed: ' + mt5Error });
  }, [mt5Error]);

  const mt5Accounts = mt5Snapshot?.accounts || [];
  const selectedCTrader = accounts.find((account) => account.accountId === ctraderAccountId && account.environment === environment);
  const eligibleStrategies = useMemo(() => strategies.filter((strategy) => Boolean(strategy.id && strategy.instrument)), [strategies]);

  const saveMapping = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('save');
    setAssessment(null);
    setMessage(null);
    try {
      const result = await request('/api/ctrader/portfolio/cross-broker-mappings', 'POST', {
        portfolioRef, mt5AccountId, ctraderAccountId, ctraderEnvironment: environment
      });
      setMappings((current) => [...current.filter((item) => item.portfolio_ref !== portfolioRef), result.mapping]);
      setMessage({ tone: 'success', text: `Portfolio “${portfolioRef}” mapped and independently verified in ${result.mapping.account_currency}.` });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Could not save broker mapping.' });
    } finally {
      setBusy(null);
    }
  };

  const runAssessment = async (ref: string) => {
    if (!strategyId) {
      setMessage({ tone: 'error', text: 'Select a saved strategy before assessing combined risk.' });
      return;
    }
    setBusy('assess');
    setMessage(null);
    setAssessment(null);
    try {
      const result = await request('/api/ctrader/portfolio/cross-broker-risk', 'POST', { portfolioRef: ref, strategyId });
      setAssessment(result as Assessment);
      setMessage({ tone: result.ready ? 'success' : 'info', text: result.ready ? 'Both broker risk preflights passed. Trading remains disabled.' : 'Combined risk assessment completed with blockers. No trading actions were taken.' });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Combined risk assessment failed.' });
    } finally {
      setBusy(null);
    }
  };

  const removeMapping = async (ref: string) => {
    setBusy('delete');
    setMessage(null);
    try {
      await request('/api/ctrader/portfolio/cross-broker-mappings/' + encodeURIComponent(ref), 'DELETE');
      setMappings((current) => current.filter((item) => item.portfolio_ref !== ref));
      setAssessment(null);
      setMessage({ tone: 'success', text: `Mapping “${ref}” removed. Broker accounts were not changed.` });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Could not remove mapping.' });
    } finally {
      setBusy(null);
    }
  };

  if (userRole !== 'owner') return null;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Unified MT5 + cTrader Portfolio Risk</h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Link two independently verified broker accounts under an owner-defined portfolio reference. This performs read-only risk analysis; it does not merge broker balances or authorize orders.
          </p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={busy !== null} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
          {busy === 'refresh' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh evidence
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 p-4 dark:border-[#1C293B]">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Create or update account mapping</h3>
        <form onSubmit={saveMapping} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <label className={labelClass}>Portfolio reference
            <input required maxLength={64} pattern="[A-Za-z0-9_-]+" value={portfolioRef} onChange={(event) => setPortfolioRef(event.target.value)} className={inputClass} />
          </label>
          <label className={labelClass}>Authenticated MT5 account
            <select required value={mt5AccountId} onChange={(event) => setMt5AccountId(event.target.value)} className={inputClass}>
              <option value="">Select MT5 account</option>
              {mt5Accounts.map((account) => <option key={account.accountId} value={account.accountId}>{account.maskedLogin} · {account.broker} · {account.currency} ({account.accountMode})</option>)}
            </select>
          </label>
          <label className={labelClass}>cTrader account
            <select required value={ctraderAccountId ? ctraderAccountId + '|' + environment : ''} onChange={(event) => {
              const [selectedId, selectedEnvironment] = event.target.value.split('|');
              const selected = accounts.find((account) => account.accountId === selectedId && account.environment === selectedEnvironment);
              setCtraderAccountId(selectedId || '');
              if (selected) setEnvironment(selected.environment);
            }} className={inputClass}>
              <option value="">Select cTrader account</option>
              {accounts.map((account) => <option key={account.accountId + account.environment} value={account.accountId + '|' + account.environment}>{account.brokerName || 'cTrader'} · {account.login || account.accountId} ({account.environment}) · {account.accountCurrency?.currencyCode || 'Currency unavailable'}</option>)}
            </select>
          </label>
          <label className={labelClass}>Environment
            <select value={environment} onChange={(event) => setEnvironment(event.target.value as 'DEMO' | 'REAL')} className={inputClass}>
              <option value="DEMO">DEMO</option><option value="REAL">REAL</option>
            </select>
          </label>
          <div className="flex items-end">
            <button type="submit" disabled={busy !== null || !mt5AccountId || !ctraderAccountId || !selectedCTrader?.accountCurrency?.ready} className="w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {busy === 'save' ? 'Verifying…' : 'Verify & save mapping'}
            </button>
          </div>
        </form>
        {selectedCTrader && !selectedCTrader.accountCurrency?.ready && <p className="mt-2 text-xs text-amber-600">{selectedCTrader.accountCurrency?.reason || 'cTrader deposit currency is not verified.'}</p>}
      </div>

      <div className="rounded-xl border border-slate-200 p-4 dark:border-[#1C293B]">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Saved portfolios</h3>
        {mappings.length === 0 ? <p className="mt-3 text-xs text-slate-500">No cross-broker mappings saved yet.</p> : (
          <div className="mt-3 space-y-3">
            {mappings.map((mapping) => (
              <div key={mapping.portfolio_ref} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{mapping.portfolio_ref} <span className="ml-2 text-xs font-normal text-slate-500">{mapping.account_currency}</span></p>
                  <p className="mt-1 text-xs text-slate-500">MT5 {mapping.mt5_account_id} · cTrader {mapping.ctrader_account_id} ({mapping.ctrader_environment})</p>
                  <p className="text-[11px] text-slate-400">Last independently verified: {new Date(mapping.verified_at).toLocaleString()}</p>
                  <p className="text-[11px] text-slate-400">Session binding: MT5 terminal {mapping.mt5_terminal_registered_at ? new Date(mapping.mt5_terminal_registered_at).toLocaleString() : 're-verification required'} · cTrader OAuth {mapping.ctrader_connection_created_at ? new Date(mapping.ctrader_connection_created_at).toLocaleString() : 're-verification required'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => void runAssessment(mapping.portfolio_ref)} disabled={busy !== null} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{busy === 'assess' ? 'Assessing…' : 'Assess combined risk'}</button>
                  <button type="button" onClick={() => void removeMapping(mapping.portfolio_ref)} disabled={busy !== null} aria-label={`Remove ${mapping.portfolio_ref} mapping`} className="rounded-lg border border-rose-300 p-2 text-rose-600 disabled:opacity-50"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 p-4 dark:border-[#1C293B]">
        <label className={labelClass}>Saved strategy for risk thresholds
          <select value={strategyId} onChange={(event) => setStrategyId(event.target.value)} className={inputClass}>
            <option value="">Select strategy</option>
            {eligibleStrategies.map((strategy) => <option key={strategy.id} value={strategy.id}>{strategy.name} · {strategy.instrument}</option>)}
          </select>
        </label>
        <p className="mt-2 text-[11px] text-slate-500">Assessment uses the saved strategy's validated risk limits and instrument. It does not stage a bot job.</p>
      </div>

      {message && <div role="status" className={`rounded-lg border p-3 text-xs ${message.tone === 'error' ? 'border-rose-300 bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300' : message.tone === 'success' ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300' : 'border-sky-300 bg-sky-50 text-sky-700 dark:bg-sky-950/30 dark:text-sky-300'}`}>{message.text}</div>}

      {assessment && (
        <div className="rounded-xl border border-slate-200 p-4 dark:border-[#1C293B]">
          <div className="flex items-center gap-2">
            {assessment.ready ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <AlertTriangle className="h-5 w-5 text-amber-500" />}
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{assessment.ready ? 'Combined risk evidence passed' : 'Combined risk blocked'}</h3>
          </div>
          {assessment.blockers?.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-amber-700 dark:text-amber-300">{assessment.blockers.map((blocker, index) => <li key={index}>{blocker}</li>)}</ul>}
          {assessment.combinedRisk?.currencies && <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">{assessment.combinedRisk.currencies.map((item) => <div key={item.currency} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60"><p className="text-xs font-semibold text-slate-500">{item.currency} currency-leg stop-risk proxy</p><p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{item.grossStopRisk.toFixed(2)} {assessment.combinedRisk ? 'account currency' : ''}</p><p className="text-[11px] text-slate-500">BUY {item.buyRisk.toFixed(2)} · SELL {item.sellRisk.toFixed(2)} · MT5 {item.mt5Risk.toFixed(2)} · cTrader {item.ctraderRisk.toFixed(2)}</p></div>)}</div>}
          <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1"><ShieldCheck className="h-3.5 w-3.5" /> Read-only</span>
            <span>Broker writes disabled</span><span>Workers disabled</span><span>Scheduler disabled</span><span>Trading disabled</span>
          </div>
        </div>
      )}
    </section>
  );
};
