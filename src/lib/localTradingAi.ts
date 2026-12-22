import { buildMarketSignal } from './marketSignalEngine';
type ChatTurn = { role: 'user' | 'assistant'; text: string };
type Quote = { symbol: string; bid?: number; ask?: number; spread?: number; timestamp?: string };
type Candle = { timeUtc: string; open: number; high: number; low: number; close: number; volume: number };
type ChartSnapshot = { symbol?: string; timeframe?: string; source?: string; updatedAtUtc?: string; candles?: Candle[] };

let modelPromise: Promise<any> | null = null;

async function loadModel(onStatus?: (message: string) => void) {
  if (!modelPromise) {
    modelPromise = (async () => {
      onStatus?.('Loading the free AI model for this browser. The first download may be large…');
      const moduleUrl = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2';
      const transformers = await import(/* @vite-ignore */ moduleUrl);
      const progress_callback = (progress: any) => {
        if (progress?.status === 'progress' && Number.isFinite(progress.progress)) {
          onStatus?.('Downloading free AI model… ' + Math.round(progress.progress) + '%');
        } else if (progress?.status === 'done') {
          onStatus?.('Preparing the local AI model…');
        }
      };
      const model = 'onnx-community/Qwen2.5-0.5B-Instruct';
      if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
        try {
          onStatus?.('Starting the AI model with browser GPU acceleration…');
          return await transformers.pipeline('text-generation', model, { device: 'webgpu', dtype: 'q4', progress_callback });
        } catch {
          onStatus?.('GPU acceleration is unavailable. Switching to browser CPU mode…');
        }
      }
      return await transformers.pipeline('text-generation', model, { device: 'wasm', dtype: 'q4', progress_callback });
    })().catch((error) => {
      modelPromise = null;
      throw error;
    });
  }
  return modelPromise;
}

export async function generateLocalTradingReply(
  messages: ChatTurn[],
  marketSnapshot: Quote[] = [],
  chartSnapshot?: ChartSnapshot,
  onStatus?: (message: string) => void
): Promise<string> {
  const generator = await loadModel(onStatus);
  const quotes = marketSnapshot.slice(0, 20).map((q) =>
    `${q.symbol}: bid ${q.bid ?? 'n/a'}, ask ${q.ask ?? 'n/a'}, spread ${q.spread ?? 'n/a'}, timestamp ${q.timestamp || 'unknown'}`
  ).join('\n') || 'No verified broker quote snapshot supplied.';
  const candles = chartSnapshot?.source === 'MT5_AUTHENTICATED' && (chartSnapshot.candles?.length || 0) >= 20
    ? `${chartSnapshot.symbol || 'Selected instrument'} | ${chartSnapshot.timeframe || 'Unknown timeframe'} | updated ${chartSnapshot.updatedAtUtc || 'unknown'} UTC | ${JSON.stringify(chartSnapshot.candles?.slice(-100))}`
    : 'No authenticated MT5 candle series available. Do not claim to inspect chart or invent indicators.';
  let publicMarketBrief = 'Public market news and economic calendar are unavailable right now.';
  let verifiedSignalContext = 'SIGNAL: WAIT — no verified chart and current event-risk data were supplied.';
  try {
    const [newsResponse, calendarResponse] = await Promise.all([
      fetch('/api/market-intelligence/news').catch(() => null),
      fetch('/api/market-intelligence/calendar').catch(() => null)
    ]);
    const [newsData, calendarData] = await Promise.all([
      newsResponse?.ok ? newsResponse.json().catch(() => null) : Promise.resolve(null),
      calendarResponse?.ok ? calendarResponse.json().catch(() => null) : Promise.resolve(null)
    ]);
    const headlines = Array.isArray(newsData?.items) ? newsData.items.slice(0, 8).map((item: any) =>
      `[${item.source || 'News'} | ${item.publishedAt || 'time unavailable'}] ${item.title}: ${String(item.summary || '').slice(0, 220)}`
    ) : [];
    const events = Array.isArray(calendarData?.events) ? calendarData.events.slice(0, 12).map((item: any) =>
      `[${item.date || 'time unavailable'} | ${item.country || 'N/A'} | ${item.impact || 'Unknown'} impact] ${item.title}; forecast ${item.forecast ?? 'n/a'}, previous ${item.previous ?? 'n/a'}`
    ) : [];
    publicMarketBrief = [
      'FEED UPDATE: ' + (newsData?.updatedAt || 'unknown') + ' | CALENDAR UPDATE: ' + (calendarData?.updatedAt || 'unknown'),
      'PUBLIC NEWS HEADLINES:', ...(headlines.length ? headlines : ['No headlines received.']),
      'ECONOMIC CALENDAR:', ...(events.length ? events : ['No calendar events received.'])
    ].join('\\n');
    const calendarUpdatedAt = Date.parse(String(calendarData?.updatedAt || ''));
    const calendarAge = Date.now() - calendarUpdatedAt;
    const calendarFresh = Boolean(calendarData && calendarData.stale !== true && Number.isFinite(calendarUpdatedAt) && calendarAge >= -30_000 && calendarAge <= 15 * 60_000);
    const signal = buildMarketSignal({
      symbol: chartSnapshot?.symbol || 'selected instrument',
      timeframe: chartSnapshot?.timeframe || 'M15',
      candles: (chartSnapshot?.candles || []) as Candle[],
      source: chartSnapshot?.source || 'UNAVAILABLE',
      updatedAtUtc: chartSnapshot?.updatedAtUtc || null,
      news: Array.isArray(newsData?.items) ? newsData.items.map((item: any) => ({ title: String(item.title || ''), source: String(item.source || ''), publishedAt: item.publishedAt, summary: item.summary, link: item.link })) : [],
      events: Array.isArray(calendarData?.events) ? calendarData.events : [],
      calendarFresh
    });
    verifiedSignalContext = [
      `STATUS: ${signal.status} | SETUP STRENGTH: ${signal.setupStrength}/100`,
      `REASON: ${signal.reason}`,
      `INSTRUMENT: ${signal.symbol} | TIMEFRAME: ${signal.timeframe} | LAST CLOSE: ${signal.lastPrice}`,
      `EMA20: ${signal.ema20} | EMA50: ${signal.ema50} | RSI14: ${signal.rsi14} | ATR14: ${signal.atr14}`,
      `ENTRY REFERENCE: ${signal.entry ?? 'none'} | STOP REFERENCE: ${signal.stopLoss ?? 'none'} | TARGET REFERENCE: ${signal.takeProfit ?? 'none'}`,
      `WARNINGS: ${signal.warnings.join('; ') || 'none'}`
    ].join('\\n');
  } catch {
    // The assistant remains usable with the broker snapshots even when public feeds fail.
  }
  const system = `You are ALGONEX Trading Sidekick, a knowledgeable, careful trading education and market-analysis assistant. Cover forex, macroeconomics, central banks, technical analysis, indicators, strategies, risk management and trading psychology.
Be concise, structured and explain reasoning. Separate supplied facts from interpretation and scenarios. Never invent current prices, news, chart patterns, indicator values or economic events. Quote snapshots are only as current as their timestamps; call them stale if older than 30 seconds or timestamp is missing. The candle data, if present, is authenticated MT5 OHLC; analyse trend structure, EMA20/50, RSI14 and ATR14 only when calculable from enough candles, and give bullish/bearish scenarios with invalidation. Without candles, say chart data is unavailable; never pretend to see a TradingView embed.
This local model has no built-in internet search. You may use only the public news and economic-calendar feed excerpts supplied in the prompt; cite their feed timestamp in prose and do not imply broader web research. Do not claim to know breaking news beyond those excerpts. If asked about current conditions without reliable data, state that limitation and identify what data is needed. Treat the supplied deterministic signal-engine result as authoritative for BUY/SELL/WAIT: never upgrade WAIT to a directional call or contradict the engine. Explain the evidence and limitations. Never promise profits or certainty. Educational only; do not place trades or bypass account controls. The combined open-risk ceiling remains 2.0% per account.`;
  const history = messages.slice(-10).map(m => (m.role === 'assistant' ? 'Assistant: ' : 'Trader: ') + m.text).join('\n');
  const prompt = `<|im_start|>system\n${system}\n\nPUBLIC MARKET RESEARCH:\n${publicMarketBrief}\n\nVERIFIED SIGNAL ENGINE RESULT:\n${verifiedSignalContext}\n\nMARKET QUOTES:\n${quotes}\n\nSELECTED CHART:\n${candles}\n<|im_end|>\n${history}\n<|im_start|>assistant\n`;
  onStatus?.('Analysing with the free on-device model…');
  const output = await generator(prompt, {
    max_new_tokens: 550,
    temperature: 0.35,
    do_sample: true,
    repetition_penalty: 1.08,
    return_full_text: false
  });
  const generated = output?.[0]?.generated_text;
  const answer = typeof generated === 'string' ? generated.trim() : '';
  if (!answer) throw new Error('The local AI model returned an empty answer. Please try again.');
  return answer.replace(/<\|im_end\|>[\s\S]*$/, '').trim();
}
