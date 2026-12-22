import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { mt5Client } from '../../lib/mt5Client';
import { Card, InlineBanner, PageHeader } from '../ui';
import { LiveNewsMarquee } from '../LiveNewsMarquee';
import { ForexSessionStrip } from '../ForexSessionStrip';

const CHART_INSTRUMENTS = [
  { symbol: 'FX:EURUSD', label: 'EURUSD · Euro / US Dollar' },
  { symbol: 'FX:GBPUSD', label: 'GBPUSD · Pound / US Dollar' },
  { symbol: 'FX:USDJPY', label: 'USDJPY · US Dollar / Yen' },
  { symbol: 'FX:AUDUSD', label: 'AUDUSD · Australian Dollar / US Dollar' },
  { symbol: 'FX:USDCAD', label: 'USDCAD · US Dollar / Canadian Dollar' },
  { symbol: 'FX:EURJPY', label: 'EURJPY · Euro / Yen' },
  { symbol: 'OANDA:XAUUSD', label: 'XAUUSD · Gold' },
  { symbol: 'OANDA:XAGUSD', label: 'XAGUSD · Silver' },
  { symbol: 'TVC:USOIL', label: 'WTI · Crude Oil' },
  { symbol: 'TVC:UKOIL', label: 'Brent · Crude Oil' },
  { symbol: 'BINANCE:BTCUSDT', label: 'BTCUSD · Bitcoin' },
  { symbol: 'BINANCE:ETHUSDT', label: 'ETHUSD · Ethereum' },
  { symbol: 'TVC:US30', label: 'US30 · Dow Jones' }
];

const TIMEFRAMES = [
  { label: 'M1', value: '1' }, { label: 'M5', value: '5' },
  { label: 'M15', value: '15' }, { label: 'M30', value: '30' },
  { label: 'H1', value: '60' }, { label: 'H4', value: '240' },
  { label: 'D1', value: 'D' }, { label: 'W1', value: 'W' }
];

const chartSymbolFor = (symbol: string) => {
  const normalized = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.includes('XAU')) return 'OANDA:XAUUSD';
  if (normalized.includes('XAG')) return 'OANDA:XAGUSD';
  if (normalized.includes('BTC')) return 'BINANCE:BTCUSDT';
  if (normalized.includes('ETH')) return 'BINANCE:ETHUSDT';
  if (normalized.includes('US30') || normalized.includes('DJI')) return 'TVC:US30';
  if (normalized.includes('USOIL') || normalized.includes('WTI')) return 'TVC:USOIL';
  if (normalized.includes('UKOIL') || normalized.includes('BRENT')) return 'TVC:UKOIL';
  const fx = normalized.match(/[A-Z]{6}/)?.[0];
  return fx ? `FX:${fx}` : 'FX:EURUSD';
};

export const LiveTradingView: React.FC = () => {
  const {
    theme, account, environment, realUnlocked, mt5Snapshot, mt5FeedLive,
    riskSettings, refreshMt5Snapshot
  } = useTrading();
  const isDark = theme === 'dark';
  const [chartSymbol, setChartSymbol] = useState('FX:EURUSD');
  const [timeframe, setTimeframe] = useState('15');
  const [selectedBrokerSymbol, setSelectedBrokerSymbol] = useState('');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [volume, setVolume] = useState('0.01');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [commandMessage, setCommandMessage] = useState('');
  const [commandError, setCommandError] = useState('');
  const [isChartFullscreen, setIsChartFullscreen] = useState(false);
  const chartPanelRef = useRef<HTMLDivElement>(null);

  const selectedAccount = useMemo(
    () => environment === 'REAL' && !realUnlocked
      ? null
      : mt5Snapshot?.accounts.find((item) => item.accountMode === environment) || null,
    [mt5Snapshot, environment, realUnlocked]
  );
  const terminal = useMemo(
    () => selectedAccount
      ? mt5Snapshot?.connections.find((item) => item.terminalId === selectedAccount.terminalId) || null
      : null,
    [mt5Snapshot, selectedAccount]
  );
  const brokerSymbols = useMemo(
    () => selectedAccount
      ? (mt5Snapshot?.symbols || []).filter((item) => item.accountId === selectedAccount.accountId)
      : [],
    [mt5Snapshot, selectedAccount]
  );
  const selectedSpec = brokerSymbols.find((item) => item.symbol === selectedBrokerSymbol) || null;

  useEffect(() => {
    if (brokerSymbols.length && !brokerSymbols.some((item) => item.symbol === selectedBrokerSymbol)) {
      setSelectedBrokerSymbol(brokerSymbols[0].symbol);
      setChartSymbol(chartSymbolFor(brokerSymbols[0].symbol));
    }
  }, [brokerSymbols, selectedBrokerSymbol]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsChartFullscreen(Boolean(document.fullscreenElement && chartPanelRef.current?.contains(document.fullscreenElement)));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleChartFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (chartPanelRef.current?.requestFullscreen) {
        await chartPanelRef.current.requestFullscreen();
      }
    } catch (error) {
      setCommandError(error instanceof Error ? `Fullscreen unavailable: ${error.message}` : 'Fullscreen is not supported by this browser.');
    }
  };

  const chartUrl = useMemo(() => {
    const params = new URLSearchParams({
      symbol: chartSymbol,
      interval: timeframe,
      timezone: 'Etc/UTC',
      theme: isDark ? 'dark' : 'light',
      style: '1',
      locale: 'en',
      toolbarbg: isDark ? '0B1220' : 'FFFFFF',
      enable_publishing: 'false',
      hide_top_toolbar: 'false',
      hide_side_toolbar: 'false',
      allow_symbol_change: 'true',
      save_image: 'false',
      details: 'true',
      hotlist: 'false',
      calendar: 'false',
      studies: 'MASimple@tv-basicstudies,RSI@tv-basicstudies,BB@tv-basicstudies,Volume@tv-basicstudies'
    });
    return `https://s.tradingview.com/widgetembed/?${params.toString()}`;
  }, [chartSymbol, timeframe, isDark]);

  const terminalReady = Boolean(
    mt5FeedLive &&
    selectedAccount &&
    terminal?.status === 'CONNECTED' &&
    terminal.terminalConnected &&
    terminal.tradeAllowed &&
    selectedAccount.tradeAllowed
  );
  const realLocked = environment === 'REAL' && !realUnlocked;
  const canSubmit = Boolean(
    terminalReady &&
    selectedSpec &&
    !riskSettings.emergencyStop &&
    !realLocked &&
    Number(volume) > 0 &&
    Number.isFinite(Number(volume)) &&
    Number(stopLoss) > 0 &&
    Number.isFinite(Number(stopLoss))
  );

  const submitOrder = async () => {
    if (!canSubmit || !selectedAccount || !selectedSpec) return;
    setSubmitting(true);
    setCommandError('');
    setCommandMessage('');
    try {
      const parsedVolume = Number(volume);
      const parsedSl = Number(stopLoss);
      const parsedTp = takeProfit.trim() ? Number(takeProfit) : undefined;
      if (parsedTp !== undefined && (!Number.isFinite(parsedTp) || parsedTp <= 0)) {
        throw new Error('Take Profit must be a valid positive price.');
      }
      if (side === 'BUY' && parsedSl >= selectedSpec.ask) {
        throw new Error('BUY Stop Loss must be below the current broker Ask.');
      }
      if (side === 'SELL' && parsedSl <= selectedSpec.bid) {
        throw new Error('SELL Stop Loss must be above the current broker Bid.');
      }
      if (parsedTp !== undefined && side === 'BUY' && parsedTp <= selectedSpec.ask) {
        throw new Error('BUY Take Profit must be above the current broker Ask.');
      }
      if (parsedTp !== undefined && side === 'SELL' && parsedTp >= selectedSpec.bid) {
        throw new Error('SELL Take Profit must be below the current broker Bid.');
      }
      const result = await mt5Client.createCommand({
        accountId: selectedAccount.accountId,
        idempotencyKey: crypto.randomUUID(),
        requestedEnvironment: environment,
        action: 'PLACE_MARKET_ORDER',
        symbol: selectedSpec.symbol,
        side,
        volume: parsedVolume,
        stopLoss: parsedSl,
        ...(parsedTp !== undefined ? { takeProfit: parsedTp } : {}),
        comment: 'CABNEXA Live Trading'
      });
      const state = String(result.state || 'CREATED');
      const reason = String(result.brokerMessage || result.riskEvaluation?.reason || '');
      if (state === 'REJECTED') {
        setCommandError(reason || 'The server risk engine rejected this order.');
      } else {
        setCommandMessage(`Command ${String(result.commandId || '')} · ${state}. Waiting for MT5 broker confirmation. This is not a fill confirmation.`);
        await refreshMt5Snapshot();
      }
    } catch (error) {
      setCommandError(error instanceof Error ? error.message : 'Order command could not be submitted.');
    } finally {
      setSubmitting(false);
    }
  };

  const chartOptions = brokerSymbols.length
    ? brokerSymbols.map((item) => ({ symbol: chartSymbolFor(item.symbol), value: item.symbol, label: item.symbol }))
    : CHART_INSTRUMENTS.map((item) => ({ symbol: item.symbol, value: item.symbol, label: item.label }));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Live Trading"
        description={`Broker account: ${account.login} · ${account.server} · ${environment} environment`}
      />

      <LiveNewsMarquee />
      <ForexSessionStrip />

      {riskSettings.emergencyStop && (
        <InlineBanner tone="danger" title="Emergency Stop is active">
          New entry orders are blocked. Existing broker positions remain visible for monitoring.
        </InlineBanner>
      )}
      {realLocked && (
        <InlineBanner tone="warning" title="REAL trading is locked">
          REAL order submission remains blocked until the account owner explicitly authorizes it.
        </InlineBanner>
      )}

      <div ref={chartPanelRef} className={isChartFullscreen ? 'fixed inset-0 z-[100] h-screen w-screen bg-white dark:bg-[#0B1220]' : ''}>
      <Card padding="none" className="overflow-hidden h-full">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#1C293B]">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Live Market Chart</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">TradingView external market feed · Analysis chart</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={toggleChartFullscreen}
              className="inline-flex items-center gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              aria-label={isChartFullscreen ? 'Exit full screen chart' : 'Open full screen chart'}>
              <span aria-hidden="true">{isChartFullscreen ? '⤢' : '⛶'}</span>
              {isChartFullscreen ? 'Exit Full Screen' : 'Full Screen'}
            </button>
            <select aria-label="Chart instrument" value={chartSymbol} onChange={(event) => setChartSymbol(event.target.value)}
              className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100">
              {chartOptions.map((item) => <option key={item.value} value={item.symbol}>{item.label}</option>)}
            </select>
            <div className="flex flex-wrap gap-1">
              {TIMEFRAMES.map((item) => (
                <button key={item.value} type="button" onClick={() => setTimeframe(item.value)}
                  className={`rounded px-2 py-2 text-[11px] font-semibold ${timeframe === item.value ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className={`${isChartFullscreen ? 'h-[calc(100vh-116px)]' : 'h-[440px] min-h-[320px]'} bg-white dark:bg-[#0B1220]`}>
          <iframe key={chartUrl} title={`TradingView chart for ${chartSymbol}`} src={chartUrl}
            className="h-full w-full border-0" allow="clipboard-write; fullscreen" loading="eager" />
        </div>
        <div className="px-4 py-2 border-t border-slate-200 dark:border-[#1C293B] text-[10px] text-slate-500 dark:text-slate-400">
          Chart prices are provided by TradingView and may be delayed. Order execution and risk checks use the authenticated MT5 broker feed, not the chart provider.
        </div>
      </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <Card padding="none" className="overflow-hidden xl:col-span-2">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1C293B]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Broker Market Watch</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Authenticated MT5 quotes only</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${terminalReady ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'}`}>
                {terminalReady ? 'BROKER FEED LIVE' : 'MARKET FEED OFFLINE'}
              </span>
            </div>
          </div>
          {brokerSymbols.length === 0 ? (
            <div className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400">
              No authenticated MT5 symbol quotes are available. Connect a terminal to load broker Bid, Ask and spread.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-[#1C293B]">
              {brokerSymbols.map((item) => (
                <button key={item.symbol} type="button" onClick={() => { setSelectedBrokerSymbol(item.symbol); setChartSymbol(chartSymbolFor(item.symbol)); }}
                  className={`px-5 py-3 text-left border-b border-slate-100 dark:border-[#1C293B] hover:bg-slate-50 dark:hover:bg-slate-900/50 ${selectedBrokerSymbol === item.symbol ? 'bg-emerald-50/50 dark:bg-emerald-950/10' : ''}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{item.symbol}</span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">Spread {item.spread}</span>
                  </div>
                  <div className="mt-1 flex justify-between gap-3 font-mono text-xs tabular-nums">
                    <span className="text-slate-500">Bid <strong className="text-slate-900 dark:text-white">{item.bid.toFixed(item.digits)}</strong></span>
                    <span className="text-slate-500">Ask <strong className="text-emerald-600 dark:text-emerald-400">{item.ask.toFixed(item.digits)}</strong></span>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">Quote: {item.tickTimeUtc || 'Broker timestamp unavailable'}</p>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card padding="lg" className="space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Order Ticket</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Market order · {environment} account</p>
          </div>

          <div className="rounded-md border border-slate-200 dark:border-slate-700 p-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">Selected instrument</div>
            <select aria-label="Broker order symbol" value={selectedBrokerSymbol}
              onChange={(event) => { setSelectedBrokerSymbol(event.target.value); setChartSymbol(chartSymbolFor(event.target.value)); }}
              disabled={!brokerSymbols.length}
              className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-900 dark:text-white disabled:opacity-50">
              {brokerSymbols.length
                ? brokerSymbols.map((item) => <option key={item.symbol} value={item.symbol}>{item.symbol}</option>)
                : <option value="">No broker symbols available</option>}
            </select>
            {selectedSpec && (
              <div className="mt-2 flex justify-between font-mono text-xs">
                <span className="text-slate-500">Bid {selectedSpec.bid.toFixed(selectedSpec.digits)}</span>
                <span className="text-slate-500">Ask {selectedSpec.ask.toFixed(selectedSpec.digits)}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setSide('BUY')}
              className={`rounded-md py-2.5 text-sm font-bold ${side === 'BUY' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>BUY</button>
            <button type="button" onClick={() => setSide('SELL')}
              className={`rounded-md py-2.5 text-sm font-bold ${side === 'SELL' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>SELL</button>
          </div>

          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Volume (Lots)
            <input type="number" min={selectedSpec?.volumeMin || 0.01} max={selectedSpec?.volumeMax || 1000}
              step={selectedSpec?.volumeStep || 0.01} value={volume} onChange={(event) => setVolume(event.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white" />
            {selectedSpec && <span className="mt-1 block text-[10px] text-slate-400">Broker range: {selectedSpec.volumeMin}–{selectedSpec.volumeMax} · step {selectedSpec.volumeStep}</span>}
          </label>

          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Stop Loss (price)
            <input type="number" min="0" step={selectedSpec ? Math.pow(10, -selectedSpec.digits) : 'any'}
              value={stopLoss} onChange={(event) => setStopLoss(event.target.value)} placeholder="Required for every new order"
              className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white" />
          </label>

          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Take Profit (price, optional)
            <input type="number" min="0" step={selectedSpec ? Math.pow(10, -selectedSpec.digits) : 'any'}
              value={takeProfit} onChange={(event) => setTakeProfit(event.target.value)} placeholder="Optional"
              className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white" />
          </label>

          <div className="rounded-md bg-slate-50 dark:bg-slate-900/70 p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div className="flex justify-between"><span>Broker connection</span><strong>{terminalReady ? 'Connected · Trading allowed' : 'Not connected / unavailable'}</strong></div>
            <div className="flex justify-between"><span>Free margin</span><strong>{selectedAccount ? `${selectedAccount.freeMargin.toFixed(2)} ${selectedAccount.currency}` : '—'}</strong></div>
            <div className="flex justify-between"><span>Combined risk ceiling</span><strong>2.00% maximum</strong></div>
            <p className="pt-1 text-[10px] text-slate-500">Server-side risk engine verifies account equity, broker specifications, stop loss and all open/pending exposure before authorizing an order.</p>
          </div>

          {commandError && <div role="alert" className="rounded-md bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">{commandError}</div>}
          {commandMessage && <div role="status" className="rounded-md bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-700 dark:text-emerald-300">{commandMessage}</div>}

          <button type="button" onClick={submitOrder} disabled={!canSubmit || submitting}
            className="w-full rounded-md bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40">
            {submitting ? 'Submitting command…' : `Submit ${side} ${volume || '0'} Lots`}
          </button>
          {!terminalReady && <p className="text-[11px] text-amber-700 dark:text-amber-300">Connect and authorize an MT5 DEMO terminal with live quotes and trading enabled to activate the order ticket.</p>}
          {terminalReady && !canSubmit && <p className="text-[11px] text-slate-500 dark:text-slate-400">Select a broker symbol, valid lot size and mandatory Stop Loss to continue.</p>}
        </Card>
      </div>
    </div>
  );
};
