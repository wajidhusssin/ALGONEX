import WebSocket from 'ws';
import { randomUUID } from 'crypto';

type CTraderEnvironment = 'DEMO' | 'REAL';
function getWsUrl(environment: CTraderEnvironment) {
  return environment === 'REAL' ? 'wss://live.ctraderapi.com:5036' : 'wss://demo.ctraderapi.com:5036';
}

/**
 * The cTrader account model marks isLive as optional. The selected host is
 * already environment-specific, so only reject a conflicting flag when the
 * broker actually supplied it; do not reject an authorized account merely
 * because the optional field was omitted.
 */
function accountMatchesEnvironment(account: Record<string, unknown>, environment: CTraderEnvironment) {
  return typeof account.isLive !== 'boolean' || account.isLive === (environment === 'REAL');
}
const REQUEST_TIMEOUT_MS = 12_000;

type OpenApiEnvelope = {
  clientMsgId?: string;
  payloadType?: number;
  payload?: Record<string, unknown>;
};

function sendRequest(
  socket: WebSocket,
  payloadType: number,
  payload: Record<string, unknown>,
  expectedType: number
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const clientMsgId = randomUUID();
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('cTrader Open API request timed out.'));
    }, REQUEST_TIMEOUT_MS);

    const onMessage = (data: WebSocket.RawData) => {
      let message: OpenApiEnvelope;
      try {
        message = JSON.parse(data.toString()) as OpenApiEnvelope;
      } catch {
        return;
      }
      if (message.payloadType === 2142) {
        cleanup();
        const details = message.payload || {};
        const errorCode = typeof details.errorCode === 'string' ? details.errorCode : 'UNKNOWN_CTRADER_ERROR';
        const description = typeof details.description === 'string' ? details.description.slice(0, 240) : '';
        reject(new Error(`cTrader Open API error: ${errorCode}${description ? ` — ${description}` : ''}`));
        return;
      }
      if (message.clientMsgId !== clientMsgId) return;
      if (message.payloadType !== expectedType) {
        cleanup();
        reject(new Error('cTrader Open API returned an unexpected response.'));
        return;
      }
      cleanup();
      resolve(message.payload || {});
    };

    const cleanup = () => {
      clearTimeout(timeout);
      socket.off('message', onMessage);
    };

    socket.on('message', onMessage);
    socket.send(JSON.stringify({ clientMsgId, payloadType, payload }), (error) => {
      if (error) {
        cleanup();
        reject(new Error('Could not send cTrader Open API request.'));
      }
    });
  });
}

/**
 * Read-only DEMO account discovery. This module intentionally exposes no
 * order, position-modification, or execution methods.
 */
export async function discoverCTraderAccountsForEnvironment(accessToken: string, environment: CTraderEnvironment) {
  const socket = new WebSocket(getWsUrl(environment), { handshakeTimeout: REQUEST_TIMEOUT_MS });
  // Keep late socket errors from becoming unhandled process-level events.
  socket.on('error', () => undefined);

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cTrader connection timed out.')), REQUEST_TIMEOUT_MS);
      socket.once('open', () => { clearTimeout(timer); resolve(); });
      socket.once('error', () => { clearTimeout(timer); reject(new Error('Could not connect to the selected cTrader environment.')); });
    });

    await sendRequest(socket, 2100, {
      clientId: process.env.CTRADER_CLIENT_ID || '',
      clientSecret: process.env.CTRADER_CLIENT_SECRET || ''
    }, 2101);

    const result = await sendRequest(socket, 2149, { accessToken }, 2150);
    const accounts = Array.isArray(result.ctidTraderAccount) ? result.ctidTraderAccount as Array<Record<string, unknown>> : [];
    const demoAccounts = accounts
      .filter((account) => accountMatchesEnvironment(account, environment))
      .map((account) => ({
        accountId: String(account.ctidTraderAccountId || ''),
        login: account.traderLogin == null ? null : String(account.traderLogin),
        brokerName: typeof account.brokerTitleShort === 'string' ? account.brokerTitleShort : null,
        environment
      }))
      .filter((account) => account.accountId.length > 0);

    return {
      accounts: demoAccounts,
      ignoredNonDemoAccounts: accounts.filter((account) => account.isLive === true).length,
      environment,
      readOnly: true
    };
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}


const PERIODS: Record<string, number> = { M1: 1, M5: 5, M15: 7, M30: 8, H1: 9, H4: 10, D1: 12, W1: 13 };

function decodeTrendbars(rows: unknown, digits: number) {
  if (!Array.isArray(rows)) return [];
  const round = (value: number) => Number(value.toFixed(Math.min(8, Math.max(0, digits))));
  return rows.map((raw) => {
    const bar = raw as Record<string, unknown>;
    const low = Number(bar.low);
    const openDelta = Number(bar.deltaOpen);
    const closeDelta = Number(bar.deltaClose);
    const highDelta = Number(bar.deltaHigh);
    const minute = Number(bar.utcTimestampInMinutes);
    if (![low, openDelta, closeDelta, highDelta, minute].every(Number.isFinite)) return null;
    return {
      time: minute * 60,
      open: round((low + openDelta) / 100000),
      high: round((low + highDelta) / 100000),
      low: round(low / 100000),
      close: round((low + closeDelta) / 100000),
      volume: Number(bar.volume || 0),
    };
  }).filter((bar): bar is NonNullable<typeof bar> => bar !== null).sort((a, b) => a.time - b.time);
}

/**
 * Fetches broker-authoritative DEMO candles and a spot quote. This is deliberately
 * read-only: it has no order or position mutation methods.
 */
export async function getCTraderMarketData(
  accessToken: string,
  accountId: string,
  symbolName: string,
  timeframe: string,
  environment: CTraderEnvironment,
  count = 240
) {
  const period = PERIODS[timeframe];
  if (!period) throw new Error('Unsupported cTrader chart timeframe.');
  if (!/^\d{1,24}$/.test(accountId)) throw new Error('Invalid cTrader account selection.');
  const safeSymbol = symbolName.trim().toUpperCase();
  if (!/^[A-Z0-9._/-]{2,32}$/.test(safeSymbol)) throw new Error('Invalid chart symbol.');
  const safeCount = Math.max(50, Math.min(500, Math.floor(count)));
  const socket = new WebSocket(getWsUrl(environment), { handshakeTimeout: REQUEST_TIMEOUT_MS });
  socket.on('error', () => undefined);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cTrader connection timed out.')), REQUEST_TIMEOUT_MS);
      socket.once('open', () => { clearTimeout(timer); resolve(); });
      socket.once('error', () => { clearTimeout(timer); reject(new Error('Could not connect to the selected cTrader environment.')); });
    });
    await sendRequest(socket, 2100, {
      clientId: process.env.CTRADER_CLIENT_ID || '',
      clientSecret: process.env.CTRADER_CLIENT_SECRET || ''
    }, 2101);
    const accountList = await sendRequest(socket, 2149, { accessToken }, 2150);
    const granted = Array.isArray(accountList.ctidTraderAccount)
      ? (accountList.ctidTraderAccount as Array<Record<string, unknown>>)
      : [];
    const account = granted.find((item) => String(item.ctidTraderAccountId || '') === accountId && accountMatchesEnvironment(item, environment));
    if (!account) throw new Error(`The selected account is not an authorized ${environment} account.`);
    await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
    const symbolsResponse = await sendRequest(socket, 2114, { ctidTraderAccountId: Number(accountId), includeArchivedSymbols: false }, 2115);
    const symbols = Array.isArray(symbolsResponse.symbol) ? symbolsResponse.symbol as Array<Record<string, unknown>> : [];
    const symbol = symbols.find((item) => String(item.symbolName || '').toUpperCase() === safeSymbol);
    if (!symbol?.symbolId) throw new Error('This instrument is not available on the selected cTrader account.');
    const symbolId = String(symbol.symbolId);
    const digits = Number.isFinite(Number(symbol.digits)) ? Number(symbol.digits) : 5;
    const now = Date.now();
    const periodMs: Record<string, number> = { M1: 60000, M5: 300000, M15: 900000, M30: 1800000, H1: 3600000, H4: 14400000, D1: 86400000, W1: 604800000 };
    const toTimestamp = now;
    const fromTimestamp = now - periodMs[timeframe] * safeCount * 1.4;
    const historical = await sendRequest(socket, 2137, {
      ctidTraderAccountId: Number(accountId),
      symbolId: Number(symbolId),
      period,
      count: safeCount,
      fromTimestamp,
      toTimestamp
    }, 2138);
    const candles = decodeTrendbars(historical.trendbar, digits);
    if (!candles.length) throw new Error('cTrader returned no historical candles for this instrument and timeframe.');
    const spotPromise = new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(new Error('Timed out waiting for the cTrader spot quote.')); }, REQUEST_TIMEOUT_MS);
      const onMessage = (data: WebSocket.RawData) => {
        try {
          const envelope = JSON.parse(data.toString()) as OpenApiEnvelope;
          if (envelope.payloadType !== 2131 || !envelope.payload) return;
          if (String(envelope.payload.symbolId || '') !== symbolId) return;
          cleanup();
          resolve(envelope.payload);
        } catch { /* ignore unrelated websocket frames */ }
      };
      const cleanup = () => { clearTimeout(timer); socket.off('message', onMessage); };
      socket.on('message', onMessage);
    });
    await sendRequest(socket, 2127, {
      ctidTraderAccountId: Number(accountId),
      symbolId: [Number(symbolId)],
      subscribeToSpotTimestamp: true
    }, 2128);
    const spot = await spotPromise;
    const bidRaw = spot.bid == null ? null : Number(spot.bid);
    const askRaw = spot.ask == null ? null : Number(spot.ask);
    const bid = bidRaw == null || !Number.isFinite(bidRaw) ? null : Number((bidRaw / 100000).toFixed(digits));
    const ask = askRaw == null || !Number.isFinite(askRaw) ? null : Number((askRaw / 100000).toFixed(digits));
    const validQuote = bid != null && ask != null && bid <= ask;
    return {
      environment,
      source: 'cTrader Open API',
      symbol: safeSymbol,
      symbolId,
      timeframe,
      digits,
      candles,
      quote: { bid: validQuote ? bid : null, ask: validQuote ? ask : null, timestamp: spot.timestamp ? Number(spot.timestamp) : null },
      receivedAt: new Date().toISOString(),
      dataType: 'BROKER_MARKET_DATA',
      tradingEnabled: false
    };
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}


export async function listCTraderSymbols(accessToken: string, accountId: string, environment: CTraderEnvironment) {
  if (!/^\d{1,24}$/.test(accountId)) throw new Error('Invalid cTrader account selection.');
  const socket = new WebSocket(getWsUrl(environment), { handshakeTimeout: REQUEST_TIMEOUT_MS });
  socket.on('error', () => undefined);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cTrader connection timed out.')), REQUEST_TIMEOUT_MS);
      socket.once('open', () => { clearTimeout(timer); resolve(); });
      socket.once('error', () => { clearTimeout(timer); reject(new Error('Could not connect to the selected cTrader environment.')); });
    });
    await sendRequest(socket, 2100, {
      clientId: process.env.CTRADER_CLIENT_ID || '',
      clientSecret: process.env.CTRADER_CLIENT_SECRET || ''
    }, 2101);
    const accountList = await sendRequest(socket, 2149, { accessToken }, 2150);
    const granted = Array.isArray(accountList.ctidTraderAccount)
      ? accountList.ctidTraderAccount as Array<Record<string, unknown>>
      : [];
    if (!granted.some((item) => String(item.ctidTraderAccountId || '') === accountId && accountMatchesEnvironment(item, environment))) {
      throw new Error(`The selected account is not an authorized ${environment} account.`);
    }
    await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
    const result = await sendRequest(socket, 2114, { ctidTraderAccountId: Number(accountId), includeArchivedSymbols: false }, 2115);
    const symbols = Array.isArray(result.symbol) ? result.symbol as Array<Record<string, unknown>> : [];
    return symbols
      .filter((item) => typeof item.symbolName === 'string' && item.symbolId != null)
      .map((item) => ({ name: String(item.symbolName), symbolId: String(item.symbolId), digits: Number(item.digits ?? 5) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}


/** Discover both environments using their separate cTrader API connections. */
export async function discoverCTraderAccounts(accessToken: string) {
  const [demoResult, realResult] = await Promise.allSettled([
    discoverCTraderAccountsForEnvironment(accessToken, 'DEMO'),
    discoverCTraderAccountsForEnvironment(accessToken, 'REAL')
  ]);
  const demo = demoResult.status === 'fulfilled' ? demoResult.value.accounts : [];
  const real = realResult.status === 'fulfilled' ? realResult.value.accounts : [];
  return {
    accounts: [...demo, ...real],
    demoAccountCount: demo.length,
    realAccountCount: real.length,
    environmentErrors: {
      DEMO: demoResult.status === 'rejected' ? 'DEMO account discovery failed.' : null,
      REAL: realResult.status === 'rejected' ? 'REAL account discovery failed.' : null
    },
    readOnly: true,
    tradingEnabled: false
  };
}


/** Stream live read-only bid/ask events from the selected cTrader account. */
export async function streamCTraderSpot(
  accessToken: string,
  accountId: string,
  symbolName: string,
  environment: CTraderEnvironment,
  onQuote: (quote: { symbol: string; bid: number | null; ask: number | null; timestamp: number | null; receivedAt: string }) => void,
  signal: AbortSignal
) {
  if (!/^\d{1,24}$/.test(accountId)) throw new Error('Invalid cTrader account selection.');
  const safeSymbol = symbolName.trim().toUpperCase();
  if (!/^[A-Z0-9._/-]{2,32}$/.test(safeSymbol)) throw new Error('Invalid cTrader symbol.');
  const socket = new WebSocket(getWsUrl(environment), { handshakeTimeout: REQUEST_TIMEOUT_MS });
  socket.on('error', () => undefined);
  const close = () => { if (socket.readyState === WebSocket.OPEN) socket.close(); else if (socket.readyState === WebSocket.CONNECTING) socket.terminate(); };
  if (signal.aborted) return;
  signal.addEventListener('abort', close, { once: true });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cTrader live connection timed out.')), REQUEST_TIMEOUT_MS);
      socket.once('open', () => { clearTimeout(timer); resolve(); });
      socket.once('error', () => { clearTimeout(timer); reject(new Error('Could not connect to cTrader live prices.')); });
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Live quote stream closed.')); }, { once: true });
    });
    if (signal.aborted) return;
    await sendRequest(socket, 2100, { clientId: process.env.CTRADER_CLIENT_ID || '', clientSecret: process.env.CTRADER_CLIENT_SECRET || '' }, 2101);
    const accountList = await sendRequest(socket, 2149, { accessToken }, 2150);
    const granted = Array.isArray(accountList.ctidTraderAccount) ? accountList.ctidTraderAccount as Array<Record<string, unknown>> : [];
    if (!granted.some((item) => String(item.ctidTraderAccountId || '') === accountId && accountMatchesEnvironment(item, environment))) throw new Error(`The selected account is not an authorized ${environment} account.`);
    await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
    const symbolResult = await sendRequest(socket, 2114, { ctidTraderAccountId: Number(accountId), includeArchivedSymbols: false }, 2115);
    const symbols = Array.isArray(symbolResult.symbol) ? symbolResult.symbol as Array<Record<string, unknown>> : [];
    const selected = symbols.find((item) => String(item.symbolName || '').toUpperCase() === safeSymbol);
    if (!selected?.symbolId) throw new Error('The selected symbol is not available on this cTrader account.');
    const symbolId = Number(selected.symbolId);
    const digits = Math.max(0, Math.min(8, Number(selected.digits ?? 5)));
    let lastBid: number | null = null;
    let lastAsk: number | null = null;
    const onSpot = (data: WebSocket.RawData) => {
      try {
        const envelope = JSON.parse(data.toString()) as OpenApiEnvelope;
        if (envelope.payloadType !== 2131 || !envelope.payload || String(envelope.payload.symbolId || '') !== String(symbolId)) return;
        const p = envelope.payload;
        // cTrader spot events are incremental: either side may be omitted when unchanged.
        // Carry the last known side forward and emit only a complete, non-crossed quote.
        if (p.bid != null) {
          const raw = Number(p.bid);
          if (Number.isFinite(raw)) lastBid = Number((raw / 100000).toFixed(digits));
        }
        if (p.ask != null) {
          const raw = Number(p.ask);
          if (Number.isFinite(raw)) lastAsk = Number((raw / 100000).toFixed(digits));
        }
        if (lastBid == null || lastAsk == null || lastBid > lastAsk) return;
        onQuote({
          symbol: safeSymbol,
          bid: lastBid,
          ask: lastAsk,
          timestamp: p.timestamp == null ? null : Number(p.timestamp),
          receivedAt: new Date().toISOString()
        });
      } catch { /* Ignore unrelated protocol frames. */ }
    };
    socket.on('message', onSpot);
    await sendRequest(socket, 2127, { ctidTraderAccountId: Number(accountId), symbolId: [symbolId], subscribeToSpotTimestamp: true }, 2128);
    await new Promise<void>((resolve) => {
      if (signal.aborted) return resolve();
      socket.once('close', resolve);
      signal.addEventListener('abort', () => { close(); resolve(); }, { once: true });
    });
    socket.off('message', onSpot);
  } finally {
    signal.removeEventListener('abort', close);
    close();
  }
}
