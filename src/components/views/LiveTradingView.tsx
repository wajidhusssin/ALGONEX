import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { mt5Client } from '../../lib/mt5Client';
import { Card, InlineBanner, PageHeader } from '../ui';
import { LiveNewsMarquee } from '../LiveNewsMarquee';
import { ForexSessionStrip } from '../ForexSessionStrip';
import { Share2 } from 'lucide-react';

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
  const [chartHeight, setChartHeight] = useState(440);
  const [sharingChart, setSharingChart] = useState(false);
  const [chartShareMessage, setChartShareMessage] = useState('');
  const chartResizeStart = useRef<{ pointerY: number; height: number } | null>(null);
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

  const postChartToChat = async () => {
    if (!selectedAccount || !selectedBrokerSymbol || sharingChart) {
      setChartShareMessage('Connect an MT5 account and select a broker symbol before posting a chart.');
      return;
    }
    setSharingChart(true);
    setChartShareMessage('');
    try {
      const timeframeMap: Record<string, string> = { '1': 'M1', '5': 'M5', '15': 'M15', '30': 'M30', '60': 'H1', '240': 'H4', D: 'D1', W: 'W1' };
      const tf = timeframeMap[timeframe] || 'M15';
      const result = await mt5Client.getMarketData(selectedAccount.accountId, selectedBrokerSymbol, tf);
      const candles = (result.candles || []).filter((bar: any) =>
        [bar.open, bar.high, bar.low, bar.close].every((value: any) => Number.isFinite(Number(value)))
      ).slice(-80);
      if (result.source !== 'MT5_AUTHENTICATED' || candles.length < 20) {
        throw new Error('Verified MT5 candle history is unavailable for this symbol and timeframe.');
      }

      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 680;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Chart image could not be created in this browser.');
      const dark = isDark;
      const bg = dark ? '#0B1220' : '#FFFFFF';
      const fg = dark ? '#E2E8F0' : '#172033';
      const grid = dark ? '#26364B' : '#E2E8F0';
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = fg;
      ctx.font = 'bold 27px Arial';
      ctx.fillText(`${selectedBrokerSymbol} · ${tf}`, 54, 54);
      ctx.font = '15px Arial';
      ctx.fillStyle = dark ? '#94A3B8' : '#64748B';
      ctx.fillText(`Authenticated MT5 candles · ${candles.length} bars · ${new Date(result.updatedAtUtc || Date.now()).toLocaleString()}`, 54, 82);

      const left = 82, right = 1125, top = 120, bottom = 590;
      const highs = candles.map((bar: any) => Number(bar.high));
      const lows = candles.map((bar: any) => Number(bar.low));
      const max = Math.max(...highs), min = Math.min(...lows);
      const pad = (max - min) * 0.08 || Math.abs(max) * 0.001 || 0.001;
      const hi = max + pad, lo = min - pad;
      const y = (price: number) => bottom - ((price - lo) / (hi - lo)) * (bottom - top);
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.font = '13px Arial';
      ctx.fillStyle = dark ? '#94A3B8' : '#64748B';
      for (let i = 0; i <= 5; i++) {
        const gy = top + ((bottom - top) / 5) * i;
        const price = hi - ((hi - lo) / 5) * i;
        ctx.beginPath(); ctx.moveTo(left, gy); ctx.lineTo(right, gy); ctx.stroke();
        ctx.textAlign = 'right'; ctx.fillText(price.toFixed(5), 1165, gy + 4);
      }
      const slot = (right - left) / candles.length;
      const bodyW = Math.max(3, Math.min(10, slot * 0.58));
      candles.forEach((bar: any, i: number) => {
        const x = left + slot * (i + 0.5);
        const open = Number(bar.open), close = Number(bar.close);
        const color = close >= open ? '#10B981' : '#F05252';
        ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, y(Number(bar.high))); ctx.lineTo(x, y(Number(bar.low))); ctx.stroke();
        const topY = Math.min(y(open), y(close));
        const height = Math.max(2, Math.abs(y(open) - y(close)));
        ctx.fillRect(x - bodyW / 2, topY, bodyW, height);
      });
      ctx.textAlign = 'left';
      ctx.fillStyle = dark ? '#94A3B8' : '#64748B';
      ctx.font = '13px Arial';
      ctx.fillText(String(candles[0].timeUtc || ''), left, 625);
      ctx.textAlign = 'right';
      ctx.fillText(String(candles[candles.length - 1].timeUtc || ''), right, 625);
      const imageDataUrl = canvas.toDataURL('image/jpeg', 0.82);
      window.dispatchEvent(new CustomEvent('algonex:share-chart', { detail: { imageDataUrl, symbol: selectedBrokerSymbol, timeframe: tf } }));
      setChartShareMessage('Chart picture posted to the ALGONEX chat.');
    } catch (error) {
      setChartShareMessage(error instanceof Error ? error.message : 'Unable to post chart image.');
    } finally {
      setSharingChart(false);
    }
  };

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

      <Card padding="sm" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2"><h2 className="text-sm font-bold text-slate-900 dark:text-white">Order Ticket</h2><span className="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-1.5 py-0.5 text-[9px] leading-3 font-semibold text-slate-600 dark:text-slate-300">Market · {environment}</span></div>
          <div className="flex items-center gap-3 text-[10px] text-slate-500 dark:text-slate-400">
            <span className={terminalReady ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600 dark:text-amber-400 font-semibold'}>{terminalReady ? '● Broker connected' : '● Feed offline'}</span>
            <span>Free margin: <strong className="text-slate-700 dark:text-slate-200">{selectedAccount ? selectedAccount.freeMargin.toFixed(2) + ' ' + selectedAccount.currency : '—'}</strong></span><span>Risk cap: <strong className="text-slate-700 dark:text-slate-200">2.00%</strong></span>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6 gap-2">
          <select aria-label="Broker order symbol" value={selectedBrokerSymbol} onChange={(event) => { setSelectedBrokerSymbol(event.target.value); setChartSymbol(chartSymbolFor(event.target.value)); }} disabled={!brokerSymbols.length} className="min-w-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-50">
            {brokerSymbols.length ? brokerSymbols.map((item) => <option key={item.symbol} value={item.symbol}>{item.symbol}</option>) : <option value="">No broker symbols</option>}
          </select>
          <div className="grid grid-cols-2 gap-1"><button type="button" onClick={() => setSide('BUY')} className={`rounded-md py-2 text-xs font-bold ${side === 'BUY' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>BUY</button><button type="button" onClick={() => setSide('SELL')} className={`rounded-md py-2 text-xs font-bold ${side === 'SELL' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>SELL</button></div>
          <label className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Lots<input aria-label="Volume in lots" type="number" min={selectedSpec?.volumeMin || 0.01} max={selectedSpec?.volumeMax || 1000} step={selectedSpec?.volumeStep || 0.01} value={volume} onChange={(event) => setVolume(event.target.value)} className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white" /></label>
          <label className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Stop Loss *<input aria-label="Stop Loss price" type="number" min="0" step={selectedSpec ? Math.pow(10, -selectedSpec.digits) : 'any'} value={stopLoss} onChange={(event) => setStopLoss(event.target.value)} placeholder="Required" className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white" /></label>
          <label className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Take Profit<input aria-label="Take Profit price" type="number" min="0" step={selectedSpec ? Math.pow(10, -selectedSpec.digits) : 'any'} value={takeProfit} onChange={(event) => setTakeProfit(event.target.value)} placeholder="Optional" className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white" /></label>
          <button type="button" onClick={submitOrder} disabled={!canSubmit || submitting} className="self-end rounded-md bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40">{submitting ? 'Submitting…' : `Submit ${side}`}</button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400"><span>{selectedSpec ? `Bid ${selectedSpec.bid.toFixed(selectedSpec.digits)} · Ask ${selectedSpec.ask.toFixed(selectedSpec.digits)} · Spread ${selectedSpec.spread}` : 'Select an available broker symbol to view live Bid / Ask.'}</span><span>Server validates broker specifications and combined open risk before execution.</span></div>
        {commandError && <div role="alert" className="rounded-md bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">{commandError}</div>}
        {commandMessage && <div role="status" className="rounded-md bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">{commandMessage}</div>}
        {!terminalReady && <p className="text-[10px] text-amber-700 dark:text-amber-300">Connect and authorize a DEMO MT5 terminal with live quotes and trading enabled. REAL remains locked until owner authorization.</p>}
      </Card>

      <div ref={chartPanelRef} className={isChartFullscreen ? 'fixed inset-0 z-[100] h-screen w-screen bg-white dark:bg-[#0B1220]' : ''}>
      <Card padding="none" className="overflow-hidden h-full">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#1C293B]">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Live Market Chart</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">TradingView external market feed · Analysis chart</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isChartFullscreen && (
              <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-1" aria-label="Order side">
                <span className="px-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400">TRADE SIDE</span>
                <button type="button" onClick={() => setSide('BUY')} aria-pressed={side === 'BUY'} className={"rounded-md px-3 py-1.5 text-xs font-bold " + (side === 'BUY' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800')}>BUY</button>
                <button type="button" onClick={() => setSide('SELL')} aria-pressed={side === 'SELL'} className={"rounded-md px-3 py-1.5 text-xs font-bold " + (side === 'SELL' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800')}>SELL</button>
              </div>
            )}
            <button type="button" onClick={postChartToChat} disabled={sharingChart || !selectedAccount || !selectedBrokerSymbol}
              className="inline-flex items-center gap-2 rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 disabled:opacity-50"
              title="Post an authenticated MT5 chart picture to the chatbot">
              <Share2 className="h-3.5 w-3.5" />{sharingChart ? 'Posting…' : 'Post chart to chat'}
            </button>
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
        <div style={{ height: isChartFullscreen ? 'calc(100vh - 116px)' : `${chartHeight}px` }} className="bg-white dark:bg-[#0B1220]">
          <iframe key={chartUrl} title={`TradingView chart for ${chartSymbol}`} src={chartUrl}
            className="h-full w-full border-0" allow="clipboard-write; fullscreen" loading="eager" />
        </div>
        {!isChartFullscreen && (
          <div
            role="separator"
            aria-label="Resize chart height"
            aria-orientation="horizontal"
            aria-valuemin={320}
            aria-valuemax={900}
            aria-valuenow={chartHeight}
            title="Drag up or down to resize chart"
            onPointerDown={(event) => {
              chartResizeStart.current = { pointerY: event.clientY, height: chartHeight };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!chartResizeStart.current) return;
              const delta = event.clientY - chartResizeStart.current.pointerY;
              setChartHeight(Math.max(320, Math.min(900, chartResizeStart.current.height + delta)));
            }}
            onPointerUp={() => { chartResizeStart.current = null; }}
            onPointerCancel={() => { chartResizeStart.current = null; }}
            className="group flex h-4 w-full cursor-ns-resize touch-none items-center justify-center border-t border-slate-200 bg-slate-50 hover:bg-slate-100 dark:border-[#1C293B] dark:bg-slate-900/70 dark:hover:bg-slate-800"
          >
            <span className="h-1 w-12 rounded-full bg-slate-300 transition-colors group-hover:bg-emerald-500 dark:bg-slate-600" />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-slate-200 dark:border-[#1C293B] text-[10px] text-slate-500 dark:text-slate-400">
          <span>Chart prices are provided by TradingView and may be delayed. Posted chart pictures are recreated from authenticated MT5 candle history.</span>
          {chartShareMessage && <span role="status" className="text-emerald-700 dark:text-emerald-300">{chartShareMessage}</span>}
        </div>
      </Card>
      </div>


      <Card padding="none" className="overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#1C293B] flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-slate-900 dark:text-white">Broker Market Watch</h2><p className="text-[10px] text-slate-500 dark:text-slate-400">Authenticated MT5 quotes only</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${terminalReady ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'}`}>{terminalReady ? 'BROKER FEED LIVE' : 'MARKET FEED OFFLINE'}</span></div>
        {brokerSymbols.length === 0 ? <div className="px-4 py-5 text-xs text-slate-500 dark:text-slate-400">No authenticated MT5 symbol quotes are available. Connect a terminal to load broker Bid, Ask and spread.</div> : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-[#1C293B]">{brokerSymbols.map((item) => <button key={item.symbol} type="button" onClick={() => { setSelectedBrokerSymbol(item.symbol); setChartSymbol(chartSymbolFor(item.symbol)); }} className={`px-4 py-2.5 text-left border-b border-slate-100 dark:border-[#1C293B] hover:bg-slate-50 dark:hover:bg-slate-900/50 ${selectedBrokerSymbol === item.symbol ? 'bg-emerald-50/50 dark:bg-emerald-950/10' : ''}`}><div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-900 dark:text-white">{item.symbol}</span><span className="text-[10px] text-slate-500 dark:text-slate-400">Spr {item.spread}</span></div><div className="mt-1 flex justify-between gap-2 font-mono text-[11px] tabular-nums"><span className="text-slate-500">Bid <strong className="text-slate-900 dark:text-white">{item.bid.toFixed(item.digits)}</strong></span><span className="text-slate-500">Ask <strong className="text-emerald-600 dark:text-emerald-400">{item.ask.toFixed(item.digits)}</strong></span></div></button>)}</div>}
      </Card>
    </div>
  );
};
