export type GeminiChatMessage = { role: 'user' | 'assistant'; text: string };
export type GeminiQuote = { symbol: string; bid?: number; ask?: number; spread?: number; timestamp?: string };
export type GeminiChartSnapshot = {
  symbol?: string;
  timeframe?: string;
  source?: string;
  updatedAtUtc?: string;
  candles?: { timeUtc: string; open: number; high: number; low: number; close: number; volume?: number }[];
};

type CachedFeeds = { at: number; news: any[]; events: any[]; calendarUpdatedAt: string; calendarStale: boolean };
let feedCache: CachedFeeds | null = null;
let feedRequest: Promise<CachedFeeds> | null = null;

export function needsLiveMarketContext(question: string): boolean {
  // Only fetch live feeds/candles for questions that actually need current market evidence.
  // General trading education should go straight to Gemini without feed or MT5 lookup delays.
  return /\b(price|quote|chart|technical analysis|signal|buy|sell|trade setup|enter|entry|exit|hold|open position|close position|eurusd|gbpusd|usdjpy|xauusd|gold price|silver price|btc|bitcoin|eth|crypto price|forex market|market today|market now|latest news|economic news|trend now|support|resistance|spread|volatility|cpi|fomc|nfp|interest rate|economic calendar)\b/i.test(question);
}

async function getCachedFeeds(): Promise<CachedFeeds> {
  if (feedCache && Date.now() - feedCache.at < 120_000) return feedCache;
  if (!feedRequest) {
    feedRequest = (async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 1800);
      try {
        const [newsResponse, calendarResponse] = await Promise.all([
          fetch('/api/market-intelligence/news', { cache: 'no-store', signal: controller.signal }).catch(() => null),
          fetch('/api/market-intelligence/calendar', { cache: 'no-store', signal: controller.signal }).catch(() => null)
        ]);
        const [newsData, calendarData] = await Promise.all([
          newsResponse?.ok ? newsResponse.json().catch(() => null) : Promise.resolve(null),
          calendarResponse?.ok ? calendarResponse.json().catch(() => null) : Promise.resolve(null)
        ]);
        const result: CachedFeeds = {
          at: Date.now(),
          news: Array.isArray(newsData?.items) ? newsData.items.slice(0, 5) : [],
          events: Array.isArray(calendarData?.events) ? calendarData.events.slice(0, 8) : [],
          calendarUpdatedAt: calendarData?.updatedAt || '',
          calendarStale: calendarData?.stale === true
        };
        feedCache = result;
        return result;
      } finally {
        window.clearTimeout(timeout);
        feedRequest = null;
      }
    })();
  }
  return feedRequest;
}

export function preloadGeminiMarketFeeds(): void {
  void getCachedFeeds().catch(() => undefined);
}

export async function askGeminiTradingAssistant(
  messages: GeminiChatMessage[],
  marketSnapshot: GeminiQuote[] = [],
  chartSnapshot?: GeminiChartSnapshot,
  onStatus?: (message: string) => void,
  displayName?: string,
  chartImageDataUrl?: string,
  language: 'English' | 'Urdu' | 'Hindi' | 'Arabic' = 'English',
  onChunk?: (chunk: string) => void
): Promise<string> {
  const latestQuestion = messages[messages.length - 1]?.text || '';
  const needsMarket = needsLiveMarketContext(latestQuestion);
  onStatus?.(needsMarket ? 'Checking recent market context…' : 'Gemini is preparing your answer…');
  const feeds = needsMarket ? await getCachedFeeds() : { news: [], events: [], calendarUpdatedAt: '', calendarStale: true };
  onStatus?.('Gemini is answering…');
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: messages.slice(-8),
      displayName: (displayName || '').slice(0, 60),
      language,
      chartImageDataUrl,
      marketSnapshot: marketSnapshot.slice(0, 30),
      chartSnapshot: chartSnapshot ? {
        ...chartSnapshot,
        candles: (chartSnapshot.candles || []).slice(-60)
      } : undefined,
      news: feeds.news,
      events: feeds.events,
      calendarUpdatedAt: feeds.calendarUpdatedAt,
      calendarStale: feeds.calendarStale
    })
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(payload?.error || 'Gemini assistant request failed.');
    (error as any).code = payload?.code;
    throw error;
  }
  if (!response.body) throw new Error('Streaming response is unavailable in this browser.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() || '';
    for (const event of events) {
      const dataLine = event.split('\n').find(line => line.startsWith('data: '));
      if (!dataLine) continue;
      const data = dataLine.slice(6);
      if (data === '[DONE]') continue;
      const payload = JSON.parse(data);
      if (payload.error) throw new Error(payload.error);
      if (typeof payload.text === 'string' && payload.text) {
        answer += payload.text;
        onChunk?.(payload.text);
      }
    }
  }
  if (!answer.trim()) throw new Error('Gemini returned an empty response. Please try again.');
  return answer.trim();
}
