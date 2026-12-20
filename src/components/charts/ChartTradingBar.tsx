import React, { useState } from 'react';
import { ShieldAlert, Zap, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { mt5Client, type MT5AccountMode } from '../../lib/mt5Client';

interface ChartTradingBarProps {
  symbol: string;
  bid: number;
  ask: number;
  decimals: number;
  adapterId: string | null;
  accountId: string | null;
  accountLabel: string;
  environment: MT5AccountMode;
  balance: number;
  realUnlocked: boolean;
  emergencyStop: boolean;
  maxRiskCeilingPct: number;
  roleKey: 'TRADER' | 'OWNER';
  isLiveConnected: boolean;
}

interface PendingPreview {
  side: 'BUY' | 'SELL';
  price: number;
  volume: number;
  stopLoss?: number;
  takeProfit?: number;
  estimatedRiskAmount: number | null;
  estimatedRiskPct: number | null;
}

export const ChartTradingBar: React.FC<ChartTradingBarProps> = ({
  symbol,
  bid,
  ask,
  decimals,
  adapterId,
  accountId,
  accountLabel,
  environment,
  balance,
  realUnlocked,
  emergencyStop,
  maxRiskCeilingPct,
  roleKey,
  isLiveConnected,
}) => {
  const [volumeStr, setVolumeStr] = useState('0.10');
  const [slStr, setSlStr] = useState('');
  const [tpStr, setTpStr] = useState('');
  const [oneClickEnabled, setOneClickEnabled] = useState(false); // Strictly OFF by default
  const [showOneClickModal, setShowOneClickModal] = useState(false);
  const [previewOrder, setPreviewOrder] = useState<PendingPreview | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err' | 'warn'; message: string } | null>(null);

  const parseOptionalPositive = (v: string): number | undefined => {
    const trimmed = v.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };

  const buildOrderPreview = (side: 'BUY' | 'SELL'): PendingPreview | null => {
    const volume = Number(volumeStr);
    if (!Number.isFinite(volume) || volume <= 0 || volume > 1000) {
      setFeedback({ tone: 'err', message: 'Enter a valid lot size between 0.01 and 1000.' });
      return null;
    }

    const price = side === 'BUY' ? ask : bid;
    const stopLoss = parseOptionalPositive(slStr);
    const takeProfit = parseOptionalPositive(tpStr);

    if (stopLoss !== undefined) {
      if (side === 'BUY' && stopLoss >= price) {
        setFeedback({ tone: 'err', message: 'BUY Stop Loss must be below the Ask price.' });
        return null;
      }
      if (side === 'SELL' && stopLoss <= price) {
        setFeedback({ tone: 'err', message: 'SELL Stop Loss must be above the Bid price.' });
        return null;
      }
    }

    if (takeProfit !== undefined) {
      if (side === 'BUY' && takeProfit <= price) {
        setFeedback({ tone: 'err', message: 'BUY Take Profit must be above the Ask price.' });
        return null;
      }
      if (side === 'SELL' && takeProfit >= price) {
        setFeedback({ tone: 'err', message: 'SELL Take Profit must be below the Bid price.' });
        return null;
      }
    }

    // Approximate risk estimate in quote terms (server performs authoritative contract-size check)
    let estimatedRiskAmount: number | null = null;
    let estimatedRiskPct: number | null = null;
    if (stopLoss !== undefined) {
      const dist = Math.abs(price - stopLoss);
      const roughContract = symbol.includes('XAU') ? 100 : symbol.includes('BTC') || symbol.includes('US30') ? 1 : 100000;
      estimatedRiskAmount = dist * roughContract * volume;
      if (balance > 0) {
        estimatedRiskPct = (estimatedRiskAmount / balance) * 100;
      }
    }

    return { side, price, volume, stopLoss, takeProfit, estimatedRiskAmount, estimatedRiskPct };
  };

  const executeOrder = async (order: PendingPreview) => {
    if (emergencyStop) {
      setFeedback({ tone: 'err', message: 'Emergency Stop is active. All order routing is blocked.' });
      return;
    }
    if (environment === 'REAL' && !realUnlocked) {
      setFeedback({ tone: 'err', message: 'REAL environment is locked. Unlock REAL mode with explicit confirmation first.' });
      return;
    }
    if (!isLiveConnected || !accountId || !adapterId) {
      setFeedback({
        tone: 'warn',
        message: 'Disconnected — Pair an MT5 or MT4 terminal in Broker Connections before submitting orders.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const idempotencyKey = `chart-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const res = await mt5Client.submitUniversalCommand(
        {
          adapterId,
          accountId,
          idempotencyKey,
          requestedEnvironment: environment,
          action: 'PLACE_MARKET_ORDER',
          nativeSymbol: symbol,
          side: order.side,
          volume: order.volume,
          stopLoss: order.stopLoss,
          takeProfit: order.takeProfit,
          comment: 'CABNEXA Chart Terminal',
        },
        roleKey
      );
      if (res.state === 'REJECTED') {
        setFeedback({
          tone: 'err',
          message: res.rejectionReason || res.brokerMessage || 'Order rejected by server risk engine.',
        });
      } else {
        setFeedback({
          tone: 'ok',
          message: `${order.side} ${order.volume.toFixed(2)} ${symbol} queued (${res.state}).`,
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'err',
        message: err instanceof Error ? err.message : 'Unable to submit order to Universal Broker Gateway.',
      });
    } finally {
      setSubmitting(false);
      setPreviewOrder(null);
    }
  };

  const handleClickSide = (side: 'BUY' | 'SELL') => {
    setFeedback(null);
    const preview = buildOrderPreview(side);
    if (!preview) return;
    if (oneClickEnabled) {
      void executeOrder(preview);
    } else {
      setPreviewOrder(preview);
    }
  };

  const handleToggleOneClick = () => {
    if (oneClickEnabled) {
      setOneClickEnabled(false);
    } else {
      setShowOneClickModal(true);
    }
  };

  const blocked = emergencyStop || (environment === 'REAL' && !realUnlocked);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-[#E2E8F0] dark:border-[#1C293B] bg-[#F8FAFC] dark:bg-[#0F172A] text-xs">
        {/* Sell Button */}
        <button
          type="button"
          disabled={submitting || blocked}
          onClick={() => handleClickSide('SELL')}
          className="h-8 px-3 rounded bg-[#EF4444] hover:bg-red-600 disabled:opacity-50 text-white font-semibold flex items-center gap-2 transition-colors tabular-nums"
        >
          <span className="text-[10px] uppercase tracking-wider opacity-90">Sell</span>
          <span className="font-mono text-xs">{bid.toFixed(decimals)}</span>
        </button>

        {/* Lot Size */}
        <label className="flex items-center gap-1 text-[#475569] dark:text-[#94A3B8]">
          <span className="text-[10px] uppercase font-semibold">Lots</span>
          <input
            type="number"
            min={0.01}
            max={1000}
            step={0.01}
            value={volumeStr}
            onChange={(e) => setVolumeStr(e.target.value)}
            aria-label="Order lot size"
            className="w-16 h-8 px-1.5 rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] text-[#0F172A] dark:text-white font-mono text-xs tabular-nums text-center"
          />
        </label>

        {/* Buy Button */}
        <button
          type="button"
          disabled={submitting || blocked}
          onClick={() => handleClickSide('BUY')}
          className="h-8 px-3 rounded bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-white font-semibold flex items-center gap-2 transition-colors tabular-nums"
        >
          <span className="text-[10px] uppercase tracking-wider opacity-90">Buy</span>
          <span className="font-mono text-xs">{ask.toFixed(decimals)}</span>
        </button>

        <div className="h-5 w-px bg-[#E2E8F0] dark:bg-[#1C293B] mx-0.5 hidden sm:block" />

        {/* SL / TP */}
        <label className="flex items-center gap-1 text-[#475569] dark:text-[#94A3B8]">
          <span className="text-[10px] uppercase font-semibold">SL</span>
          <input
            type="number"
            step="any"
            placeholder="Optional"
            value={slStr}
            onChange={(e) => setSlStr(e.target.value)}
            aria-label="Stop Loss price"
            className="w-24 h-8 px-2 rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] text-[#0F172A] dark:text-white font-mono text-xs tabular-nums"
          />
        </label>

        <label className="flex items-center gap-1 text-[#475569] dark:text-[#94A3B8]">
          <span className="text-[10px] uppercase font-semibold">TP</span>
          <input
            type="number"
            step="any"
            placeholder="Optional"
            value={tpStr}
            onChange={(e) => setTpStr(e.target.value)}
            aria-label="Take Profit price"
            className="w-24 h-8 px-2 rounded border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] text-[#0F172A] dark:text-white font-mono text-xs tabular-nums"
          />
        </label>

        {/* One-Click toggle */}
        <button
          type="button"
          onClick={handleToggleOneClick}
          aria-pressed={oneClickEnabled}
          className={`h-8 px-2.5 rounded border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
            oneClickEnabled
              ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40'
              : 'border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
          }`}
          title="One-Click Trading only skips the final preview dialog. Server risk checks, REAL lock, and Emergency Stop always remain enforced."
        >
          <Zap className="w-3.5 h-3.5" />
          <span>1-Click: {oneClickEnabled ? 'ON' : 'OFF'}</span>
        </button>

        {/* Account & Env status */}
        <div className="ml-auto flex items-center gap-2 text-[11px] text-[#475569] dark:text-[#94A3B8]">
          <span className="hidden md:inline truncate max-w-[160px] font-mono">{accountLabel}</span>
          <span
            className={`px-1.5 py-0.5 rounded font-semibold text-[10px] ${
              environment === 'REAL'
                ? 'bg-red-50 text-[#EF4444] dark:bg-red-500/15 dark:text-red-400'
                : 'bg-emerald-50 text-[#059669] dark:bg-emerald-500/15 dark:text-[#10B981]'
            }`}
          >
            {environment}
          </span>
        </div>
      </div>

      {/* Inline feedback banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 px-3 py-1.5 text-xs border-b ${
            feedback.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-300'
              : feedback.tone === 'warn'
              ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-500/10 dark:border-amber-500/30 dark:text-amber-300'
              : 'bg-red-50 border-red-200 text-red-800 dark:bg-red-500/10 dark:border-red-500/30 dark:text-red-300'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {feedback.tone === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss order message"
            className="p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* One-Click Confirmation Modal */}
      {showOneClickModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Enable One-Click Trading?
                </h3>
                <p className="text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
                  Enabling One-Click Trading skips the final order-preview confirmation dialog when you click Buy or Sell.
                  It <strong className="text-[#0F172A] dark:text-white">never</strong> bypasses the server-side risk engine, the{' '}
                  {maxRiskCeilingPct.toFixed(1)}% risk ceiling, REAL mode lock, duplicate protection, or Emergency Stop.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowOneClickModal(false)}
                className="h-8 px-3 rounded border border-[#E2E8F0] dark:border-[#2A3B52] text-xs font-medium text-[#475569] dark:text-[#94A3B8]"
              >
                Keep OFF
              </button>
              <button
                type="button"
                onClick={() => {
                  setOneClickEnabled(true);
                  setShowOneClickModal(false);
                }}
                className="h-8 px-3 rounded bg-amber-600 hover:bg-amber-700 text-xs font-semibold text-white"
              >
                Enable One-Click
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Order Preview Confirmation Modal */}
      {previewOrder && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-lg border border-[#E2E8F0] dark:border-[#2A3B52] bg-white dark:bg-[#151F30] p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                Confirm Market Order
              </h3>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                  previewOrder.side === 'BUY'
                    ? 'bg-emerald-50 text-[#059669] dark:bg-emerald-500/15 dark:text-[#10B981]'
                    : 'bg-red-50 text-[#EF4444] dark:bg-red-500/15 dark:text-red-400'
                }`}
              >
                {previewOrder.side} {symbol}
              </span>
            </div>

            <div className="space-y-1.5 text-xs border-y border-[#E2E8F0] dark:border-[#1C293B] py-3 font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans text-[#64748B] dark:text-[#94A3B8]">Account / Env</span>
                <span className="text-[#0F172A] dark:text-white">{accountLabel} · {environment}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-[#64748B] dark:text-[#94A3B8]">Volume (Lots)</span>
                <span className="text-[#0F172A] dark:text-white">{previewOrder.volume.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-[#64748B] dark:text-[#94A3B8]">Est. Price</span>
                <span className="text-[#0F172A] dark:text-white">{previewOrder.price.toFixed(decimals)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-[#64748B] dark:text-[#94A3B8]">Stop Loss / TP</span>
                <span className="text-[#0F172A] dark:text-white">
                  {previewOrder.stopLoss ? previewOrder.stopLoss.toFixed(decimals) : 'None'} /{' '}
                  {previewOrder.takeProfit ? previewOrder.takeProfit.toFixed(decimals) : 'None'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-[#64748B] dark:text-[#94A3B8]">Est. Risk</span>
                <span className="text-[#0F172A] dark:text-white">
                  {previewOrder.estimatedRiskAmount !== null
                    ? `$${previewOrder.estimatedRiskAmount.toFixed(2)}${
                        previewOrder.estimatedRiskPct !== null ? ` (${previewOrder.estimatedRiskPct.toFixed(2)}%)` : ''
                      }`
                    : 'No SL set'}
                </span>
              </div>
            </div>

            {!isLiveConnected && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 p-2 rounded border border-amber-200 dark:border-amber-500/30">
                No authenticated terminal is currently connected. Submitting will return a disconnection notice without simulating a fill.
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewOrder(null)}
                className="h-8 px-3 rounded border border-[#E2E8F0] dark:border-[#2A3B52] text-xs font-medium text-[#475569] dark:text-[#94A3B8]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void executeOrder(previewOrder)}
                className={`h-8 px-4 rounded text-xs font-semibold text-white disabled:opacity-50 ${
                  previewOrder.side === 'BUY' ? 'bg-[#10B981] hover:bg-[#059669]' : 'bg-[#EF4444] hover:bg-red-600'
                }`}
              >
                {submitting ? 'Routing…' : `Submit ${previewOrder.side}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
