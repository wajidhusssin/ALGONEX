import React, { useEffect, useRef, useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { mt5Client } from '../lib/mt5Client';
import { askGeminiTradingAssistant, needsLiveMarketContext } from '../lib/geminiTradingChat';
import { X, Send, MessageCircle, Minimize2 } from 'lucide-react';

type ChatMessage = { role: 'user' | 'assistant'; text: string; imageDataUrl?: string; sources?: { title: string; url: string }[] };

export const ConversationalAiWidget: React.FC = () => {
  const { marketPrices, mt5Snapshot, environment, realUnlocked } = useTrading();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [visitorName, setVisitorName] = useState('');
  const [profileReady, setProfileReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [error, setError] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'assistant', text: "Hi! I'm your ALGONEX Market Assistant 🤖 Ask me about markets, forex, crypto, charts, strategies or risk. What are we exploring?" }
  ]);
  const feedRef = useRef<HTMLDivElement>(null);
  const pendingChartRef = useRef<{ imageDataUrl: string; symbol?: string; timeframe?: string } | null>(null);

  useEffect(() => {
    if (open) feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, open, busy]);

  const loadSelectedChartSnapshot = async () => {
    try {
      const saved = JSON.parse(localStorage.getItem('algonex-chart-selection') || '{}');
      const tvSymbol = String(saved.symbol || 'FX:EURUSD');
      const timeframeMap: Record<string, string> = { '1': 'M1', '5': 'M5', '15': 'M15', '30': 'M30', '60': 'H1', '240': 'H4', D: 'D1', W: 'W1', M: 'MN1' };
      const timeframe = timeframeMap[String(saved.interval || '15')] || 'M15';
      const baseSymbol = tvSymbol.split(':').pop()?.replace(/[^A-Z0-9]/gi, '').toUpperCase() || '';
      const mode = realUnlocked && environment === 'REAL' ? 'REAL' : 'DEMO';
      const account = mt5Snapshot?.accounts.find(item => item.accountMode === mode);
      if (!account || !baseSymbol) return { symbol: baseSymbol || tvSymbol, timeframe, source: 'UNAVAILABLE', candles: [] };
      const candidates = mt5Snapshot?.symbols.filter(item => item.accountId === account.accountId) || [];
      const matched = candidates.find(item => item.symbol.toUpperCase() === baseSymbol)
        || candidates.find(item => item.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '').startsWith(baseSymbol));
      if (!matched) return { symbol: baseSymbol, timeframe, source: 'UNAVAILABLE', candles: [] };
      const result = await mt5Client.getMarketData(account.accountId, matched.symbol, timeframe);
      return { symbol: matched.symbol, timeframe, source: result.source, updatedAtUtc: result.updatedAtUtc, candles: result.candles.slice(-120) };
    } catch {
      return { symbol: 'selected chart', timeframe: 'unknown', source: 'UNAVAILABLE', candles: [] };
    }
  };

  const sendQuestion = async (question: string, imageDataUrl?: string) => {
    const cleanQuestion = question.trim();
    if (!cleanQuestion || busy) return;
    const next = [...messages, { role: 'user' as const, text: cleanQuestion, ...(imageDataUrl ? { imageDataUrl } : {}) }];
    setMessages(next);
    setDraft('');
    setBusy(true);
    setError('');
    try {
      const chartSnapshot = needsLiveMarketContext(cleanQuestion) ? await loadSelectedChartSnapshot() : undefined;
      const answer = await askGeminiTradingAssistant(
        next,
        marketPrices.slice(0, 30).map(({ symbol, bid, ask, spread, timestamp }) => ({ symbol, bid, ask, spread, timestamp })),
        chartSnapshot,
        setAiStatus,
        visitorName,
        imageDataUrl
      );
      setMessages(current => [...current, { role: 'assistant', text: answer }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach the assistant.');
    } finally {
      setBusy(false);
      setAiStatus('');
    }
  };

  useEffect(() => {
    const handleSharedChart = (event: Event) => {
      const detail = (event as CustomEvent<{ imageDataUrl?: string; symbol?: string; timeframe?: string }>).detail;
      if (!detail?.imageDataUrl) return;
      setOpen(true);
      if (!profileReady || busy) {
        pendingChartRef.current = detail;
        return;
      }
      void sendQuestion(`Please analyze this posted ${detail.symbol || 'market'} chart image (${detail.timeframe || 'timeframe unknown'}). Describe visible price action, trend, structure, support/resistance and possible scenarios. Distinguish visual observations from verified live data.`, detail.imageDataUrl);
    };
    window.addEventListener('algonex:share-chart', handleSharedChart);
    return () => window.removeEventListener('algonex:share-chart', handleSharedChart);
  }, [profileReady, busy, messages, marketPrices, visitorName]);

  useEffect(() => {
    if (!profileReady || busy || !pendingChartRef.current) return;
    const pending = pendingChartRef.current;
    pendingChartRef.current = null;
    void sendQuestion(`Please analyze this posted ${pending.symbol || 'market'} chart image (${pending.timeframe || 'timeframe unknown'}). Describe visible price action, trend, structure, support/resistance and possible scenarios. Distinguish visual observations from verified live data.`, pending.imageDataUrl);
  }, [profileReady, busy]);

  const send = (event: React.FormEvent) => {
    event.preventDefault();
    void sendQuestion(draft);
  };

  return (
    <div className="fixed bottom-4 right-4 z-[70] flex flex-col items-end gap-3">
      {open && (
        <section className="flex h-[min(560px,calc(100dvh-110px))] w-[min(390px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/20 dark:border-[#2a3b52] dark:bg-[#101c2d]" aria-label="Conversational AI assistant">
          <header className="flex items-center gap-3 bg-[#0b3156] px-4 py-3 text-white">
            <div className="flex h-9 w-32 shrink-0 items-center justify-center rounded-lg bg-white/95 px-1"><img src="/algonex-logo.svg" alt="ALGONEX" className="h-auto w-full dark:hidden" /><img src="/algonex-logo-dark.svg" alt="ALGONEX" className="hidden h-auto w-full dark:block" /></div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold">ALGONEX AI Assistant</div>
              <div className="text-[11px] text-sky-100">Gemini AI · no browser download</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close assistant" className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white"><Minimize2 className="h-4 w-4" /></button>
          </header>
          {!profileReady ? (
            <form onSubmit={(event) => { event.preventDefault(); if (visitorName.trim()) { setProfileReady(true); setMessages([{ role: 'assistant', text: `Hello ${visitorName.trim()}! 🤖 I’m your ALGONEX Market Assistant. Ask me about trading and the markets.` }]); } }} className="flex-1 space-y-3 bg-slate-50 p-4 dark:bg-[#0c1523]">
              <p className="text-sm font-semibold text-slate-800 dark:text-white">Let’s get acquainted</p>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Your name<input required maxLength={60} value={visitorName} onChange={event => setVisitorName(event.target.value)} placeholder="Your name" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#152238] dark:text-white" /></label>
              <p className="text-[10px] text-slate-500">Your name is used for this visit only and is not saved.</p>
              <button type="submit" className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Start conversation</button>
            </form>
          ) : <>
          <div ref={feedRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50 p-3 dark:bg-[#0c1523]">
            {messages.map((message, index) => (
              <div key={index} className={message.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div className={message.role === 'user' ? 'max-w-[88%] rounded-2xl rounded-tr-sm bg-[#0b3156] px-3 py-2.5 text-sm leading-relaxed text-white' : 'max-w-[92%] rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-800 dark:border-[#26364b] dark:bg-[#152238] dark:text-slate-100'}>
                  {message.imageDataUrl && <img src={message.imageDataUrl} alt="Posted market chart" className="mb-2 max-h-48 w-full rounded-lg border border-slate-200 object-contain dark:border-slate-700" />}
                  <p className="whitespace-pre-wrap">{message.text}</p>
                  {message.sources && message.sources.length > 0 && <div className="mt-2 border-t border-slate-200 pt-2 text-[11px] dark:border-slate-700"><div className="mb-1 font-semibold opacity-70">Research sources</div>{message.sources.map(source => <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="mb-1 block break-all text-sky-700 underline dark:text-sky-300">{source.title}</a>)}</div>}
                </div>
              </div>
            ))}
            {busy && <div className="text-xs text-slate-500 dark:text-slate-400">{aiStatus || '🤖 Gemini is analysing…'}</div>}
            {error && <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</div>}
          </div>
          <form onSubmit={send} className="flex flex-wrap items-end gap-2 border-t border-slate-200 bg-white p-3 dark:border-[#26364b] dark:bg-[#101c2d]">
            <textarea value={draft} onChange={event => setDraft(event.target.value)} rows={2} maxLength={4000} placeholder="Ask anything about trading…" className="min-h-[42px] min-w-0 flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-[#30445f] dark:bg-[#152238] dark:text-white" />
            <button type="submit" disabled={!draft.trim() || busy} aria-label="Send message" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"><Send className="h-4 w-4" /></button>
          </form>
          <div className="px-3 pb-2 text-[10px] text-slate-500 dark:text-slate-400">Educational only · No live prices guaranteed · Cannot execute trades</div></>}
        </section>
      )}
      <button type="button" onClick={() => setOpen(value => !value)} aria-label={open ? 'Close AI assistant' : 'Open AI assistant'} aria-expanded={open} className="group flex h-14 items-center gap-2 rounded-full bg-emerald-600 px-4 text-white shadow-lg shadow-emerald-900/25 transition hover:-translate-y-0.5 hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300">
        {open ? <X className="h-5 w-5" /> : <img src="/algonex-logo.svg" alt="" className="h-9 w-9 rounded-lg bg-white p-0.5 object-contain" />}
        <span className="text-sm font-semibold">{open ? 'Close' : 'Ask AI'}</span>
        {!open && <MessageCircle className="h-4 w-4 opacity-90" />}
      </button>
    </div>
  );
};
