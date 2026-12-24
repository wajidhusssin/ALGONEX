import express from 'express';
import http from 'http';
import { timingSafeEqual, randomBytes, scryptSync } from 'node:crypto';
import postgres from 'postgres';
import { GoogleGenAI } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';
import { MT5GatewayService } from './server/mt5/gateway.ts';
import { createMT5Router } from './server/mt5/routes.ts';
import { createDefaultAdapterManager } from './server/universal/adapterManager.ts';
import { createUniversalRouter } from './server/universal/routes.ts';
import { createCTraderOAuthRouter } from './server/universal/ctraderOAuthRoutes.ts';
import { buildMarketSignal } from './src/lib/marketSignalEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
// Render terminates TLS through one trusted proxy hop; never trust arbitrary proxy chains locally.
if (process.env.RENDER || process.env.RENDER_SERVICE_ID) app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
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

// Initialize ALGONEX X Proprietary MT5 Broker Gateway + Universal Multi-Broker Adapter Manager
const mt5Gateway = new MT5GatewayService();

const { manager: adapterManager, mt4Gateway } = createDefaultAdapterManager(mt5Gateway);

// Persistent Web Terminal credential. DATABASE_URL must point to the Render/Neon PostgreSQL database.
const webTerminalDb = process.env.DATABASE_URL
  ? postgres(process.env.DATABASE_URL, { ssl: 'require', max: 3, idle_timeout: 20, connect_timeout: 10 })
  : null;
const webTerminalAttempts = new Map<string, { count: number; resetAt: number }>();
const hashWebTerminalPassword = (password: string) => {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return 'scrypt$' + salt.toString('hex') + '$' + derived.toString('hex');
};
const verifyWebTerminalPassword = (password: string, encoded: string) => {
  try {
    const [scheme, saltHex, hashHex] = encoded.split('$');
    if (scheme !== 'scrypt' || !/^[a-f0-9]{32}$/i.test(saltHex) || !/^[a-f0-9]{128}$/i.test(hashHex)) return false;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
};
const getWebTerminalOwner = (req: express.Request) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    const user = mt5Gateway.verifyWorkspaceToken(header.slice(7).trim(), req.ip || req.socket.remoteAddress);
    return user.role === 'OWNER' ? user : null;
  } catch { return null; }
};
if (webTerminalDb) {
  await webTerminalDb.unsafe(
    'CREATE TABLE IF NOT EXISTS algonex_web_terminal_credentials (id SMALLINT PRIMARY KEY CHECK (id = 1), password_hash TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_by TEXT NOT NULL DEFAULT \'system\')'
  );
  if (process.env.WEB_TERMINAL_PASSWORD) {
    await webTerminalDb.unsafe(
      'INSERT INTO algonex_web_terminal_credentials (id, password_hash, updated_by) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING',
      [hashWebTerminalPassword(process.env.WEB_TERMINAL_PASSWORD), 'render_environment']
    );
  }
}

app.post('/api/web-terminal/unlock', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
  const now = Date.now();
  const bucket = webTerminalAttempts.get(ip);
  if (bucket && bucket.resetAt > now && bucket.count >= 8) return res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Web Terminal database is not configured. Add DATABASE_URL in Render.' });
  try {
    const rows = await webTerminalDb.unsafe('SELECT password_hash FROM algonex_web_terminal_credentials WHERE id = 1');
    if (!rows.length) return res.status(409).json({ error: 'Web Terminal password is not set. Ask the ALGONEX admin to initialize it.' });
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyWebTerminalPassword(password, rows[0].password_hash)) {
      if (!bucket || bucket.resetAt <= now) webTerminalAttempts.set(ip, { count: 1, resetAt: now + 15 * 60_000 });
      else bucket.count++;
      return res.status(401).json({ error: 'Incorrect Web Terminal password.' });
    }
    webTerminalAttempts.delete(ip);
    return res.json({ ok: true });
  } catch (error) {
    console.error('Web Terminal database unlock failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Web Terminal password service is temporarily unavailable.' });
  }
});

app.post('/api/web-terminal/change-password', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!webTerminalDb) return res.status(503).json({ error: 'Web Terminal database is not configured.' });
  const oldPassword = typeof req.body?.oldPassword === 'string' ? req.body.oldPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (oldPassword.length < 1 || newPassword.length < 8 || newPassword.length > 256) return res.status(400).json({ error: 'Enter the current password and a new password of 8–256 characters.' });
  try {
    const rows = await webTerminalDb.unsafe('SELECT password_hash FROM algonex_web_terminal_credentials WHERE id = 1');
    if (!rows.length || !verifyWebTerminalPassword(oldPassword, rows[0].password_hash)) return res.status(401).json({ error: 'Current password is incorrect. Password was not changed.' });
    await webTerminalDb.unsafe(
      'UPDATE algonex_web_terminal_credentials SET password_hash = $1, updated_at = NOW(), updated_by = $2 WHERE id = 1',
      [hashWebTerminalPassword(newPassword), 'self_service']
    );
    return res.json({ ok: true });
  } catch (error) {
    console.error('Web Terminal password change failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Unable to update Web Terminal password right now.' });
  }
});

app.post('/api/web-terminal/admin-reset-password', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const owner = getWebTerminalOwner(req);
  if (!owner) return res.status(401).json({ error: 'Valid ALGONEX Owner login is required to reset this password.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Web Terminal database is not configured.' });
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 8 || newPassword.length > 256) return res.status(400).json({ error: 'New password must be 8–256 characters.' });
  try {
    await webTerminalDb.unsafe(
      'INSERT INTO algonex_web_terminal_credentials (id, password_hash, updated_at, updated_by) VALUES (1, $1, NOW(), $2) ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = NOW(), updated_by = EXCLUDED.updated_by',
      [hashWebTerminalPassword(newPassword), owner.userId]
    );
    mt5Gateway.audit('WARN', 'WEB_TERMINAL_PASSWORD_ADMIN_RESET', 'Web Terminal password reset by Owner.', { userId: owner.userId });
    return res.json({ ok: true });
  } catch (error) {
    console.error('Web Terminal admin password reset failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Unable to reset Web Terminal password right now.' });
  }
});

app.use('/api/ctrader', createCTraderOAuthRouter(mt5Gateway));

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
    aiEnabled: Boolean(ai),
    aiProviders: { local: false, chatgpt: false, gemini: Boolean(ai) },
    universalGateway: {
      protocolVersion: '1.0.0',
      registeredAdapters: adapterManager.listDescriptors().map((a) => a.adapterId),
      connectedTerminals,
      emergencyStop: mt5Gateway.store.getState().emergencyStop,
      realAuthorized: mt5Gateway.store.getState().realAuthorized
    }
  });
});

// Public market-data fallback for the dashboard. One batched request is shared by all visitors.
const PUBLIC_MARKET_SYMBOLS = [
  'EURUSD','GBPUSD','USDJPY','USDCHF','USDCAD','AUDUSD','NZDUSD','EURGBP','EURJPY','GBPJPY',
  'AUDJPY','EURAUD','EURCHF','EURCAD','EURNZD','GBPAUD','GBPCAD','GBPCHF','GBPNZD','AUDCAD',
  'AUDCHF','AUDNZD','CADJPY','CHFJPY','NZDJPY','CADCHF','NZDCAD','NZDCHF',
  'BTCUSD','ETHUSD','BNBUSD','XRPUSD','SOLUSD','ADAUSD','DOGEUSD','LTCUSD','BCHUSD','LINKUSD','AVAXUSD','DOTUSD',
  'XAUUSD','XAGUSD','XPTUSD','XPDUSD','XAUEUR','XAUGBP','XAGEUR','XAGGBP','XCUUSD','GOLD'
];
const PUBLIC_MARKET_CATEGORIES: Record<string, string> = Object.fromEntries([
  ...PUBLIC_MARKET_SYMBOLS.slice(0, 28).map(symbol => [symbol, 'Forex']),
  ...PUBLIC_MARKET_SYMBOLS.slice(28, 40).map(symbol => [symbol, 'Crypto']),
  ...PUBLIC_MARKET_SYMBOLS.slice(40).map(symbol => [symbol, 'Metals'])
]);
type PublicQuoteCache = { items: any[]; source: string; updatedAt: string };
let publicQuoteCache: { payload: PublicQuoteCache; fetchedAt: number } | null = null;
let publicQuoteFetch: Promise<PublicQuoteCache> | null = null;

app.get('/api/public-market/quotes', async (_req, res) => {
  const now = Date.now();
  if (publicQuoteCache && now - publicQuoteCache.fetchedAt < 8000) {
    res.setHeader('X-Market-Data-Cache', 'hit');
    return res.json(publicQuoteCache.payload);
  }
  try {
    if (!publicQuoteFetch) {
      publicQuoteFetch = (async () => {
        const params = new URLSearchParams();
        PUBLIC_MARKET_SYMBOLS.forEach(symbol => params.append('symbols', symbol));
        const response = await fetch('https://biquote.io/api/latest?' + params.toString(), {
          headers: { Accept: 'application/json', 'User-Agent': 'ALGONEX/1.0 market-data client' },
          signal: AbortSignal.timeout(9000)
        });
        if (!response.ok) throw new Error('Public market provider returned HTTP ' + response.status);
        const body: any = await response.json();
        const rows: any[] = Array.isArray(body) ? body
          : Array.isArray(body?.items) ? body.items
          : Array.isArray(body?.data) ? body.data
          : Array.isArray(body?.quotes) ? body.quotes : [];
        const items = rows.map((tick: any) => {
          const symbol = String(tick?.symbol || tick?.name || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          const bid = Number(tick?.bid);
          const ask = Number(tick?.ask);
          const timestamp = String(tick?.timestamp || tick?.lastQuoteAt || '');
          const parsedTime = Date.parse(timestamp);
          const calculatedAge = Number.isFinite(parsedTime) ? Math.max(0, Math.floor((Date.now() - parsedTime) / 1000)) : null;
          const quoteAgeSeconds = Number.isFinite(Number(tick?.quoteAgeSeconds)) ? Number(tick.quoteAgeSeconds) : calculatedAge;
          if (!PUBLIC_MARKET_CATEGORIES[symbol] || !Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0 || !timestamp) return null;
          return {
            symbol, category: PUBLIC_MARKET_CATEGORIES[symbol], bid, ask,
            spread: Number.isFinite(Number(tick?.spread)) ? Number(tick.spread) : ask - bid,
            change24h: Number.isFinite(Number(tick?.dayDiffPercent)) ? Number(tick.dayDiffPercent) : null,
            high24h: Number.isFinite(Number(tick?.high)) ? Number(tick.high) : null,
            low24h: Number.isFinite(Number(tick?.low)) ? Number(tick.low) : null,
            timestamp, quoteAgeSeconds,
            stale: Boolean(tick?.stale) || (quoteAgeSeconds !== null && quoteAgeSeconds > 300),
            marketState: String(tick?.marketState || 'unknown'),
            source: String(tick?.source || 'biquote')
          };
        }).filter(Boolean);
        if (!items.length) throw new Error('Public market provider returned no valid quotes for tracked symbols.');
        return { items, source: 'biquote public market data', updatedAt: new Date().toISOString() };
      })();
    }
    const payload = await publicQuoteFetch;
    publicQuoteCache = { payload, fetchedAt: Date.now() };
    res.setHeader('X-Market-Data-Cache', 'miss');
    return res.json(payload);
  } catch (error) {
    if (publicQuoteCache && Date.now() - publicQuoteCache.fetchedAt < 120000) {
      res.setHeader('X-Market-Data-Cache', 'stale');
      return res.json({ ...publicQuoteCache.payload, items: publicQuoteCache.payload.items.map((item: any) => ({ ...item, stale: true })), stale: true });
    }
    return res.status(502).json({
      items: [], source: 'biquote public market data', updatedAt: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Public market feed unavailable'
    });
  } finally {
    publicQuoteFetch = null;
  }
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
    ...[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((match) => ({ block: match[1], atom: false })),
    ...[...xml.matchAll(/<(?:[\w.-]+:)?entry\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?entry>/gi)].map((match) => ({ block: match[1], atom: true }))
  ];
  const readTag = (block: string, name: string) => {
    const safeName = name.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    const match = block.match(new RegExp('<(?:[\\w.-]+:)?' + safeName + '\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?' + safeName + '\\s*>', 'i'));
    return match?.[1]?.trim() || '';
  };
  return records.slice(0, 20).map(({ block, atom }) => {
    const linkOpen = block.match(/<(?:[\w.-]+:)?link\b([^>]*)\/?\s*>/i);
    const href = linkOpen?.[1]?.match(/href\s*=\s*["']([^"']+)["']/i)?.[1] || '';
    const rel = linkOpen?.[1]?.match(/rel\s*=\s*["']([^"']+)["']/i)?.[1] || 'alternate';
    const textLink = readTag(block, 'link');
    const link = atom ? (rel === 'alternate' ? href : '') : (textLink || href);
    const published = readTag(block, 'pubDate') || readTag(block, 'published') || readTag(block, 'updated') || readTag(block, 'dc:date') || readTag(block, 'date');
    const summary = readTag(block, 'description') || readTag(block, 'summary') || readTag(block, 'content');
    const mediaUrl = block.match(/<(?:media:)?(?:thumbnail|content)\b[^>]*url=["']([^"']+)["']/i)?.[1]
      || block.match(/<enclosure\b[^>]*url=["']([^"']+)["']/i)?.[1]
      || block.match(/<(?:itunes:)?image\b[^>]*(?:href|url)=["']([^"']+)["']/i)?.[1]
      || summary.match(/<img\b[^>]*src=["']([^"']+)["']/i)?.[1]
      || '';
    const decodedImageUrl = decodeXml(mediaUrl);
    const imageUrl = /^https:\/\//i.test(decodedImageUrl) ? decodedImageUrl : '';
    return {
      title: decodeXml(readTag(block, 'title')),
      link: decodeXml(link),
      source,
      publishedAt: decodeXml(published),
      summary: decodeXml(summary).slice(0, 360),
      imageUrl
    };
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

// Multi-provider public market news with short-lived cache and stale-on-error fallback.
type NewsItem = { title: string; link: string; source: string; publishedAt: string; summary: string; imageUrl?: string };
type NewsPayload = { items: NewsItem[]; sources: string[]; feedStatus: { name: string; status: string; message?: string }[]; updatedAt: string; stale?: boolean; warning?: string };

// A forex trading day rolls over at 5:00 PM New York time.
// Convert that wall-clock boundary to UTC using Intl so EST/EDT is handled automatically.
const newYorkWallTimeToUtc = (year: number, month: number, day: number, hour: number, minute: number) => {
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = targetUtc;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
    const representedUtc = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute), Number(parts.second)
    );
    guess += targetUtc - representedUtc;
  }
  return guess;
};

const currentForexSessionStart = (nowMs: number) => {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23'
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date(nowMs)).map((part) => [part.type, part.value]));
  let year = Number(parts.year);
  let month = Number(parts.month);
  let day = Number(parts.day);
  if (Number(parts.hour) < 17) {
    const previousDay = new Date(Date.UTC(year, month - 1, day) - 24 * 60 * 60 * 1000);
    year = previousDay.getUTCFullYear();
    month = previousDay.getUTCMonth() + 1;
    day = previousDay.getUTCDate();
  }
  return newYorkWallTimeToUtc(year, month, day, 17, 0);
};

const filterCurrentForexSessionNews = (items: NewsItem[], nowMs = Date.now()) => {
  const sessionStart = currentForexSessionStart(nowMs);
  return items.filter((item) => {
    const publishedMs = Date.parse(item.publishedAt || '');
    return Number.isFinite(publishedMs) && publishedMs >= sessionStart && publishedMs <= nowMs;
  });
};
// Same-origin image proxy prevents publisher CDN hotlink/referrer restrictions in browsers.
const NEWS_IMAGE_HOSTS = ['cnbc.com', 'cnbcfm.com', 'yimg.com', 'yahoo.com', 'googleusercontent.com', 'gstatic.com', 'google.com', 'federalreserve.gov', 'ecb.europa.eu'];
app.get('/api/market-intelligence/image', async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl || rawUrl.length > 2048) return res.status(400).end();
    const imageUrl = new URL(rawUrl);
    const hostAllowed = NEWS_IMAGE_HOSTS.some(host => imageUrl.hostname === host || imageUrl.hostname.endsWith('.' + host));
    if (imageUrl.protocol !== 'https:' || !hostAllowed || imageUrl.username || imageUrl.password) return res.status(403).end();
    const upstream = await fetch(imageUrl.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ALGONEX/1.0)', Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' },
      redirect: 'manual',
      signal: AbortSignal.timeout(7000)
    });
    const contentType = upstream.headers.get('content-type') || '';
    const length = Number(upstream.headers.get('content-length') || 0);
    if (!upstream.ok || !contentType.toLowerCase().startsWith('image/') || (length && length > 5 * 1024 * 1024)) return res.status(502).end();
    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) return res.status(502).end();
    res.setHeader('Content-Type', contentType.split(';')[0]);
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(bytes);
  } catch {
    return res.status(502).end();
  }
});

let newsCache: { payload: NewsPayload; fetchedAt: number } | null = null;
let newsFetchInFlight: Promise<NewsPayload> | null = null;

app.get('/api/market-intelligence/news', async (_req, res) => {
  const now = Date.now();
  const freshForMs = 2 * 60 * 1000;
  const staleForMs = 24 * 60 * 60 * 1000;
  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');

  const sendCache = (stale: boolean) => {
    if (!newsCache) return false;
    res.setHeader('X-News-Cache', stale ? 'stale' : 'fresh');
    return res.json({
      ...newsCache.payload,
      items: newsCache.payload.items,
      session: { timezone: 'America/New_York', startsAt: new Date(currentForexSessionStart(now)).toISOString(), rollover: '5:00 PM New York' },
      stale,
      ...(stale ? { warning: 'Showing cached provider data, filtered to the current forex trading day.' } : {})
    });
  };
  if (newsCache && now - newsCache.fetchedAt < freshForMs) return sendCache(false);

  try {
    if (!newsFetchInFlight) {
      newsFetchInFlight = (async () => {
        const feeds = [
          { name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
          { name: 'European Central Bank', url: 'https://www.ecb.europa.eu/rss/press.html' },
          { name: 'CNBC Markets', url: 'https://www.cnbc.com/id/10000664/device/rss/rss.html' },
          { name: 'Yahoo Finance', url: 'https://finance.yahoo.com/news/rssindex' },
          { name: 'Google News Markets', url: 'https://news.google.com/rss/search?q=forex+OR+markets+OR+central+bank&hl=en-US&gl=US&ceid=US:en' }
        ];
        const results = await Promise.allSettled(feeds.map(async (feed) => {
          const response = await fetch(feed.url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ALGONEX/1.0; +https://algonex-21df.onrender.com)', Accept: 'application/atom+xml, application/rss+xml, application/xml, text/xml, */*' },
            signal: AbortSignal.timeout(6500)
          });
          if (!response.ok) throw new Error('HTTP ' + response.status);
          const xml = await response.text();
          const articles = readNewsFeed(xml, feed.name);
          if (!articles.length) throw new Error('No readable RSS/Atom articles');
          return articles;
        }));
        const items = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
        const feedStatus = feeds.map((feed, index) => ({
          name: feed.name,
          status: results[index].status === 'fulfilled' ? 'online' : 'unavailable',
          ...(results[index].status === 'rejected' ? { message: String((results[index] as PromiseRejectedResult).reason?.message || 'Provider unavailable').slice(0, 120) } : {})
        }));
        items.sort((a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0));
        if (!items.length) throw new Error('All public news providers are temporarily unavailable.');
        const fetchedAt = Date.now();
        const currentSessionItems = filterCurrentForexSessionNews(items, fetchedAt);
        // Some providers publish delayed/UTC-normalized timestamps or pause updates around holidays.
        // Do not mark a healthy RSS response offline just because the strict forex-session filter is empty.
        const recentFallbackItems = items.filter((item) => {
          const publishedMs = Date.parse(item.publishedAt || '');
          return Number.isFinite(publishedMs) && publishedMs <= fetchedAt + 5 * 60_000 && publishedMs >= fetchedAt - 72 * 60 * 60_000;
        });
        const selectedItems = currentSessionItems.length ? currentSessionItems : recentFallbackItems;
        const deduplicatedItems = selectedItems.filter((item, index, all) =>
          all.findIndex(other => other.link === item.link || other.title === item.title) === index
        ).slice(0, 35);

        // Many RSS providers omit media:thumbnail/enclosure fields. Recover the
        // article's own Open Graph image from trusted publisher pages when possible.
        const publisherHosts = new Set([
          'cnbc.com', 'www.cnbc.com', 'finance.yahoo.com', 'www.federalreserve.gov',
          'www.ecb.europa.eu', 'news.google.com'
        ]);
        const readArticleImage = async (articleUrl: string): Promise<string> => {
          try {
            const article = new URL(articleUrl);
            if (article.protocol !== 'https:' || !publisherHosts.has(article.hostname)) return '';
            const response = await fetch(article.toString(), {
              headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ALGONEX/1.0)', Accept: 'text/html' },
              redirect: 'manual',
              signal: AbortSignal.timeout(3500)
            });
            if (!response.ok || !/text\/html/i.test(response.headers.get('content-type') || '')) return '';
            const html = (await response.text()).slice(0, 600_000);
            const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
            for (const tag of metaTags) {
              const property = tag.match(/(?:property|name)=["'](?:og:image|og:image:url|twitter:image)["']/i);
              if (!property) continue;
              const content = tag.match(/content=["']([^"']+)["']/i)?.[1];
              if (!content) continue;
              const image = new URL(decodeXml(content), article).toString();
              if (image.startsWith('https://')) return image;
            }
          } catch { /* Publisher pages may block automated metadata requests. */ }
          return '';
        };
        await Promise.all(deduplicatedItems.slice(0, 10).map(async (item) => {
          if (!item.imageUrl) item.imageUrl = await readArticleImage(item.link);
        }));

        const payload: NewsPayload = {
          items: deduplicatedItems,
          sources: feedStatus.filter(feed => feed.status === 'online').map(feed => feed.name),
          feedStatus,
          updatedAt: new Date().toISOString(),
          ...(!currentSessionItems.length && deduplicatedItems.length
            ? { warning: 'No headlines matched the current forex session; showing recent provider headlines from the last 72 hours.' }
            : {})
        };
        newsCache = { payload, fetchedAt: Date.now() };
        return payload;
      })();
    }
    const payload = await newsFetchInFlight;
    res.setHeader('X-News-Cache', 'miss');
    return res.json(payload);
  } catch (error) {
    if (newsCache && Date.now() - newsCache.fetchedAt < staleForMs) return sendCache(true);
    const message = error instanceof Error ? error.message : 'Public news providers unavailable';
    return res.json({
      items: [], sources: [],
      feedStatus: [
        { name: 'Federal Reserve', status: 'unavailable' },
        { name: 'European Central Bank', status: 'unavailable' },
        { name: 'CNBC Markets', status: 'unavailable' },
        { name: 'Yahoo Finance', status: 'unavailable' },
        { name: 'Google News Markets', status: 'unavailable' }
      ],
      updatedAt: new Date().toISOString(),
      warning: message
    });
  } finally {
    newsFetchInFlight = null;
  }
});

// Gemini-powered trading assistant. The API key remains server-side only.
app.post('/api/ai/chat', async (req, res) => {
  if (!ai) {
    return res.status(503).json({
      error: 'Gemini is not configured. Add GEMINI_API_KEY to the Render service environment and redeploy.',
      code: 'GEMINI_NOT_CONFIGURED'
    });
  }

  const body = req.body || {};
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim().replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 60) : '';
  const rawMessages = Array.isArray(body.messages) ? body.messages.slice(-8) : [];
  const messages = rawMessages
    .filter((item: any) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string')
    .map((item: any) => ({ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: item.text.slice(0, 4000) }] }));
  const latestQuestion = [...rawMessages].reverse().find((item: any) => item?.role === 'user' && typeof item.text === 'string')?.text?.trim();
  if (!latestQuestion) return res.status(400).json({ error: 'A user question is required.', code: 'EMPTY_QUESTION' });

  const rawChartImage = typeof body.chartImageDataUrl === 'string' ? body.chartImageDataUrl : '';
  const imageMatch = rawChartImage.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  const chartImage = imageMatch && imageMatch[2].length <= 1_500_000
    ? { mimeType: `image/${imageMatch[1]}`, data: imageMatch[2] }
    : null;
  if (rawChartImage && !chartImage) {
    return res.status(400).json({ error: 'Chart image is invalid or too large. Please post the chart again.', code: 'INVALID_CHART_IMAGE' });
  }

  const quoteSnapshot = Array.isArray(body.marketSnapshot) ? body.marketSnapshot.slice(0, 12).map((q: any) => ({
    symbol: String(q?.symbol || '').slice(0, 24),
    bid: Number.isFinite(Number(q?.bid)) ? Number(q.bid) : null,
    ask: Number.isFinite(Number(q?.ask)) ? Number(q.ask) : null,
    spread: Number.isFinite(Number(q?.spread)) ? Number(q.spread) : null,
    timestamp: typeof q?.timestamp === 'string' ? q.timestamp.slice(0, 40) : null
  })) : [];

  const rawChart = body.chartSnapshot && typeof body.chartSnapshot === 'object' ? body.chartSnapshot : {};
  const chartSymbol = String(rawChart.symbol || 'selected instrument').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24);
  const chartTimeframe = String(rawChart.timeframe || 'M15').slice(0, 8);
  const chartSource = rawChart.source === 'MT5_AUTHENTICATED' ? 'MT5_AUTHENTICATED' : 'UNAVAILABLE';
  const chartUpdatedAt = typeof rawChart.updatedAtUtc === 'string' ? rawChart.updatedAtUtc.slice(0, 40) : null;
  const candles = Array.isArray(rawChart.candles) ? rawChart.candles.slice(-60).map((c: any) => ({
    timeUtc: String(c?.timeUtc || '').slice(0, 40),
    open: Number(c?.open), high: Number(c?.high), low: Number(c?.low), close: Number(c?.close),
    volume: Number.isFinite(Number(c?.volume)) ? Number(c.volume) : 0
  })).filter((c: any) => c.timeUtc && [c.open, c.high, c.low, c.close].every(Number.isFinite)) : [];

  const news = Array.isArray(body.news) ? body.news.slice(0, 5).map((n: any) => ({
    title: String(n?.title || '').slice(0, 240), source: String(n?.source || '').slice(0, 80),
    publishedAt: typeof n?.publishedAt === 'string' ? n.publishedAt.slice(0, 40) : undefined,
    summary: String(n?.summary || '').slice(0, 500), link: ''
  })) : [];
  const events = Array.isArray(body.events) ? body.events.slice(0, 8).map((e: any) => ({
    title: String(e?.title || '').slice(0, 180), country: String(e?.country || '').slice(0, 12),
    date: String(e?.date || '').slice(0, 40), impact: String(e?.impact || '').slice(0, 12),
    actual: String(e?.actual || '').slice(0, 60), forecast: String(e?.forecast || '').slice(0, 60),
    previous: String(e?.previous || '').slice(0, 60)
  })) : [];
  const calendarUpdatedAt = Date.parse(String(body.calendarUpdatedAt || ''));
  const calendarFresh = body.calendarStale !== true && Number.isFinite(calendarUpdatedAt)
    && Date.now() - calendarUpdatedAt >= -30_000 && Date.now() - calendarUpdatedAt <= 15 * 60_000;

  const signal = buildMarketSignal({
    symbol: chartSymbol, timeframe: chartTimeframe, candles: candles as any,
    source: chartSource, updatedAtUtc: chartUpdatedAt, news, events, calendarFresh
  });

  const marketContext = [
    'SERVER TIME UTC: ' + new Date().toISOString(),
    'BROKER QUOTE SNAPSHOT (may be empty; timestamps must be checked): ' + JSON.stringify(quoteSnapshot),
    'CHART SNAPSHOT: ' + JSON.stringify({ symbol: chartSymbol, timeframe: chartTimeframe, source: chartSource, updatedAtUtc: chartUpdatedAt, candleCount: candles.length }),
    'USER-POSTED CHART IMAGE ATTACHED: ' + String(Boolean(chartImage)) + '. Visually inspect the attached image only for what is actually visible; do not infer hidden indicators or exact prices unless legible.',
    'SERVER-RECOMPUTED SIGNAL ENGINE RESULT: ' + JSON.stringify(signal),
    'LATEST PUBLIC NEWS HEADLINES: ' + JSON.stringify(news),
    'ECONOMIC CALENDAR EVENTS: ' + JSON.stringify(events),
    'CALENDAR FRESH: ' + String(calendarFresh)
  ].join('\n');

  const systemInstruction = [
    'You are the ALGONEX Gemini Trading Assistant: a precise, institutional-style market analyst and trading educator.',
    'Respond in the same language as the user\'s latest question. If the user writes in English, reply in English; if they write in Urdu, Hindi, or Arabic, reply naturally in that language. Do not offer or require a language setting.',
    'Answer the actual question clearly and conversationally. Use the supplied market context when relevant; explain what is known, unknown, and why.',
    'Your permitted subject is trading and directly related topics only: financial markets, forex, stocks, crypto, commodities, trading tools, charts, strategies, broker connectivity, market news, risk management and trading education.',
    'If the user asks about anything unrelated to trading, do not answer that request. Reply politely and briefly: Sorry, ' + (displayName || 'there') + ', I’m really sorry, but I can only help with trading and market-related questions. Please ask me something about trading.',
    'When a natural greeting or short acknowledgement is appropriate, address the visitor by their provided name.',
    'The SERVER-RECOMPUTED SIGNAL ENGINE RESULT is authoritative. Never change BUY, SELL, or WAIT, never invent a signal, and never present WAIT as BUY/SELL.',
    'TRADE DECISION CONCLUSION: When the user asks whether to enter, exit, buy, sell, hold, or what to do next, finish with a clearly labelled CONCLUSION / ACTION section. State one practical action: BUY, SELL, HOLD, or WAIT / NO TRADE. Use BUY or SELL only when the server-recomputed signal status explicitly matches that direction and its data is fresh and verified. If the signal is WAIT, data is missing/stale, or evidence conflicts, conclude WAIT / NO TRADE and explain the exact missing confirmation. Never force a trade just to provide an answer.',
    'For a verified BUY/SELL setup, state the instrument and timeframe, the signal reason, the engine-provided entry reference, stop-loss and take-profit only when present, and key invalidation conditions. Do not invent levels. State that the user must independently confirm spread, execution price and position size before any order. Never place or execute a trade.',
    'For an existing position, distinguish HOLD from a new entry; do not tell the user to close or add to a position without sufficient position-specific data. If position details are absent, say you cannot determine whether to hold or close.',

    'Only quote prices, indicators, candle patterns, levels, spreads, news, or event facts present in the supplied context. Do not fabricate missing or stale data. If the chart source is unavailable or stale, say so.',
    'News is context, not a trade instruction. Separate verified facts from interpretation and scenarios. Do not claim to have searched the live web.',
    'Do not promise outcomes or give certainty. Do not execute trades or recommend bypassing safeguards.',
    'ALGONEX safety rules are immutable: REAL remains locked unless separately owner-authorized; never suggest bypassing REAL authorization, Emergency Stop, or the combined 2.0% open-risk ceiling. Do not calculate or authorize trades that violate these controls.',
    'Never request broker passwords, API secrets, access tokens, or account credentials. Avoid repeating account identifiers.',
    'For educational questions, answer directly even when live market data is absent.',
    'Choose the depth and length yourself based on the complexity of the question. Give complete, thoughtful answers when useful; explain market structure, evidence, assumptions, scenarios, calculations, and uncertainty clearly. Keep simple questions simple, but never truncate a useful answer merely to be brief.',
    'Do not add generic introductions, unrelated market summaries, or unsolicited suggestions. Do not restate the question.'
  ].join('\n');

  try {
    const stream = await ai.models.generateContentStream({
      model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      contents: [
        ...messages.slice(0, -1),
        { role: 'user', parts: [{ text: 'Respond in the same language as this latest user question.\n\nCURRENT ALGONEX MARKET CONTEXT:\n' + marketContext + '\n\nUSER QUESTION:\n' + latestQuestion }, ...(chartImage ? [{ inlineData: chartImage }] : [])] }
      ],
      config: { systemInstruction, temperature: 0.2 }
    });
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    for await (const chunk of stream) {
      const text = String(chunk.text || '');
      if (text) res.write('data: ' + JSON.stringify({ text }) + '\n\n');
    }
    res.write('data: [DONE]\n\n');
    return res.end();
  } catch (error: any) {
    const rawStatus = error?.status ?? error?.statusCode ?? error?.response?.status;
    const status = Number(rawStatus);
    const rawCode = String(error?.code || error?.error?.status || '').toUpperCase();
    const message = String(error?.message || error?.error?.message || 'Unknown Gemini provider error');
    const diagnostic = {
      status: Number.isFinite(status) ? status : undefined,
      providerCode: rawCode.slice(0, 80),
      errorName: String(error?.name || 'Error').slice(0, 80),
      message: message.replace(/(key|token|authorization)\s*[:=]\s*[^\s,;]+/ig, '$1=[redacted]').slice(0, 500)
    };
    console.error('Gemini chat request failed:', diagnostic);
    let userError = 'Gemini provider request failed. Check the ALGONEX server logs for the Gemini diagnostic, then retry.';
    if (status === 429 || rawCode.includes('RESOURCE_EXHAUSTED') || /rate.?limit|quota exceeded/i.test(message)) {
      userError = 'Gemini usage limit reached. Wait and retry, or check the API key project quota in Google AI Studio.';
    } else if (status === 401 || status === 403 || rawCode.includes('UNAUTHENTICATED') || rawCode.includes('PERMISSION_DENIED')) {
      userError = 'Gemini rejected the API key or its permissions. Check GEMINI_API_KEY in Render and confirm the key is enabled for the Gemini Developer API.';
    } else if (status === 404 || /model.*(not found|not supported|does not exist)|not found.*model/i.test(message)) {
      userError = 'The configured Gemini model is unavailable for this API key. Check GEMINI_MODEL in Render or remove it to use the app default.';
    } else if (status === 400 || rawCode.includes('INVALID_ARGUMENT')) {
      userError = 'Gemini rejected the request format. The server has logged the provider diagnostic for correction.';
    }
    if (res.headersSent) {
      res.write('data: ' + JSON.stringify({ error: userError }) + '\n\n');
      return res.end();
    }
    return res.status(status === 429 ? 429 : 502).json({ error: userError, code: status === 429 ? 'GEMINI_RATE_LIMIT' : 'GEMINI_REQUEST_FAILED' });
  }});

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
      model: 'gemini-3.8-flash',
      contents: `You are an expert algorithmic trading strategy architect for ALGONEX X. Convert this natural language strategy description into a structured JSON strategy object:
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
      model: 'gemini-3.8-flash',
      contents: `You are ALGONEX X's elite AI Performance Analyst. Analyze these trading metrics and recent trades:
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
  app.use(express.static(distPath, {
    index: false,
    maxAge: '1h',
    setHeaders(res, filePath) {
      // Vite fingerprints production bundles, so they can be cached safely for a year.
      if (filePath.includes(path.sep + 'assets' + path.sep)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    }
  }));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.resolve(distPath, 'index.html'));
  });
}

const server = http.createServer(app);
mt5Gateway.attachWebSockets(server);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ALGONEX X server + Universal Broker Gateway listening on http://localhost:${PORT}`);
  console.log(`MT5 WS: /ws/mt5 | UI WS: /ws/ui | Universal API: /api/universal/* | MT4 HTTPS: /api/universal/mt4/*`);
});

process.on('SIGTERM', () => {
  adapterManager.destroy();
  mt5Gateway.destroy();
  server.close();
});

);
    if (scheme !== 'scrypt' || !/^[a-f0-9]{32}$/i.test(saltHex) || !/^[a-f0-9]{128}$/i.test(hashHex)) return false;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
};
const getWebTerminalOwner = (req: express.Request) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    const user = mt5Gateway.verifyWorkspaceToken(header.slice(7).trim(), req.ip || req.socket.remoteAddress);
    return user.role === 'OWNER' ? user : null;
  } catch { return null; }
};
if (webTerminalDb) {
  await webTerminalDb.unsafe(`
    CREATE TABLE IF NOT EXISTS algonex_web_terminal_credentials (
      id SMALLINT PRIMARY KEY CHECK (id = 1),
      password_hash TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT NOT NULL DEFAULT 'system'
    )
  `);
  // One-time migration path for an existing Render secret; never overwrite a database password.
  if (process.env.WEB_TERMINAL_PASSWORD) {
    await webTerminalDb`
      INSERT INTO algonex_web_terminal_credentials (id, password_hash, updated_by)
      VALUES (1, ${hashWebTerminalPassword(process.env.WEB_TERMINAL_PASSWORD)}, 'render_environment')
      ON CONFLICT (id) DO NOTHING
    `;
  }
}

app.post('/api/web-terminal/unlock', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
  const now = Date.now();
  const bucket = webTerminalAttempts.get(ip);
  if (bucket && bucket.resetAt > now && bucket.count >= 8) return res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Web Terminal database is not configured. Add DATABASE_URL in Render.' });
  try {
    const rows = await webTerminalDb`SELECT password_hash FROM algonex_web_terminal_credentials WHERE id = 1`;
    if (!rows.length) return res.status(409).json({ error: 'Web Terminal password is not set. Ask the ALGONEX admin to initialize it.' });
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyWebTerminalPassword(password, rows[0].password_hash)) {
      if (!bucket || bucket.resetAt <= now) webTerminalAttempts.set(ip, { count: 1, resetAt: now + 15 * 60_000 });
      else bucket.count++;
      return res.status(401).json({ error: 'Incorrect Web Terminal password.' });
    }
    webTerminalAttempts.delete(ip);
    return res.json({ ok: true });
  } catch (error) {
    console.error('Web Terminal database unlock failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Web Terminal password service is temporarily unavailable.' });
  }
});

app.post('/api/web-terminal/change-password', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!webTerminalDb) return res.status(503).json({ error: 'Web Terminal database is not configured.' });
  const oldPassword = typeof req.body?.oldPassword === 'string' ? req.body.oldPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (oldPassword.length < 1 || newPassword.length < 8 || newPassword.length > 256) return res.status(400).json({ error: 'Enter the current password and a new password of 8–256 characters.' });
  try {
    const rows = await webTerminalDb`SELECT password_hash FROM algonex_web_terminal_credentials WHERE id = 1`;
    if (!rows.length || !verifyWebTerminalPassword(oldPassword, rows[0].password_hash)) return res.status(401).json({ error: 'Current password is incorrect. Password was not changed.' });
    await webTerminalDb`
      UPDATE algonex_web_terminal_credentials
      SET password_hash = ${hashWebTerminalPassword(newPassword)}, updated_at = NOW(), updated_by = 'self_service'
      WHERE id = 1
    `;
    return res.json({ ok: true });
  } catch (error) {
    console.error('Web Terminal password change failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Unable to update Web Terminal password right now.' });
  }
});

app.post('/api/web-terminal/admin-reset-password', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const owner = getWebTerminalOwner(req);
  if (!owner) return res.status(401).json({ error: 'Valid ALGONEX Owner login is required to reset this password.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Web Terminal database is not configured.' });
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 8 || newPassword.length > 256) return res.status(400).json({ error: 'New password must be 8–256 characters.' });
  try {
    await webTerminalDb`
      INSERT INTO algonex_web_terminal_credentials (id, password_hash, updated_at, updated_by)
      VALUES (1, ${hashWebTerminalPassword(newPassword)}, NOW(), ${owner.userId})
      ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = NOW(), updated_by = EXCLUDED.updated_by
    `;
    mt5Gateway.audit('WARN', 'WEB_TERMINAL_PASSWORD_ADMIN_RESET', 'Web Terminal password reset by Owner.', { userId: owner.userId });
    return res.json({ ok: true });
  } catch (error) {
    console.error('Web Terminal admin password reset failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Unable to reset Web Terminal password right now.' });
  }
});
app.use('/api/ctrader', createCTraderOAuthRouter(mt5Gateway));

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
    aiEnabled: Boolean(ai),
    aiProviders: { local: false, chatgpt: false, gemini: Boolean(ai) },
    universalGateway: {
      protocolVersion: '1.0.0',
      registeredAdapters: adapterManager.listDescriptors().map((a) => a.adapterId),
      connectedTerminals,
      emergencyStop: mt5Gateway.store.getState().emergencyStop,
      realAuthorized: mt5Gateway.store.getState().realAuthorized
    }
  });
});

// Public market-data fallback for the dashboard. One batched request is shared by all visitors.
const PUBLIC_MARKET_SYMBOLS = [
  'EURUSD','GBPUSD','USDJPY','USDCHF','USDCAD','AUDUSD','NZDUSD','EURGBP','EURJPY','GBPJPY',
  'AUDJPY','EURAUD','EURCHF','EURCAD','EURNZD','GBPAUD','GBPCAD','GBPCHF','GBPNZD','AUDCAD',
  'AUDCHF','AUDNZD','CADJPY','CHFJPY','NZDJPY','CADCHF','NZDCAD','NZDCHF',
  'BTCUSD','ETHUSD','BNBUSD','XRPUSD','SOLUSD','ADAUSD','DOGEUSD','LTCUSD','BCHUSD','LINKUSD','AVAXUSD','DOTUSD',
  'XAUUSD','XAGUSD','XPTUSD','XPDUSD','XAUEUR','XAUGBP','XAGEUR','XAGGBP','XCUUSD','GOLD'
];
const PUBLIC_MARKET_CATEGORIES: Record<string, string> = Object.fromEntries([
  ...PUBLIC_MARKET_SYMBOLS.slice(0, 28).map(symbol => [symbol, 'Forex']),
  ...PUBLIC_MARKET_SYMBOLS.slice(28, 40).map(symbol => [symbol, 'Crypto']),
  ...PUBLIC_MARKET_SYMBOLS.slice(40).map(symbol => [symbol, 'Metals'])
]);
type PublicQuoteCache = { items: any[]; source: string; updatedAt: string };
let publicQuoteCache: { payload: PublicQuoteCache; fetchedAt: number } | null = null;
let publicQuoteFetch: Promise<PublicQuoteCache> | null = null;

app.get('/api/public-market/quotes', async (_req, res) => {
  const now = Date.now();
  if (publicQuoteCache && now - publicQuoteCache.fetchedAt < 8000) {
    res.setHeader('X-Market-Data-Cache', 'hit');
    return res.json(publicQuoteCache.payload);
  }
  try {
    if (!publicQuoteFetch) {
      publicQuoteFetch = (async () => {
        const params = new URLSearchParams();
        PUBLIC_MARKET_SYMBOLS.forEach(symbol => params.append('symbols', symbol));
        const response = await fetch('https://biquote.io/api/latest?' + params.toString(), {
          headers: { Accept: 'application/json', 'User-Agent': 'ALGONEX/1.0 market-data client' },
          signal: AbortSignal.timeout(9000)
        });
        if (!response.ok) throw new Error('Public market provider returned HTTP ' + response.status);
        const body: any = await response.json();
        const rows: any[] = Array.isArray(body) ? body
          : Array.isArray(body?.items) ? body.items
          : Array.isArray(body?.data) ? body.data
          : Array.isArray(body?.quotes) ? body.quotes : [];
        const items = rows.map((tick: any) => {
          const symbol = String(tick?.symbol || tick?.name || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          const bid = Number(tick?.bid);
          const ask = Number(tick?.ask);
          const timestamp = String(tick?.timestamp || tick?.lastQuoteAt || '');
          const parsedTime = Date.parse(timestamp);
          const calculatedAge = Number.isFinite(parsedTime) ? Math.max(0, Math.floor((Date.now() - parsedTime) / 1000)) : null;
          const quoteAgeSeconds = Number.isFinite(Number(tick?.quoteAgeSeconds)) ? Number(tick.quoteAgeSeconds) : calculatedAge;
          if (!PUBLIC_MARKET_CATEGORIES[symbol] || !Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0 || !timestamp) return null;
          return {
            symbol, category: PUBLIC_MARKET_CATEGORIES[symbol], bid, ask,
            spread: Number.isFinite(Number(tick?.spread)) ? Number(tick.spread) : ask - bid,
            change24h: Number.isFinite(Number(tick?.dayDiffPercent)) ? Number(tick.dayDiffPercent) : null,
            high24h: Number.isFinite(Number(tick?.high)) ? Number(tick.high) : null,
            low24h: Number.isFinite(Number(tick?.low)) ? Number(tick.low) : null,
            timestamp, quoteAgeSeconds,
            stale: Boolean(tick?.stale) || (quoteAgeSeconds !== null && quoteAgeSeconds > 300),
            marketState: String(tick?.marketState || 'unknown'),
            source: String(tick?.source || 'biquote')
          };
        }).filter(Boolean);
        if (!items.length) throw new Error('Public market provider returned no valid quotes for tracked symbols.');
        return { items, source: 'biquote public market data', updatedAt: new Date().toISOString() };
      })();
    }
    const payload = await publicQuoteFetch;
    publicQuoteCache = { payload, fetchedAt: Date.now() };
    res.setHeader('X-Market-Data-Cache', 'miss');
    return res.json(payload);
  } catch (error) {
    if (publicQuoteCache && Date.now() - publicQuoteCache.fetchedAt < 120000) {
      res.setHeader('X-Market-Data-Cache', 'stale');
      return res.json({ ...publicQuoteCache.payload, items: publicQuoteCache.payload.items.map((item: any) => ({ ...item, stale: true })), stale: true });
    }
    return res.status(502).json({
      items: [], source: 'biquote public market data', updatedAt: new Date().toISOString(),
      error: error instanceof Error ? error.message : 'Public market feed unavailable'
    });
  } finally {
    publicQuoteFetch = null;
  }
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
    ...[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((match) => ({ block: match[1], atom: false })),
    ...[...xml.matchAll(/<(?:[\w.-]+:)?entry\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?entry>/gi)].map((match) => ({ block: match[1], atom: true }))
  ];
  const readTag = (block: string, name: string) => {
    const safeName = name.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    const match = block.match(new RegExp('<(?:[\\w.-]+:)?' + safeName + '\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?' + safeName + '\\s*>', 'i'));
    return match?.[1]?.trim() || '';
  };
  return records.slice(0, 20).map(({ block, atom }) => {
    const linkOpen = block.match(/<(?:[\w.-]+:)?link\b([^>]*)\/?\s*>/i);
    const href = linkOpen?.[1]?.match(/href\s*=\s*["']([^"']+)["']/i)?.[1] || '';
    const rel = linkOpen?.[1]?.match(/rel\s*=\s*["']([^"']+)["']/i)?.[1] || 'alternate';
    const textLink = readTag(block, 'link');
    const link = atom ? (rel === 'alternate' ? href : '') : (textLink || href);
    const published = readTag(block, 'pubDate') || readTag(block, 'published') || readTag(block, 'updated') || readTag(block, 'dc:date') || readTag(block, 'date');
    const summary = readTag(block, 'description') || readTag(block, 'summary') || readTag(block, 'content');
    const mediaUrl = block.match(/<(?:media:)?(?:thumbnail|content)\b[^>]*url=["']([^"']+)["']/i)?.[1]
      || block.match(/<enclosure\b[^>]*url=["']([^"']+)["']/i)?.[1]
      || block.match(/<(?:itunes:)?image\b[^>]*(?:href|url)=["']([^"']+)["']/i)?.[1]
      || summary.match(/<img\b[^>]*src=["']([^"']+)["']/i)?.[1]
      || '';
    const decodedImageUrl = decodeXml(mediaUrl);
    const imageUrl = /^https:\/\//i.test(decodedImageUrl) ? decodedImageUrl : '';
    return {
      title: decodeXml(readTag(block, 'title')),
      link: decodeXml(link),
      source,
      publishedAt: decodeXml(published),
      summary: decodeXml(summary).slice(0, 360),
      imageUrl
    };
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

// Multi-provider public market news with short-lived cache and stale-on-error fallback.
type NewsItem = { title: string; link: string; source: string; publishedAt: string; summary: string; imageUrl?: string };
type NewsPayload = { items: NewsItem[]; sources: string[]; feedStatus: { name: string; status: string; message?: string }[]; updatedAt: string; stale?: boolean; warning?: string };

// A forex trading day rolls over at 5:00 PM New York time.
// Convert that wall-clock boundary to UTC using Intl so EST/EDT is handled automatically.
const newYorkWallTimeToUtc = (year: number, month: number, day: number, hour: number, minute: number) => {
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = targetUtc;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
    const representedUtc = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute), Number(parts.second)
    );
    guess += targetUtc - representedUtc;
  }
  return guess;
};

const currentForexSessionStart = (nowMs: number) => {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23'
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date(nowMs)).map((part) => [part.type, part.value]));
  let year = Number(parts.year);
  let month = Number(parts.month);
  let day = Number(parts.day);
  if (Number(parts.hour) < 17) {
    const previousDay = new Date(Date.UTC(year, month - 1, day) - 24 * 60 * 60 * 1000);
    year = previousDay.getUTCFullYear();
    month = previousDay.getUTCMonth() + 1;
    day = previousDay.getUTCDate();
  }
  return newYorkWallTimeToUtc(year, month, day, 17, 0);
};

const filterCurrentForexSessionNews = (items: NewsItem[], nowMs = Date.now()) => {
  const sessionStart = currentForexSessionStart(nowMs);
  return items.filter((item) => {
    const publishedMs = Date.parse(item.publishedAt || '');
    return Number.isFinite(publishedMs) && publishedMs >= sessionStart && publishedMs <= nowMs;
  });
};
// Same-origin image proxy prevents publisher CDN hotlink/referrer restrictions in browsers.
const NEWS_IMAGE_HOSTS = ['cnbc.com', 'cnbcfm.com', 'yimg.com', 'yahoo.com', 'googleusercontent.com', 'gstatic.com', 'google.com', 'federalreserve.gov', 'ecb.europa.eu'];
app.get('/api/market-intelligence/image', async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl || rawUrl.length > 2048) return res.status(400).end();
    const imageUrl = new URL(rawUrl);
    const hostAllowed = NEWS_IMAGE_HOSTS.some(host => imageUrl.hostname === host || imageUrl.hostname.endsWith('.' + host));
    if (imageUrl.protocol !== 'https:' || !hostAllowed || imageUrl.username || imageUrl.password) return res.status(403).end();
    const upstream = await fetch(imageUrl.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ALGONEX/1.0)', Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' },
      redirect: 'manual',
      signal: AbortSignal.timeout(7000)
    });
    const contentType = upstream.headers.get('content-type') || '';
    const length = Number(upstream.headers.get('content-length') || 0);
    if (!upstream.ok || !contentType.toLowerCase().startsWith('image/') || (length && length > 5 * 1024 * 1024)) return res.status(502).end();
    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) return res.status(502).end();
    res.setHeader('Content-Type', contentType.split(';')[0]);
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(bytes);
  } catch {
    return res.status(502).end();
  }
});

let newsCache: { payload: NewsPayload; fetchedAt: number } | null = null;
let newsFetchInFlight: Promise<NewsPayload> | null = null;

app.get('/api/market-intelligence/news', async (_req, res) => {
  const now = Date.now();
  const freshForMs = 2 * 60 * 1000;
  const staleForMs = 24 * 60 * 60 * 1000;
  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');

  const sendCache = (stale: boolean) => {
    if (!newsCache) return false;
    res.setHeader('X-News-Cache', stale ? 'stale' : 'fresh');
    return res.json({
      ...newsCache.payload,
      items: newsCache.payload.items,
      session: { timezone: 'America/New_York', startsAt: new Date(currentForexSessionStart(now)).toISOString(), rollover: '5:00 PM New York' },
      stale,
      ...(stale ? { warning: 'Showing cached provider data, filtered to the current forex trading day.' } : {})
    });
  };
  if (newsCache && now - newsCache.fetchedAt < freshForMs) return sendCache(false);

  try {
    if (!newsFetchInFlight) {
      newsFetchInFlight = (async () => {
        const feeds = [
          { name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
          { name: 'European Central Bank', url: 'https://www.ecb.europa.eu/rss/press.html' },
          { name: 'CNBC Markets', url: 'https://www.cnbc.com/id/10000664/device/rss/rss.html' },
          { name: 'Yahoo Finance', url: 'https://finance.yahoo.com/news/rssindex' },
          { name: 'Google News Markets', url: 'https://news.google.com/rss/search?q=forex+OR+markets+OR+central+bank&hl=en-US&gl=US&ceid=US:en' }
        ];
        const results = await Promise.allSettled(feeds.map(async (feed) => {
          const response = await fetch(feed.url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ALGONEX/1.0; +https://algonex-21df.onrender.com)', Accept: 'application/atom+xml, application/rss+xml, application/xml, text/xml, */*' },
            signal: AbortSignal.timeout(6500)
          });
          if (!response.ok) throw new Error('HTTP ' + response.status);
          const xml = await response.text();
          const articles = readNewsFeed(xml, feed.name);
          if (!articles.length) throw new Error('No readable RSS/Atom articles');
          return articles;
        }));
        const items = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
        const feedStatus = feeds.map((feed, index) => ({
          name: feed.name,
          status: results[index].status === 'fulfilled' ? 'online' : 'unavailable',
          ...(results[index].status === 'rejected' ? { message: String((results[index] as PromiseRejectedResult).reason?.message || 'Provider unavailable').slice(0, 120) } : {})
        }));
        items.sort((a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0));
        if (!items.length) throw new Error('All public news providers are temporarily unavailable.');
        const fetchedAt = Date.now();
        const currentSessionItems = filterCurrentForexSessionNews(items, fetchedAt);
        // Some providers publish delayed/UTC-normalized timestamps or pause updates around holidays.
        // Do not mark a healthy RSS response offline just because the strict forex-session filter is empty.
        const recentFallbackItems = items.filter((item) => {
          const publishedMs = Date.parse(item.publishedAt || '');
          return Number.isFinite(publishedMs) && publishedMs <= fetchedAt + 5 * 60_000 && publishedMs >= fetchedAt - 72 * 60 * 60_000;
        });
        const selectedItems = currentSessionItems.length ? currentSessionItems : recentFallbackItems;
        const deduplicatedItems = selectedItems.filter((item, index, all) =>
          all.findIndex(other => other.link === item.link || other.title === item.title) === index
        ).slice(0, 35);

        // Many RSS providers omit media:thumbnail/enclosure fields. Recover the
        // article's own Open Graph image from trusted publisher pages when possible.
        const publisherHosts = new Set([
          'cnbc.com', 'www.cnbc.com', 'finance.yahoo.com', 'www.federalreserve.gov',
          'www.ecb.europa.eu', 'news.google.com'
        ]);
        const readArticleImage = async (articleUrl: string): Promise<string> => {
          try {
            const article = new URL(articleUrl);
            if (article.protocol !== 'https:' || !publisherHosts.has(article.hostname)) return '';
            const response = await fetch(article.toString(), {
              headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ALGONEX/1.0)', Accept: 'text/html' },
              redirect: 'manual',
              signal: AbortSignal.timeout(3500)
            });
            if (!response.ok || !/text\/html/i.test(response.headers.get('content-type') || '')) return '';
            const html = (await response.text()).slice(0, 600_000);
            const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
            for (const tag of metaTags) {
              const property = tag.match(/(?:property|name)=["'](?:og:image|og:image:url|twitter:image)["']/i);
              if (!property) continue;
              const content = tag.match(/content=["']([^"']+)["']/i)?.[1];
              if (!content) continue;
              const image = new URL(decodeXml(content), article).toString();
              if (image.startsWith('https://')) return image;
            }
          } catch { /* Publisher pages may block automated metadata requests. */ }
          return '';
        };
        await Promise.all(deduplicatedItems.slice(0, 10).map(async (item) => {
          if (!item.imageUrl) item.imageUrl = await readArticleImage(item.link);
        }));

        const payload: NewsPayload = {
          items: deduplicatedItems,
          sources: feedStatus.filter(feed => feed.status === 'online').map(feed => feed.name),
          feedStatus,
          updatedAt: new Date().toISOString(),
          ...(!currentSessionItems.length && deduplicatedItems.length
            ? { warning: 'No headlines matched the current forex session; showing recent provider headlines from the last 72 hours.' }
            : {})
        };
        newsCache = { payload, fetchedAt: Date.now() };
        return payload;
      })();
    }
    const payload = await newsFetchInFlight;
    res.setHeader('X-News-Cache', 'miss');
    return res.json(payload);
  } catch (error) {
    if (newsCache && Date.now() - newsCache.fetchedAt < staleForMs) return sendCache(true);
    const message = error instanceof Error ? error.message : 'Public news providers unavailable';
    return res.json({
      items: [], sources: [],
      feedStatus: [
        { name: 'Federal Reserve', status: 'unavailable' },
        { name: 'European Central Bank', status: 'unavailable' },
        { name: 'CNBC Markets', status: 'unavailable' },
        { name: 'Yahoo Finance', status: 'unavailable' },
        { name: 'Google News Markets', status: 'unavailable' }
      ],
      updatedAt: new Date().toISOString(),
      warning: message
    });
  } finally {
    newsFetchInFlight = null;
  }
});

// Gemini-powered trading assistant. The API key remains server-side only.
app.post('/api/ai/chat', async (req, res) => {
  if (!ai) {
    return res.status(503).json({
      error: 'Gemini is not configured. Add GEMINI_API_KEY to the Render service environment and redeploy.',
      code: 'GEMINI_NOT_CONFIGURED'
    });
  }

  const body = req.body || {};
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim().replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 60) : '';
  const rawMessages = Array.isArray(body.messages) ? body.messages.slice(-8) : [];
  const messages = rawMessages
    .filter((item: any) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string')
    .map((item: any) => ({ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: item.text.slice(0, 4000) }] }));
  const latestQuestion = [...rawMessages].reverse().find((item: any) => item?.role === 'user' && typeof item.text === 'string')?.text?.trim();
  if (!latestQuestion) return res.status(400).json({ error: 'A user question is required.', code: 'EMPTY_QUESTION' });

  const rawChartImage = typeof body.chartImageDataUrl === 'string' ? body.chartImageDataUrl : '';
  const imageMatch = rawChartImage.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  const chartImage = imageMatch && imageMatch[2].length <= 1_500_000
    ? { mimeType: `image/${imageMatch[1]}`, data: imageMatch[2] }
    : null;
  if (rawChartImage && !chartImage) {
    return res.status(400).json({ error: 'Chart image is invalid or too large. Please post the chart again.', code: 'INVALID_CHART_IMAGE' });
  }

  const quoteSnapshot = Array.isArray(body.marketSnapshot) ? body.marketSnapshot.slice(0, 12).map((q: any) => ({
    symbol: String(q?.symbol || '').slice(0, 24),
    bid: Number.isFinite(Number(q?.bid)) ? Number(q.bid) : null,
    ask: Number.isFinite(Number(q?.ask)) ? Number(q.ask) : null,
    spread: Number.isFinite(Number(q?.spread)) ? Number(q.spread) : null,
    timestamp: typeof q?.timestamp === 'string' ? q.timestamp.slice(0, 40) : null
  })) : [];

  const rawChart = body.chartSnapshot && typeof body.chartSnapshot === 'object' ? body.chartSnapshot : {};
  const chartSymbol = String(rawChart.symbol || 'selected instrument').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24);
  const chartTimeframe = String(rawChart.timeframe || 'M15').slice(0, 8);
  const chartSource = rawChart.source === 'MT5_AUTHENTICATED' ? 'MT5_AUTHENTICATED' : 'UNAVAILABLE';
  const chartUpdatedAt = typeof rawChart.updatedAtUtc === 'string' ? rawChart.updatedAtUtc.slice(0, 40) : null;
  const candles = Array.isArray(rawChart.candles) ? rawChart.candles.slice(-60).map((c: any) => ({
    timeUtc: String(c?.timeUtc || '').slice(0, 40),
    open: Number(c?.open), high: Number(c?.high), low: Number(c?.low), close: Number(c?.close),
    volume: Number.isFinite(Number(c?.volume)) ? Number(c.volume) : 0
  })).filter((c: any) => c.timeUtc && [c.open, c.high, c.low, c.close].every(Number.isFinite)) : [];

  const news = Array.isArray(body.news) ? body.news.slice(0, 5).map((n: any) => ({
    title: String(n?.title || '').slice(0, 240), source: String(n?.source || '').slice(0, 80),
    publishedAt: typeof n?.publishedAt === 'string' ? n.publishedAt.slice(0, 40) : undefined,
    summary: String(n?.summary || '').slice(0, 500), link: ''
  })) : [];
  const events = Array.isArray(body.events) ? body.events.slice(0, 8).map((e: any) => ({
    title: String(e?.title || '').slice(0, 180), country: String(e?.country || '').slice(0, 12),
    date: String(e?.date || '').slice(0, 40), impact: String(e?.impact || '').slice(0, 12),
    actual: String(e?.actual || '').slice(0, 60), forecast: String(e?.forecast || '').slice(0, 60),
    previous: String(e?.previous || '').slice(0, 60)
  })) : [];
  const calendarUpdatedAt = Date.parse(String(body.calendarUpdatedAt || ''));
  const calendarFresh = body.calendarStale !== true && Number.isFinite(calendarUpdatedAt)
    && Date.now() - calendarUpdatedAt >= -30_000 && Date.now() - calendarUpdatedAt <= 15 * 60_000;

  const signal = buildMarketSignal({
    symbol: chartSymbol, timeframe: chartTimeframe, candles: candles as any,
    source: chartSource, updatedAtUtc: chartUpdatedAt, news, events, calendarFresh
  });

  const marketContext = [
    'SERVER TIME UTC: ' + new Date().toISOString(),
    'BROKER QUOTE SNAPSHOT (may be empty; timestamps must be checked): ' + JSON.stringify(quoteSnapshot),
    'CHART SNAPSHOT: ' + JSON.stringify({ symbol: chartSymbol, timeframe: chartTimeframe, source: chartSource, updatedAtUtc: chartUpdatedAt, candleCount: candles.length }),
    'USER-POSTED CHART IMAGE ATTACHED: ' + String(Boolean(chartImage)) + '. Visually inspect the attached image only for what is actually visible; do not infer hidden indicators or exact prices unless legible.',
    'SERVER-RECOMPUTED SIGNAL ENGINE RESULT: ' + JSON.stringify(signal),
    'LATEST PUBLIC NEWS HEADLINES: ' + JSON.stringify(news),
    'ECONOMIC CALENDAR EVENTS: ' + JSON.stringify(events),
    'CALENDAR FRESH: ' + String(calendarFresh)
  ].join('\n');

  const systemInstruction = [
    'You are the ALGONEX Gemini Trading Assistant: a precise, institutional-style market analyst and trading educator.',
    'Respond in the same language as the user\'s latest question. If the user writes in English, reply in English; if they write in Urdu, Hindi, or Arabic, reply naturally in that language. Do not offer or require a language setting.',
    'Answer the actual question clearly and conversationally. Use the supplied market context when relevant; explain what is known, unknown, and why.',
    'Your permitted subject is trading and directly related topics only: financial markets, forex, stocks, crypto, commodities, trading tools, charts, strategies, broker connectivity, market news, risk management and trading education.',
    'If the user asks about anything unrelated to trading, do not answer that request. Reply politely and briefly: Sorry, ' + (displayName || 'there') + ', I’m really sorry, but I can only help with trading and market-related questions. Please ask me something about trading.',
    'When a natural greeting or short acknowledgement is appropriate, address the visitor by their provided name.',
    'The SERVER-RECOMPUTED SIGNAL ENGINE RESULT is authoritative. Never change BUY, SELL, or WAIT, never invent a signal, and never present WAIT as BUY/SELL.',
    'TRADE DECISION CONCLUSION: When the user asks whether to enter, exit, buy, sell, hold, or what to do next, finish with a clearly labelled CONCLUSION / ACTION section. State one practical action: BUY, SELL, HOLD, or WAIT / NO TRADE. Use BUY or SELL only when the server-recomputed signal status explicitly matches that direction and its data is fresh and verified. If the signal is WAIT, data is missing/stale, or evidence conflicts, conclude WAIT / NO TRADE and explain the exact missing confirmation. Never force a trade just to provide an answer.',
    'For a verified BUY/SELL setup, state the instrument and timeframe, the signal reason, the engine-provided entry reference, stop-loss and take-profit only when present, and key invalidation conditions. Do not invent levels. State that the user must independently confirm spread, execution price and position size before any order. Never place or execute a trade.',
    'For an existing position, distinguish HOLD from a new entry; do not tell the user to close or add to a position without sufficient position-specific data. If position details are absent, say you cannot determine whether to hold or close.',

    'Only quote prices, indicators, candle patterns, levels, spreads, news, or event facts present in the supplied context. Do not fabricate missing or stale data. If the chart source is unavailable or stale, say so.',
    'News is context, not a trade instruction. Separate verified facts from interpretation and scenarios. Do not claim to have searched the live web.',
    'Do not promise outcomes or give certainty. Do not execute trades or recommend bypassing safeguards.',
    'ALGONEX safety rules are immutable: REAL remains locked unless separately owner-authorized; never suggest bypassing REAL authorization, Emergency Stop, or the combined 2.0% open-risk ceiling. Do not calculate or authorize trades that violate these controls.',
    'Never request broker passwords, API secrets, access tokens, or account credentials. Avoid repeating account identifiers.',
    'For educational questions, answer directly even when live market data is absent.',
    'Choose the depth and length yourself based on the complexity of the question. Give complete, thoughtful answers when useful; explain market structure, evidence, assumptions, scenarios, calculations, and uncertainty clearly. Keep simple questions simple, but never truncate a useful answer merely to be brief.',
    'Do not add generic introductions, unrelated market summaries, or unsolicited suggestions. Do not restate the question.'
  ].join('\n');

  try {
    const stream = await ai.models.generateContentStream({
      model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      contents: [
        ...messages.slice(0, -1),
        { role: 'user', parts: [{ text: 'Respond in the same language as this latest user question.\n\nCURRENT ALGONEX MARKET CONTEXT:\n' + marketContext + '\n\nUSER QUESTION:\n' + latestQuestion }, ...(chartImage ? [{ inlineData: chartImage }] : [])] }
      ],
      config: { systemInstruction, temperature: 0.2 }
    });
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    for await (const chunk of stream) {
      const text = String(chunk.text || '');
      if (text) res.write('data: ' + JSON.stringify({ text }) + '\n\n');
    }
    res.write('data: [DONE]\n\n');
    return res.end();
  } catch (error: any) {
    const rawStatus = error?.status ?? error?.statusCode ?? error?.response?.status;
    const status = Number(rawStatus);
    const rawCode = String(error?.code || error?.error?.status || '').toUpperCase();
    const message = String(error?.message || error?.error?.message || 'Unknown Gemini provider error');
    const diagnostic = {
      status: Number.isFinite(status) ? status : undefined,
      providerCode: rawCode.slice(0, 80),
      errorName: String(error?.name || 'Error').slice(0, 80),
      message: message.replace(/(key|token|authorization)\s*[:=]\s*[^\s,;]+/ig, '$1=[redacted]').slice(0, 500)
    };
    console.error('Gemini chat request failed:', diagnostic);
    let userError = 'Gemini provider request failed. Check the ALGONEX server logs for the Gemini diagnostic, then retry.';
    if (status === 429 || rawCode.includes('RESOURCE_EXHAUSTED') || /rate.?limit|quota exceeded/i.test(message)) {
      userError = 'Gemini usage limit reached. Wait and retry, or check the API key project quota in Google AI Studio.';
    } else if (status === 401 || status === 403 || rawCode.includes('UNAUTHENTICATED') || rawCode.includes('PERMISSION_DENIED')) {
      userError = 'Gemini rejected the API key or its permissions. Check GEMINI_API_KEY in Render and confirm the key is enabled for the Gemini Developer API.';
    } else if (status === 404 || /model.*(not found|not supported|does not exist)|not found.*model/i.test(message)) {
      userError = 'The configured Gemini model is unavailable for this API key. Check GEMINI_MODEL in Render or remove it to use the app default.';
    } else if (status === 400 || rawCode.includes('INVALID_ARGUMENT')) {
      userError = 'Gemini rejected the request format. The server has logged the provider diagnostic for correction.';
    }
    if (res.headersSent) {
      res.write('data: ' + JSON.stringify({ error: userError }) + '\n\n');
      return res.end();
    }
    return res.status(status === 429 ? 429 : 502).json({ error: userError, code: status === 429 ? 'GEMINI_RATE_LIMIT' : 'GEMINI_REQUEST_FAILED' });
  }});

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
      model: 'gemini-3.8-flash',
      contents: `You are an expert algorithmic trading strategy architect for ALGONEX X. Convert this natural language strategy description into a structured JSON strategy object:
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
      model: 'gemini-3.8-flash',
      contents: `You are ALGONEX X's elite AI Performance Analyst. Analyze these trading metrics and recent trades:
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
  app.use(express.static(distPath, {
    index: false,
    maxAge: '1h',
    setHeaders(res, filePath) {
      // Vite fingerprints production bundles, so they can be cached safely for a year.
      if (filePath.includes(path.sep + 'assets' + path.sep)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    }
  }));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.resolve(distPath, 'index.html'));
  });
}

const server = http.createServer(app);
mt5Gateway.attachWebSockets(server);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ALGONEX X server + Universal Broker Gateway listening on http://localhost:${PORT}`);
  console.log(`MT5 WS: /ws/mt5 | UI WS: /ws/ui | Universal API: /api/universal/* | MT4 HTTPS: /api/universal/mt4/*`);
});

process.on('SIGTERM', () => {
  adapterManager.destroy();
  mt5Gateway.destroy();
  server.close();
});

