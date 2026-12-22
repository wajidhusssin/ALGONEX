export type GeminiChatMessage = { role: 'user' | 'assistant'; text: string };
export type GeminiQuote = { symbol: string; bid?: number; ask?: number; spread?: number; timestamp?: string };
export type GeminiChartSnapshot = {
  symbol?: string;
  timeframe?: string;
  source?: string;
  updatedAtUtc?: string;
  candles?: { timeUtc: string; open: number; high: number; low: number; close: number; volume?: number }[];
};

export async function askGeminiTradingAssistant(
  messages: GeminiChatMessage[],
  marketSnapshot: GeminiQuote[] = [],
  chartSnapshot?: GeminiChartSnapshot,
  onStatus?: (message: string) => void,
  displayName?: string
): Promise<string> {
  onStatus?.('Checking current market headlines and calendar…');
  const [newsResponse, calendarResponse] = await Promise.all([
    fetch('/api/market-intelligence/news', { cache: 'no-store' }).catch(() => null),
    fetch('/api/market-intelligence/calendar', { cache: 'no-store' }).catch(() => null)
  ]);
  const [newsData, calendarData] = await Promise.all([
    newsResponse?.ok ? newsResponse.json().catch(() => null) : Promise.resolve(null),
    calendarResponse?.ok ? calendarResponse.json().catch(() => null) : Promise.resolve(null)
  ]);

  onStatus?.('Gemini is analysing your question and available market data…');
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: messages.slice(-14),
      displayName: (displayName || '').slice(0, 60),
      marketSnapshot: marketSnapshot.slice(0, 30),
      chartSnapshot: chartSnapshot ? {
        ...chartSnapshot,
        candles: (chartSnapshot.candles || []).slice(-120)
      } : undefined,
      news: Array.isArray(newsData?.items) ? newsData.items.slice(0, 12) : [],
      events: Array.isArray(calendarData?.events) ? calendarData.events.slice(0, 20) : [],
      calendarUpdatedAt: calendarData?.updatedAt || '',
      calendarStale: calendarData?.stale === true
    })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error || 'Gemini assistant request failed.');
    (error as any).code = payload?.code;
    throw error;
  }
  if (typeof payload?.answer !== 'string' || !payload.answer.trim()) {
    throw new Error('Gemini returned an empty response. Please try again.');
  }
  return payload.answer.trim();
}
