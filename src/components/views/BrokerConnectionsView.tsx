import React, { useState, useEffect, useCallback } from 'react';
import { useTrading } from '../../context/TradingContext';
import { CTraderConnectionCard } from './CTraderConnectionCard';
import {
  mt5Client,
  type PairingCodeResult,
  type UniversalAdapterDescriptor,
  type UniversalNormalizedAccount,
  type UniversalPortfolioSummary,
  type UniversalSymbolSpec,
} from '../../lib/mt5Client';
import {
  Download,
  KeyRound,
  RefreshCw,
  Copy,
  Check,
  ShieldCheck,
  Unplug,
  RotateCcw,
  Terminal,
  Search,
  Layers,
  Globe,
  AlertTriangle,
} from 'lucide-react';
import {
  Card,
  EmptyState,
  InlineBanner,
  KpiCard,
  PageHeader,
  SegmentedControl,
  btnPrimary,
  btnSecondary,
  inputBase,
  labelBase,
  tableCell,
  tableHeaderCell,
} from '../ui';

type SubTab = 'platforms' | 'accounts' | 'symbols' | 'logs';

function statusMeta(status: UniversalAdapterDescriptor['integrationStatus']): { label: string; className: string } {
  switch (status) {
    case 'AVAILABLE_VERIFIED':
      return { label: 'Available & Verified', className: 'text-emerald-600 dark:text-emerald-400' };
    case 'AVAILABLE_UNVERIFIED':
      return { label: 'Available (Pending Live Test)', className: 'text-blue-700 dark:text-blue-400' };
    case 'REQUIRES_CREDENTIALS':
      return { label: 'Requires Approval / Credentials', className: 'text-amber-700 dark:text-amber-400' };
    case 'IN_DEVELOPMENT':
      return { label: 'In Development', className: 'text-slate-600 dark:text-slate-400' };
    default:
      return { label: 'Unsupported', className: 'text-red-600 dark:text-red-400' };
  }
}

export const BrokerConnectionsView: React.FC = () => {
  const {
    mt5Snapshot,
    mt5WsConnected,
    mt5Error,
    userRole,
    refreshMt5Snapshot,
  } = useTrading();

  const roleKey: 'TRADER' | 'OWNER' = userRole === 'owner' ? 'OWNER' : 'TRADER';

  const [subTab, setSubTab] = useState<SubTab>('platforms');
  const [search, setSearch] = useState('');
  const [adapters, setAdapters] = useState<UniversalAdapterDescriptor[]>([]);
  const [selectedAdapterId, setSelectedAdapterId] = useState<string>('mt5');
  const [accounts, setAccounts] = useState<UniversalNormalizedAccount[]>([]);
  const [portfolio, setPortfolio] = useState<UniversalPortfolioSummary | null>(null);
  const [specs, setSpecs] = useState<UniversalSymbolSpec[]>([]);

  const [label, setLabel] = useState('Primary DEMO Terminal');
  const [pairing, setPairing] = useState<(PairingCodeResult & { adapterId: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [actionBanner, setActionBanner] = useState<{ tone: 'success' | 'danger' | 'info'; title: string; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-cabnexa-host';
  const isCookieGatedPreviewHost = /^https?:\/\/ais-(dev|pre)-[^/]+\.run\.app$/i.test(originUrl);

  const loadUniversalData = useCallback(async () => {
    try {
      const [{ adapters: list }, overview] = await Promise.all([
        mt5Client.getUniversalAdapters(),
        mt5Client.getUniversalOverview(roleKey),
      ]);
      setAdapters(list);
      setAccounts(overview.accounts);
      setPortfolio(overview.portfolio);
      setSpecs(overview.specs);
    } catch (err) {
      setActionBanner({
        tone: 'danger',
        title: 'Unable to load Universal Broker Gateway',
        text: err instanceof Error ? err.message : 'Unexpected gateway error.',
      });
    }
  }, [roleKey]);

  useEffect(() => {
    loadUniversalData();
  }, [loadUniversalData, mt5Snapshot?.serverTimeUtc]);

  const filteredAdapters = adapters.filter(
    (a) =>
      a.displayName.toLowerCase().includes(search.toLowerCase()) ||
      a.description.toLowerCase().includes(search.toLowerCase()) ||
      a.platformId.toLowerCase().includes(search.toLowerCase())
  );

  const activeAdapter = adapters.find((a) => a.adapterId === selectedAdapterId) || adapters[0] || null;
  const auditLogs = (mt5Snapshot?.audit || []).slice(0, 15);

  const handleGeneratePairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAdapter) return;
    setBusy(true);
    setActionBanner(null);
    try {
      const res = await mt5Client.createAdapterPairingCode(
        activeAdapter.adapterId,
        label.trim() || `${activeAdapter.displayName} Terminal`,
        roleKey
      );
      setPairing({ ...res, adapterId: activeAdapter.adapterId });
      setActionBanner({
        tone: 'info',
        title: `One-time ${activeAdapter.platformId.toUpperCase()} pairing code generated`,
        text: `Enter ${res.pairingCode} into InpPairingCode inside the ${activeAdapter.platformId.toUpperCase()} connector EA. Expires at ${new Date(res.expiresAtUtc).toLocaleTimeString()}.`,
      });
      await Promise.all([loadUniversalData(), refreshMt5Snapshot()]);
    } catch (err) {
      setActionBanner({
        tone: 'danger',
        title: 'Could not generate pairing code',
        text: err instanceof Error ? err.message : 'Unexpected error.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async (adapterId: string, deviceOrAccountId: string) => {
    setBusy(true);
    setActionBanner(null);
    try {
      await mt5Client.disconnectAdapterDevice(adapterId, deviceOrAccountId, roleKey);
      setActionBanner({
        tone: 'info',
        title: 'Account disconnected',
        text: `Revoked active sessions for ${deviceOrAccountId} on adapter ${adapterId.toUpperCase()}.`,
      });
      await Promise.all([loadUniversalData(), refreshMt5Snapshot()]);
    } catch (err) {
      setActionBanner({
        tone: 'danger',
        title: 'Disconnect failed',
        text: err instanceof Error ? err.message : 'Unable to disconnect.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReconcile = async (adapterId: string, deviceOrAccountId: string) => {
    setBusy(true);
    setActionBanner(null);
    try {
      const res = await mt5Client.reconcileAdapterDevice(adapterId, deviceOrAccountId, roleKey);
      setActionBanner({
        tone: 'success',
        title: 'Account reconciled',
        text: res.summary,
      });
      await Promise.all([loadUniversalData(), refreshMt5Snapshot()]);
    } catch (err) {
      setActionBanner({
        tone: 'danger',
        title: 'Reconciliation failed',
        text: err instanceof Error ? err.message : 'Unable to reconcile.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard may be blocked in restricted iframe
    }
  };

  const handleDownloadConnector = async () => {
    if (!activeAdapter?.connectorDownloadUrl) return;
    const fallbackFilename =
      activeAdapter.platformId === 'mt4' ? 'CABNEXA_MT4_Connector.mq4' : 'CABNEXA_Connector.mq5';
    setDownloading(true);
    setActionBanner(null);
    try {
      const result = await mt5Client.downloadConnector(
        activeAdapter.connectorDownloadUrl,
        fallbackFilename,
        roleKey
      );
      setActionBanner({
        tone: 'success',
        title: 'Connector downloaded',
        text: `Saved ${result.filename} (${result.bytes.toLocaleString('en-US')} bytes). Compile it in MetaEditor before attaching to a DEMO chart.`,
      });
    } catch (err) {
      setActionBanner({
        tone: 'danger',
        title: 'Connector download failed',
        text: err instanceof Error ? err.message : 'Unable to download connector source file.',
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Universal Broker Connections"
        description="Connect your own accounts across supported platforms through CABNEXA's proprietary Universal Broker Gateway. Broker passwords are never requested or stored."
        actions={
          <button
            type="button"
            onClick={() => {
              refreshMt5Snapshot();
              loadUniversalData();
            }}
            className={btnSecondary}
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh All</span>
          </button>
        }
      />

      {mt5Error && (
        <InlineBanner tone="danger" title="Gateway communication error">
          {mt5Error}
        </InlineBanner>
      )}

      {actionBanner && (
        <InlineBanner tone={actionBanner.tone} title={actionBanner.title}>
          {actionBanner.text}
        </InlineBanner>
      )}

      <CTraderConnectionCard role={roleKey} />

      {/* Portfolio & Safety Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Registered Adapters"
          value={`${adapters.length}`}
          subtext="MT5, MT4, cTrader, FIX, Official APIs"
          icon={<Globe className="w-4 h-4" />}
        />
        <KpiCard
          label="Connected Accounts"
          value={`${portfolio?.connectedAccountCount || 0} / ${portfolio?.accountCount || 0}`}
          subtext={mt5WsConnected ? 'Gateway stream online' : 'Gateway reconnecting'}
          trend={(portfolio?.connectedAccountCount || 0) > 0 ? 'positive' : 'neutral'}
          icon={<Terminal className="w-4 h-4" />}
        />
        <KpiCard
          label="Combined Equity"
          value={`$${(portfolio?.totalEquity || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          subtext={`${portfolio?.openPositionCount || 0} open · ${portfolio?.pendingOrderCount || 0} pending`}
          icon={<Layers className="w-4 h-4" />}
        />
        <KpiCard
          label="Risk Ceiling / REAL"
          value="2.00% Max"
          subtext={portfolio?.realAuthorized ? 'REAL UNLOCKED' : 'REAL LOCKED (Default)'}
          trend={portfolio?.realAuthorized ? 'negative' : 'positive'}
          icon={<ShieldCheck className="w-4 h-4" />}
        />
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <SegmentedControl
          size="sm"
          value={subTab}
          onChange={(v) => setSubTab(v as SubTab)}
          options={[
            { value: 'platforms', label: 'Add Broker / Platforms' },
            { value: 'accounts', label: `Connected Accounts (${accounts.length})` },
            { value: 'symbols', label: `Symbol Mappings (${specs.length})` },
            { value: 'logs', label: 'Gateway Logs' },
          ]}
        />

        {subTab === 'platforms' && (
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search platforms..."
              className={`${inputBase} h-9 pl-9`}
            />
          </div>
        )}
      </div>

      {/* TAB 1: Platforms & Setup */}
      {subTab === 'platforms' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Adapter Selector List */}
          <div className="space-y-3">
            {filteredAdapters.map((a) => {
              const meta = statusMeta(a.integrationStatus);
              const isSelected = activeAdapter?.adapterId === a.adapterId;
              return (
                <button
                  key={a.adapterId}
                  type="button"
                  onClick={() => {
                    setSelectedAdapterId(a.adapterId);
                    setPairing(null);
                    setLabel(`Primary ${a.platformId.toUpperCase()} DEMO`);
                  }}
                  className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-700'
                      : 'bg-white dark:bg-[#151F30] border-slate-200 dark:border-[#1C293B] hover:border-slate-300 dark:hover:border-[#2A3B52]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm text-slate-900 dark:text-white">
                      {a.displayName}
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                      P{a.priority}
                    </span>
                  </div>
                  <div className={`text-xs font-medium mt-1 ${meta.className}`}>
                    {meta.label}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2">
                    {a.transportSummary}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Selected Adapter Details, Capabilities & Pairing */}
          {activeAdapter && (
            <Card padding="lg" className="lg:col-span-2 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-[#1C293B]">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                    {activeAdapter.displayName}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl leading-relaxed">
                    {activeAdapter.description}
                  </p>
                  <div className={`text-xs font-semibold mt-2 ${statusMeta(activeAdapter.integrationStatus).className}`}>
                    Status: {statusMeta(activeAdapter.integrationStatus).label}
                  </div>
                </div>

                {activeAdapter.connectorDownloadUrl && (
                  <button
                    type="button"
                    disabled={downloading}
                    onClick={handleDownloadConnector}
                    className={btnPrimary}
                  >
                    <Download className="w-4 h-4" />
                    <span>{downloading ? 'Downloading...' : 'Download Connector'}</span>
                  </button>
                )}
              </div>

              {/* Capability Matrix (Honest Discovery) */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-3">
                  Declared Capabilities
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-xs">
                  {[
                    ['Market Orders', activeAdapter.capabilities.marketOrders],
                    ['Limit Orders', activeAdapter.capabilities.limitOrders],
                    ['Stop Orders', activeAdapter.capabilities.stopOrders],
                    ['Stop-Limit', activeAdapter.capabilities.stopLimitOrders],
                    ['Modify SL/TP', activeAdapter.capabilities.modifySLTP],
                    ['Partial Close', activeAdapter.capabilities.partialClose],
                    ['Candles', activeAdapter.capabilities.historicalCandles],
                    ['Live Ticks', activeAdapter.capabilities.liveTicks],
                    ['WebSocket', activeAdapter.capabilities.streamingWebSocket],
                    ['Account Sync', activeAdapter.capabilities.accountSync],
                    ['Reconcile', activeAdapter.capabilities.reconciliation],
                    ['Passwordless', activeAdapter.capabilities.passwordlessPairing],
                  ].map(([name, supported]) => (
                    <div
                      key={String(name)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center justify-between ${
                        supported
                          ? 'bg-emerald-50/60 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300'
                          : 'bg-slate-50 dark:bg-[#111A29] border-slate-200 dark:border-[#1C293B] text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      <span>{name}</span>
                      <span className="font-mono font-semibold">{supported ? 'Yes' : 'No'}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Honest Limitations */}
              {activeAdapter.limitations.length > 0 && (
                <InlineBanner tone="warning" title="Known limitations & readiness status">
                  <ul className="list-disc list-inside space-y-0.5">
                    {activeAdapter.limitations.map((lim, i) => (
                      <li key={i}>{lim}</li>
                    ))}
                  </ul>
                </InlineBanner>
              )}

              {/* Pairing Form (only for adapters supporting passwordless pairing) */}
              {activeAdapter.capabilities.passwordlessPairing ? (
                <div className="pt-4 border-t border-slate-200 dark:border-[#1C293B] space-y-4">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Pair Your {activeAdapter.platformId.toUpperCase()} Terminal
                  </h3>

                  <form onSubmit={handleGeneratePairing} className="flex flex-col sm:flex-row gap-3 items-end">
                    <div className="flex-1 w-full">
                      <label className={labelBase} htmlFor="univ-label">
                        Account / Terminal Label
                      </label>
                      <input
                        id="univ-label"
                        type="text"
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        className={inputBase}
                      />
                    </div>
                    <button type="submit" disabled={busy} className={btnPrimary}>
                      <KeyRound className="w-4 h-4" />
                      <span>{busy ? 'Generating...' : 'Generate Pairing Code'}</span>
                    </button>
                  </form>

                  {pairing && pairing.adapterId === activeAdapter.adapterId && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B] flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          One-Time Pairing Code (exp. {new Date(pairing.expiresAtUtc).toLocaleTimeString()})
                        </div>
                        <code className="font-mono text-base font-bold tracking-wider text-slate-900 dark:text-white">
                          {pairing.pairingCode}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(pairing.pairingCode, 'pair')}
                        className={btnSecondary}
                      >
                        {copiedKey === 'pair' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                        <span>{copiedKey === 'pair' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}

                  <div className="text-xs text-slate-600 dark:text-slate-400 space-y-2">
                    <div className="font-semibold text-slate-900 dark:text-white">Setup Steps</div>
                    {isCookieGatedPreviewHost && (
                      <InlineBanner tone="warning" title="Preview host cannot receive MT5 / MT4 WebRequest connections">
                        This address ({originUrl}) is a cookie-gated cloud preview URL. Desktop terminals cannot complete its browser cookie check and receive redirects to <code>/__cookie_check.html</code> (HTTP 302/405). To pair a live DEMO terminal, run CABNEXA locally (<code>http://localhost:3000</code>) or on a direct HTTPS host without an interactive cookie-check proxy.
                      </InlineBanner>
                    )}
                    <div className="flex items-center gap-2 pb-1">
                      <code className="flex-1 min-w-0 truncate font-mono text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B] text-slate-800 dark:text-slate-200">
                        {originUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopy(originUrl, 'origin')}
                        className={btnSecondary}
                      >
                        {copiedKey === 'origin' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                      {activeAdapter.setupRequirements.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>
                </div>
              ) : (
                <div className="pt-4 border-t border-slate-200 dark:border-[#1C293B] space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>Integration Not Yet Active</span>
                  </div>
                  <ol className="list-decimal list-inside text-xs text-slate-600 dark:text-slate-400 space-y-1 leading-relaxed">
                    {activeAdapter.setupRequirements.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* TAB 2: Connected Multi-Broker Accounts */}
      {subTab === 'accounts' && (
        <Card padding="none" className="overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1C293B]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Normalized Trading Accounts
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              All connected DEMO and REAL accounts across every independent broker adapter (2.0% immutable risk ceiling enforced per account).
            </p>
          </div>
          {accounts.length === 0 ? (
            <EmptyState
              icon={<Terminal className="w-5 h-5" />}
              title="No broker accounts connected yet"
              description="Open the Add Broker / Platforms tab to pair an MT5 or MT4 terminal."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                    <th className={tableHeaderCell}>Adapter</th>
                    <th className={tableHeaderCell}>Broker / Server</th>
                    <th className={tableHeaderCell}>Login (Masked)</th>
                    <th className={tableHeaderCell}>Env</th>
                    <th className={`${tableHeaderCell} text-right`}>Equity</th>
                    <th className={`${tableHeaderCell} text-right`}>Status</th>
                    <th className={`${tableHeaderCell} text-right`}>Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
                  {accounts.map((a) => (
                    <tr key={`${a.adapterId}-${a.accountId}`} className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35">
                      <td className={`${tableCell} font-mono font-semibold text-slate-900 dark:text-white uppercase`}>
                        {a.adapterId}
                      </td>
                      <td className={tableCell}>
                        <div className="font-medium text-slate-900 dark:text-white">{a.brokerName}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{a.serverName}</div>
                      </td>
                      <td className={`${tableCell} font-mono tabular-nums`}>{a.maskedLogin}</td>
                      <td className={tableCell}>{a.environment}</td>
                      <td className={`${tableCell} text-right font-mono tabular-nums`}>
                        {a.equity.toFixed(2)} {a.currency}
                      </td>
                      <td className={`${tableCell} text-right font-semibold`}>
                        <span className={a.connectionStatus === 'CONNECTED' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}>
                          {a.connectionStatus}
                        </span>
                      </td>
                      <td className={`${tableCell} text-right`}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleReconcile(a.adapterId, a.deviceId || a.accountId)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2A3B52] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C293B] cursor-pointer"
                            title="Reconcile account"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDisconnect(a.adapterId, a.deviceId || a.accountId)}
                            className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            title="Disconnect account"
                          >
                            <Unplug className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: Broker-Isolated Symbol Mapping & Specifications */}
      {subTab === 'symbols' && (
        <Card padding="none" className="overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1C293B]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Universal Symbol Mappings &amp; Isolated Contract Specs
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Each broker keeps its own digits, tick size, tick value, contract size, and lot step — never silently substituted across brokers.
            </p>
          </div>
          {specs.length === 0 ? (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              title="No symbol specs synchronized yet"
              description="Connect an MT5 or MT4 terminal to inspect broker-native symbol conventions and isolated contract specifications."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                    <th className={tableHeaderCell}>Adapter</th>
                    <th className={tableHeaderCell}>Native Symbol</th>
                    <th className={tableHeaderCell}>Canonical</th>
                    <th className={`${tableHeaderCell} text-right`}>Digits</th>
                    <th className={`${tableHeaderCell} text-right`}>Tick Size</th>
                    <th className={`${tableHeaderCell} text-right`}>Tick Value</th>
                    <th className={`${tableHeaderCell} text-right`}>Contract Size</th>
                    <th className={`${tableHeaderCell} text-right`}>Bid / Ask</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
                  {specs.map((s) => (
                    <tr key={`${s.adapterId}-${s.accountId}-${s.nativeSymbol}`} className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35">
                      <td className={`${tableCell} font-mono uppercase`}>{s.adapterId}</td>
                      <td className={`${tableCell} font-mono font-semibold text-slate-900 dark:text-white`}>{s.nativeSymbol}</td>
                      <td className={`${tableCell} font-mono text-emerald-700 dark:text-emerald-400`}>{s.canonicalSymbol}</td>
                      <td className={`${tableCell} text-right font-mono tabular-nums`}>{s.digits}</td>
                      <td className={`${tableCell} text-right font-mono tabular-nums`}>{s.tickSize}</td>
                      <td className={`${tableCell} text-right font-mono tabular-nums`}>{s.tickValue}</td>
                      <td className={`${tableCell} text-right font-mono tabular-nums`}>{s.contractSize}</td>
                      <td className={`${tableCell} text-right font-mono tabular-nums`}>
                        {s.bid} / {s.ask}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* TAB 4: Gateway Protocol Audit Logs */}
      {subTab === 'logs' && (
        <Card padding="none" className="overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1C293B]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Universal Gateway Audit Logs
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Append-only server events (all credentials and tokens redacted)
            </p>
          </div>
          {auditLogs.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No gateway events logged yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1C293B]">
                    <th className={tableHeaderCell}>Event</th>
                    <th className={tableHeaderCell}>Severity</th>
                    <th className={tableHeaderCell}>Message</th>
                    <th className={`${tableHeaderCell} text-right`}>UTC Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1C293B]">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#1C293B]/35">
                      <td className={`${tableCell} font-mono font-medium text-slate-900 dark:text-white`}>{log.event}</td>
                      <td className={tableCell}>{log.severity}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 min-w-[260px]">{log.message}</td>
                      <td className={`${tableCell} text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400`}>
                        {new Date(log.timestampUtc).toLocaleTimeString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
