import React, { useRef, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { mt5Client } from '../../lib/mt5Client';
import { generateLocalTradingReply } from '../../lib/localTradingAi';
import { askGeminiTradingAssistant, needsLiveMarketContext, preloadGeminiMarketFeeds } from '../../lib/geminiTradingChat';
import { Send, RefreshCw, CheckCircle2, Bot, UserRound, Sparkles, MessageCircle, Paperclip, Mic, Volume2 } from 'lucide-react';
import { Card, InlineBanner, PageHeader, btnPrimary, btnSecondary, textareaBase } from '../ui';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  recommendations?: string[];
  sources?: { title: string; url: string }[];
}

const QUICK_QUESTIONS = [
  'What is moving EUR/USD today?',
  'Explain support and resistance like I am new.',
  'How do I read an economic calendar?',
  'What is a sensible risk-to-reward ratio?',
  'Compare scalping, day trading and swing trading.',
  'What should I check before a trade?'
];

export const AiAssistantView: React.FC = () => {
  const { tradeHistory, marketPrices, mt5Snapshot, environment, realUnlocked } = useTrading();
  const [prompt, setPrompt] = useState('');
  const [visitorName, setVisitorName] = useState('');
  const [language, setLanguage] = useState<'English' | 'Urdu' | 'Hindi' | 'Arabic'>('English');
  const [profileReady, setProfileReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);
  const [listening, setListening] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'intro',
      role: 'assistant',
      text: "Beep boop! 🤖 I’m your ALGONEX Market Assistant. Ask me about forex, crypto, gold, market structure, news, indicators, strategies, risk, psychology or pretty much anything trading. I bring charts-and-coffee energy — not crystal-ball predictions. ☕📈"
    },
  ]);

  const handleAnalyzePerformance = async () => {
    setLoading(true);
    setError(null);
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: 'Run a full performance audit on my trade history.' }]);
    try {
      setAiStatus('Preparing your local trade-history audit…');
      const audit = await generateLocalTradingReply([
        { role: 'user', text: 'Audit my trading performance using this trade history. Identify measurable strengths, recurring mistakes, risk concerns and three practical improvements. Do not invent missing metrics. Trade history: ' + JSON.stringify(tradeHistory.slice(-40)) + '. Total recorded trades: ' + tradeHistory.length }
      ], marketPrices.slice(0, 30).map(({ symbol, bid, ask, spread, timestamp }) => ({ symbol, bid, ask, spread, timestamp })), undefined, setAiStatus);
      setMessages((prev) => [...prev, {
        id: `a-${Date.now()}`, role: 'assistant', text: audit,
      }]);
    } catch (err: any) {
      setError(err.message || 'Could not complete performance audit.');
    } finally {
      setLoading(false);
      setAiStatus('');
      window.setTimeout(() => feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' }), 80);
    }
  };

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

  const sendQuestion = async (question: string) => {
    const text = question.trim();
    if (!text || loading) return;
    const nextMessages: Message[] = [...messages, { id: `u-${Date.now()}`, role: 'user', text }];
    setPrompt('');
    setLoading(true);
    setError(null);
    setMessages(nextMessages);
    const assistantId = `a-${Date.now()}`;
    setMessages((prev) => [...prev, { id: assistantId, role: 'assistant', text: '' }]);
    window.setTimeout(() => feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' }), 50);
    try {
      const needsMarket = needsLiveMarketContext(text);
      if (needsMarket) preloadGeminiMarketFeeds();
      const chartSnapshot = needsMarket ? await loadSelectedChartSnapshot() : undefined;
      const answer = await askGeminiTradingAssistant(
        nextMessages.map(({ role, text: messageText }) => ({ role, text: messageText })),
        marketPrices.slice(0, 30).map(({ symbol, bid, ask, spread, timestamp }) => ({ symbol, bid, ask, spread, timestamp })),
        chartSnapshot,
        setAiStatus,
        visitorName,
        undefined,
        language,
        (chunk) => setMessages((prev) => prev.map((message) => message.id === assistantId ? { ...message, text: message.text + chunk } : message))
      );
      setMessages((prev) => prev.map((message) => message.id === assistantId ? { ...message, text: answer } : message));
    } catch (err: any) {
      setMessages((prev) => prev.filter((message) => message.id !== assistantId || message.text.trim()));
      setError(err.message || 'Unable to reach the trading assistant.');
    } finally {
      setLoading(false);
      setAiStatus('');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.(txt|md|csv|json|log)$/i.test(file.name)) { setError('Upload TXT, MD, CSV, JSON or LOG files only.'); return; }
    if (file.size > 1024 * 1024) { setError('Text files must be 1 MB or smaller.'); return; }
    try {
      const contents = (await file.text()).slice(0, 3500);
      if (!contents.trim()) throw new Error('This file is empty.');
      void sendQuestion('Please review this uploaded trading text file: ' + file.name + '\n\n' + contents);
    } catch (err: any) { setError(err.message || 'Could not read this text file.'); }
  };

  const startVoiceInput = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) { setError('Voice input is not supported here. Try the latest Chrome or Edge.'); return; }
    if (listening) { recognitionRef.current?.stop(); setListening(false); return; }
    const recognition = new SpeechRecognition();
    recognition.lang = language === 'Urdu' ? 'ur-PK' : language === 'Hindi' ? 'hi-IN' : language === 'Arabic' ? 'ar-AE' : 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = (event: any) => setPrompt(Array.from(event.results).map((item: any) => item[0].transcript).join(''));
    recognition.onerror = () => { setListening(false); setError('Microphone stopped. Check browser microphone permission.'); };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setError(null);
    setListening(true);
    try { recognition.start(); } catch { setListening(false); }
  };

  const speakReply = (text: string) => {
    if (!('speechSynthesis' in window)) { setError('Voice playback is not supported in this browser.'); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'Urdu' ? 'ur-PK' : language === 'Hindi' ? 'hi-IN' : language === 'Arabic' ? 'ar-AE' : 'en-US';
    window.speechSynthesis.speak(utterance);
  };

  const handleSendPrompt = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(prompt);
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <PageHeader
        title="Market Assistant"
        description="Your witty AI trading companion — ask about markets, instruments, strategies, news, charts, risk and trading psychology."
        actions={
          <button type="button" onClick={handleAnalyzePerformance} disabled={loading} className={btnSecondary}>
            {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            <span>Audit My Trades</span>
          </button>
        }
      />

      <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-sky-50 p-4 dark:border-emerald-900/50 dark:from-[#10251f] dark:via-[#111a29] dark:to-[#102033]">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm"><span className="text-2xl" aria-hidden="true">🤖</span></div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-bold text-slate-900 dark:text-white">ALGONEX Market Assistant</span><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">GEMINI AI</span></div>
            <p className="text-xs text-slate-600 dark:text-slate-300">Gemini AI · no browser model download. Uses available MT5 quotes, authenticated candles, market headlines and calendar events. No guaranteed predictions or trade execution.</p>
          </div>
          <Sparkles className="hidden h-5 w-5 text-emerald-600 sm:block" />
        </div>
      </div>

      {error && <InlineBanner tone="danger" title="Assistant hiccup">{error}</InlineBanner>}

      {!profileReady ? (
        <Card className="max-w-xl">
          <div className="mb-2 text-base font-bold text-slate-900 dark:text-white">Meet your Market Assistant 🤖</div>
          <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">Please enter your name so Gemini can greet you personally. Your name is used for this visit only.</p>
          <form onSubmit={(event) => { event.preventDefault(); if (visitorName.trim()) { setProfileReady(true); setMessages([{ id: 'intro', role: 'assistant', text: `Hello ${visitorName.trim()}! 🤖 I’m your ALGONEX Market Assistant. Ask me anything about trading and the markets.` }]); } }} className="space-y-3">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Assistant language<select value={language} onChange={event => setLanguage(event.target.value as typeof language)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#111a29] dark:text-white"><option>English</option><option>Urdu</option><option>Hindi</option><option>Arabic</option></select></label>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Your name<input required maxLength={60} value={visitorName} onChange={event => setVisitorName(event.target.value)} placeholder="Enter your name" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#111a29] dark:text-white" /></label>
            <p className="text-[11px] text-slate-500">No account is created. Your name is not saved.</p>
            <button type="submit" className={btnPrimary}>Start conversation</button>
          </form>
        </Card>
      ) : <Card padding="none" className="overflow-hidden flex flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2 dark:border-[#26364b] dark:bg-[#111a29]">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Response language</span>
          <select aria-label="Assistant response language" value={language} onChange={event => setLanguage(event.target.value as typeof language)} disabled={loading} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#152238] dark:text-white"><option>English</option><option>Urdu</option><option>Hindi</option><option>Arabic</option></select>
        </div>
        <div ref={feedRef} className="max-h-[min(58vh,620px)] min-h-[320px] overflow-y-auto bg-slate-50/70 dark:bg-[#0c1523]">
          {messages.map((m) => (
            <div key={m.id} className={m.role === 'user' ? 'flex justify-end px-3 py-3 sm:px-5' : 'flex justify-start px-3 py-3 sm:px-5'}>
              <div className={m.role === 'user' ? 'flex max-w-[88%] flex-row-reverse items-start gap-2.5' : 'flex max-w-[94%] items-start gap-2.5'}>
                <div className={m.role === 'user' ? 'mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-700 text-white' : 'mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white'}>
                  {m.role === 'user' ? <UserRound className="h-4 w-4" /> : <span className="text-lg" aria-hidden="true">🤖</span>}
                </div>
                <div className={m.role === 'user' ? 'rounded-2xl rounded-tr-sm bg-[#0b3156] px-4 py-3 text-sm leading-relaxed text-white' : 'rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800 shadow-sm dark:border-[#26364b] dark:bg-[#151f30] dark:text-slate-100'}>
                  <div className="mb-1 text-[10px] font-bold uppercase tracking-wide opacity-60">{m.role === 'user' ? 'You' : 'Market Assistant'}</div>
                  <p className="whitespace-pre-wrap">{m.text}</p>
                  {m.sources && m.sources.length > 0 && <div className="mt-3 border-t border-slate-100 pt-2 text-xs dark:border-slate-700"><div className="mb-1 font-semibold text-slate-500">Research sources</div>{m.sources.map((source) => <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="mb-1 block break-all text-sky-700 underline dark:text-sky-300">{source.title}</a>)}</div>}
                  {m.role === "assistant" && m.id !== "intro" && <button type="button" onClick={() => speakReply(m.text)} className="mt-2 inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"><Volume2 className="h-3.5 w-3.5" /> Listen</button>}
                  {m.recommendations && m.recommendations.length > 0 && <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-[#26364b]">
                    <div className="text-xs font-semibold">Recommendations</div>
                    {m.recommendations.map((rec, i) => <div key={i} className="flex items-start gap-2 text-xs"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /><span>{rec}</span></div>)}
                  </div>}
                </div>
              </div>
            </div>
          ))}
          {loading && <div className="flex items-center gap-2 px-5 pb-4 text-xs text-slate-500"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" /> {aiStatus || 'Gemini is analysing your market question…'}</div>}
        </div>

        {messages.length <= 1 && <div className="border-t border-slate-200 bg-white px-3 py-3 dark:border-[#1c293b] dark:bg-[#111a29]">
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold text-slate-500"><MessageCircle className="h-3.5 w-3.5" /> TRY ASKING</div>
          <div className="flex flex-wrap gap-2">
            {QUICK_QUESTIONS.map((question) => <button key={question} type="button" disabled={loading} onClick={() => void sendQuestion(question)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 transition hover:border-emerald-400 hover:text-emerald-700 disabled:opacity-50 dark:border-slate-700 dark:bg-[#151f30] dark:text-slate-200">{question}</button>)}
          </div>
        </div>}

        <form onSubmit={handleSendPrompt} className="flex flex-wrap items-end gap-2 border-t border-slate-200 bg-white p-3 dark:border-[#1c293b] dark:bg-[#111a29] sm:gap-3 sm:p-4">
          <input ref={fileInputRef} type="file" accept=".txt,.md,.csv,.json,.log" onChange={handleFileUpload} className="hidden" />
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={loading} title="Upload text file" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"><Paperclip className="h-4 w-4" /></button>
          <button type="button" onClick={startVoiceInput} disabled={loading} title="Voice input" className={"flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border dark:border-slate-700 " + (listening ? "border-rose-400 bg-rose-50 text-rose-700" : "border-slate-200 text-slate-600 dark:text-slate-300")}><Mic className="h-4 w-4" /></button>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={2} maxLength={4000} placeholder="Ask anything about trading… e.g. Why is gold volatile around CPI?" className={textareaBase + ' min-h-[48px] resize-y'} />
          <button type="submit" disabled={loading || !prompt.trim()} className={btnPrimary + ' h-10 shrink-0'}><Send className="h-4 w-4" /><span className="hidden sm:inline">Ask</span></button>
        </form>
        <div className="border-t border-slate-100 px-4 py-2 text-[10px] text-slate-500 dark:border-[#1c293b] dark:text-slate-400">Upload TXT/MD/CSV/JSON/LOG files (max 1 MB), use microphone dictation and listen to AI replies where your browser supports these features. Educational analysis only. Live market data is not guaranteed in chat. The assistant cannot place trades or override ALGONEX risk controls.</div>
      </Card>}
    </div>
  );
};
