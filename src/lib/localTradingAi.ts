import { buildMarketSignal } from './marketSignalEngine';

type ChatTurn = { role: 'user' | 'assistant'; text: string };
type Quote = { symbol: string; bid?: number; ask?: number; spread?: number; timestamp?: string };
type Candle = { timeUtc: string; open: number; high: number; low: number; close: number; volume: number };
type ChartSnapshot = { symbol?: string; timeframe?: string; source?: string; updatedAtUtc?: string; candles?: Candle[] };
type FeedItem = { title?: string; source?: string; publishedAt?: string; summary?: string; link?: string };
type CalendarEvent = { title?: string; country?: string; date?: string; impact?: string; actual?: string; forecast?: string; previous?: string };
type FeedCache = { at: number; news: FeedItem[]; events: CalendarEvent[]; newsUpdatedAt?: string; calendarUpdatedAt?: string; calendarStale: boolean };

let feedCache: FeedCache | null = null;
const CACHE_MS = 30_000;

async function getMarketFeeds(): Promise<FeedCache> {
  if (feedCache && Date.now() - feedCache.at < CACHE_MS) return feedCache;
  const responses = await Promise.all([
    fetch('/api/market-intelligence/news').catch(() => null),
    fetch('/api/market-intelligence/calendar').catch(() => null)
  ]);
  const data = await Promise.all([
    responses[0]?.ok ? responses[0].json().catch(() => null) : Promise.resolve(null),
    responses[1]?.ok ? responses[1].json().catch(() => null) : Promise.resolve(null)
  ]);
  const newsData = data[0];
  const calendarData = data[1];
  const calendarUpdatedAt = Date.parse(String(calendarData?.updatedAt || ''));
  const calendarAge = Date.now() - calendarUpdatedAt;
  feedCache = {
    at: Date.now(),
    news: Array.isArray(newsData?.items) ? newsData.items.slice(0, 12) : [],
    events: Array.isArray(calendarData?.events) ? calendarData.events.slice(0, 20) : [],
    newsUpdatedAt: newsData?.updatedAt,
    calendarUpdatedAt: calendarData?.updatedAt,
    calendarStale: !calendarData || calendarData.stale === true || !Number.isFinite(calendarUpdatedAt) || calendarAge < -30_000 || calendarAge > 15 * 60_000
  };
  return feedCache;
}

const fmt = (value: number | undefined, digits = 5) =>
  typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : 'unavailable';

function educationalAnswer(question: string): string | null {
  const q = question.toLowerCase();
  if (/\b(rsi|relative strength)\b/.test(q)) return 'RSI measures momentum from 0 to 100. Traders often watch above 70 as potentially overbought and below 30 as potentially oversold, but these are not automatic reversal signals. In a strong trend RSI can remain elevated or depressed. Look for divergence, price structure and confirmation.';
  if (/\b(ema|moving average|sma)\b/.test(q)) return 'A moving average smooths price data. EMA gives more weight to recent prices; SMA weights observations evenly. A faster average above a slower one can be a trend clue, but moving-average crosses lag and can give false signals in sideways markets.';
  if (/\b(support|resistance)\b/.test(q)) return 'Support is an area where demand has previously slowed a decline; resistance is an area where supply has slowed a rise. Treat them as zones, not guaranteed prices. Look for repeated reactions, candle closes and a clear invalidation level.';
  if (/\b(atr|average true range|volatility)\b/.test(q)) return 'ATR estimates recent price movement, not direction. A higher ATR means wider typical movement and may require smaller position size or a wider stop. Interpret it against the instrument and timeframe.';
  if (/\b(leverage|margin)\b/.test(q)) return 'Leverage lets a smaller margin control a larger position, magnifying both gains and losses. Check margin requirements, broker stop-out rules and the cash loss at your stop before entering. Never size a trade from leverage alone.';
  if (/\b(risk.?reward|risk to reward|position siz|lot siz|stop.?loss)\b/.test(q)) return 'Start with the maximum cash amount you are willing to lose, then calculate position size from the entry-to-stop distance and instrument contract value. A 2:1 reward-to-risk target means planned reward is twice planned risk; it does not make a win more likely. ALGONEX account open risk must remain within its 2.0% ceiling.';
  if (/\b(cpi|inflation|interest rate|central bank|fomc|federal reserve|ecb|rate decision)\b/.test(q)) return 'Inflation and central-bank expectations can move currencies through changes in expected interest-rate paths. Compare the actual release with expectations, assess the statement and guidance, and watch the market reaction. The first price move can reverse; do not assume a headline has a simple bullish or bearish meaning.';
  if (/\b(spread|bid|ask)\b/.test(q)) return 'Bid is generally the price at which you can sell; ask is generally the price at which you can buy. The spread is ask minus bid and is an immediate transaction cost. Spreads can widen around news, rollover and thin liquidity.';
  if (/\b(scalp|scalping|day trad|swing trad)\b/.test(q)) return 'Scalping targets small moves and requires tight execution and cost control. Day trading closes positions within a session. Swing trading holds for multi-session moves and needs wider stops and patience. Choose based on available time, costs, volatility tolerance and a tested process.';
  if (/\b(fibonacci|fib)\b/.test(q)) return 'Fibonacci retracement levels are reference zones drawn across a meaningful price swing. Traders commonly monitor 38.2%, 50% and 61.8%, but these levels are not predictive on their own. Combine them with structure and a defined invalidation point.';
  if (/\b(hedg|correlation)\b/.test(q)) return 'Correlated positions can concentrate risk even when they use different symbols. Several USD pairs may share the same underlying currency exposure. Assess combined account exposure rather than treating every trade as independent.';
  return null;
}

export async function generateLocalTradingReply(
  messages: ChatTurn[],
  marketSnapshot: Quote[] = [],
  chartSnapshot?: ChartSnapshot,
  onStatus?: (message: string) => void
): Promise<string> {
  const question = [...messages].reverse().find(message => message.role === 'user')?.text?.trim() || '';
  if (!question) return 'Ask me a trading question and I will help using the data available in ALGONEX.';
  onStatus?.('Checking recent market data…');

  let feeds: FeedCache = { at: Date.now(), news: [], events: [], calendarStale: true };
  try { feeds = await getMarketFeeds(); } catch { /* Continue with cached chart and broker data. */ }

  const signal = buildMarketSignal({
    symbol: chartSnapshot?.symbol || 'selected instrument',
    timeframe: chartSnapshot?.timeframe || 'M15',
    candles: (chartSnapshot?.candles || []) as any,
    source: chartSnapshot?.source || 'UNAVAILABLE',
    updatedAtUtc: chartSnapshot?.updatedAtUtc || null,
    news: feeds.news.map(item => ({
      title: String(item.title || ''), source: String(item.source || ''),
      publishedAt: item.publishedAt, summary: item.summary, link: item.link
    })),
    events: feeds.events.map(item => ({
      title: String(item.title || ''), country: String(item.country || ''),
      date: String(item.date || ''), impact: String(item.impact || ''),
      actual: item.actual, forecast: item.forecast, previous: item.previous
    })),
    calendarFresh: !feeds.calendarStale
  });

  const q = question.toLowerCase();
  const current = /\b(today|now|currently|right now|latest|live|market condition|what is happening|what's happening|what will happen|outlook)\b/.test(q);
  const asksSignal = /\b(signal|buy|sell|entry|trade setup|should i enter)\b/.test(q);
  const asksChart = /\b(chart|technical|trend|candles|candle|ema|rsi|support|resistance|analyse|analyze)\b/.test(q);
  const asksNews = /\b(news|headline|economic calendar|events|cpi|nfp|fomc|rate decision)\b/.test(q);
  const symbolMatch = question.match(/\b(EURUSD|GBPUSD|USDJPY|AUDUSD|USDCAD|USDCHF|NZDUSD|XAUUSD|XAGUSD|BTCUSD|ETHUSD)\b/i);
  const requestedSymbol = symbolMatch ? symbolMatch[0].toUpperCase() : '';

  if (asksNews || (current && !asksSignal && !asksChart)) {
    const lines = ['MARKET NEWS AND EVENT BRIEF'];
    if (feeds.news.length) {
      lines.push('Recent feed headlines:');
      feeds.news.slice(0, 6).forEach(item => lines.push('• ' + (item.title || 'Untitled') + (item.source ? ' — ' + item.source : '') + (item.publishedAt ? ' (' + item.publishedAt + ')' : '')));
    } else lines.push('The public news feed is not returning headlines right now.');
    if (feeds.events.length) {
      lines.push('', 'Economic calendar:');
      feeds.events.slice(0, 8).forEach(item => lines.push('• ' + (item.date || 'Time unavailable') + ' | ' + (item.impact || 'Impact unknown') + ' | ' + (item.country || 'Market') + ' — ' + (item.title || 'Event') + ' (forecast: ' + (item.forecast ?? 'n/a') + ', previous: ' + (item.previous ?? 'n/a') + ')'));
    } else lines.push('', 'No calendar events are currently available from the feed.');
    lines.push('', 'Feed timestamps — news: ' + (feeds.newsUpdatedAt || 'unavailable') + '; calendar: ' + (feeds.calendarUpdatedAt || 'unavailable') + '.');
    lines.push('Headlines are context, not trade instructions. Verify original releases and market reaction before acting.');
    return lines.join('\n');
  }

  if (asksSignal || asksChart || current) {
    const quote = marketSnapshot.find(item => !requestedSymbol || item.symbol.toUpperCase().includes(requestedSymbol));
    const digits = signal.lastPrice > 0 && signal.lastPrice < 10 ? 5 : 2;
    const lines = [signal.symbol + ' ' + signal.timeframe + ' — ' + signal.status, signal.reason];
    if (signal.lastPrice > 0) {
      lines.push('', 'Last candle close: ' + fmt(signal.lastPrice, digits));
      lines.push('EMA20: ' + fmt(signal.ema20, digits) + ' | EMA50: ' + fmt(signal.ema50, digits));
      lines.push('RSI14: ' + fmt(signal.rsi14, 2) + ' | ATR14: ' + fmt(signal.atr14, digits));
    }
    if (signal.status !== 'WAIT' && signal.entry !== null) {
      lines.push('', 'Entry reference: ' + fmt(signal.entry, digits));
      lines.push('Stop reference: ' + fmt(signal.stopLoss ?? undefined, digits));
      lines.push('Target reference: ' + fmt(signal.takeProfit ?? undefined, digits));
      lines.push('These are analytical reference levels, not an instruction or an executed order.');
    }
    if (quote) {
      const age = quote.timestamp ? Date.now() - Date.parse(quote.timestamp) : Infinity;
      lines.push('', 'Broker quote: ' + quote.symbol + ' bid ' + fmt(quote.bid) + ', ask ' + fmt(quote.ask) + ', spread ' + fmt(quote.spread) + (age >= 0 && age <= 30_000 ? ' (recent timestamp).' : ' (timestamp stale or unavailable).'));
    } else if (requestedSymbol) lines.push('', 'No matching broker quote for ' + requestedSymbol + ' was supplied in this chat snapshot.');
    if (signal.news.length) {
      lines.push('', 'Relevant headlines:');
      signal.news.forEach(item => lines.push('• ' + item.title + (item.source ? ' — ' + item.source : '')));
    }
    if (signal.events.length) {
      lines.push('', 'Relevant calendar events:');
      signal.events.forEach(item => lines.push('• ' + item.date + ' | ' + item.impact + ' | ' + item.title));
    }
    if (signal.warnings.length) lines.push('', 'Data warnings:', ...signal.warnings.map(warning => '• ' + warning));
    lines.push('', 'WAIT is intentional when verified candles, fresh calendar data or sufficient technical confirmation are missing.');
    return lines.join('\n');
  }

  const educational = educationalAnswer(question);
  if (educational) return educational;

  if (/\b(price|quote|spread)\b/.test(q) && marketSnapshot.length) {
    return 'Available broker quote snapshot:\n' + marketSnapshot.slice(0, 8).map(item => {
      const age = item.timestamp ? Date.now() - Date.parse(item.timestamp) : Infinity;
      return '• ' + item.symbol + ': bid ' + fmt(item.bid) + ', ask ' + fmt(item.ask) + ', spread ' + fmt(item.spread) + (age >= 0 && age <= 30_000 ? ' (recent)' : ' (stale/unverified timestamp)');
    }).join('\n');
  }

  return [
    'I can help with forex, gold, crypto, market structure, indicators, economic news, strategies and trading risk.',
    '',
    'For live analysis, ask: “Analyse EURUSD M15”, “What is moving gold today?” or “Show the current signal for GBPUSD”. I will use the latest broker, chart and feed data available and identify missing data.',
    '',
    'For learning, try: “Explain RSI”, “How do I calculate lot size?” or “What is a sensible risk-to-reward process?”'
  ].join('\n');
}
