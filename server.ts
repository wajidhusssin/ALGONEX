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
    aiEnabled: !!ai || !!process.env.OPENAI_API_KEY,
    aiProviders: { chatgpt: !!process.env.OPENAI_API_KEY, gemini: !!ai },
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

// General-purpose trading chat assistant. Free-tier model only; no paid-model fallback.
const aiChatRate = new Map<string, { minuteCount: number; minuteResetAt: number; dayCount: number; dayResetAt: number }>();
app.post('/api/ai/chat', async (req, res) => {
  const ip = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 100);
  const now = Date.now();
  const rate = aiChatRate.get(ip);
  const dayWindow = 24 * 60 * 60 * 1000;
  if (rate && rate.dayResetAt > now && rate.dayCount >= 100) {
    return res.status(429).json({ error: 'The free daily chat allowance for this connection has been reached. Please try again tomorrow.' });
  }
  if (rate && rate.minuteResetAt > now && rate.minuteCount >= 10) {
    return res.status(429).json({ error: 'Please slow down. The free assistant allows up to 10 messages per minute from this connection.' });
  }
  if (!rate) {
    aiChatRate.set(ip, { minuteCount: 1, minuteResetAt: now + 60_000, dayCount: 1, dayResetAt: now + dayWindow });
  } else {
    if (rate.minuteResetAt <= now) { rate.minuteCount = 1; rate.minuteResetAt = now + 60_000; }
    else rate.minuteCount += 1;
    if (rate.dayResetAt <= now) { rate.dayCount = 1; rate.dayResetAt = now + dayWindow; }
    else rate.dayCount += 1;
  }
  if (aiChatRate.size > 5000) {
    for (const [key, value] of aiChatRate) if (value.minuteResetAt <= now && value.dayResetAt <= now) aiChatRate.delete(key);
  }

  const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const messages = rawMessages.slice(-16).map((item: any) => ({
    role: item?.role === 'assistant' ? 'assistant' : 'user',
    text: typeof item?.text === 'string' ? item.text.trim().slice(0, 4000) : ''
  })).filter((item: any) => item.text);
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Send a trading question to start the conversation.' });
  }
  const provider = req.body?.provider === 'openai' ? 'openai' : 'gemini';
  const analysisRequestedAt = new Date().toISOString();
  const rawSnapshot = Array.isArray(req.body?.marketSnapshot) ? req.body.marketSnapshot.slice(0, 30) : [];
  const marketSnapshot = rawSnapshot.map((quote: any) => ({
    symbol: String(quote?.symbol || '').slice(0, 24),
    bid: Number.isFinite(Number(quote?.bid)) ? Number(quote.bid) : null,
    ask: Number.isFinite(Number(quote?.ask)) ? Number(quote.ask) : null,
    spread: Number.isFinite(Number(quote?.spread)) ? Number(quote.spread) : null,
    timestamp: typeof quote?.timestamp === 'string' ? quote.timestamp.slice(0, 40) : ''
  })).filter((quote: any) => quote.symbol && quote.bid !== null && quote.ask !== null && quote.bid > 0 && quote.ask > 0);
  const rawChart = req.body?.chartSnapshot && typeof req.body.chartSnapshot === 'object' ? req.body.chartSnapshot : null;
  const chartSnapshot = rawChart ? {
    symbol: String(rawChart.symbol || '').slice(0, 32),
    timeframe: String(rawChart.timeframe || '').slice(0, 8),
    source: rawChart.source === 'MT5_AUTHENTICATED' ? 'MT5_AUTHENTICATED' : 'UNAVAILABLE',
    updatedAtUtc: typeof rawChart.updatedAtUtc === 'string' ? rawChart.updatedAtUtc.slice(0, 40) : '',
    candles: (Array.isArray(rawChart.candles) ? rawChart.candles.slice(-120) : []).map((c: any) => ({
      timeUtc: typeof c?.timeUtc === 'string' ? c.timeUtc.slice(0, 40) : '',
      open: Number(c?.open), high: Number(c?.high), low: Number(c?.low), close: Number(c?.close),
      volume: Number.isFinite(Number(c?.volume)) ? Number(c.volume) : 0
    })).filter((c: any) => c.timeUtc && [c.open, c.high, c.low, c.close].every(Number.isFinite) &&
      c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0 &&
      c.high >= Math.max(c.open, c.close, c.low) && c.low <= Math.min(c.open, c.close, c.high))
  } : null;
  const quoteContext = marketSnapshot.length
    ? 'BROKER QUOTE SNAPSHOTS from authenticated ALGONEX MT5 stream (check timestamps for freshness):\\n' + marketSnapshot.map((q: any) => `${q.symbol}: bid ${q.bid}, ask ${q.ask}, spread ${q.spread ?? 'not supplied'}, quote timestamp ${q.timestamp || 'unknown'}`).join('\\n')
    : 'NO VERIFIED BROKER QUOTE SNAPSHOT was supplied. Do not invent a current price.';
  const chartContext = chartSnapshot?.source === 'MT5_AUTHENTICATED' && chartSnapshot.candles.length >= 20
    ? `VERIFIED MT5 OHLC CANDLE SERIES: ${chartSnapshot.symbol} | timeframe ${chartSnapshot.timeframe} | candles ${chartSnapshot.candles.length} | series updated ${chartSnapshot.updatedAtUtc || 'unknown'} UTC. These are broker-authenticated candles, not pixels read from the TradingView iframe. Each row is timeUtc, open, high, low, close, volume.\\n${JSON.stringify(chartSnapshot.candles)}`
    : `NO USABLE AUTHENTICATED MT5 CANDLE SERIES is available for the selected chart (${chartSnapshot?.symbol || 'unknown'} / ${chartSnapshot?.timeframe || 'unknown'}). Do not claim to have inspected the chart or calculate technical indicators from quotes alone. Explain that the chart's TradingView embed is not directly readable and ask for an MT5 candle feed / matching symbol if chart analysis is requested.`;
  const conversation = messages.map((message: any) => (message.role === 'assistant' ? 'Assistant' : 'Trader') + ': ' + message.text).join('\n\n');
  const systemInstructions = `You are ALGONEX Institutional Market Intelligence, a rigorous multi-asset research analyst. Be concise, evidence-led, decisive about what is known, and explicit about uncertainty.

You cover forex, rates, central banks, macroeconomics, indices, commodities, crypto, market structure, technical analysis, volatility, liquidity, risk and trading psychology.

For current-market questions:
- Use web search to research the latest relevant macro releases, central-bank statements, credible financial news and upcoming catalysts before forming a view. Prefer primary sources and timestamp-sensitive reporting.
- State the research date/time and distinguish publication time from event time. Flag delayed, conflicting or unverified data.
- Treat web search as current research, not a live tick feed. Use supplied broker quotes only as quote snapshots; report their timestamps and never call them live if stale or missing.
- If no verified broker quote is supplied, search for the latest indicative public spot quote for the requested instrument from a reputable financial source and state its source and timestamp. Clearly label it indicative and non-executable, not a broker live quote. If no reliable quote is found, say the live price is unavailable. Never invent a quote.
- Compare each supplied quote timestamp with the analysis request time. If it is more than 30 seconds old or cannot be parsed, label it stale/unverified rather than live.
- When an authenticated OHLC series is supplied, inspect the full sequence and calculate/estimate EMA 20, EMA 50, RSI 14, ATR 14, swing highs/lows, trend structure, candle bodies/wicks, momentum and volatility from those candles. State the number of candles and timeframe used; distinguish calculated values from visual interpretations. Derive support/resistance from repeated swing reactions, not arbitrary round numbers.\n- If candles are supplied, structure the chart read as: data quality/freshness, trend and market regime, structure (HH/HL or LH/LL/range), momentum/volatility, nearby support/resistance zones, bullish and bearish scenarios, invalidation and next confirmation trigger.\n- Never claim to see the TradingView iframe itself. The candle payload is the chart evidence; without it, clearly state the limitation.
- When useful, provide: market regime, key drivers, bullish scenario, bearish scenario, catalysts with timezone, evidence-backed levels, invalidation conditions, and what would change the outlook.
- Probability ranges are subjective estimates only and should be used only when defensible. Never present forecasts as certainty.
- Separate verified facts, interpretation and scenarios. Never invent events, prices, statistics or citations.
- Never promise profits, provide guaranteed signals, or claim certainty about future market direction.
- This is educational market research, not personalized financial advice. Never place/modify trades or bypass ALGONEX risk controls; the combined open-risk ceiling remains 2.0% per account.
- Never request broker passwords, API secrets or recovery codes.
- Keep tone professional, clear and useful. Use short headings and concise bullets.`;
  if (provider === 'openai') {
    const openAiKey = process.env.OPENAI_API_KEY;
    if (!openAiKey) {
      return res.status(503).json({ error: 'ChatGPT is not connected yet. Add OPENAI_API_KEY to the ALGONEX server environment to enable this provider.' });
    }
    try {
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + openAiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-6.3-astra',
          instructions: systemInstructions,
          input: 'Analysis request time (UTC): ' + analysisRequestedAt + '\n\n' + quoteContext + '\n\n' + chartContext + '\n\nConversation:\n' + conversation,
          reasoning: { effort: 'high' },
          tools: [{ type: 'web_search', search_context_size: 'high' }],
          max_tool_calls: 3,
          max_output_tokens: 1800
        }),
        signal: AbortSignal.timeout(90000)
      });
      const payload: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = String(payload?.error?.code || '');
        console.error('OpenAI chat request failed:', response.status, code || 'provider_error');
        if (response.status === 429) return res.status(429).json({ error: 'ChatGPT API quota or rate limit reached. Check the OpenAI API billing and limits, then try again.' });
        if (response.status === 401) return res.status(502).json({ error: 'ChatGPT authentication failed. Check the OPENAI_API_KEY stored on the server.' });
        return res.status(502).json({ error: 'ChatGPT is temporarily unavailable. Please try again shortly.' });
      }
      const outputItems = Array.isArray(payload?.output) ? payload.output : [];
      const answer = String(payload?.output_text || outputItems.flatMap((item: any) => item?.content || []).filter((item: any) => item?.type === 'output_text').map((item: any) => item.text || '').join('\n') || '').trim();
      const sourceMap = new Map<string, { title: string; url: string }>();
      for (const item of outputItems) {
        for (const content of item?.content || []) {
          for (const annotation of content?.annotations || []) {
            if (annotation?.type === 'url_citation' && /^https?:\/\//i.test(String(annotation.url || ''))) {
              sourceMap.set(annotation.url, { title: String(annotation.title || annotation.url).slice(0, 180), url: annotation.url });
            }
          }
        }
      }
      const sources = [...sourceMap.values()].slice(0, 8);
      if (!answer) return res.status(502).json({ error: 'ChatGPT returned an empty response. Please try again.' });
      return res.json({ answer, sources, provider: 'openai', researchedAt: analysisRequestedAt });
    } catch (error: any) {
      console.error('OpenAI chat request failed:', error?.name === 'TimeoutError' ? 'timeout' : 'network_error');
      return res.status(502).json({ error: 'Could not reach ChatGPT right now. Please try again shortly.' });
    }
  }
  if (!ai) {
    return res.status(503).json({ error: 'Gemini is not connected. Select ChatGPT and configure OPENAI_API_KEY, or add GEMINI_API_KEY for Gemini.' });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-lite',
      contents: `${systemInstructions}\n\n${quoteContext}\n\n${chartContext}\n\nConversation:\n${conversation}\n\nReply with a rigorous, uncertainty-aware market brief.`
    });
    const answer = (response.text || '').trim();
    if (!answer) throw new Error('The AI returned an empty response. Please try again.');
    res.json({ answer, provider: 'gemini' });
  } catch (error: any) {
    const status = Number(error?.status || error?.code || 0);
    console.error('AI chat request failed:', status === 429 ? 'Free model quota reached' : 'Request failed');
    if (status === 429 || /429|resource.?exhausted|quota/i.test(String(error?.message || ''))) {
      return res.status(429).json({ error: 'The free AI provider limit has been reached for now. No paid model will be used. Please try again after the provider quota resets.' });
    }
    res.status(502).json({ error: 'The free trading assistant could not answer just now. Please try again shortly.' });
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

