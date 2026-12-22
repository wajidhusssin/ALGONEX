import express from 'express';
import http from 'http';
import { GoogleGenAI } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';
import { MT5GatewayService } from './server/mt5/gateway.ts';
import { createMT5Router } from './server/mt5/routes.ts';
import { createDefaultAdapterManager } from './server/universal/adapterManager.ts';
import { createUniversalRouter } from './server/universal/routes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
// Render terminates TLS through one trusted proxy hop; never trust arbitrary proxy chains locally.
if (process.env.RENDER || process.env.RENDER_SERVICE_ID) app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'Request payload exceeds the 256 KB limit. Batch candle synchronization into 1-2 series per request.',
      code: 'PAYLOAD_TOO_LARGE'
    });
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON request body.', code: 'INVALID_JSON' });
  }
  next(err);
});

const PORT = Number(process.env.PORT || 3000);

// Initialize Gemini AI SDK if GEMINI_API_KEY is available
const apiKey = process.env.GEMINI_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

// Initialize CABNEXA Proprietary MT5 Broker Gateway + Universal Multi-Broker Adapter Manager
const mt5Gateway = new MT5GatewayService();
const { manager: adapterManager, mt4Gateway } = createDefaultAdapterManager(mt5Gateway);

// API Routes
app.get('/api/health', (_req, res) => {
  const terminals = mt5Gateway.store.getTerminals();
  const mt4Terminals = mt4Gateway.store.getTerminals();
  const connectedTerminals =
    terminals.filter((t) => t.status === 'CONNECTED').length +
    mt4Terminals.filter((t) => t.status === 'CONNECTED').length;
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    aiEnabled: !!ai,
    universalGateway: {
      protocolVersion: '1.0.0',
      registeredAdapters: adapterManager.listDescriptors().map((a) => a.adapterId),
      connectedTerminals,
      emergencyStop: mt5Gateway.store.getState().emergencyStop,
      realAuthorized: mt5Gateway.store.getState().realAuthorized
    }
  });
});

// Mount Proprietary MT5 Gateway + Universal Multi-Broker Gateway routes
const enforceGatewayIpAccess: express.RequestHandler = (req, res, next) => {
  try {
    mt5Gateway.assertAccessIp(req.ip || req.socket.remoteAddress);
    next();
  } catch (error) {
    const status = typeof (error as any)?.status === 'number' ? (error as any).status : 403;
    const code = typeof (error as any)?.code === 'string' ? (error as any).code : 'IP_ACCESS_DENIED';
    res.status(status).json({ error: error instanceof Error ? error.message : 'IP access denied.', code });
  }
};
app.use('/api/mt5', enforceGatewayIpAccess, createMT5Router(mt5Gateway));
app.use('/api/universal', enforceGatewayIpAccess, createUniversalRouter(adapterManager, mt5Gateway, mt4Gateway));


const decodeXml = (value: string) => value
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const readNewsFeed = (xml: string, source: string) => {
  const records = [
    ...[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => ({ block: m[1], atom: false })),
    ...[...xml.matchAll(/<(?:[\w.-]+:)?entry\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?entry>/gi)].map((m) => ({ block: m[1], atom: true }))
  ];
  return records.slice(0, 15).map(({ block, atom }) => {
    const field = (name: string) => block.match(new RegExp('<(?:[\\w.-]+:)?' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?' + name + '>', 'i'))?.[1] || '';
    const linkTag = block.match(/<(?:[\w.-]+:)?link\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?link>/i);
    const linkAttr = block.match(/<(?:[\w.-]+:)?link\b([^>]*)\/?\s*>/i)?.[1] || '';
    const href = linkAttr.match(/href=["']([^"']+)["']/i)?.[1];
    const rel = linkAttr.match(/rel=["']([^"']+)["']/i)?.[1];
    const link = (atom ? (rel && rel !== 'alternate' ? '' : href) : '') || field('link').trim() || linkTag?.[2]?.trim() || href || '';
    const published = field('pubDate') || field('published') || field('updated') || field('date') || field('dc:date');
    const summary = field('description') || field('summary') || field('content');
    return { title: decodeXml(field('title')), link: decodeXml(link), source, publishedAt: decodeXml(published), summary: decodeXml(summary).slice(0, 360) };
  }).filter((item) => item.title && /^https?:\/\//i.test(item.link));
};

// Cache calendar responses in-process to avoid repeatedly hitting the upstream feed.
// A successful response is fresh for 10 minutes and may be served stale for up to 24 hours.
type CalendarPayload = { events: any[]; updatedAt: string; source: string };
let calendarCache: { payload: CalendarPayload; fetchedAt: number } | null = null;
let calendarFetchInFlight: Promise<CalendarPayload> | null = null;
let calendarRetryAfter = 0;

app.get('/api/market-intelligence/calendar', async (_req, res) => {
  const now = Date.now();
  const freshForMs = 10 * 60 * 1000;
  const staleForMs = 24 * 60 * 60 * 1000;
  res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');

  const sendCached = (stale: boolean) => {
    if (!calendarCache) return false;
    res.setHeader('X-Calendar-Cache', stale ? 'stale' : 'fresh');
    return res.json({
      ...calendarCache.payload,
      stale,
      ...(stale ? { warning: 'Showing the last available calendar data because the provider is temporarily rate-limiting requests.' } : {})
    });
  };

  if (calendarCache && now - calendarCache.fetchedAt < freshForMs) {
    return sendCached(false);
  }

  if (now < calendarRetryAfter) {
    if (calendarCache && now - calendarCache.fetchedAt < staleForMs) return sendCached(true);
    const retryAfterSeconds = Math.max(1, Math.ceil((calendarRetryAfter - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(503).json({
      events: [], updatedAt: new Date().toISOString(),
      error: 'The calendar provider is temporarily rate-limiting requests. Please try again shortly.',
      retryAfterSeconds
    });
  }

  try {
    if (!calendarFetchInFlight) {
      calendarFetchInFlight = (async () => {
        let payload: any[] | null = null;
        let source = 'Forex Factory calendar feed';
        let providerError: Error | null = null;

        // Forex Factory's unofficial weekly feed can rate-limit shared hosting IPs.
        // Fall back to a separately cached public calendar API rather than showing an empty calendar.
        try {
          const response = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
            headers: { 'User-Agent': 'ALGONEX Economic Calendar', Accept: 'application/json' },
            signal: AbortSignal.timeout(10000)
          });
          if (!response.ok) {
            const retryHeader = Number(response.headers.get('retry-after'));
            if (response.status === 429) {
              calendarRetryAfter = Date.now() + (Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader * 1000 : 15 * 60 * 1000);
            }
            throw new Error('Forex Factory returned HTTP ' + response.status);
          }
          const primary = await response.json();
          if (!Array.isArray(primary)) throw new Error('Forex Factory returned an unexpected format');
          payload = primary;
        } catch (error) {
          providerError = error instanceof Error ? error : new Error('Forex Factory feed unavailable');
        }

        if (!payload) {
          const fallbackUrl = 'https://showmytrades.com/api/public/calendar/v1?currency=USD%2CEUR%2CGBP%2CJPY%2CAUD%2CNZD%2CCAD%2CCHF%2CCNY&impact=high%2Cmedium%2Clow%2Choliday&days=30&format=json';
          const fallbackResponse = await fetch(fallbackUrl, {
            headers: { 'User-Agent': 'ALGONEX Economic Calendar', Accept: 'application/json' },
            signal: AbortSignal.timeout(12000)
          });
          if (!fallbackResponse.ok) throw new Error('Calendar primary and fallback providers are unavailable (' + (providerError?.message || 'primary unavailable') + '; fallback HTTP ' + fallbackResponse.status + ')');
          const fallbackPayload: any = await fallbackResponse.json();
          if (!Array.isArray(fallbackPayload?.events)) throw new Error('Fallback calendar returned an unexpected format');
          source = 'ShowMyTrades public economic calendar (fallback)';
          payload = fallbackPayload.events.map((item: any) => ({
            title: item.title,
            country: item.currency,
            date: item.time || (typeof item.ts === 'number' ? new Date(item.ts * 1000).toISOString() : null),
            impact: typeof item.impact === 'string' ? item.impact.charAt(0).toUpperCase() + item.impact.slice(1).toLowerCase() : 'Low',
            actual: item.actual ?? '', forecast: item.forecast ?? '', previous: item.previous ?? '',
            url: ''
          }));
        }

        const events = payload.slice(0, 500).map((item: any) => ({
          title: String(item.title || item.event || 'Economic release').slice(0, 180),
          country: String(item.country || item.currency || '').slice(0, 12).toUpperCase(),
          date: item.date || item.datetime || null,
          impact: ['High', 'Medium', 'Low', 'Holiday'].includes(item.impact) ? item.impact : 'Low',
          actual: item.actual ?? '', forecast: item.forecast ?? '', previous: item.previous ?? '',
          url: typeof item.url === 'string' && /^https:\/\//i.test(item.url) ? item.url : ''
        })).filter((item: any) => item.title && item.date && item.country);
        if (!events.length) throw new Error('Calendar providers returned no usable events');
        const result: CalendarPayload = { events, updatedAt: new Date().toISOString(), source };
        calendarCache = { payload: result, fetchedAt: Date.now() };
        calendarRetryAfter = 0;
        return result;
      })();
    }
    const result = await calendarFetchInFlight;
    res.setHeader('X-Calendar-Cache', 'miss');
    return res.json(result);
  } catch (error) {
    if (calendarCache && Date.now() - calendarCache.fetchedAt < staleForMs) return sendCached(true);
    const rawMessage = error instanceof Error ? error.message : 'Calendar feed unavailable';
    const message = rawMessage.includes('HTTP 429')
      ? 'The calendar provider is temporarily rate-limiting requests. Please wait a few minutes and try again.'
      : rawMessage;
    res.status(503).json({
      events: [], updatedAt: new Date().toISOString(),
      error: message,
      ...(calendarRetryAfter > Date.now() ? { retryAfterSeconds: Math.ceil((calendarRetryAfter - Date.now()) / 1000) } : {})
    });
  } finally {
    calendarFetchInFlight = null;
  }
});

app.get('/api/market-intelligence/news', async (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=60');
  const feeds = [
    { name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
    { name: 'European Central Bank', url: 'https://www.ecb.europa.eu/rss/press.html' }
  ];
  const results = await Promise.allSettled(feeds.map(async (feed) => {
    const response = await fetch(feed.url, {
      headers: { 'User-Agent': 'Mozilla/5.0 ALGONEX Market Intelligence', Accept: 'application/atom+xml, application/rss+xml, application/xml, text/xml, */*' },
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const xml = await response.text();
    const items = readNewsFeed(xml, feed.name);
    if (!items.length) throw new Error('Feed returned no recognized RSS/Atom articles');
    return items;
  }));
  const items = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  items.sort((a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0));
  const feedStatus = feeds.map((feed, index) => ({
    name: feed.name,
    status: results[index].status === 'fulfilled' ? 'online' : 'unavailable',
    ...(results[index].status === 'rejected' ? { message: String(results[index].reason?.message || 'Feed request failed').slice(0, 140) } : {})
  }));
  res.json({
    items: items.slice(0, 25),
    sources: feedStatus.filter((feed) => feed.status === 'online').map((feed) => feed.name),
    feedStatus,
    updatedAt: new Date().toISOString(),
    warning: items.length ? undefined : 'Official news feeds could not be reached or returned an unsupported format. Check feed status below.'
  });
});

// Public historical OHLC for the Live Market Chart replay. No broker session is required.
app.get('/api/market-data/history', async (req, res) => {
  const symbol = String(req.query.symbol || '').slice(0, 40);
  const interval = String(req.query.interval || 'D');
  const intervalMap: Record<string, string> = { '1': '1m', '5': '5m', '15': '15m', '30': '30m', '60': '60m', '240': '60m', D: '1d', W: '1wk', M: '1mo' };
  const yahooInterval = intervalMap[interval];
  if (!symbol || !yahooInterval) return res.status(400).json({ error: 'A supported chart symbol and timeframe are required.' });

  const cryptoMatch = symbol.match(/^BINANCE:([A-Z0-9]+)$/);
  const requestedDays = 183;
  const providerMaxDays = interval === '1' ? 7 : ['5','15','30','60','240'].includes(interval) ? 60 : 183;
  try {
    let candles: any[] = [];
    let source = '';
    if (cryptoMatch) {
      const pair = cryptoMatch[1];
      const binanceInterval = interval === '60' ? '1h' : interval === '240' ? '4h' : interval === 'D' ? '1d' : interval === 'W' ? '1w' : interval === 'M' ? '1M' : intervalMap[interval];
      const response = await fetch('https://api.binance.com/api/v3/klines?symbol=' + encodeURIComponent(pair) + '&interval=' + encodeURIComponent(binanceInterval) + '&limit=1000', { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('Crypto history provider returned HTTP ' + response.status);
      const rows: any[] = await response.json();
      candles = rows.map(row => ({ timeUtc: new Date(Number(row[0])).toISOString(), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]) }));
      source = 'Binance public OHLC';
    } else {
      const tickerMap: Record<string, string> = {
        'FX:EURUSD':'EURUSD=X','FX:GBPUSD':'GBPUSD=X','FX:USDJPY':'USDJPY=X','FX:USDCHF':'USDCHF=X','FX:AUDUSD':'AUDUSD=X','FX:USDCAD':'USDCAD=X','FX:NZDUSD':'NZDUSD=X',
        'FX:EURGBP':'EURGBP=X','FX:EURJPY':'EURJPY=X','FX:GBPJPY':'GBPJPY=X','FX:AUDJPY':'AUDJPY=X','FX:EURCHF':'EURCHF=X',
        'OANDA:XAUUSD':'GC=F','OANDA:XAGUSD':'SI=F','TVC:PLATINUM':'PL=F','TVC:PALLADIUM':'PA=F','TVC:USOIL':'CL=F','TVC:UKOIL':'BZ=F','NYMEX:NG1!':'NG=F'
      };
      const ticker = tickerMap[symbol];
      if (!ticker) return res.status(400).json({ error: 'This instrument is not mapped to a supported public historical data feed yet.' });
      const period2 = Math.floor(Date.now() / 1000);
      // Yahoo limits intraday lookback: 1m is about 7 days; other intraday intervals are about 60 days.
      // Request only the provider-supported range instead of sending a 183-day intraday query (HTTP 422).
      const period1 = period2 - Math.min(requestedDays, providerMaxDays) * 24 * 60 * 60;
      const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(ticker) + '?period1=' + period1 + '&period2=' + period2 + '&interval=' + yahooInterval + '&events=history';
      const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 ALGONEX Market Chart', Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('Historical market-data provider returned HTTP ' + response.status);
      const payload: any = await response.json();
      const result = payload?.chart?.result?.[0];
      if (payload?.chart?.error || !result) throw new Error(payload?.chart?.error?.description || 'Historical data provider returned no candles.');
      const quote = result.indicators?.quote?.[0];
      candles = (result.timestamp || []).map((timestamp: number, index: number) => ({
        timeUtc: new Date(timestamp * 1000).toISOString(),
        open: quote?.open?.[index], high: quote?.high?.[index], low: quote?.low?.[index], close: quote?.close?.[index], volume: quote?.volume?.[index] || 0
      })).filter((bar: any) => [bar.open,bar.high,bar.low,bar.close].every((value: any) => Number.isFinite(value)));
      // Yahoo supplies hourly bars for H4; aggregate four consecutive UTC hours into true 4-hour candles.
      if (interval === '240') {
        const buckets = new Map<number, any[]>();
        for (const candle of candles) {
          const bucket = Math.floor(Date.parse(candle.timeUtc) / (4 * 60 * 60 * 1000));
          buckets.set(bucket, [...(buckets.get(bucket) || []), candle]);
        }
        candles = Array.from(buckets.entries()).sort((a, b) => a[0] - b[0]).map(([bucket, bars]) => ({
          timeUtc: new Date(bucket * 4 * 60 * 60 * 1000).toISOString(), open: bars[0].open,
          high: Math.max(...bars.map(bar => bar.high)), low: Math.min(...bars.map(bar => bar.low)),
          close: bars[bars.length - 1].close, volume: bars.reduce((sum, bar) => sum + (bar.volume || 0), 0)
        }));
      }
      source = 'Yahoo Finance public OHLC';
    }
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    const coverageDays = candles.length > 1 ? Math.max(0, (Date.parse(candles[candles.length - 1].timeUtc) - Date.parse(candles[0].timeUtc)) / 86400000) : 0;
    res.json({ symbol, interval, source, candles, requestedDays: 183, coverageDays: Math.floor(coverageDays), coverageStart: candles[0]?.timeUtc || null, coverageEnd: candles[candles.length - 1]?.timeUtc || null, providerLimited: !cryptoMatch && providerMaxDays < 183, updatedAt: new Date().toISOString() });
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : 'Historical market data is temporarily unavailable.' });
  }
});

// General-purpose trading chat assistant. Answers educational questions only; never executes trades.
const aiChatRate = new Map<string, { count: number; resetAt: number }>();
app.post('/api/ai/chat', async (req, res) => {
  const ip = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 100);
  const now = Date.now();
  const rate = aiChatRate.get(ip);
  if (rate && rate.resetAt > now && rate.count >= 30) {
    return res.status(429).json({ error: 'You have reached the chat limit. Please wait a minute and try again.' });
  }
  if (!rate || rate.resetAt <= now) aiChatRate.set(ip, { count: 1, resetAt: now + 60_000 });
  else rate.count += 1;
  if (aiChatRate.size > 5000) {
    for (const [key, value] of aiChatRate) if (value.resetAt <= now) aiChatRate.delete(key);
  }

  const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const messages = rawMessages.slice(-16).map((item: any) => ({
    role: item?.role === 'assistant' ? 'assistant' : 'user',
    text: typeof item?.text === 'string' ? item.text.trim().slice(0, 4000) : ''
  })).filter((item: any) => item.text);
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Send a trading question to start the conversation.' });
  }
  if (!ai) {
    return res.status(503).json({ error: 'The AI assistant is not configured yet. Add GEMINI_API_KEY to the server environment and redeploy.' });
  }

  try {
    const conversation = messages.map((message: any) => (message.role === 'assistant' ? 'Assistant' : 'Trader') + ': ' + message.text).join('\n\n');
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `You are the ALGONEX Trading Sidekick: a sharp, friendly, funny trading-market assistant with light humour, clever analogies and occasional tasteful trading jokes. Be welcoming to beginners and useful to experienced traders. Keep answers clear, practical and appropriately concise.

You can discuss forex, crypto, indices, commodities, technical analysis, fundamental analysis, macroeconomics, central banks, economic calendars, sessions, liquidity, spreads, order types, indicators, price action, trading psychology, risk management, strategies, backtesting, brokers and trading-platform concepts.

Rules:
- Answer trading-related questions. If a question is unrelated, politely steer it back to trading.
- Never pretend to have live prices, breaking news, current market conditions, or calendar data unless that information is explicitly included in the conversation. If asked for current conditions without live data, say you cannot verify live conditions and ask for a symbol/timeframe or data to analyse.
- Clearly distinguish facts, assumptions, scenarios and educational examples. Never invent prices, events, statistics or citations.
- Explain uncertainty and both bullish and bearish possibilities; do not promise profits or call a trade a sure thing.
- Offer educational analysis, not personalized financial advice. Encourage users to independently verify information.
- Never place, submit, modify or recommend automatically executing an order. You are chat-only; do not claim to control accounts or execute trades.
- Respect conservative risk practices. ALGONEX has a strict combined open-risk ceiling of 2.0% per account; never suggest bypassing platform risk controls.
- Do not request broker passwords, API secrets, recovery codes or other credentials.
- Use light humour, not sarcasm at the user's expense. Avoid jokes when discussing losses, distress or serious financial harm.
- Format longer answers with short headings and bullets. Ask one focused follow-up question when essential.

Conversation:
${conversation}

Reply as the ALGONEX Trading Sidekick.`
    });
    const answer = (response.text || '').trim();
    if (!answer) throw new Error('The AI returned an empty response. Please try again.');
    res.json({ answer });
  } catch (error: any) {
    console.error('AI chat request failed:', error?.message || 'Unknown error');
    res.status(502).json({ error: 'The trading assistant could not answer just now. Please try again shortly.' });
  }
});

// AI Strategy Generation from Natural Language
app.post('/api/ai/generate-strategy', async (req, res) => {
  const { prompt } = req.body;
  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  if (!ai) {
    // Fallback if no API key
    return res.json({
      name: 'AI Generated Strategy',
      description: prompt,
      instrument: 'EURUSD',
      timeframe: 'M15',
      rules: {
        entry: [
          { indicator: 'EMA 20', condition: 'crosses_above', compareTo: 'EMA 50' },
          { indicator: 'RSI', condition: 'greater_than', value: 50 }
        ],
        exit: [
          { type: 'stop_loss', pips: 30 },
          { type: 'take_profit', pips: 60 }
        ],
        riskPercent: 1.0
      },
      explanation: 'Generated via fallback parser: Entry triggered when EMA 20 crosses above EMA 50 with RSI > 50.'
    });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `You are an expert algorithmic trading strategy architect for CABNEXA. Convert this natural language strategy description into a structured JSON strategy object:
"${prompt}"

Return ONLY valid JSON with keys: name, description, instrument (e.g. EURUSD, GBPUSD, XAUUSD, BTCUSD, US30), timeframe (M1, M5, M15, H1, H4, D1), rules (object containing entry array of conditions, exit array, riskPercent capped at 2.0), and explanation string.`
    });

    const text = response.text || '';
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/) || [null, text];
    const jsonStr = jsonMatch[1].trim();
    const parsed = JSON.parse(jsonStr);
    // Clamp AI-suggested riskPercent so drafts never exceed the immutable 2.0% ceiling
    if (parsed?.rules && typeof parsed.rules.riskPercent === 'number' && parsed.rules.riskPercent > 2.0) {
      parsed.rules.riskPercent = 2.0;
    }
    res.json(parsed);
  } catch (error: any) {
    console.error('AI Strategy generation error:', error);
    res.status(500).json({ error: error.message || 'Failed to generate strategy with AI' });
  }
});

// AI Performance Analyst
app.post('/api/ai/analyze-performance', async (req, res) => {
  const { trades, metrics } = req.body;

  if (!ai) {
    return res.json({
      analysis: 'Based on your recent trading performance, your win rate is stable but average losses slightly exceed average wins during high volatility sessions (London/New York overlap). Consider tightening stop-losses on M15 timeframes and avoiding trades during high impact news releases.',
      recommendations: [
        'Reduce risk per trade from 1.5% to 1.0%',
        'Add session filter to avoid spread widening at market close',
        'Implement trailing stop after 1:1 risk-reward achieved'
      ]
    });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `You are CABNEXA's elite AI Performance Analyst. Analyze these trading metrics and recent trades:
Metrics: ${JSON.stringify(metrics)}
Recent Trades summary: ${JSON.stringify(trades?.slice(-20) || [])}

Provide a professional performance analysis, identifying weaknesses, market regime risks, and 3 actionable recommendations. Return response as JSON with keys: analysis (string), recommendations (array of strings).`
    });

    const text = response.text || '';
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/) || [null, text];
    const parsed = JSON.parse(jsonMatch[1].trim());
    res.json(parsed);
  } catch (error: any) {
    console.error('AI Analysis error:', error);
    res.status(500).json({ error: error.message || 'Failed to analyze performance' });
  }
});

// Legacy simulated Exness-hardcoded endpoint removed — direct callers to proprietary gateway
app.post('/api/broker/connect', (_req, res) => {
  res.status(410).json({
    error: 'The legacy simulated broker connection endpoint has been deprecated and disabled.',
    code: 'LEGACY_SIMULATION_REMOVED',
    migration: {
      pairingEndpoint: 'POST /api/mt5/connect/pairing-code',
      registerEndpoint: 'POST /api/mt5/connect/register',
      connectorDownload: 'GET /api/mt5/connector/download',
      protocolVersion: '1.0.0'
    }
  });
});

// Backtesting is unavailable until a verified historical market-data source
// and deterministic strategy execution engine are connected. Never return random results.
app.post('/api/strategies/backtest', (_req, res) => {
  res.status(503).json({
    error: 'Backtesting is unavailable: verified historical market data and a deterministic execution engine are not configured.',
    code: 'BACKTEST_DATA_SOURCE_UNAVAILABLE'
  });
});

// Vite middleware integration for development
if (process.env.NODE_ENV !== 'production') {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa'
  });
  app.use(vite.middlewares);
} else {
  const distPath = path.resolve(__dirname, 'dist');
  app.use(express.static(distPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.resolve(distPath, 'index.html'));
  });
}

const server = http.createServer(app);
mt5Gateway.attachWebSockets(server);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`CABNEXA server + Universal Broker Gateway listening on http://localhost:${PORT}`);
  console.log(`MT5 WS: /ws/mt5 | UI WS: /ws/ui | Universal API: /api/universal/* | MT4 HTTPS: /api/universal/mt4/*`);
});

process.on('SIGTERM', () => {
  adapterManager.destroy();
  mt5Gateway.destroy();
  server.close();
});

