import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Link2, Loader2, RefreshCw, ShieldCheck, Unplug } from 'lucide-react';
import { mt5Client } from '../../lib/mt5Client';

type CTraderAccount = {
  accountId: string;
  login: string | null;
  brokerName: string | null;
  environment: 'DEMO' | 'REAL';
  accountCurrency?: { ready: boolean; currencyCode: string | null; assetName: string | null; reason: string };
};

type CTraderStatus = {
  connected: boolean;
  environment: 'DEMO_FIRST';
  tokenExpiresAt: string | null;
  scope?: string | null;
  tradingEnabled: false;
};

type Props = { role: 'TRADER' | 'OWNER' };

export const CTraderConnectionCard: React.FC<Props> = ({ role }) => {
  const [status, setStatus] = useState<CTraderStatus | null>(null);
  const [accounts, setAccounts] = useState<CTraderAccount[]>([]);
  const [brokerSearch, setBrokerSearch] = useState('');
  const [brokerFilter, setBrokerFilter] = useState('ALL');
  const [busy, setBusy] = useState<'connect' | 'status' | 'discover' | 'disconnect' | 'sizing' | 'history' | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [sizingAccountId, setSizingAccountId] = useState('');
  const [sizingSymbol, setSizingSymbol] = useState('EURUSD');
  const [riskPercent, setRiskPercent] = useState('1');
  const [stopLossPips, setStopLossPips] = useState('20');
  const [maxPortfolioRiskPercent, setMaxPortfolioRiskPercent] = useState('');
  const [sizingResult, setSizingResult] = useState<any>(null);
  const [sizingError, setSizingError] = useState<string | null>(null);
  const [dealHistory, setDealHistory] = useState<any>(null);
  const [dealHistoryError, setDealHistoryError] = useState('');
  const selectedAccount = accounts.find(account => account.accountId === sizingAccountId);
  const selectedCurrencyCode = selectedAccount?.accountCurrency?.ready && selectedAccount.accountCurrency.currencyCode ? selectedAccount.accountCurrency.currencyCode : null;

  const request = useCallback(async (path: string, method = 'GET', body?: Record<string, unknown>) => {
    let token = await mt5Client.ensureSession(role);
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (attempt === 0 && (response.status === 401 || (response.status === 403 && data.code === 'SESSION_IP_CHANGED'))) {
        if (role === 'OWNER' && data.code === 'SESSION_IP_CHANGED') {
          mt5Client.clearSession();
          throw new Error('Your Owner session is tied to your previous IP address. Sign out, then sign in again from this network.');
        }
        mt5Client.clearSession();
        token = await mt5Client.ensureSession(role);
        continue;
      }
      if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status})${data.code ? ` · ${data.code}` : ''}`);
      return data;
    }
    throw new Error('Workspace session could not be renewed. Please sign in again.');
  }, [role]);

  const refreshStatus = useCallback(async () => {
    setBusy('status');
    try {
      const result = await request('/api/ctrader/oauth/status');
      setStatus(result);
      setMessage({ tone: 'info', text: result.connected ? 'cTrader authorization is saved securely.' : 'No cTrader account is connected yet.' });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Could not check cTrader status.' });
    } finally {
      setBusy(null);
    }
  }, [request]);

  useEffect(() => { void refreshStatus(); }, [refreshStatus]);

  const connect = async () => {
    const popup = window.open('about:blank', '_blank');
    setBusy('connect');
    setMessage(null);
    try {
      const result = await request('/api/ctrader/oauth/start', 'POST');
      if (!result.authorizationUrl) throw new Error('The server did not return a cTrader authorization URL.');
      if (popup) popup.location.href = result.authorizationUrl;
      else window.location.assign(result.authorizationUrl);
      setMessage({ tone: 'info', text: 'Complete sign-in on the official cTrader page using the cTrader ID linked to your broker. Return here and select “Discover DEMO + REAL accounts”; ALGONEX will show the broker names actually returned by cTrader so you can select the correct account.' });
    } catch (error) {
      popup?.close();
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Could not start cTrader authorization.' });
    } finally {
      setBusy(null);
    }
  };

  const discover = async () => {
    setBusy('discover');
    setMessage(null);
    try {
      const result = await request('/api/ctrader/oauth/accounts/discover', 'POST');
      const discoveredAccounts = Array.isArray(result.accounts) ? result.accounts as CTraderAccount[] : [];
      setAccounts(discoveredAccounts);
      setSizingAccountId(discoveredAccounts.find((account) => account.environment === 'DEMO')?.accountId || '');
      setSizingResult(null);
      setSizingError(null);
      setDealHistory(null);
      setDealHistoryError('');
      window.dispatchEvent(new Event('algonex:ctrader-accounts-updated'));
      const demoCount = discoveredAccounts.filter((account) => account.environment === 'DEMO').length;
      const realCount = discoveredAccounts.filter((account) => account.environment === 'REAL').length;
      const envErrors = result.environmentErrors || {};
      const partial = envErrors.DEMO || envErrors.REAL;
      setMessage({ tone: partial ? 'info' : 'success', text: `Found ${demoCount} DEMO and ${realCount} REAL account(s). Account data is read-only; no trading actions were performed.${partial ? ` ${envErrors.DEMO || ''} ${envErrors.REAL || ''}` : ''}` });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'DEMO account discovery failed.' });
    } finally {
      setBusy(null);
    }
  };

  const calculateAdvisorySize = async (event: React.FormEvent) => {
    event.preventDefault();
    const selectedAccount = accounts.find((account) => account.accountId === sizingAccountId);
    if (!selectedAccount) {
      setSizingError('Select one of your discovered cTrader accounts first.');
      return;
    }
    setBusy('sizing');
    setSizingError(null);
    setSizingResult(null);
    try {
      const result = await request('/api/ctrader/oauth/market/forex-position-size', 'POST', {
        accountId: selectedAccount.accountId,
        environment: selectedAccount.environment,
        symbol: sizingSymbol.trim(),
        riskPercent: Number(riskPercent),
        stopLossPips: Number(stopLossPips),
        maxPortfolioRiskPercent: Number(maxPortfolioRiskPercent)
      });
      setSizingResult(result);
    } catch (error) {
      setSizingError(error instanceof Error ? error.message : 'Could not calculate advisory position size.');
    } finally {
      setBusy(null);
    }
  };

  const loadDealHistory = async () => {
    const selectedAccount = accounts.find(account => account.accountId === sizingAccountId);
    if (!selectedAccount) {
      setDealHistoryError('Select one of your discovered cTrader accounts first.');
      return;
    }
    setBusy('history');
    setDealHistory(null);
    setDealHistoryError('');
    try {
      const result = await request('/api/ctrader/oauth/market/deal-history', 'POST', {
        accountId: selectedAccount.accountId,
        environment: selectedAccount.environment,
        maxRows: 500
      });
      setDealHistory(result);
    } catch (error) {
      setDealHistoryError(error instanceof Error ? error.message : 'Broker deal history could not be loaded.');
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect the saved cTrader authorization from this ALGONEX workspace?')) return;
    setBusy('disconnect');
    try {
      await request('/api/ctrader/oauth/connection', 'DELETE');
      setStatus({ connected: false, environment: 'DEMO_FIRST', tokenExpiresAt: null, tradingEnabled: false });
      setAccounts([]);
      setSizingAccountId('');
      setSizingResult(null);
      setSizingError(null);
      setDealHistory(null);
      setDealHistoryError('');
      setMessage({ tone: 'success', text: 'cTrader authorization disconnected.' });
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Could not disconnect cTrader.' });
    } finally {
      setBusy(null);
    }
  };

  const working = busy !== null;
  const discoveredBrokers = Array.from(new Set(accounts.map((account) => account.brokerName).filter((name): name is string => Boolean(name)))).sort((a, b) => a.localeCompare(b));
  const filteredAccounts = accounts.filter((account) => brokerFilter === 'ALL' || account.brokerName === brokerFilter);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#26364B] dark:bg-[#111C2D] sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
            <Link2 className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">cTrader Open API</h2>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${status?.connected ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'}`}>
                {status?.connected ? 'AUTHORIZED' : 'NOT CONNECTED'}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Secure OAuth connection · DEMO and REAL account discovery · Read-only stage</p>
          </div>
        </div>
        <button type="button" onClick={() => void refreshStatus()} disabled={working} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#33465F] dark:text-slate-200 dark:hover:bg-[#1A2A40]">
          {busy === 'status' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh status
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0C1727]"><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Environment</div><div className="mt-1 text-sm font-bold text-slate-900 dark:text-white">DEMO only</div></div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0C1727]"><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Trading</div><div className="mt-1 text-sm font-bold text-slate-900 dark:text-white">Disabled</div></div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0C1727]"><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Token storage</div><div className="mt-1 text-sm font-bold text-slate-900 dark:text-white">Encrypted in Neon</div></div>
      </div>

      <section className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900/50 dark:bg-sky-950/20 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Connect a broker through cTrader</h3>
          <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">Enter a broker name only if you want to use it as a reminder. Then sign in on the official cTrader page with the cTrader ID linked to your broker. After authorization, discover accounts and select the broker name returned by cTrader. This field does not create a broker connection by itself.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Broker name (optional)</span>
            <input value={brokerSearch} onChange={(event) => setBrokerSearch(event.target.value)} placeholder="Enter your broker name" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          </label>
          <div className="flex items-end">
            <button type="button" onClick={() => void connect()} disabled={working} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-800 disabled:opacity-50 sm:w-auto">
              {busy === 'connect' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />} Connect via cTrader
            </button>
          </div>
        </div>
        {discoveredBrokers.length > 0 && <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">Discovered broker accounts</label>
          <select value={brokerFilter} onChange={(event) => setBrokerFilter(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            <option value="ALL">All connected brokers ({accounts.length} accounts)</option>
            {discoveredBrokers.map((broker) => <option key={broker} value={broker}>{broker} ({accounts.filter((account) => account.brokerName === broker).length})</option>)}
          </select>
        </div>}
        <p className="text-[11px] text-slate-500 dark:text-slate-400">Supports any broker account accessible through cTrader OAuth. Brokers without cTrader access need a separate broker API or terminal integration.</p>
      </section>

      <div className="flex flex-wrap gap-2">
        {!status?.connected ? (
          <button type="button" onClick={() => void connect()} disabled={working} className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-800 disabled:opacity-50">
            {busy === 'connect' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />} Connect cTrader
          </button>
        ) : (
          <>
            <button type="button" onClick={() => void discover()} disabled={working} className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-800 disabled:opacity-50">
              {busy === 'discover' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Discover DEMO + REAL accounts
            </button>
            <button type="button" onClick={() => void connect()} disabled={working} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#33465F] dark:text-slate-200 dark:hover:bg-[#1A2A40]">Reauthorize read-only</button>
            <button type="button" onClick={() => void disconnect()} disabled={working} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#33465F] dark:text-slate-200 dark:hover:bg-[#1A2A40]">
              <Unplug className="h-4 w-4" /> Disconnect
            </button>
          </>
        )}
      </div>

      {message && <div role="status" className={`rounded-lg border px-3 py-2.5 text-sm ${message.tone === 'error' ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-500/10 dark:text-red-300' : message.tone === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/50 dark:bg-sky-500/10 dark:text-sky-200'}`}>{message.text}</div>}

      {status?.connected && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Authorized cTrader connection</div>
          {status.tokenExpiresAt && <p className="text-xs text-slate-500 dark:text-slate-400">Current access token expires: {new Date(status.tokenExpiresAt).toLocaleString()}</p>}
          {status.scope === 'trading' && <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">The saved cTrader grant includes trading permission. ALGONEX execution is still disabled. Use “Reauthorize read-only” to replace it with accounts-only permission.</p>}

          {accounts.length > 0 && <section className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-[#26364B] dark:bg-[#0C1727] space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Forex position size calculator</h3>
              <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">Read-only advisory calculation using broker balance, net unrealized PnL, verified pip value and broker lot limits. No order is created.</p>
            </div>
            <form onSubmit={(event) => void calculateAdvisorySize(event)} className="grid gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">cTrader account</span>
                <select value={sizingAccountId} onChange={(event) => { setSizingAccountId(event.target.value); setSizingResult(null); setDealHistory(null); setDealHistoryError(''); }} required className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                  <option value="">Select discovered account</option>
                  {accounts.map((account) => <option key={account.accountId} value={account.accountId}>{account.brokerName || 'cTrader'} · {account.environment} · {account.login || account.accountId}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Exact broker Forex symbol</span>
                <input value={sizingSymbol} onChange={(event) => { setSizingSymbol(event.target.value.toUpperCase()); setSizingResult(null); }} required minLength={2} maxLength={32} placeholder="e.g. EURUSD" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Stop-loss distance (pips)</span>
                <input type="number" min="0.1" step="0.1" required value={stopLossPips} onChange={(event) => { setStopLossPips(event.target.value); setSizingResult(null); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Risk per proposed trade (%) · max 2%</span>
                <input type="number" min="0.01" max="2" step="0.01" required value={riskPercent} onChange={(event) => { setRiskPercent(event.target.value); setSizingResult(null); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Maximum portfolio risk (%) · max 5%</span>
                <input type="number" min="0.01" max="5" step="0.01" required value={maxPortfolioRiskPercent} onChange={(event) => { setMaxPortfolioRiskPercent(event.target.value); setSizingResult(null); }} placeholder="Enter your portfolio cap" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
              </label>
              <div className="flex items-end">
                <button type="submit" disabled={working || !sizingAccountId || !sizingSymbol.trim()} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-800 disabled:opacity-50">
                  {busy === 'sizing' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Calculate advisory size
                </button>
              </div>
            </form>
            {sizingError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-500/10 dark:text-red-300">{sizingError}</div>}
            {sizingResult && <div className="rounded-lg border border-emerald-200 bg-white p-3 dark:border-emerald-900/50 dark:bg-[#111C2D] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-slate-900 dark:text-white">{sizingResult.symbol} · {sizingResult.environment}</div>
                <span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">ADVISORY ONLY</span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div><div className="text-[10px] uppercase tracking-wide text-slate-500">Suggested volume</div><div className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-white">{Number(sizingResult.sizing.volumeLots).toLocaleString(undefined, { maximumFractionDigits: 8 })} lots</div></div>
                <div><div className="text-[10px] uppercase tracking-wide text-slate-500">Estimated risk</div><div className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-white">{sizingResult.sizing.estimatedRisk.toFixed(2)} {sizingResult.sizing.accountCurrency}</div></div>
                <div><div className="text-[10px] uppercase tracking-wide text-slate-500">Risk budget</div><div className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-white">{sizingResult.sizing.riskBudget.toFixed(2)} {sizingResult.sizing.accountCurrency}</div></div>
                <div><div className="text-[10px] uppercase tracking-wide text-slate-500">Sizing capital</div><div className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{sizingResult.accountCapital.sizingCapital.toFixed(2)} {sizingResult.accountCapital.accountCurrency}</div></div>
                <div><div className="text-[10px] uppercase tracking-wide text-slate-500">Derived equity</div><div className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{sizingResult.accountCapital.derivedEquity.toFixed(2)} {sizingResult.accountCapital.accountCurrency}</div></div>
                <div><div className="text-[10px] uppercase tracking-wide text-slate-500">Pip value / lot</div><div className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{sizingResult.pipValuation.valuePerLot.toFixed(4)} {sizingResult.pipValuation.accountCurrency}</div></div>
              </div>
              <p className="text-[11px] leading-5 text-slate-500 dark:text-slate-400">{sizingResult.note}</p>
              <div className="grid grid-cols-2 gap-3">
                <div><div className="text-[10px] uppercase tracking-wide text-slate-500">Portfolio risk budget</div><div className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{sizingResult.portfolioRisk.portfolioRiskBudget.toFixed(2)} {sizingResult.accountCapital.accountCurrency}</div></div>
                <div><div className="text-[10px] uppercase tracking-wide text-slate-500">Remaining risk capacity</div><div className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{sizingResult.portfolioRisk.remainingRiskCapacity.toFixed(2)} {sizingResult.accountCapital.accountCurrency}</div></div>
              </div>
            </div>}
            <p className="text-[11px] leading-5 text-slate-500 dark:text-slate-400">Existing Forex positions are included only when their broker stops, symbol metadata, fresh quotes and pip values verify. Unprotected or unsupported positions and any pending orders block sizing. Closing commission, slippage and gap risk are not included. No order is placed.</p>
          </section>}
          {accounts.length > 0 && <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h3 className="text-sm font-bold text-slate-900 dark:text-white">Broker-confirmed execution history</h3><p className="mt-1 text-xs text-slate-500">Read-only cTrader deals for the account selected above. Maximum 500 records per request.</p></div>
              <button type="button" onClick={() => void loadDealHistory()} disabled={working || !sizingAccountId} className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                {busy === 'history' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Load deal history
              </button>
            </div>
            {dealHistoryError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-300">{dealHistoryError}</p>}
            {dealHistory && <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800"><p className="text-[10px] text-slate-500">Deals received</p><b className="text-lg">{dealHistory.records.length}</b></div>
                <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800"><p className="text-[10px] text-slate-500">Positions reconciled</p><b className="text-lg">{dealHistory.positionHistory?.positionCount ?? 0}</b></div>
                <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800"><p className="text-[10px] text-slate-500">Closed / open</p><b className="text-sm">{dealHistory.positionHistory?.closedPositionCount ?? 0} / {dealHistory.positionHistory?.openPositionCount ?? 0}</b></div>
                <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800"><p className="text-[10px] text-slate-500">Incomplete / invalid</p><b className="text-sm">{(dealHistory.positionHistory?.incompletePositionCount ?? 0) + (dealHistory.positionHistory?.invalidPositionCount ?? 0)}</b></div>
              </div>
              {dealHistory.positionHistory?.botPerformance?.some((summary: any) => summary.positionCount > 0) && <div className="space-y-2">
                <div><h4 className="text-xs font-bold text-slate-900 dark:text-white">Exact-label bot broker totals</h4><p className="text-[10px] text-slate-500">Only positions whose opening-deal label exactly matches a saved strategy are included. {selectedCurrencyCode ? 'Money components are shown separately in ' + selectedCurrencyCode + '.' : 'Account currency is unresolved; monetary amounts are withheld.'}</p></div>
                {dealHistory.positionHistory.botPerformance.filter((summary: any) => summary.positionCount > 0).map((summary: any) => <article key={summary.strategyId} className="rounded-lg border border-sky-200 bg-sky-50/40 p-3 text-xs dark:border-sky-900/50 dark:bg-sky-950/10">
                  <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-slate-900 dark:text-white">Strategy {summary.strategyId}</b><span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-semibold dark:bg-slate-800">{summary.positionCount} attributed positions</span></div>
                  <p className="mt-1 text-[10px] text-slate-500">Closed {summary.closedPositionCount} · Open {summary.openPositionCount} · Incomplete {summary.incompletePositionCount} · Invalid {summary.invalidPositionCount}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
                    <div><p className="text-[10px] text-slate-500">Realized gross</p><b>{summary.realizedGrossProfit === null || !selectedCurrencyCode ? 'Unavailable' : summary.realizedGrossProfit.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">cTrader net before conversion fee</p><b>{summary.netProfitBeforeConversionFee === null || !selectedCurrencyCode ? 'Unavailable' : summary.netProfitBeforeConversionFee.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Swap</p><b>{summary.realizedSwap === null || !selectedCurrencyCode ? 'Unavailable' : summary.realizedSwap.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Close commission</p><b>{summary.closeCommission === null || !selectedCurrencyCode ? 'Unavailable' : summary.closeCommission.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Conversion fee</p><b>{summary.pnlConversionFee === null || !selectedCurrencyCode ? 'Unavailable' : summary.pnlConversionFee.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Deal commission</p><b>{summary.dealCommission === null || !selectedCurrencyCode ? 'Unavailable' : summary.dealCommission.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Pre-fee win rate</p><b>{summary.preConversionFeeWinRatePercent === null ? 'Unavailable' : summary.preConversionFeeWinRatePercent.toFixed(1) + '%'}</b></div>
                    <div><p className="text-[10px] text-slate-500">Pre-fee profit factor</p><b>{!summary.preConversionFeeAnalyticsReady ? 'Unavailable' : summary.preConversionFeeProfitFactor === null ? 'No losses' : summary.preConversionFeeProfitFactor.toFixed(2)}</b></div>
                  </div>
                  <p className="mt-2 text-[10px] text-slate-500">Pre-fee win rate and profit factor use complete closed positions only; they exclude conversion fees and separately reported deal commissions. Fully netted after-fee P/L and ratios remain withheld until broker fee treatment is verified.</p>
                  {summary.monthlyPreConversionPerformance.length > 0 && <div className="mt-3 space-y-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Monthly performance · UTC · pre-conversion fee</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {summary.monthlyPreConversionPerformance.map((month) => <div key={month.monthUtc} className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                        <div className="flex items-center justify-between gap-2"><b className="text-xs">{month.monthUtc}</b><span className="text-[10px] text-slate-500">{month.closedPositionCount} closed</span></div>
                        <div className="mt-1 grid grid-cols-3 gap-1 text-[10px]">
                          <span>Net<br/><b>{month.netProfitBeforeConversionFee === null ? '—' : month.netProfitBeforeConversionFee.toFixed(2)}</b></span>
                          <span>Win rate<br/><b>{month.winRatePercent === null ? '—' : month.winRatePercent.toFixed(1) + '%'}</b></span>
                          <span>PF<br/><b>{!month.ready ? '—' : month.profitFactor === null ? 'No losses' : month.profitFactor.toFixed(2)}</b></span>
                        </div>
                      </div>)}
                    </div>
                  </div>}
                </article>)}
              </div>}
              {dealHistory.positionHistory?.positions?.length > 0 && <div className="space-y-2">
                <div><h4 className="text-xs font-bold text-slate-900 dark:text-white">Position-level volume reconciliation</h4><p className="text-[10px] text-slate-500">Entry and partial-close deals grouped by broker position ID. Volumes remain in cTrader protocol units, not assumed standard lots.</p></div>
                {dealHistory.positionHistory.positions.slice(0, 10).map((position: any) => <article key={position.positionId} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-slate-900 dark:text-white">{position.symbol || ('Symbol #' + position.symbolId)} · {position.side}</b><span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-semibold dark:bg-slate-800">{position.status}</span></div>
                  <p className="mt-1 text-[10px] text-slate-500">Position {position.positionId} · Opened {position.openedAtMs ? new Date(position.openedAtMs).toLocaleString() : 'not present'}{position.closedAtMs ? ' · Last close ' + new Date(position.closedAtMs).toLocaleString() : ''}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div><p className="text-[10px] text-slate-500">Opened volume (protocol)</p><b>{position.openedVolumeProtocolCents}</b></div>
                    <div><p className="text-[10px] text-slate-500">Closed volume (protocol)</p><b>{position.closedVolumeProtocolCents}</b></div>
                    <div><p className="text-[10px] text-slate-500">Remaining volume</p><b>{position.remainingVolumeProtocolCents ?? 'Unavailable'}</b></div>
                    <div><p className="text-[10px] text-slate-500">Avg entry / exit</p><b>{position.averageEntryPrice ?? '—'} / {position.averageExitPrice ?? '—'}</b></div>
                    <div><p className="text-[10px] text-slate-500">Realized gross</p><b>{position.realizedGrossProfit === null || !selectedCurrencyCode ? 'Unavailable' : position.realizedGrossProfit.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">cTrader net before conversion fee</p><b>{position.realizedNetProfitBeforeConversionFee === null || !selectedCurrencyCode ? 'Unavailable' : position.realizedNetProfitBeforeConversionFee.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Swap</p><b>{position.realizedSwap === null || !selectedCurrencyCode ? '—' : position.realizedSwap.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Close commission</p><b>{position.closeCommission === null || !selectedCurrencyCode ? '—' : position.closeCommission.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Deal commission (separate)</p><b>{position.dealCommission === null || !selectedCurrencyCode ? '—' : position.dealCommission.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                  </div>
                  {position.issues.length > 0 && <ul className="mt-2 list-disc pl-4 text-[10px] text-amber-700 dark:text-amber-300">{position.issues.map((issue: string) => <li key={issue}>{issue}</li>)}</ul>}
                  {<p className="mt-2 break-words text-[10px] text-slate-500">Bot attribution: {position.botAttributionStatus === 'MATCHED' ? 'Matched strategy ' + position.botStrategyId : position.botAttributionStatus === 'AMBIGUOUS' ? 'Ambiguous label match' : 'Unattributed'}{position.label ? ' · Label: ' + position.label : ''}{position.comment ? ' · Comment: ' + position.comment : ''}</p>}
                </article>)}
              </div>}
              {dealHistory.records.length > 0 ? <div className="space-y-2">
                {[...dealHistory.records].slice(-12).reverse().map((record: any) => <article key={record.dealId} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b className="text-slate-900 dark:text-white">{record.symbol || ('Symbol #' + record.symbolId)} · {record.tradeSide}</b>
                    <span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-semibold dark:bg-slate-800">{record.status}{record.close ? ' · CLOSE' : ' · DEAL'}</span>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">{new Date(record.executionTimestampMs).toLocaleString()} · Position {record.positionId} · Deal {record.dealId}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div><p className="text-[10px] text-slate-500">Execution price</p><b>{record.executionPrice ?? 'Unavailable'}</b></div>
                    <div><p className="text-[10px] text-slate-500">Entry reference</p><b>{record.close?.entryPrice ?? '—'}</b></div>
                    <div><p className="text-[10px] text-slate-500">Realized gross</p><b>{record.close?.grossProfit === null || record.close?.grossProfit === undefined || !selectedCurrencyCode ? 'Unavailable' : record.close.grossProfit.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Close swap</p><b>{record.close?.swap === null || record.close?.swap === undefined || !selectedCurrencyCode ? '—' : record.close.swap.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Close commission</p><b>{record.close?.commission === null || record.close?.commission === undefined || !selectedCurrencyCode ? '—' : record.close.commission.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Conversion fee</p><b>{record.close?.pnlConversionFee === null || record.close?.pnlConversionFee === undefined || !selectedCurrencyCode ? '—' : record.close.pnlConversionFee.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Deal commission</p><b>{record.dealCommission === null || !selectedCurrencyCode ? '—' : record.dealCommission.toFixed(2) + ' ' + selectedCurrencyCode}</b></div>
                    <div><p className="text-[10px] text-slate-500">Filled protocol volume</p><b>{record.filledVolumeProtocolCents}</b></div>
                  </div>
                  {(record.label || record.comment) && <p className="mt-2 break-words text-[10px] text-slate-500">Label: {record.label || '—'} · Comment: {record.comment || '—'}</p>}
                </article>)}
              </div> : <p className="text-xs text-slate-500">The broker returned no deal records for this account.</p>}
              {dealHistory.hasMore && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/20 dark:text-amber-200">The broker reports additional matching history beyond this response. This sample is incomplete.</p>}
              <p className="text-[10px] leading-5 text-slate-500">{dealHistory.note} Bot attribution is shown only when the opening-deal label exactly matches a registered strategy's stable ALG-BOT label. cTrader's net-profit formula is gross profit plus swap plus close commission; the conversion fee and deal-level commission remain separately reported. After-conversion net P/L and win-rate analytics remain withheld.</p>
            </div>}
          </section>}
          {accounts.length > 0 && <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#26364B]">
            {filteredAccounts.map((account) => <div key={account.accountId} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-3 last:border-0 dark:border-[#26364B]">
              <div><div className="text-sm font-semibold text-slate-900 dark:text-white">{account.brokerName || `cTrader ${account.environment} account`}</div><div className="text-xs text-slate-500 dark:text-slate-400">Login {account.login || '—'} · ID {account.accountId}</div><div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Account currency: <span className="font-semibold text-slate-700 dark:text-slate-200">{account.accountCurrency?.ready && account.accountCurrency.currencyCode ? account.accountCurrency.currencyCode : 'Unresolved — broker mapping unavailable'}</span></div></div>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${account.environment === 'REAL' ? 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'}`}>{account.environment}</span>
            </div>)}
          </div>}
        </div>
      )}

      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">ALGONEX uses your approved cTrader Open API application through secure OAuth. Broker passwords and client secrets are never requested in this page. DEMO and REAL accounts can be discovered. Market data access is read-only in ALGONEX; no order placement or modification is enabled.</p>
    </section>
  );
};
