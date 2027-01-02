import React, { useEffect, useState } from 'react';
import { Activity, BarChart3, CandlestickChart, Cpu, LockKeyhole, RadioTower, ShieldCheck, Workflow, BrainCircuit, Waves } from 'lucide-react';
import { useTrading } from '../../context/TradingContext';
import type { Strategy, StrategyBotSettings } from '../../types/trading';
import { CTraderConnectionCard } from './CTraderConnectionCard';
import { CTraderMarketChart } from './CTraderMarketChart';
import { assessStrategyBotLifecycle, type StrategyBotLifecycleState } from '../../../server/universal/strategyBotLifecycle.ts';
import { mt5Client } from '../../lib/mt5Client';

const stages = [
  { title: 'Secure cTrader OAuth', detail: 'Authorize your Spotware application and store tokens encrypted on the server.', state: 'AVAILABLE', icon: LockKeyhole },
  { title: 'DEMO + REAL account discovery', detail: 'Discover both account environments through their separate cTrader connections. Account access and market data remain read-only.', state: 'AVAILABLE', icon: ShieldCheck },
  { title: 'Deterministic market research core', detail: 'OHLC swing structure, BOS/CHoCH, fair value gaps, equal-high/low liquidity pools and candle-volume profile calculations.', state: 'ENGINE BUILT', icon: BrainCircuit },
  { title: 'cTrader DEMO + REAL market data', detail: 'Authenticated broker symbols, historical OHLC candles and account-scoped live bid/ask events. Live feed reliability is being verified; Level II depth is not yet implemented.', state: 'STREAM IMPLEMENTED', icon: Waves },
  { title: 'Independent strategy bots', detail: 'Persistent bot registry, owner pause/stop/return-to-draft controls and fail-closed worker-health control plane are available; worker processes and heartbeat production remain disabled.', state: 'CONTROL PLANE BUILT', icon: Cpu },
  { title: 'Risk-checked execution', detail: 'Order validation, idempotency, broker confirmations and emergency stop.', state: 'LOCKED', icon: Workflow },
  { title: 'Bot analytics', detail: 'Read-only deal history, exact-label attribution, pre-conversion win rate/profit factor and UTC monthly trends are available; fully netted after-conversion analytics remain pending.', state: 'HISTORY AVAILABLE', icon: BarChart3 },
];


const DEFAULT_BOT_SETTINGS: StrategyBotSettings = { riskMode: 'MANUAL', manualRiskPerTradePercent: 0.5, maxRiskPerTradePercent: 1, dailyLossLimitPercent: 2, maxDrawdownPercent: 5, maxOpenPositions: 1, executionTimeframe: 'M15', takeProfitMode: 'AUTO', autoRiskRewardRatio: 2, manualStopLossPips: null, manualTakeProfitPips: null };
const botInput = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white';
const botLabel = 'block text-xs font-semibold text-slate-600 dark:text-slate-300';

const StrategyBotConfigCard: React.FC<{ strategy: Strategy; role: 'TRADER' | 'OWNER'; botRecord?: { botId: string; lifecycleState: StrategyBotLifecycleState; workerHealth: { state: 'DORMANT' | 'HEALTHY' | 'STALE' | 'PAUSED'; heartbeatAgeMs: number | null; workerRuntimeEnabled: false }; restartCount: 0; heartbeatAt: string | null }; onSave: (id: string, settings: StrategyBotSettings) => Promise<void> | void; onControl: (id: string, action: 'PAUSE' | 'STOP' | 'RETURN_TO_DRAFT') => Promise<void>; onStageJob: (id: string, kind: 'REFRESH_MARKET_DATA' | 'RECONCILE_READ_ONLY_STATE' | 'GENERATE_RESEARCH_REPORT', idempotencyKey: string) => Promise<{ jobId: string; expiresAt: string; reused: boolean }> }> = ({ strategy, role, botRecord, onSave, onControl, onStageJob }) => {
  const lifecycle = assessStrategyBotLifecycle(strategy);
  const lifecycleLabels: Record<StrategyBotLifecycleState, string> = { NEEDS_CONFIGURATION: 'Needs configuration', CONFIGURED_DRAFT: 'Configured · draft', PAUSED: 'Paused', STOPPED: 'Stopped', BLOCKED: 'Blocked' };
  const lifecycleState = botRecord?.lifecycleState ?? lifecycle.state;
  const botId = botRecord?.botId ?? lifecycle.botId;
  const [settings, setSettings] = useState<StrategyBotSettings>(strategy.botSettings || DEFAULT_BOT_SETTINGS);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [controlLoading, setControlLoading] = useState(false);
  const [controlError, setControlError] = useState('');
  const [stageJobKind, setStageJobKind] = useState<'REFRESH_MARKET_DATA' | 'RECONCILE_READ_ONLY_STATE' | 'GENERATE_RESEARCH_REPORT'>('REFRESH_MARKET_DATA');
  const [stageJobLoading, setStageJobLoading] = useState(false);
  const [stageJobMessage, setStageJobMessage] = useState('');
  const [stageJobError, setStageJobError] = useState('');
  const [stageJobRetryKey, setStageJobRetryKey] = useState<{ kind: typeof stageJobKind; key: string } | null>(null);
  const [signalAccounts, setSignalAccounts] = useState<Array<{accountId:string;environment:'DEMO'|'REAL';brokerName:string|null;login:string|null}>>([]);
  const [signalAccountId, setSignalAccountId] = useState('');
  const [signalPreview, setSignalPreview] = useState<any>(null);
  const [preflightResult, setPreflightResult] = useState<any>(null);
  const [signalError, setSignalError] = useState('');
  const [signalLoading, setSignalLoading] = useState(false);
  useEffect(() => {
    setSettings(strategy.botSettings || DEFAULT_BOT_SETTINGS);
    setSaved(false);
    setSaveError('');
    setSignalPreview(null);
    setSignalError('');
  }, [strategy.id, strategy.botSettings]);
  const update = (key: keyof StrategyBotSettings, value: any) => { setSettings((old) => ({ ...old, [key]: value })); setSaved(false); setSaveError(''); setSignalPreview(null); setPreflightResult(null); setSignalError(''); };
  const invalidRiskSettings = !(Number(settings.manualStopLossPips) > 0) || (settings.takeProfitMode === 'MANUAL' && !(Number(settings.manualTakeProfitPips) > 0));
  const stageReadOnlyJob = async () => {
    if (role !== 'OWNER' || stageJobLoading || lifecycleState !== 'CONFIGURED_DRAFT' || !botRecord) return;
    setStageJobLoading(true); setStageJobError(''); setStageJobMessage('');
    try {
      const idempotencyKey = stageJobRetryKey?.kind === stageJobKind
        ? stageJobRetryKey.key : 'stage_' + crypto.randomUUID().replaceAll('-', '');
      setStageJobRetryKey({ kind: stageJobKind, key: idempotencyKey });
      const result = await onStageJob(strategy.id, stageJobKind, idempotencyKey);
      setStageJobRetryKey(null);
      setStageJobMessage((result.reused ? 'Existing staged job reused: ' : 'Read-only job staged: ') + result.jobId + ' · expires ' + new Date(result.expiresAt).toLocaleString());
    } catch (error) { setStageJobError(error instanceof Error ? error.message : 'Read-only job could not be staged.'); }
    finally { setStageJobLoading(false); }
  };
  const runLifecycleControl = async (action: 'PAUSE' | 'STOP' | 'RETURN_TO_DRAFT') => {
    if (role !== 'OWNER' || controlLoading || !botRecord) return;
    const prompt = action === 'PAUSE' ? 'Pause this bot configuration?' : action === 'STOP'
      ? 'Stop this bot configuration? It will remain stopped until returned to draft.'
      : 'Return this bot to a configured draft? This will not start a worker.';
    if (!window.confirm(prompt)) return;
    setControlLoading(true); setControlError('');
    try { await onControl(strategy.id, action); }
    catch (error) { setControlError(error instanceof Error ? error.message : 'Bot lifecycle control could not be saved.'); }
    finally { setControlLoading(false); }
  };
  const loadSignalAccounts = async () => {
    setSignalLoading(true); setSignalError(''); setSignalPreview(null);
    try {
      const token = await mt5Client.ensureSession('OWNER');
      const response = await fetch('/api/ctrader/oauth/accounts/discover', {
        method:'POST', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
        body:JSON.stringify({}), cache:'no-store'
      });
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(data.error || 'cTrader accounts could not be discovered.');
      const accounts = Array.isArray(data.accounts) ? data.accounts as Array<{accountId:string;environment:'DEMO'|'REAL';brokerName:string|null;login:string|null}> : [];
      setSignalAccounts(accounts);
      const preferred = accounts.find(account=>account.accountId===signalAccountId) || accounts.find(account=>account.environment==='DEMO') || accounts[0];
      if (!preferred) throw new Error('No cTrader accounts were returned. Connect cTrader and discover your accounts first.');
      setSignalAccountId(preferred.accountId);
    } catch(error) {
      setSignalError(error instanceof Error ? error.message : 'cTrader accounts could not be loaded.');
    } finally { setSignalLoading(false); }
  };
  const runBotPreflight = async () => {
    if (role !== 'OWNER') return;
    const account = signalAccounts.find(item=>item.accountId===signalAccountId);
    if (!account) { setSignalError('Load and select a cTrader account first.'); return; }
    setSignalLoading(true); setSignalError(''); setPreflightResult(null);
    try {
      const snapshots = await mt5Client.getStrategySnapshots(strategy.id);
      if (!snapshots.latestSnapshotMatchesCurrent || !snapshots.snapshots?.[0]) {
        throw new Error('Approve the latest saved strategy version before running bot preflight.');
      }
      const token = await mt5Client.ensureSession('OWNER');
      const response = await fetch('/api/ctrader/bots/preflight', {
        method:'POST', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
        body:JSON.stringify({
          accountId:account.accountId, environment:account.environment,
          symbol:strategy.instrument.trim().toUpperCase(), timeframe:settings.executionTimeframe,
          strategyId:strategy.id, snapshotId:snapshots.snapshots[0].snapshotId
        }), cache:'no-store'
      });
      const data = await response.json().catch(()=>({}));
      if (!response.ok && !data.status) throw new Error(data.error || 'Bot preflight failed.');
      setPreflightResult(data);
    } catch(error) {
      setSignalError(error instanceof Error ? error.message : 'Bot preflight failed.');
    } finally { setSignalLoading(false); }
  };
  const previewSignal = async () => {
    if (role !== 'OWNER') return;
    const account = signalAccounts.find(item=>item.accountId===signalAccountId);
    if (!account) { setSignalError('Load and select a cTrader account first.'); return; }
    setSignalLoading(true); setSignalError(''); setSignalPreview(null);
    try {
      const snapshots = await mt5Client.getStrategySnapshots(strategy.id);
      if (!snapshots.latestSnapshotMatchesCurrent || !snapshots.snapshots?.[0]) {
        throw new Error('Approve the latest saved strategy version before requesting a signal preview.');
      }
      const snapshot = snapshots.snapshots[0];
      const token = await mt5Client.ensureSession('OWNER');
      const response = await fetch('/api/ctrader/bots/signal-preview', {
        method:'POST', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
        body:JSON.stringify({
          accountId:account.accountId, environment:account.environment,
          symbol:strategy.instrument.trim().toUpperCase(),
          timeframe:settings.executionTimeframe,
          strategyId:strategy.id, snapshotId:snapshot.snapshotId
        }), cache:'no-store'
      });
      const data = await response.json().catch(()=>({}));
      if (data.preview) setSignalPreview(data);
      if (!response.ok && !data.preview) throw new Error(data.error || 'Signal preview failed.');
    } catch(error) {
      setSignalError(error instanceof Error ? error.message : 'Approved strategy signal preview failed.');
    } finally { setSignalLoading(false); }
  };
  const save = async () => {
    if (invalidRiskSettings || saving) return;
    setSaving(true);
    setSaved(false);
    setSaveError('');
    try {
      await onSave(strategy.id, settings);
      setSaved(true);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Bot settings could not be saved.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 space-y-4">
      <div><h3 className="font-bold text-slate-900 dark:text-white">{strategy.name}</h3><p className="text-xs text-slate-500">{strategy.instrument} · source timeframe {strategy.timeframe}</p><div className="mt-2 flex flex-wrap items-center gap-2"><span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">{botId || 'Bot identity unavailable'}</span><span className={`rounded-md px-2 py-1 text-[10px] font-semibold ${lifecycleState === 'CONFIGURED_DRAFT' ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' : lifecycleState === 'BLOCKED' ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'}`}>{lifecycleLabels[lifecycleState]}</span></div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
          <span className="font-semibold">Worker health:</span>
          <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">{botRecord?.workerHealth.state ?? 'DORMANT'}</span>
          <span>Runtime disabled · no heartbeat process · restart count {botRecord?.restartCount ?? 0}</span>
        </div>
      </div>
      {role === 'OWNER' && botRecord && lifecycleState !== 'BLOCKED' && <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <div><h4 className="text-xs font-bold text-slate-900 dark:text-white">Operator lifecycle controls</h4><p className="mt-1 text-[10px] text-slate-500">These controls change only the saved bot status. Worker runtime, scheduler, backtesting and broker execution stay disabled.</p></div>
        <div className="flex flex-wrap gap-2">
          {lifecycleState === 'CONFIGURED_DRAFT' && <button type="button" onClick={() => void runLifecycleControl('PAUSE')} disabled={controlLoading} className="rounded-lg border border-amber-500 px-3 py-2 text-xs font-semibold text-amber-700 disabled:opacity-50 dark:text-amber-300">{controlLoading ? 'Saving…' : 'Pause bot'}</button>}
          {lifecycleState !== 'STOPPED' && <button type="button" onClick={() => void runLifecycleControl('STOP')} disabled={controlLoading} className="rounded-lg border border-rose-500 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50 dark:text-rose-300">{controlLoading ? 'Saving…' : 'Stop bot'}</button>}
          {(lifecycleState === 'PAUSED' || lifecycleState === 'STOPPED') && <button type="button" onClick={() => void runLifecycleControl('RETURN_TO_DRAFT')} disabled={controlLoading} className="rounded-lg border border-sky-600 px-3 py-2 text-xs font-semibold text-sky-700 disabled:opacity-50 dark:text-sky-300">{controlLoading ? 'Saving…' : 'Return to draft'}</button>}
        </div>
        {controlError && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{controlError}</p>}
      </div>}
      {role === 'OWNER' && botRecord && lifecycleState === 'CONFIGURED_DRAFT' && <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <div><h4 className="text-xs font-bold text-slate-900 dark:text-white">Stage a read-only bot task</h4><p className="mt-1 text-[10px] text-slate-500">Creates a short-lived queue record only. No worker claims or dispatches it, and no broker action occurs.</p></div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Read-only job type" value={stageJobKind} onChange={(event) => { setStageJobKind(event.target.value as typeof stageJobKind); setStageJobRetryKey(null); }} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-900">
            <option value="REFRESH_MARKET_DATA">Refresh market data</option>
            <option value="RECONCILE_READ_ONLY_STATE">Reconcile read-only state</option>
            <option value="GENERATE_RESEARCH_REPORT">Generate research report</option>
          </select>
          <button type="button" onClick={() => void stageReadOnlyJob()} disabled={stageJobLoading} className="rounded-lg border border-sky-600 px-3 py-2 text-xs font-semibold text-sky-700 disabled:opacity-50 dark:text-sky-300">{stageJobLoading ? 'Staging…' : 'Stage task'}</button>
        </div>
        {stageJobMessage && <p role="status" className="text-[10px] text-emerald-700 dark:text-emerald-300">{stageJobMessage}</p>}
        {stageJobError && <p role="alert" className="text-[10px] text-rose-700 dark:text-rose-300">{stageJobError}</p>}
        {stageJobError && <button type="button" onClick={() => setStageJobRetryKey(null)} className="text-left text-[10px] font-semibold text-sky-700 underline dark:text-sky-300">Retry with a new job request key</button>}
      </div>}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
        Broker-confirmed position totals and exact strategy-label attribution are shown in the cTrader connection panel above. This configuration card does not calculate P/L, win rate or profit factor from the local workspace trade feed.
      </div>
      {lifecycle.errors.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{lifecycle.errors[0]}</p>}
      {lifecycle.state === 'CONFIGURED_DRAFT' && <p className="text-xs text-slate-500">Configuration is saved as a draft. Owner review, offline backtest eligibility and execution are separate locked stages.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        <div><label className={botLabel}>Risk management</label><select className={botInput} value={settings.riskMode} onChange={(e) => update('riskMode', e.target.value as StrategyBotSettings['riskMode'])}><option value="MANUAL">Manual risk — I set it</option><option value="BOT_MANAGED">Bot-managed fixed risk cap</option></select>
          <label className={botLabel + ' mt-2'}>{settings.riskMode === 'MANUAL' ? 'Risk per trade (%)' : 'Fixed per-trade risk cap (%)'}</label><input className={botInput} type="number" min="0.1" max="2" step="0.1" value={settings.riskMode === 'MANUAL' ? settings.manualRiskPerTradePercent : settings.maxRiskPerTradePercent} onChange={(e) => update(settings.riskMode === 'MANUAL' ? 'manualRiskPerTradePercent' : 'maxRiskPerTradePercent', Number(e.target.value))}/>{settings.riskMode === 'BOT_MANAGED' && <p className="mt-1 text-[10px] text-slate-500">This uses the configured maximum as a fixed per-trade risk percentage. It does not adapt risk dynamically; all order execution remains disabled.</p>}
        </div>
        <div><label className={botLabel}>Timeframe to launch</label><select className={botInput} value={settings.executionTimeframe} onChange={(e) => update('executionTimeframe', e.target.value as StrategyBotSettings['executionTimeframe'])}>{['M1','M5','M15','M30','H1','H4','D1','W1'].map((v) => <option key={v}>{v}</option>)}</select><p className="text-[10px] text-slate-500 mt-1">Independent from source timeframe.</p></div>
        <div><label className={botLabel}>Daily loss stop (%)</label><input className={botInput} type="number" min="0.1" max="10" step="0.1" value={settings.dailyLossLimitPercent} onChange={(e) => update('dailyLossLimitPercent', Number(e.target.value))}/></div>
        <div><label className={botLabel}>Maximum drawdown (%)</label><input className={botInput} type="number" min="0.5" max="20" step="0.5" value={settings.maxDrawdownPercent} onChange={(e) => update('maxDrawdownPercent', Number(e.target.value))}/></div>
        <div><label className={botLabel}>Maximum open positions</label><input className={botInput} type="number" min="1" max="10" step="1" value={settings.maxOpenPositions} onChange={(e) => update('maxOpenPositions', Number(e.target.value))}/><p className="mt-1 text-[10px] text-slate-500">Current offline Forex backtest supports one open position per strategy. Values above 1 will remain saved but cannot pass backtest readiness yet.</p></div>
        <div><label className={botLabel}>Take-profit method</label><select className={botInput} value={settings.takeProfitMode} onChange={(e) => update('takeProfitMode', e.target.value as StrategyBotSettings['takeProfitMode'])}><option value="AUTO">Automatic TP</option><option value="MANUAL">Manual TP and SL</option></select>
          {settings.takeProfitMode === 'AUTO' ? <><label className={botLabel + ' mt-2'}>Stop loss (pips)</label><input className={botInput} type="number" min="0.1" max="100000" step="0.1" value={settings.manualStopLossPips ?? ''} onChange={(e) => update('manualStopLossPips', e.target.value === '' ? null : Number(e.target.value))}/><label className={botLabel + ' mt-2'}>Risk/reward ratio (1:X)</label><input className={botInput} type="number" min="0.5" max="10" step="0.1" value={settings.autoRiskRewardRatio} onChange={(e) => update('autoRiskRewardRatio', Number(e.target.value))}/><p className="text-[10px] text-slate-500">Take-profit distance is calculated from the explicit stop distance and this ratio.</p></> : <div className="grid grid-cols-2 gap-2 mt-2"><div><label className={botLabel}>SL pips</label><input className={botInput} type="number" min="0.1" max="100000" value={settings.manualStopLossPips ?? ''} onChange={(e) => update('manualStopLossPips', e.target.value === '' ? null : Number(e.target.value))}/></div><div><label className={botLabel}>TP pips</label><input className={botInput} type="number" min="0.1" max="100000" value={settings.manualTakeProfitPips ?? ''} onChange={(e) => update('manualTakeProfitPips', e.target.value === '' ? null : Number(e.target.value))}/></div></div>}
        </div>
      </div>
      {role === 'OWNER' && <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/60 p-3 dark:border-sky-900/50 dark:bg-sky-950/20">
        <div><h4 className="text-xs font-bold text-slate-900 dark:text-white">Read-only strategy signal preview</h4><p className="mt-1 text-[10px] leading-4 text-slate-600 dark:text-slate-300">Evaluates the latest fully closed broker candle against this exact owner-approved strategy snapshot. It never places orders or starts a bot.</p></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={()=>void loadSignalAccounts()} disabled={signalLoading} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-600">{signalLoading ? 'Loading…' : 'Load cTrader accounts'}</button>
          {signalAccounts.length>0 && <select aria-label="Signal preview account" value={signalAccountId} onChange={event=>{setSignalAccountId(event.target.value);setSignalPreview(null);}} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white">
            {signalAccounts.map(account=><option key={account.accountId} value={account.accountId}>{account.brokerName || 'cTrader'} · {account.environment} · {account.login || account.accountId}</option>)}
          </select>}
          <button type="button" onClick={()=>void previewSignal()} disabled={signalLoading || !signalAccountId} className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{signalLoading ? 'Evaluating…' : 'Preview latest signal'}</button>
          <button type="button" onClick={()=>void runBotPreflight()} disabled={signalLoading || !signalAccountId} className="rounded-lg border border-sky-700 px-3 py-2 text-xs font-bold text-sky-700 disabled:opacity-50 dark:text-sky-300">{signalLoading ? 'Checking…' : 'Run broker preflight'}</button>
        </div>
        {signalError && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{signalError}</p>}
        {preflightResult && <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2"><b>Broker-backed bot preflight</b><span className={preflightResult.preflightReady ? 'font-bold text-emerald-700 dark:text-emerald-300' : 'font-bold text-amber-700 dark:text-amber-300'}>{preflightResult.status}</span></div>
          <p className="mt-1 text-[10px] text-slate-500">{preflightResult.source?.brokerName || 'cTrader'} · {preflightResult.source?.environment} · {preflightResult.source?.symbol} · {preflightResult.source?.timeframe} · {preflightResult.source?.candleCount ?? 0} candles</p>
          {preflightResult.portfolioRisk?.ready !== false && preflightResult.portfolioRisk?.sizing && <div className="mt-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-800">
            <b className="text-[10px]">Read-only portfolio risk assessment</b>
            <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div><span className="block text-[9px] text-slate-500">Sizing capital</span><b>{Number(preflightResult.portfolioRisk.accountCapital?.sizingCapital || 0).toFixed(2)} {preflightResult.portfolioRisk.accountCapital?.accountCurrency || ''}</b></div>
              <div><span className="block text-[9px] text-slate-500">Proposed size</span><b>{preflightResult.portfolioRisk.sizing.volumeLots} lots</b></div>
              <div><span className="block text-[9px] text-slate-500">Estimated risk</span><b>{Number(preflightResult.portfolioRisk.sizing.estimatedRisk || 0).toFixed(2)} {preflightResult.portfolioRisk.sizing.accountCurrency || ''}</b></div>
              <div><span className="block text-[9px] text-slate-500">Existing stop risk</span><b>{Number(preflightResult.portfolioRisk.portfolioRisk?.totalExistingRisk || 0).toFixed(2)} {preflightResult.portfolioRisk.accountCapital?.accountCurrency || ''}</b></div>
            </div>
            <p className="mt-1 text-[9px] text-slate-500">{preflightResult.portfolioRisk.portfolioRisk?.reason || 'Portfolio risk is read-only and advisory.'}</p>
          </div>}
          {preflightResult.portfolioRisk?.ready === false && <p className="mt-2 text-[10px] text-amber-700 dark:text-amber-300">Portfolio risk blocked: {preflightResult.portfolioRisk.reason || 'Durable equity history or a risk limit is not verified.'}</p>}
          {preflightResult.portfolioRisk?.equityHistory && <div className="mt-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
            <b className="text-[10px]">Durable cTrader equity safeguards</b>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <div><span className="block text-[9px] text-slate-500">Daily loss</span><b>{preflightResult.portfolioRisk.equityHistory.dailyLossVerified ? Number(preflightResult.portfolioRisk.equityHistory.dailyLossPercent || 0).toFixed(2) + '%' : 'Unverified'}</b></div>
              <div><span className="block text-[9px] text-slate-500">Max drawdown</span><b>{preflightResult.portfolioRisk.equityHistory.maxDrawdownVerified ? Number(preflightResult.portfolioRisk.equityHistory.observedMaxDrawdownPercent || 0).toFixed(2) + '%' : 'Unverified'}</b></div>
            </div>
            <p className="mt-1 text-[9px] text-slate-500">{preflightResult.portfolioRisk.equityHistory.snapshotCount || 0} stored samples · hash chain {preflightResult.portfolioRisk.equityHistory.hashChainIntegrity || 'UNAVAILABLE'} · maximum gap {typeof preflightResult.portfolioRisk.equityHistory.maxObservedGapMs === 'number' ? Math.round(preflightResult.portfolioRisk.equityHistory.maxObservedGapMs / 1000) + 's' : 'unknown'} · {preflightResult.portfolioRisk.equityHistory.scope || 'cTrader account history'}</p>
            {preflightResult.portfolioRisk.equityHistory.blockers?.length > 0 && <ul className="mt-1 list-disc pl-4 text-[9px] text-amber-700 dark:text-amber-300">{preflightResult.portfolioRisk.equityHistory.blockers.slice(0, 3).map((item:string)=><li key={item}>{item}</li>)}</ul>}
          </div>}
          <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3">{Object.entries(preflightResult.checks || {}).map(([key,value])=><div key={key} className="rounded bg-slate-50 p-2 dark:bg-slate-800"><span className="block text-[9px] text-slate-500">{key.replaceAll(/([A-Z])/g,' $1')}</span><b className="text-[10px]">{String(value)}</b></div>)}</div>
          {preflightResult.blockers?.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4 text-[10px] text-amber-800 dark:text-amber-200">{preflightResult.blockers.map((item:string)=><li key={item}>{item}</li>)}</ul>}
          <p className="mt-2 text-[10px] font-semibold text-slate-500">Read-only · Worker runtime, job staging, scheduler, backtesting and order execution disabled.</p>
        </div>}

        {signalPreview?.preview && <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2"><b>{signalPreview.preview.signal.replaceAll('_',' ')}</b><span className="text-[10px] text-slate-500">{signalPreview.source?.environment} · {signalPreview.source?.symbol} · {signalPreview.source?.timeframe}</span></div>
          {signalPreview.preview.candleTime && <p className="mt-1 text-[10px] text-slate-500">Closed candle: {new Date(signalPreview.preview.candleTime*1000).toISOString()}</p>}
          <p className="mt-1 text-[10px] text-slate-500">Source: {signalPreview.source?.provider || 'cTrader Open API'} · {signalPreview.source?.brokerName || 'Broker'} · Account {signalPreview.source?.accountId} · {signalPreview.source?.receivedCandleCount} candles · History complete: {signalPreview.source?.historyComplete ? 'yes' : 'no'}</p>
          {signalPreview.preview.entry && <p className="mt-1 text-slate-600 dark:text-slate-300">Entry check: {signalPreview.preview.entry.reason}</p>}
          {signalPreview.preview.exit && <p className="mt-1 text-slate-600 dark:text-slate-300">Exit check: {signalPreview.preview.exit.reason}</p>}
          <p className="mt-1 text-slate-600 dark:text-slate-300">{signalPreview.preview.reasons?.join(' ')}</p>
          <p className="mt-2 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">Read-only · Backtesting disabled · Order execution disabled</p>
        </div>}
      </div>}
      <p className="rounded-lg bg-amber-50 p-3 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">Hard ceiling: 2% risk per trade. Bot-managed risk may reduce exposure but cannot exceed this cap. Saving does not start a bot.</p>
      <div className="flex items-center justify-between"><span className="text-xs text-slate-500">DEMO validation target · all order execution disabled</span><button type="button" onClick={save} disabled={invalidRiskSettings || saving} className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save bot settings'}</button></div>
      {invalidRiskSettings && <p className="text-xs text-rose-600">Enter a stop-loss distance; manual mode also requires a take-profit distance.</p>}
      {saveError && <p role="alert" className="text-xs text-rose-600">{saveError}</p>}
      {saved && <p className="text-xs text-emerald-600">Saved to your persistent strategy record. Execution remains disabled.</p>}
    </article>
  );
};

export const CTraderBotSystemView: React.FC = () => {
  const { userRole, strategies, updateStrategyBotSettings } = useTrading();
  const role: 'TRADER' | 'OWNER' = userRole === 'owner' ? 'OWNER' : 'TRADER';
  const [botRecords, setBotRecords] = useState<Record<string, { botId: string; lifecycleState: StrategyBotLifecycleState; workerHealth: { state: 'DORMANT' | 'HEALTHY' | 'STALE' | 'PAUSED'; heartbeatAgeMs: number | null; workerRuntimeEnabled: false }; restartCount: 0; heartbeatAt: string | null }>>({});
  const [botRegistryError, setBotRegistryError] = useState('');
  const [lifecycleEvents, setLifecycleEvents] = useState<Awaited<ReturnType<typeof mt5Client.getBotLifecycleEvents>> | null>(null);
  const [lifecycleEventsError, setLifecycleEventsError] = useState('');
  const [lifecycleEventsLoading, setLifecycleEventsLoading] = useState(false);
  const [reportStrategyId, setReportStrategyId] = useState('');
  const activeReportStrategyId = strategies.some((item) => item.id === reportStrategyId)
    ? reportStrategyId : (strategies[0]?.id ?? '');
  const [backtestReports, setBacktestReports] = useState<Awaited<ReturnType<typeof mt5Client.getBacktestReports>> | null>(null);
  const [backtestReportsError, setBacktestReportsError] = useState('');
  const [backtestReportsLoading, setBacktestReportsLoading] = useState(false);
  const refreshBacktestReports = async () => {
    if (!activeReportStrategyId || role !== 'OWNER') return;
    setBacktestReportsLoading(true); setBacktestReportsError('');
    try { setBacktestReports(await mt5Client.getBacktestReports(activeReportStrategyId, 20)); }
    catch (error) { setBacktestReportsError(error instanceof Error ? error.message : 'Backtest report history could not be loaded.'); }
    finally { setBacktestReportsLoading(false); }
  };

  const refreshLifecycleEvents = async () => {
    setLifecycleEventsLoading(true); setLifecycleEventsError('');
    try { setLifecycleEvents(await mt5Client.getBotLifecycleEvents(50)); }
    catch (error) { setLifecycleEventsError(error instanceof Error ? error.message : 'Lifecycle history could not be loaded.'); }
    finally { setLifecycleEventsLoading(false); }
  };
  const [fleetDiagnostics, setFleetDiagnostics] = useState<Awaited<ReturnType<typeof mt5Client.getBotFleetDiagnostics>> | null>(null);
  const [fleetDiagnosticsError, setFleetDiagnosticsError] = useState('');
  const [fleetDiagnosticsLoading, setFleetDiagnosticsLoading] = useState(false);
  const refreshFleetDiagnostics = async () => {
    setFleetDiagnosticsLoading(true); setFleetDiagnosticsError('');
    try { setFleetDiagnostics(await mt5Client.getBotFleetDiagnostics()); }
    catch (error) { setFleetDiagnosticsError(error instanceof Error ? error.message : 'Bot fleet diagnostics could not be loaded.'); }
    finally { setFleetDiagnosticsLoading(false); }
  };
  const [schedulerReadiness, setSchedulerReadiness] = useState<Awaited<ReturnType<typeof mt5Client.getBotSchedulerReadiness>> | null>(null);
  const [schedulerReadinessError, setSchedulerReadinessError] = useState('');
  const [schedulerReadinessLoading, setSchedulerReadinessLoading] = useState(false);
  const refreshSchedulerReadiness = async () => {
    setSchedulerReadinessLoading(true); setSchedulerReadinessError('');
    try { setSchedulerReadiness(await mt5Client.getBotSchedulerReadiness(role)); }
    catch (error) { setSchedulerReadinessError(error instanceof Error ? error.message : 'Scheduler readiness could not be loaded.'); }
    finally { setSchedulerReadinessLoading(false); }
  };
  const [jobDiagnostics, setJobDiagnostics] = useState<Awaited<ReturnType<typeof mt5Client.getBotJobDiagnostics>> | null>(null);
  const [jobDiagnosticsError, setJobDiagnosticsError] = useState('');
  const [jobDiagnosticsLoading, setJobDiagnosticsLoading] = useState(false);
  const [cancellingJobId, setCancellingJobId] = useState<string | null>(null);
  const [jobCancellationError, setJobCancellationError] = useState('');
  const refreshJobDiagnostics = async () => {
    setJobDiagnosticsLoading(true); setJobDiagnosticsError('');
    try { setJobDiagnostics(await mt5Client.getBotJobDiagnostics(role)); }
    catch (error) { setJobDiagnosticsError(error instanceof Error ? error.message : 'Bot job diagnostics could not be loaded.'); }
    finally { setJobDiagnosticsLoading(false); }
  };

  const handleCancelBotJob = async (strategyId: string, jobId: string) => {
    if (role !== 'OWNER') throw new Error('Owner access is required.');
    if (!window.confirm('Cancel this staged queue record? This does not cancel broker orders or change open positions.')) return;
    setCancellingJobId(jobId); setJobCancellationError('');
    try {
      const result = await mt5Client.cancelBotJob(strategyId, jobId);
      if (result.recordState !== 'CANCELLED' || result.workerRuntimeEnabled !== false ||
          result.schedulerEnabled !== false || result.backtestingEnabled !== false ||
          result.executionEnabled !== false || result.brokerOrdersCancelled !== false ||
          result.positionsChanged !== false) {
        throw new Error('Cancellation response did not preserve broker and runtime safety gates.');
      }
      await Promise.all([refreshJobDiagnostics(), refreshFleetDiagnostics(), refreshSchedulerReadiness()]);
    } catch (error) {
      setJobCancellationError(error instanceof Error ? error.message : 'Staged job cancellation failed.');
    } finally { setCancellingJobId(null); }
  };

  const handleStageBotJob = async (strategyId: string, kind: 'REFRESH_MARKET_DATA' | 'RECONCILE_READ_ONLY_STATE' | 'GENERATE_RESEARCH_REPORT', idempotencyKey: string) => {
    if (role !== 'OWNER') throw new Error('Owner access is required.');
    const result = await mt5Client.stageBotJob(strategyId, kind, idempotencyKey);
    if (result.workerRuntimeEnabled !== false || result.schedulerEnabled !== false ||
        result.backtestingEnabled !== false || result.executionEnabled !== false ||
        result.dispatchEnabled !== false || result.jobsClaimed !== false || result.state !== 'STAGED') {
      throw new Error('Staged job response did not preserve the disabled runtime and execution gates.');
    }
    await Promise.all([refreshJobDiagnostics(), refreshFleetDiagnostics(), refreshSchedulerReadiness()]);
    return { jobId: result.jobId, expiresAt: result.expiresAt, reused: result.reused };
  };

  const handleBotControl = async (strategyId: string, action: 'PAUSE' | 'STOP' | 'RETURN_TO_DRAFT') => {
    if (role !== 'OWNER') throw new Error('Owner access is required.');
    const result = await mt5Client.controlBotLifecycle(strategyId, action);
    if (result.workerEnabled !== false || result.workerRuntimeEnabled !== false ||
        result.schedulerEnabled !== false || result.backtestingEnabled !== false || result.executionEnabled !== false) {
      throw new Error('Bot control response did not preserve disabled runtime and execution gates.');
    }
    const records = await mt5Client.getBots('OWNER');
    setBotRecords(Object.fromEntries(records.map((record) => [record.strategyId, {
      botId: record.botId, lifecycleState: record.lifecycleState, workerHealth: record.workerHealth,
      restartCount: record.restartCount, heartbeatAt: record.heartbeatAt
    }])));
    await Promise.all([refreshLifecycleEvents(), refreshSchedulerReadiness()]);
  };

  useEffect(() => {
    let active = true;
    setBotRegistryError('');
    mt5Client.getBots(role).then((records) => {
      if (!active) return;
      setBotRecords(Object.fromEntries(records.map((record) => [record.strategyId, {
        botId: record.botId,
        lifecycleState: record.lifecycleState,
        workerHealth: record.workerHealth,
        restartCount: record.restartCount,
        heartbeatAt: record.heartbeatAt
      }])));
    }).catch((error) => {
      if (active) setBotRegistryError(error instanceof Error ? error.message : 'Persistent bot records could not be loaded.');
    });
    return () => { active = false; };
  }, [role, strategies]);

  useEffect(() => { void refreshJobDiagnostics(); void refreshSchedulerReadiness(); }, [role]);
  useEffect(() => { if (role === 'OWNER') void refreshFleetDiagnostics(); else setFleetDiagnostics(null); }, [role]);
  useEffect(() => { if (role === 'OWNER') void refreshLifecycleEvents(); else setLifecycleEvents(null); }, [role]);
  useEffect(() => { if (role === 'OWNER' && activeReportStrategyId) void refreshBacktestReports(); else setBacktestReports(null); }, [role, activeReportStrategyId]);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300">BOT TRADING</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">DEMO FIRST</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">cTrader Bot System</h1>
        <p className="max-w-3xl text-sm leading-6 text-slate-500 dark:text-slate-400">The dedicated cTrader control center for account authorization, market connectivity, independent strategy bots, protected execution and broker-confirmed analytics.</p>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-sm font-bold text-slate-900 dark:text-white">Staged bot-job diagnostics</h2><p className="text-xs text-slate-500 dark:text-slate-400">Owner can cancel pending staged records; diagnostics never dispatch jobs. Expired and cancelled records remain stored.</p></div>
          <button type="button" onClick={() => void refreshJobDiagnostics()} disabled={jobDiagnosticsLoading} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-600">{jobDiagnosticsLoading ? "Refreshing…" : "Refresh diagnostics"}</button>
        </div>
        {jobDiagnosticsError && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{jobDiagnosticsError}</p>}
        {jobDiagnostics && <><div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[["Total", jobDiagnostics.total], ["Pending", jobDiagnostics.pendingStaged], ["Expired", jobDiagnostics.expiredStaged], ["Cancelled", jobDiagnostics.cancelledStaged], ["Invalid", jobDiagnostics.invalidRecords]].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><p className="text-[10px] text-slate-500">{label}</p><b className="text-lg">{value}</b></div>)}
        </div><p className="text-[10px] text-slate-500">Read-only diagnostics · Worker runtime disabled · Trade execution disabled{jobDiagnostics.truncated ? " · Latest 100 records shown" : ""}</p>
        {jobCancellationError && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{jobCancellationError}</p>}
        {jobDiagnostics.jobs.slice(0, 8).map((job, index) => <div key={job.jobId ?? index} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-700">
          <div className="min-w-0"><span className="font-mono">{job.jobId ?? "Unknown job ID"}</span><p className="mt-1 text-[10px] text-slate-500">{(job.kind || 'UNKNOWN').replaceAll('_', ' ')} · {job.state.replaceAll('_', ' ')} · Lease: {job.leaseState} · Fence: {job.leaseGeneration} · Attempts: {job.attemptCount}/3{job.leaseRecoverable ? ' · Recovery review eligible' : ''}</p>{job.reason && <p className="mt-1 text-[10px] text-slate-500">{job.reason}</p>}</div>
          {role === 'OWNER' && (job.state === 'PENDING_STAGED' || job.state === 'EXPIRED_STAGED') && job.strategyId && job.jobId && <button type="button" onClick={() => void handleCancelBotJob(job.strategyId!, job.jobId!)} disabled={cancellingJobId === job.jobId} className="rounded-lg border border-rose-500 px-2 py-1 text-[10px] font-semibold text-rose-700 disabled:opacity-50 dark:text-rose-300">{cancellingJobId === job.jobId ? 'Cancelling…' : 'Cancel staged job'}</button>}
        </div>)}
        {jobDiagnostics.jobs.length === 0 && <p className="text-xs text-slate-500">No durable job records are currently stored.</p>}
        <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
          <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">Durable outcome history</h3>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[["Outcomes", jobDiagnostics.outcomes.total], ["Succeeded", jobDiagnostics.outcomes.succeeded], ["Failed", jobDiagnostics.outcomes.failed], ["Invalid", jobDiagnostics.outcomes.invalid]].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800"><p className="text-[10px] text-slate-500">{label}</p><b className="text-base">{value}</b></div>)}
          </div>
          <p className="mt-2 text-[10px] text-slate-500">Append-only audit · Read-only view · No worker or completion writes enabled{jobDiagnostics.outcomes.truncated ? " · Latest 50 outcomes shown" : ""}</p>
          <div className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <h4 className="text-xs font-semibold">Outcome reconciliation</h4>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[["Historical", jobDiagnostics.reconciliation.consistentHistorical], ["Review", jobDiagnostics.reconciliation.pendingReview], ["Inconsistent", jobDiagnostics.reconciliation.inconsistent], ["Unverified", jobDiagnostics.reconciliation.unverified]].map(([label, value]) => <div key={label} className="rounded bg-slate-50 p-2 dark:bg-slate-800"><p className="text-[10px] text-slate-500">{label}</p><b className="text-sm">{value}</b></div>)}
            </div>
            <p className="mt-2 text-[10px] text-slate-500">Sampled reconciliation only · Not a complete ledger verification · No job state changes</p>
            <div className="mt-2 space-y-1">
              {jobDiagnostics.reconciliation.records.slice(0, 5).map((item, index) => <p key={`${item.jobId ?? index}-${item.leaseGeneration ?? 0}`} className="text-[10px]"><span className="font-mono">{item.jobId ?? "Unknown job"}</span> · {item.state.replaceAll('_', ' ')}{item.reason ? ` — ${item.reason}` : ""}</p>)}
              {jobDiagnostics.reconciliation.records.length === 0 && <p className="text-[10px] text-slate-500">No outcomes to reconcile.</p>}
            </div>
          </div>
          <div className="mt-2 space-y-2">
            {jobDiagnostics.outcomes.records.slice(0, 5).map((outcome, index) => <div key={`${outcome.jobId ?? index}-${outcome.leaseGeneration ?? 0}`} className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-700">
              <span className="font-mono">{outcome.jobId ?? "Unknown job ID"}</span>
              <p className="mt-1 text-[10px] text-slate-500">{outcome.state === 'VALID' ? `${outcome.outcomeStatus} · ${outcome.resultCode}` : 'Invalid outcome record'} · Fence: {outcome.leaseGeneration ?? '—'} · Attempt: {outcome.attemptCount ?? '—'}{outcome.completedAtUtc ? ` · ${new Date(outcome.completedAtUtc).toLocaleString()}` : ''}</p>
              {outcome.reason && <p className="mt-1 text-[10px] text-rose-600">{outcome.reason}</p>}
            </div>)}
            {jobDiagnostics.outcomes.records.length === 0 && <p className="text-xs text-slate-500">No outcome records have been stored.</p>}
          </div>
        </div></>}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-sm font-bold text-slate-900 dark:text-white">Bot scheduler readiness</h2><p className="text-xs text-slate-500 dark:text-slate-400">Per-bot safety gates only. No schedules or jobs are started.</p></div>
          <button type="button" onClick={() => void refreshSchedulerReadiness()} disabled={schedulerReadinessLoading} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-600">{schedulerReadinessLoading ? "Checking…" : "Refresh readiness"}</button>
        </div>
        {schedulerReadinessError && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{schedulerReadinessError}</p>}
        {schedulerReadiness && <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><p className="text-[10px] text-slate-500">Bots assessed</p><b className="text-lg">{schedulerReadiness.count}</b></div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><p className="text-[10px] text-slate-500">Eligible</p><b className="text-lg">{schedulerReadiness.eligibleCount}</b></div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><p className="text-[10px] text-slate-500">Runtime</p><b className="text-sm">Disabled</b></div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><p className="text-[10px] text-slate-500">Execution</p><b className="text-sm">Disabled</b></div>
          </div>
          {schedulerReadiness.bots.map((bot) => <div key={bot.botId} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-xs">{bot.botId}</span><span className="rounded-md bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">{bot.status}</span></div>
            <p className="text-[10px] text-slate-500">Worker {bot.workerHealth.toLowerCase()} · {bot.pendingStagedJobs} pending staged · {bot.expiredStagedJobs} expired staged</p>
            <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-300">{bot.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
          </div>)}
          {schedulerReadiness.bots.length === 0 && <p className="text-xs text-slate-500">No registered bots are available for assessment yet.</p>}
          <p className="text-[10px] text-slate-500">Read-only assessment · Scheduler disabled · Worker runtime disabled · DEMO/REAL order execution disabled</p>
        </>}
      </section>
      {role === 'OWNER' && <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-sm font-bold text-slate-900 dark:text-white">Independent bot fleet health</h2><p className="text-xs text-slate-500 dark:text-slate-400">Owner-wide, database-backed diagnostics across registered bots and their staged jobs.</p></div>
          <button type="button" onClick={() => void refreshFleetDiagnostics()} disabled={fleetDiagnosticsLoading} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-600">{fleetDiagnosticsLoading ? 'Scanning…' : 'Refresh fleet'}</button>
        </div>
        {fleetDiagnosticsError && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{fleetDiagnosticsError}</p>}
        {fleetDiagnostics && <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Bots', fleetDiagnostics.totalBots],
              ['Healthy', fleetDiagnostics.healthyWorkers],
              ['Dormant', fleetDiagnostics.dormantWorkers],
              ['Paused / stale', fleetDiagnostics.pausedWorkers + fleetDiagnostics.staleWorkers],
              ['Pending jobs', fleetDiagnostics.pendingStagedJobs],
              ['Expired jobs', fleetDiagnostics.expiredStagedJobs],
              ['Cancelled jobs', fleetDiagnostics.cancelledStagedJobs],
              ['Active leases', fleetDiagnostics.activeLeases],
              ['Expired leases', fleetDiagnostics.expiredLeases],
              ['Recovery review', fleetDiagnostics.recoverableLeases],
              ['Invalid jobs', fleetDiagnostics.invalidJobs]
            ].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><p className="text-[10px] text-slate-500">{label}</p><b className="text-lg">{value}</b></div>)}
          </div>
          <div className="space-y-2">
            {fleetDiagnostics.bots.map((bot, index) => <div key={bot.botId || bot.strategyId || index} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-xs">{bot.botId || 'Invalid bot identity'}</span><span className="text-[10px] font-bold">{bot.workerHealth}</span></div>
              <p className="mt-1 text-[10px] text-slate-500">{bot.pendingStagedJobs} pending · {bot.expiredStagedJobs} expired · {bot.cancelledStagedJobs} cancelled · {bot.activeLeases} active leases · {bot.expiredLeases} expired leases · {bot.invalidJobs} invalid jobs</p>
              {bot.blockers.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4 text-[10px] text-amber-800 dark:text-amber-200">{bot.blockers.map((blocker, i) => <li key={i}>{blocker}</li>)}</ul>}
            </div>)}
          </div>
          {fleetDiagnostics.blockers.length > 0 && <ul className="list-disc space-y-1 pl-4 text-[10px] text-amber-800 dark:text-amber-200">{fleetDiagnostics.blockers.slice(0, 12).map((blocker, i) => <li key={i}>{blocker}</li>)}</ul>}
          {fleetDiagnostics.truncated && <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">Fleet exceeds the diagnostic page limit. Results are blocked until the dataset is reviewed in smaller bounded pages.</p>}
          <p className="text-[10px] text-slate-500">Read-only database scan · Scheduler disabled · Worker runtime disabled · Backtesting disabled · Broker execution disabled</p>
        </>}
      </section>}
      {role === 'OWNER' && <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-sm font-bold text-slate-900 dark:text-white">Bot lifecycle audit history</h2><p className="text-xs text-slate-500 dark:text-slate-400">Append-only record of strategy saves, snapshot approvals and owner pause/stop/draft lifecycle actions.</p></div>
          <button type="button" onClick={() => void refreshLifecycleEvents()} disabled={lifecycleEventsLoading} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-600">{lifecycleEventsLoading ? 'Loading…' : 'Refresh history'}</button>
        </div>
        {lifecycleEventsError && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{lifecycleEventsError}</p>}
        {lifecycleEvents && <>
          {lifecycleEvents.events.length === 0 ? <p className="text-xs text-slate-500">No lifecycle events have been recorded yet.</p> :
            <div className="space-y-2">{lifecycleEvents.events.map((event) => <div key={event.eventId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div><p className="text-xs font-semibold">{event.eventType.replaceAll('_', ' ')}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{event.botId} · {event.lifecycleState}</p>{typeof event.metadata.action === 'string' && <p className="mt-1 text-[10px] text-slate-500">Action: {event.metadata.action.replaceAll('_', ' ')}{typeof event.metadata.previousState === 'string' ? ' · From ' + event.metadata.previousState : ''}</p>}{typeof event.metadata.snapshotId === 'string' && <p className="mt-1 font-mono text-[10px] text-slate-500">Snapshot {event.metadata.snapshotId.slice(0, 16)}…</p>}</div>
              <time className="text-[10px] text-slate-500">{new Date(event.occurredAt).toLocaleString()}</time>
            </div>)}</div>}
          <p className="text-[10px] text-slate-500">Owner-scoped · Read-only · {lifecycleEvents.count} recent events{lifecycleEvents.truncated ? ' · More events available' : ''} · Backtesting and execution disabled</p>
        </>}
      </section>}

      {role === 'OWNER' && <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-sm font-bold text-slate-900 dark:text-white">Persistent backtest report history</h2><p className="text-xs text-slate-500 dark:text-slate-400">Immutable, owner-scoped reports tied to an exact approved strategy snapshot.</p></div>
          <button type="button" onClick={() => void refreshBacktestReports()} disabled={backtestReportsLoading || !activeReportStrategyId} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-600">{backtestReportsLoading ? 'Loading…' : 'Refresh reports'}</button>
        </div>
        <select aria-label="Strategy report history" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" value={activeReportStrategyId} onChange={(event) => setReportStrategyId(event.target.value)} disabled={strategies.length === 0}>
          {strategies.map((strategy) => <option key={strategy.id} value={strategy.id}>{strategy.name} · {strategy.instrument}</option>)}
        </select>
        {backtestReportsError && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{backtestReportsError}</p>}
        {backtestReports && <>
          {backtestReports.reports.length === 0
            ? <p className="text-xs text-slate-500">No completed reports are stored for this strategy yet. The current backtest endpoint remains preflight-only; no simulation is started from this screen.</p>
            : <div className="space-y-2">{backtestReports.reports.map((report) => <div key={report.runId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <div><p className="text-xs font-semibold">{report.symbol} · {report.timeframe} · {report.environment}</p><p className="mt-1 font-mono text-[10px] text-slate-500">Run #{report.runId} · Snapshot {report.snapshotId.slice(0, 16)}…</p><p className="mt-1 text-[10px] text-slate-500">Initial capital {report.initialCapital.toLocaleString()} {report.accountCurrency}</p></div>
                <time className="text-[10px] text-slate-500">{new Date(report.createdAtUtc).toLocaleString()}</time>
              </div>)}</div>}
          <p className="text-[10px] text-slate-500">Owner-scoped · Read-only · {backtestReports.count} reports{backtestReports.truncated ? ' · More reports available' : ''} · Simulation, backtesting and execution gates remain disabled</p>
        </>}
      </section>}
      <CTraderConnectionCard role={role} />

      <CTraderMarketChart role={role} />

      <section className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
        <div className="flex items-start gap-3">
          <RadioTower className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200">Read-only market data is not bot execution</h2>
            <p className="text-xs leading-5 text-amber-800 dark:text-amber-300">cTrader OAuth, DEMO and REAL account discovery, broker symbol lookup, historical candles, account-scoped live quote streaming and raw broker deal history are available in read-only mode. Feed reliability is being verified. Level II depth, persistent bot workers, fully netted after-conversion analytics, persistent bot workers and order execution are not enabled. Existing broker deals without an exact ALG-BOT opening label remain unattributed. No bot can place orders from this stage.</p>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">System implementation status</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Each stage must be verified before the next stage can use it.</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300"><Activity className="h-3 w-3" /> Readiness map</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stages.map(({ title, detail, state, icon: Icon }) => (
            <article key={title} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D]">
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"><Icon className="h-4 w-4" /></span>
                <span className={`rounded-full px-2 py-1 text-[9px] font-bold tracking-wide ${state === 'AVAILABLE' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : state === 'NEXT BUILD' ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{state}</span>
              </div>
              <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{detail}</p>
            </article>
          ))}
        </div>
      </section>


      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#26364B] dark:bg-[#111C2D] space-y-4">
        <div className="flex items-start gap-3">
          <BrainCircuit className="mt-0.5 h-5 w-5 text-sky-600 dark:text-sky-300" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Autonomous Market Research Lab</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Research and autonomous learning are planned, not running. No strategy is currently being learned or traded automatically. DEMO execution will remain disabled until the strategy, risk controls, persistent worker and broker confirmations are implemented and approved.</p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[
            ['Volume profile', 'Candle-volume allocation, POC, value-area high/low', 'ENGINE BUILT'],
            ['SMC & liquidity', 'Swing highs/lows, BOS, CHoCH, FVG and equal-level pools', 'ENGINE BUILT'],
            ['Order flow', 'Bid/ask delta, footprint, absorption and exhaustion', 'NEEDS TICK DATA'],
            ['Market depth', 'Level II liquidity and depth changes', 'NEEDS DEPTH FEED'],
            ['Research loop', 'Hypothesis generation, out-of-sample testing and drift checks', 'NEXT BUILD'],
            ['DEMO bot runtime', 'Independent workers, durable state and broker-confirmed orders', 'LOCKED PENDING BUILD']
          ].map(([name, detail, state]) => (
            <div key={name} className="rounded-xl border border-slate-200 p-3 dark:border-[#26364B]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">{name}</h3>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{state}</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{detail}</p>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
          Data integrity: cTrader candle volume may be tick volume, not centralized exchange volume. The live quote stream is implemented but must be verified against the selected broker account. ALGONEX does not invent bid/ask delta or Level II data. Persistent bot workers and order execution are not connected yet.
        </div>
      </section>


      <section className="space-y-3">
        <div><h2 className="text-base font-bold text-slate-900 dark:text-white">Strategy-specific bot settings</h2><p className="text-xs text-slate-500 dark:text-slate-400">Configure risk, launch timeframe and TP/SL separately for each strategy. Broker-confirmed performance is shown in the cTrader connection panel above.</p></div>
        {botRegistryError && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">Persistent bot registry unavailable: {botRegistryError}. Displayed identities are local estimates until the server registry reconnects.</p>}
        {strategies.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">Create a strategy first; its individual bot controls will appear here.</p> : <div className="space-y-4">{strategies.map((strategy) => <StrategyBotConfigCard key={strategy.id} strategy={strategy} role={role} botRecord={botRecords[strategy.id]} onSave={updateStrategyBotSettings} onControl={handleBotControl} onStageJob={handleStageBotJob}/>)}</div>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D]">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Execution safety rules</h2>
        <ul className="mt-3 grid gap-2 text-xs leading-5 text-slate-600 dark:text-slate-300 sm:grid-cols-2">
          <li>• DEMO account selection is mandatory for initial bot validation; REAL account data remains read-only.</li>
          <li>• REAL accounts and REAL order routes remain locked.</li>
          <li>• Bots may only execute the exact strategy rules you approve.</li>
          <li>• Risk checks and emergency-stop validation precede every order.</li>
          <li>• No chart, price or performance metric may be fabricated.</li>
          <li>• AI recommendations cannot silently rewrite a saved strategy.</li>
        </ul>
      </section>
    </div>
  );
};
