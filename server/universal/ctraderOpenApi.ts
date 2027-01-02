import WebSocket from 'ws';
import { randomUUID } from 'crypto';
import { inspectBrokerCandles } from './candleIntegrity.ts';
import { validateBacktestHistoryRequest } from './backtestHistoryRequest.ts';
import { isCTraderHistoryRangeComplete } from './historyPagination.ts';
import { assessCTraderSymbolSpecification, classifyCTraderInstrument, deriveCTraderPipSize, extractCTraderSymbolSpecification, normalizeCTraderVolumeLimits, resolveCTraderAsset, resolveCTraderSymbolAssets, assessCTraderForexSizingReadiness } from './ctraderSymbolSpecification.ts';
import { calculateCTraderForexPipValue, selectCTraderConversionSymbol, assessCTraderForexValuationQuoteCoherence, assessCTraderPortfolioQuoteFreshness } from './ctraderForexValuation.ts';
import { assessCTraderSpotQuoteFreshness, normalizeCTraderSpotPrice } from './ctraderSpotQuote.ts';
import { normalizeCTraderDealHistory } from './ctraderDealHistory.ts';
import { aggregateCTraderPositionDeals } from './ctraderPositionHistory.ts';
import { appendCTraderHistoricalTicks, appendCTraderHistoricalTickPages, decodeCTraderHistoricalTicks, normalizeCTraderHistoricalTickRows, planCTraderHistoricalTickWindows, prepareCTraderHistoricalTickPage, mergeCTraderBidAskTicks, assertCTraderTickWindowComplete, summarizeCTraderTickCadence } from './ctraderHistoricalTicks.ts';
import { assessCTraderPortfolioRiskCapacity, assessCTraderCurrencyRiskConcentration, assessCTraderAccountSnapshotFreshness, calculateCTraderForexPositionSize, calculateCTraderSizingCapital, calculateCTraderOpenForexPositionRisk, calculateCTraderPendingForexOrderRisk, verifyCTraderOpenPositionInventory, indexCTraderSymbolsById } from './ctraderAccountRisk.ts';

type CTraderEnvironment = 'DEMO' | 'REAL';
function getWsUrl(environment: CTraderEnvironment) {
  return environment === 'REAL' ? 'wss://live.ctraderapi.com:5036' : 'wss://demo.ctraderapi.com:5036';
}

/**
 * The DEMO and LIVE cTrader hosts are separate. The selected host is the
 * authoritative environment. Some account-list responses omit or expose a
 * stale isLive flag, so access is validated by account ID returned from that
 * host rather than by the optional metadata field.
 */
function accountMatchesEnvironment(_account: Record<string, unknown>, _environment: CTraderEnvironment) {
  return true;
}
const REQUEST_TIMEOUT_MS = 12_000;

// Short-lived account-scoped cache: the symbol catalogue is stable between
// refreshes and is reused by both historical snapshots and the live stream.
const symbolCache = new Map<string, { expiresAt: number; symbols: Array<Record<string, unknown>> }>();
function symbolCacheKey(accessToken: string, accountId: string, environment: CTraderEnvironment) {
  return `${environment}:${accountId}:${accessToken.slice(0, 24)}`;
}
function getCachedSymbols(accessToken: string, accountId: string, environment: CTraderEnvironment) {
  const key = symbolCacheKey(accessToken, accountId, environment);
  const cached = symbolCache.get(key);
  if (!cached || cached.expiresAt <= Date.now()) { symbolCache.delete(key); return null; }
  return cached.symbols;
}
function saveCachedSymbols(accessToken: string, accountId: string, environment: CTraderEnvironment, symbols: Array<Record<string, unknown>>) {
  const now = Date.now();
  for (const [key, value] of symbolCache) if (value.expiresAt <= now) symbolCache.delete(key);
  symbolCache.set(symbolCacheKey(accessToken, accountId, environment), { expiresAt: now + 60_000, symbols });
}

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
      // cTrader responses echo clientMsgId so errors from one request must not
      // reject a different in-flight request on the same WebSocket. Some proxy
      // errors omit the ID; accept those only because this helper permits one
      // outstanding request per socket call site.
      if (message.clientMsgId && message.clientMsgId !== clientMsgId) return;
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
    // The account-list response is cTID-wide and must not be treated as
    // proof that every returned account belongs to the endpoint we connected
    // to. Authenticate each account against this environment's dedicated
    // proxy; CANT_ROUTE_REQUEST means the account belongs to the other host.
    const routedAccounts: Array<{ accountId: string; login: string | null; brokerName: string | null; environment: CTraderEnvironment }> = [];
    for (const account of accounts) {
      const accountId = String(account.ctidTraderAccountId || '');
      if (!/^\d{1,24}$/.test(accountId)) continue;
      try {
        await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
        let accountCurrency = resolveCTraderAsset(null, []);
        try {
          const traderResponse = await sendRequest(socket, 2121, { ctidTraderAccountId: Number(accountId) }, 2122);
          const trader = traderResponse.trader && typeof traderResponse.trader === 'object'
            ? traderResponse.trader as Record<string, unknown> : {};
          const depositAssetId = trader.depositAssetId == null ? null : String(trader.depositAssetId);
          const assetResponse = await sendRequest(socket, 2112, { ctidTraderAccountId: Number(accountId) }, 2113);
          const assets = Array.isArray(assetResponse.asset) ? assetResponse.asset : [];
          accountCurrency = resolveCTraderAsset(depositAssetId, assets);
        } catch (metadataError) {
          console.warn('[cTrader] account currency metadata unavailable', { environment, accountId, message: metadataError instanceof Error ? metadataError.message : 'unknown' });
        }
        routedAccounts.push({
          accountId,
          login: account.traderLogin == null ? null : String(account.traderLogin),
          brokerName: typeof account.brokerTitleShort === 'string' ? account.brokerTitleShort : null,
          environment,
          accountCurrency,
          metadataSource: 'cTrader Open API ProtoOATraderRes + ProtoOAAssetListRes'
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (!message.includes('CANT_ROUTE_REQUEST')) {
          console.warn('[cTrader] account environment verification failed', { environment, accountId, message });
        }
      }
    }

    return {
      accounts: routedAccounts,
      ignoredNonDemoAccounts: accounts.length - routedAccounts.length,
      environment,
      readOnly: true
    };
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}


const PERIODS: Record<string, number> = { M1: 1, M5: 5, M15: 7, M30: 8, H1: 9, H4: 10, D1: 12, W1: 13 };

export function decodeTrendbars(rows: unknown, digits: number) {
  if (!Array.isArray(rows)) return [];
  const round = (value: number) => Number(value.toFixed(Math.min(8, Math.max(0, digits))));
  // Preserve raw ordering and invalid numeric values for integrity diagnostics.
  // Do not sort, drop malformed bars, or clamp broker volume at this stage.
  return rows.map((raw) => {
    const bar = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const low = Number(bar.low);
    const openDelta = Number(bar.deltaOpen);
    const closeDelta = Number(bar.deltaClose);
    const highDelta = Number(bar.deltaHigh);
    const minute = Number(bar.utcTimestampInMinutes);
    return {
      time: minute * 60,
      open: round((low + openDelta) / 100000),
      high: round((low + highDelta) / 100000),
      low: round(low / 100000),
      close: round((low + closeDelta) / 100000),
      volume: Number(bar.volume),
    };
  });
}

function toChartCandles(rawCandles: ReturnType<typeof decodeTrendbars>) {
  return rawCandles
    .filter((candle) => Number.isInteger(candle.time) && candle.time > 0
      && [candle.open, candle.high, candle.low, candle.close].every((value) => Number.isFinite(value) && value > 0)
      && candle.low <= Math.min(candle.open, candle.close)
      && candle.high >= Math.max(candle.open, candle.close)
      && candle.low <= candle.high)
    .sort((a, b) => a.time - b.time)
    .map((candle) => ({
      ...candle,
      // Keep the chart payload safe while diagnostics retain the original value.
      volume: Number.isFinite(candle.volume) && candle.volume >= 0 ? candle.volume : 0,
    }));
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
  count = 240,
  beforeTimestamp?: number,
  historyRange?: { startMs: number; endMs: number; maxPages?: number }
) {
  const period = PERIODS[timeframe];
  if (!period) throw new Error('Unsupported cTrader chart timeframe.');
  const rangeValidation = historyRange
    ? validateBacktestHistoryRequest({ ...historyRange, timeframe }, Date.now())
    : null;
  if (rangeValidation && !rangeValidation.ready) throw new Error(rangeValidation.errors.join(' '));
  if (!/^\d{1,24}$/.test(accountId) || !Number.isSafeInteger(Number(accountId))) throw new Error('Invalid cTrader account selection.');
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
    const brokerName = typeof account.brokerTitleShort === 'string' ? account.brokerTitleShort : null;
    await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
    let symbols = getCachedSymbols(accessToken, accountId, environment);
    if (!symbols) {
      const symbolsResponse = await sendRequest(socket, 2114, { ctidTraderAccountId: Number(accountId), includeArchivedSymbols: false }, 2115);
      symbols = Array.isArray(symbolsResponse.symbol) ? symbolsResponse.symbol as Array<Record<string, unknown>> : [];
      saveCachedSymbols(accessToken, accountId, environment, symbols);
    }
    const symbol = symbols.find((item) => String(item.symbolName || '').toUpperCase() === safeSymbol && item.enabled !== false);
    if (!symbol?.symbolId) throw new Error('This instrument is not available on the selected cTrader account.');
    const symbolId = String(symbol.symbolId);
    const digits = Number.isFinite(Number(symbol.digits)) ? Number(symbol.digits) : 5;
    const currentTimestamp = Date.now();
    // Existing chart requests keep their six-month window. Backtests may supply
    // a strict, owner-selected range with a bounded page budget.
    const fromDate = new Date(currentTimestamp);
    fromDate.setUTCMonth(fromDate.getUTCMonth() - 6);
    const defaultFromTimestamp = fromDate.getTime();
    const fromTimestamp = rangeValidation?.ready ? rangeValidation.request.startMs : defaultFromTimestamp;
    const toTimestamp = rangeValidation?.ready ? rangeValidation.request.endMs : currentTimestamp;
    const pageSize = safeCount;
    // Six months of data needs a different request budget per timeframe.
    // M1 can require roughly 180k bars; larger periods need far fewer pages.
    const historyPageLimits: Record<string, number> = {
      M1: 390, M5: 90, M15: 35, M30: 20, H1: 10, H4: 5, D1: 3, W1: 2
    };
    const maxHistoryPages = rangeValidation?.ready
      ? rangeValidation.request.maxPages
      : Math.min(12, historyPageLimits[timeframe] || 10);
    const allTrendbars: unknown[] = [];
    let pageToTimestamp = Number.isFinite(beforeTimestamp) && beforeTimestamp! > fromTimestamp && beforeTimestamp! <= toTimestamp ? beforeTimestamp! : toTimestamp;
    let historyComplete = false;
    let historyPages = 0;
    for (let page = 0; page < maxHistoryPages; page += 1) {
      const historical = await sendRequest(socket, 2137, {
        ctidTraderAccountId: Number(accountId),
        symbolId: Number(symbolId),
        period,
        count: pageSize,
        fromTimestamp,
        toTimestamp: pageToTimestamp
      }, 2138);
      historyPages += 1;
      const rows = Array.isArray(historical.trendbar) ? historical.trendbar : [];
      if (!rows.length) {
        // An empty page means the broker has no older bars in this range.
        historyComplete = true;
        break;
      }
      allTrendbars.push(...rows);
      const pageCandles = decodeTrendbars(rows, digits);
      const validPageTimes = pageCandles.map((candle) => candle.time).filter((time) => Number.isInteger(time) && time > 0);
      const oldestTime = validPageTimes.length ? Math.min(...validPageTimes) : null;
      if (!oldestTime) break;
      // A short page is not proof that the requested range is complete:
      // some gateways omit hasMore while still having older broker candles.
      // Continue paging until the broker returns an empty page, explicitly says
      // hasMore=false, or the requested range boundary is reached.
      if (isCTraderHistoryRangeComplete({
        rowCount: rows.length,
        oldestCandleTimeSeconds: oldestTime,
        fromTimestampMs: fromTimestamp,
        hasMore: typeof historical.hasMore === 'boolean' ? historical.hasMore : undefined
      })) {
        historyComplete = true;
        break;
      }
      const nextToTimestamp = oldestTime * 1000 - 1;
      if (nextToTimestamp >= pageToTimestamp) {
        console.warn('[cTrader] history pagination made no progress', { symbol: safeSymbol, timeframe, page, oldestTime, pageToTimestamp });
        break;
      }
      pageToTimestamp = nextToTimestamp;
      // cTrader allows at most five historical requests per second per connection.
      await new Promise((resolve) => setTimeout(resolve, 210));
    }
    const rawCandles = decodeTrendbars(allTrendbars, digits).filter(candle =>
      candle.time * 1000 >= fromTimestamp && candle.time * 1000 <= toTimestamp
    );
    const candleIntegrity = inspectBrokerCandles(rawCandles, timeframe, historyComplete, Date.now());
    const candles = toChartCandles(rawCandles);
    if (!candles.length) throw new Error('cTrader returned no valid chart candles for this instrument and timeframe.');
    // Historical candles are returned immediately. Live quotes arrive through
    // the dedicated SSE stream; waiting for a first tick here made chart loading
    // stall for illiquid/closed markets and duplicated the spot subscription.
    return {
      environment,
      brokerName,
      source: 'cTrader Open API',
      symbol: safeSymbol,
      symbolId,
      timeframe,
      digits,
      candles,
      historyStart: fromTimestamp,
      historyEnd: toTimestamp,
      historyFirstCandle: candles[0]?.time ?? null,
      historyLastCandle: candles[candles.length - 1]?.time ?? null,
      historyComplete,
      historyPages,
      historyPageLimit: maxHistoryPages,
      historyEstimatedRequiredPages: rangeValidation?.request.estimatedRequiredPages ?? null,
      historyNextToTimestamp: !historyComplete && historyPages >= maxHistoryPages ? pageToTimestamp : null,
      candleIntegrity,
      quote: { bid: null, ask: null, timestamp: null },
      receivedAt: new Date().toISOString(),
      dataType: 'BROKER_MARKET_DATA',
      tradingEnabled: false
    };
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}


/**
 * Read-only historical bid/ask quote reconstruction. This deliberately does
 * not make a backtest eligible: the data is a quote-history input, not proof
 * of executable fills, latency, liquidity, or market impact.
 */
export async function getCTraderHistoricalBidAskQuotes(
  accessToken: string,
  accountId: string,
  symbolName: string,
  environment: CTraderEnvironment,
  fromTimestampMs: number,
  toTimestampMs: number,
  maxSideSkewMs = 2_000
) {
  if (!/^\d{1,24}$/.test(accountId) || !Number.isSafeInteger(Number(accountId))) throw new Error('Invalid cTrader account selection.');
  const safeSymbol = symbolName.trim().toUpperCase();
  if (!/^[A-Z0-9._/-]{2,32}$/.test(safeSymbol)) throw new Error('Invalid historical quote symbol.');
  if (!Number.isSafeInteger(maxSideSkewMs) || maxSideSkewMs < 0
    || !Number.isSafeInteger(fromTimestampMs) || !Number.isSafeInteger(toTimestampMs)
    || fromTimestampMs < 0 || toTimestampMs <= fromTimestampMs || toTimestampMs > Date.now()
    || toTimestampMs > 2_147_483_646_000 || toTimestampMs - fromTimestampMs > 180 * 24 * 60 * 60 * 1000) {
    throw new Error('Historical bid/ask retrieval is limited to a valid range of up to 180 days ending no later than now.');
  }
  const windows = planCTraderHistoricalTickWindows(fromTimestampMs, toTimestampMs);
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
      ? accountList.ctidTraderAccount as Array<Record<string, unknown>> : [];
    const account = granted.find(item => String(item.ctidTraderAccountId || '') === accountId
      && accountMatchesEnvironment(item, environment));
    if (!account) throw new Error(`The selected account is not an authorized ${environment} account.`);
    await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
    const symbolsResponse = await sendRequest(socket, 2114, {
      ctidTraderAccountId: Number(accountId), includeArchivedSymbols: false
    }, 2115);
    const symbols = Array.isArray(symbolsResponse.symbol)
      ? symbolsResponse.symbol as Array<Record<string, unknown>> : [];
    const symbol = symbols.find(item => String(item.symbolName || '').toUpperCase() === safeSymbol && item.enabled !== false);
    if (!symbol?.symbolId) throw new Error('This instrument is not available on the selected cTrader account.');
    const symbolId = Number(symbol.symbolId);
    const digits = Number(symbol.digits);
    if (!Number.isSafeInteger(symbolId) || symbolId <= 0 || !Number.isInteger(digits) || digits < 0 || digits > 8) {
      throw new Error('cTrader returned invalid symbol metadata for historical quote retrieval.');
    }
    let requestCount = 0;
    let lastHistoricalRequestAt = 0;
    const maxRequests = 512;
    const maxTicksPerSide = 300_000;

    const fetchSideWindow = async (
      side: 'BID' | 'ASK',
      from: number,
      to: number,
      target: Array<{ timeMs: number; price: number }>
    ): Promise<void> => {
      const pages: Array<Array<{ timeMs: number; price: number }>> = [];
      let cursorTo = to;
      let previousCursor: number | undefined;
      let pageTickCount = 0;

      while (true) {
        requestCount += 1;
        if (requestCount > maxRequests) throw new Error('Historical tick retrieval exceeded its safe request budget.');
        const waitMs = Math.max(0, 210 - (Date.now() - lastHistoricalRequestAt));
        if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
        const response = await sendRequest(socket, 2145, {
          ctidTraderAccountId: Number(accountId),
          symbolId,
          type: side === 'BID' ? 1 : 2,
          fromTimestamp: from,
          toTimestamp: cursorTo
        }, 2146);
        lastHistoricalRequestAt = Date.now();
        if (String(response.ctidTraderAccountId || '') !== accountId) {
          throw new Error('cTrader historical tick response account binding did not match the requested account.');
        }

        const rawTicks = normalizeCTraderHistoricalTickRows(response.tickData);
        if (rawTicks.length > maxTicksPerSide) throw new Error('Historical tick volume exceeds the safe per-side processing limit.');
        const page = prepareCTraderHistoricalTickPage(rawTicks, digits, from, cursorTo, previousCursor);
        if (target.length + pageTickCount + page.ticks.length > maxTicksPerSide) {
          throw new Error('Historical tick volume exceeds the safe per-side processing limit.');
        }
        if (page.ticks.length) {
          pages.push(page.ticks);
          pageTickCount += page.ticks.length;
        }

        if (response.hasMore !== true) {
          assertCTraderTickWindowComplete(response.hasMore);
          break;
        }
        if (page.oldestTimestamp === null || page.oldestTimestamp <= from
          || (previousCursor !== undefined && page.oldestTimestamp >= previousCursor)) {
          throw new Error('cTrader historical tick pagination did not advance to an older timestamp.');
        }
        previousCursor = page.oldestTimestamp;
        // cTrader's hasMore contract pages backward by setting toTimestamp to
        // the oldest tick in the preceding (newer-first) response.
        cursorTo = page.oldestTimestamp;
      }

      // Validate page ordering, append oldest-first, and release temporary
      // page buffers immediately after their ticks enter the shared side array.
      appendCTraderHistoricalTickPages(target, pages, maxTicksPerSide);
    };

    const bidTicks: Array<{ timeMs: number; price: number }> = [];
    const askTicks: Array<{ timeMs: number; price: number }> = [];
    for (const window of windows) {
      await fetchSideWindow('BID', window.fromTimestamp, window.toTimestamp, bidTicks);
      await fetchSideWindow('ASK', window.fromTimestamp, window.toTimestamp, askTicks);
    }
    const quotes = mergeCTraderBidAskTicks(bidTicks, askTicks, maxSideSkewMs);
    return {
      environment, symbol: safeSymbol, symbolId, fromTimestamp: fromTimestampMs, toTimestamp: toTimestampMs,
      source: 'CTRADER_OPEN_API_HISTORICAL_BID_ASK_TICKS',
      priceScale: 100_000,
      bidTickCount: bidTicks.length, askTickCount: askTicks.length,
      quoteCount: quotes.length, requestCount,
      bidTickCadence: summarizeCTraderTickCadence(bidTicks),
      askTickCadence: summarizeCTraderTickCadence(askTicks),
      firstQuoteTimestamp: quotes[0]?.timeMs ?? null,
      lastQuoteTimestamp: quotes[quotes.length - 1]?.timeMs ?? null,
      maxSideSkewMs, quotes,
      complete: true,
      historicalQuoteReplayAvailable: true,
      backtestingEnabled: false,
      executionEnabled: false,
      note: 'Historical bid and ask quote updates are reconstructed from separate cTrader streams. This does not model executable fills, latency, liquidity, market impact, or broker-specific fill rules.'
    };
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}


export async function listCTraderSymbols(accessToken: string, accountId: string, environment: CTraderEnvironment, forceRefresh = false) {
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
    let symbols = forceRefresh ? null : getCachedSymbols(accessToken, accountId, environment);
    if (!symbols) {
      const result = await sendRequest(socket, 2114, { ctidTraderAccountId: Number(accountId), includeArchivedSymbols: false }, 2115);
      symbols = Array.isArray(result.symbol) ? result.symbol as Array<Record<string, unknown>> : [];
      saveCachedSymbols(accessToken, accountId, environment, symbols);
    }
    let assets: Array<Record<string, unknown>> = [];
    let accountCurrency = resolveCTraderAsset(null, []);
    try {
      const assetResult = await sendRequest(socket, 2112, { ctidTraderAccountId: Number(accountId) }, 2113);
      assets = Array.isArray(assetResult.asset) ? assetResult.asset as Array<Record<string, unknown>> : [];
      const traderResponse = await sendRequest(socket, 2121, { ctidTraderAccountId: Number(accountId) }, 2122);
      const trader = traderResponse.trader && typeof traderResponse.trader === 'object'
        ? traderResponse.trader as Record<string, unknown> : {};
      accountCurrency = resolveCTraderAsset(trader.depositAssetId, assets);
    } catch (error) {
      console.warn('[cTrader] account or asset currency metadata unavailable; sizing remains blocked', error instanceof Error ? error.message : error);
    }
    let categories: Array<Record<string, unknown>> = [];
    try {
      const categoryResult = await sendRequest(socket, 2160, { ctidTraderAccountId: Number(accountId) }, 2161);
      categories = Array.isArray(categoryResult.symbolCategory)
        ? categoryResult.symbolCategory as Array<Record<string, unknown>>
        : [];
    } catch (error) {
      // Keep the broker's symbol list usable if category metadata is unavailable;
      // the UI will label those instruments "Other" rather than guessing.
      console.warn('[cTrader] symbol category metadata unavailable', error instanceof Error ? error.message : error);
    }
    const categoryNames = new Map(categories
      .filter((category) => category.id != null && typeof category.name === 'string')
      .map((category) => [String(category.id), String(category.name).trim()]));
    return symbols
      .filter((item) => typeof item.symbolName === 'string' && item.symbolId != null && item.enabled !== false)
      .map((item) => {
        const brokerCategoryName = item.symbolCategoryId == null
          ? null
          : categoryNames.get(String(item.symbolCategoryId)) || null;
        const instrumentClassification = classifyCTraderInstrument(brokerCategoryName);
        const brokerSpecification = extractCTraderSymbolSpecification(item);
        return {
          name: String(item.symbolName).trim(),
          symbolId: String(item.symbolId),
          digits: Number(item.digits ?? 5),
          categoryName: brokerCategoryName || 'Other',
          instrumentClassification,
          brokerSpecification,
          assetMetadata: resolveCTraderSymbolAssets(brokerSpecification, assets),
          forexSizingReadiness: assessCTraderForexSizingReadiness({
            instrumentType: instrumentClassification.instrumentType,
            accountCurrency,
            spec: brokerSpecification,
            assets
          }),
          normalizedVolumeLimits: normalizeCTraderVolumeLimits(brokerSpecification),
          pipSizeAssessment: deriveCTraderPipSize(brokerSpecification),
          specificationAssessment: assessCTraderSymbolSpecification(brokerSpecification)
        };
      })
      .filter((item) => item.name.length > 0)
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
  onQuote: (quote: { symbol: string; bid: number | null; ask: number | null; timestamp: number | null; bidTimestamp: number | null; askTimestamp: number | null; receivedAt: string }) => void,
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
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cTrader live connection timed out.')), REQUEST_TIMEOUT_MS);
      socket.once('open', () => { clearTimeout(timer); resolve(); });
      socket.once('error', () => { clearTimeout(timer); reject(new Error('Could not connect to cTrader live prices.')); });
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Live quote stream closed.')); }, { once: true });
    });
    if (signal.aborted) return;
    // Keep the cTrader application connection alive throughout authentication
    // and the long-running market-data subscription (required every 10 seconds).
    heartbeat = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ payloadType: 51, payload: {} }), () => undefined);
      }
    }, 10_000);
    await sendRequest(socket, 2100, { clientId: process.env.CTRADER_CLIENT_ID || '', clientSecret: process.env.CTRADER_CLIENT_SECRET || '' }, 2101);
    const accountList = await sendRequest(socket, 2149, { accessToken }, 2150);
    const granted = Array.isArray(accountList.ctidTraderAccount) ? accountList.ctidTraderAccount as Array<Record<string, unknown>> : [];
    if (!granted.some((item) => String(item.ctidTraderAccountId || '') === accountId && accountMatchesEnvironment(item, environment))) throw new Error(`The selected account is not an authorized ${environment} account.`);
    await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
    let symbols = getCachedSymbols(accessToken, accountId, environment);
    if (!symbols) {
      const symbolResult = await sendRequest(socket, 2114, { ctidTraderAccountId: Number(accountId), includeArchivedSymbols: false }, 2115);
      symbols = Array.isArray(symbolResult.symbol) ? symbolResult.symbol as Array<Record<string, unknown>> : [];
      saveCachedSymbols(accessToken, accountId, environment, symbols);
    }
    const selected = symbols.find((item) => String(item.symbolName || '').toUpperCase() === safeSymbol && item.enabled !== false);
    if (!selected?.symbolId) throw new Error('The selected symbol is not available on this cTrader account.');
    const symbolId = Number(selected.symbolId);
    const digits = Math.max(0, Math.min(8, Number(selected.digits ?? 5)));
    let lastBid: number | null = null;
    let lastAsk: number | null = null;
    let lastBidTimestamp: number | null = null;
    let lastAskTimestamp: number | null = null;
    const onSpot = (data: WebSocket.RawData) => {
      try {
        const envelope = JSON.parse(data.toString()) as OpenApiEnvelope;
        if (envelope.payloadType !== 2131 || !envelope.payload || String(envelope.payload.symbolId || '') !== String(symbolId)) return;
        const p = envelope.payload;
        // cTrader spot events are incremental: either side may be omitted when unchanged.
        // Carry the last known side forward and emit only a complete, non-crossed quote.
        if (p.bid != null) {
          const normalized = normalizeCTraderSpotPrice(p.bid, digits);
          if (normalized != null) {
            lastBid = normalized;
            const timestamp = p.timestamp == null ? null : Number(p.timestamp);
            lastBidTimestamp = Number.isSafeInteger(timestamp) && timestamp! > 0 ? timestamp : null;
          }
        }
        if (p.ask != null) {
          const normalized = normalizeCTraderSpotPrice(p.ask, digits);
          if (normalized != null) {
            lastAsk = normalized;
            const timestamp = p.timestamp == null ? null : Number(p.timestamp);
            lastAskTimestamp = Number.isSafeInteger(timestamp) && timestamp! > 0 ? timestamp : null;
          }
        }
        if (lastBid == null || lastAsk == null || lastBid > lastAsk) return;
        onQuote({
          symbol: safeSymbol,
          bid: lastBid,
          ask: lastAsk,
          timestamp: p.timestamp == null ? null : Number(p.timestamp),
          bidTimestamp: lastBidTimestamp,
          askTimestamp: lastAskTimestamp,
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
    if (heartbeat) clearInterval(heartbeat);
    signal.removeEventListener('abort', close);
    close();
  }
}


/** Fetch one fresh conversion quote from a uniquely matched broker Forex symbol. */
export async function getCTraderCurrencyConversionQuote(
  accessToken: string,
  accountId: string,
  environment: CTraderEnvironment,
  fromCurrency: string,
  toCurrency: string
) {
  const symbols = await listCTraderSymbols(accessToken, accountId, environment);
  const selection = selectCTraderConversionSymbol(symbols, fromCurrency, toCurrency);
  if (!selection.ready || !selection.symbolName) throw new Error(selection.reason);
  const controller = new AbortController();
  return new Promise<{
    baseCurrency: string;
    quoteCurrency: string;
    bid: number;
    ask: number;
    observedAt: number;
    source: string;
  }>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error, quote?: { bid: number; ask: number; timestamp: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      controller.abort();
      if (error) reject(error);
      else if (quote) resolve({
        baseCurrency: selection.baseCurrency!,
        quoteCurrency: selection.quoteCurrency!,
        bid: quote.bid,
        ask: quote.ask,
        observedAt: quote.timestamp,
        source: 'cTrader Open API live spot ' + selection.symbolName
      });
      else reject(new Error('No complete broker conversion quote was received.'));
    };
    const timeout = setTimeout(() => finish(new Error('Timed out waiting for a fresh cTrader conversion quote.')), 20_000);
    streamCTraderSpot(accessToken, accountId, selection.symbolName!, environment, (quote) => {
      const now = Date.now();
      const freshness = assessCTraderSpotQuoteFreshness({
        bidTimestamp: quote.bidTimestamp, askTimestamp: quote.askTimestamp, now
      });
      if (!freshness.ready || !Number.isSafeInteger(quote.timestamp) || quote.timestamp! <= 0 ||
          quote.timestamp! > now || !Number.isFinite(quote.bid) || !Number.isFinite(quote.ask) ||
          quote.bid! <= 0 || quote.ask! < quote.bid!) return;
      finish(undefined, { bid: quote.bid!, ask: quote.ask!, timestamp: freshness.latestTimestamp });
    }, controller.signal).catch((error) => finish(error instanceof Error ? error : new Error('cTrader conversion quote request failed.')));
  });
}


/** Calculate a read-only pip value per standard lot using exact broker metadata. */
export async function getCTraderForexPipValue(
  accessToken: string,
  accountId: string,
  environment: CTraderEnvironment,
  symbolName: string
) {
  const requestedSymbol = symbolName.trim().toUpperCase();
  if (!/^[A-Z0-9._/-]{2,32}$/.test(requestedSymbol)) throw new Error('Invalid cTrader Forex symbol.');
  const symbols = await listCTraderSymbols(accessToken, accountId, environment);
  const matches = symbols.filter((item) => item.name.toUpperCase() === requestedSymbol);
  if (matches.length !== 1) throw new Error(matches.length ? 'Broker symbol selection is ambiguous.' : 'The selected symbol is not available on this cTrader account.');
  const selected = matches[0] as Record<string, any>;
  const accountCurrency = selected.forexSizingReadiness?.accountCurrency;
  const instrumentType = selected.instrumentClassification?.instrumentType;
  const base = selected.assetMetadata?.base;
  const quote = selected.assetMetadata?.quote;
  if (!selected.assetMetadata?.ready || !base?.assetId || !base?.assetName || !quote?.assetId || !quote?.assetName) {
    throw new Error('Broker base/quote asset currency mapping is unresolved.');
  }
  if (typeof accountCurrency !== 'string' || !/^[A-Z]{3}$/.test(accountCurrency)) {
    throw new Error('Broker account deposit currency is unresolved.');
  }
  const assets = [
    { assetId: base.assetId, name: base.assetName },
    { assetId: quote.assetId, name: quote.assetName }
  ];
  const conversionQuote = quote.currencyCode === accountCurrency
    ? null
    : await getCTraderCurrencyConversionQuote(accessToken, accountId, environment, quote.currencyCode, accountCurrency);
  const valuation = calculateCTraderForexPipValue({
    instrumentType,
    accountCurrency,
    spec: selected.brokerSpecification,
    assets,
    conversionQuote,
    now: Date.now()
  });
  if (!valuation.ready) throw new Error(valuation.reason);
  return {
    symbol: requestedSymbol,
    environment,
    instrumentType,
    valuation,
    volumeLimits: selected.normalizedVolumeLimits,
    observedAtUtc: new Date().toISOString(),
    symbolMetadataSource: 'cTrader Open API symbol metadata',
    valuationSource: 'cTrader Open API Forex valuation',
    source: 'cTrader Open API broker symbol/account metadata and live spot quote',
    tradingEnabled: false,
    backtestingEnabled: false
  };
}

/** Produce an advisory Forex lot size from fresh broker capital and pip value. */
export async function getCTraderForexPositionSize(
  accessToken: string,
  accountId: string,
  environment: CTraderEnvironment,
  symbolName: string,
  riskPercent: number,
  stopLossPips: number,
  maxPortfolioRiskPercent: number
) {
  const [capital, instrument] = await Promise.all([
    getCTraderAccountSizingCapital(accessToken, accountId, environment),
    getCTraderForexPipValue(accessToken, accountId, environment, symbolName)
  ]);
  if (!capital.ready) throw new Error(capital.reason);
  if (capital.accountCurrency !== instrument.valuation.accountCurrency) {
    throw new Error('Account currency differs between broker capital and pip valuation snapshots.');
  }
  const limits = instrument.volumeLimits;
  if (!limits?.ready) throw new Error(limits?.reason || 'Broker volume limits are unresolved.');
  const sizing = calculateCTraderForexPositionSize({
    sizingCapital: capital.sizingCapital,
    accountCurrency: capital.accountCurrency,
    riskPercent,
    stopLossPips,
    pipValuePerLot: instrument.valuation.valuePerLot,
    minLots: limits.minLots,
    maxLots: limits.maxLots,
    stepLots: limits.stepLots
  });
  if (!sizing.ready) throw new Error(sizing.reason);
  const symbols = await listCTraderSymbols(accessToken, accountId, environment);
  if (capital.openPositions.length > 20 || capital.pendingOrders.length > 20) throw new Error('More than 20 combined open positions or pending orders require a smaller, staged risk review.');
  const symbolIndex = indexCTraderSymbolsById(symbols);
  if (!symbolIndex.ready) throw new Error(symbolIndex.reason);
  const positionSymbolById = symbolIndex.symbolsById;
  const resolvedPositions = capital.openPositions.map((rawPosition) => {
    if (!rawPosition || typeof rawPosition !== 'object') throw new Error('Broker returned a malformed open position.');
    const position = rawPosition as Record<string, any>;
    const tradeData = position.tradeData && typeof position.tradeData === 'object' ? position.tradeData as Record<string, any> : {};
    const symbolId = typeof tradeData.symbolId === 'string' && /^\d{1,24}$/.test(tradeData.symbolId)
      ? tradeData.symbolId
      : (typeof tradeData.symbolId === 'number' && Number.isSafeInteger(tradeData.symbolId) && tradeData.symbolId >= 0 ? String(tradeData.symbolId) : '');
    const positionSymbol = positionSymbolById.get(symbolId);
    if (!symbolId || !positionSymbol) throw new Error('An open position has no unique broker symbol mapping.');
    return { position, tradeData, positionSymbol };
  });
  const resolvedPendingOrders = capital.pendingOrders.map((rawOrder) => {
    if (!rawOrder || typeof rawOrder !== 'object') throw new Error('Broker returned a malformed pending order.');
    const order = rawOrder as Record<string, any>;
    const tradeData = order.tradeData && typeof order.tradeData === 'object' ? order.tradeData as Record<string, any> : {};
    const symbolId = typeof tradeData.symbolId === 'string' && /^\d{1,24}$/.test(tradeData.symbolId)
      ? tradeData.symbolId
      : (typeof tradeData.symbolId === 'number' && Number.isSafeInteger(tradeData.symbolId) && tradeData.symbolId >= 0 ? String(tradeData.symbolId) : '');
    const orderType = order.orderType === 2 ? 'LIMIT' : order.orderType === 3 ? 'STOP' : null;
    const orderSymbol = positionSymbolById.get(symbolId);
    if (!symbolId || !orderSymbol || !orderType) throw new Error('A pending order has an unsupported type or no unique broker symbol mapping.');
    return { order, tradeData, orderSymbol, orderType };
  });
  const positionMarketData = new Map<string, { valuation: Awaited<ReturnType<typeof getCTraderForexPipValue>>; quote: Awaited<ReturnType<typeof getCTraderSymbolSpotQuote>> }>();
  const uniquePositionSymbols = Array.from(new Map([
    ...resolvedPositions.map((item) => [item.positionSymbol.name, item.positionSymbol] as const),
    ...resolvedPendingOrders.map((item) => [item.orderSymbol.name, item.orderSymbol] as const)
  ]).values());
  await Promise.all(uniquePositionSymbols.map(async (positionSymbol) => {
    const [valuation, quote] = await Promise.all([
      getCTraderForexPipValue(accessToken, accountId, environment, positionSymbol.name),
      getCTraderSymbolSpotQuote(accessToken, accountId, environment, positionSymbol.name)
    ]);
    positionMarketData.set(positionSymbol.name, { valuation, quote });
  }));
  const existingPositions = resolvedPositions.map(({ position, tradeData, positionSymbol }) => {
    const marketData = positionMarketData.get(positionSymbol.name);
    if (!marketData) throw new Error('Fresh broker valuation and quote are unavailable for an open position.');
    if (marketData.valuation.valuation.quoteCurrency !== capital.accountCurrency) {
      const coherence = assessCTraderForexValuationQuoteCoherence({
        positionQuoteObservedAt: marketData.quote.observedAt,
        conversionQuoteObservedAt: marketData.valuation.valuation.conversionObservedAt
      });
      if (!coherence.ready) throw new Error(coherence.reason);
    }
    const risk = calculateCTraderOpenForexPositionRisk({
      positionId: position.positionId,
      instrumentType: positionSymbol.instrumentClassification?.instrumentType,
      tradeSide: tradeData.tradeSide,
      stopLoss: position.stopLoss,
      stopLossTriggerMethod: position.stopLossTriggerMethod,
      bid: marketData.quote.bid,
      ask: marketData.quote.ask,
      volumeCents: tradeData.volume,
      lotSizeCents: marketData.valuation.volumeLimits?.rawCents?.lotSize,
      pipSize: marketData.valuation.valuation.pipSize,
      pipValuePerLot: marketData.valuation.valuation.valuePerLot,
      accountCurrency: capital.accountCurrency,
      valuationCurrency: marketData.valuation.valuation.accountCurrency
    });
    if (!risk.ready || !risk.positionId) throw new Error(risk.reason);
    return { positionId: risk.positionId, symbol: positionSymbol.name, tradeSide: tradeData.tradeSide, stopLossVerified: true, metadataVerified: true, accountCurrency: risk.accountCurrency, riskAtStop: risk.riskAtStop };
  });
  const pendingOrders = resolvedPendingOrders.map(({ order, tradeData, orderSymbol, orderType }) => {
    const marketData = positionMarketData.get(orderSymbol.name);
    if (!marketData) throw new Error('Fresh broker valuation and quote are unavailable for a pending order.');
    if (marketData.valuation.valuation.quoteCurrency !== capital.accountCurrency) {
      const coherence = assessCTraderForexValuationQuoteCoherence({
        positionQuoteObservedAt: marketData.quote.observedAt,
        conversionQuoteObservedAt: marketData.valuation.valuation.conversionObservedAt
      });
      if (!coherence.ready) throw new Error(coherence.reason);
    }
    const orderPrice = orderType === 'LIMIT' ? order.limitPrice : order.stopPrice;
    const risk = calculateCTraderPendingForexOrderRisk({
      orderId: order.orderId,
      orderType,
      tradeSide: tradeData.tradeSide,
      instrumentType: orderSymbol.instrumentClassification?.instrumentType,
      orderPrice,
      stopLoss: order.stopLoss,
      stopLossTriggerMethod: order.stopLossTriggerMethod,
      bid: marketData.quote.bid,
      ask: marketData.quote.ask,
      quoteCapturedAt: marketData.quote.observedAt,
      now: Date.now(),
      volumeCents: tradeData.volume,
      lotSizeCents: marketData.valuation.volumeLimits?.rawCents?.lotSize,
      pipSize: marketData.valuation.valuation.pipSize,
      pipValuePerLot: marketData.valuation.valuation.valuePerLot,
      accountCurrency: capital.accountCurrency,
      valuationCurrency: marketData.valuation.valuation.accountCurrency
    });
    if (!risk.ready || !risk.orderId) throw new Error(risk.reason);
    return { orderId: risk.orderId, symbol: orderSymbol.name, tradeSide: tradeData.tradeSide, stopLossVerified: true, metadataVerified: true, accountCurrency: risk.accountCurrency, riskAtStop: risk.riskAtStop };
  });
  const quoteObservations: Array<{ label: string; observedAt: unknown }> = [];
  if (instrument.valuation.conversionObservedAt != null) {
    quoteObservations.push({ label: `${instrument.symbol} account-currency conversion`, observedAt: instrument.valuation.conversionObservedAt });
  }
  for (const [symbol, marketData] of positionMarketData.entries()) {
    quoteObservations.push({ label: `${symbol} position bid`, observedAt: marketData.quote.bidObservedAt });
    quoteObservations.push({ label: `${symbol} position ask`, observedAt: marketData.quote.askObservedAt });
    if (marketData.valuation.valuation.conversionObservedAt != null) {
      quoteObservations.push({ label: `${symbol} account-currency conversion`, observedAt: marketData.valuation.valuation.conversionObservedAt });
    }
  }
  for (const { order, orderSymbol } of resolvedPendingOrders) {
    const marketData = positionMarketData.get(orderSymbol.name);
    if (marketData) {
      quoteObservations.push({ label: 'Pending order ' + String(order.orderId) + ' ' + orderSymbol.name + ' bid', observedAt: marketData.quote.bidObservedAt });
      quoteObservations.push({ label: 'Pending order ' + String(order.orderId) + ' ' + orderSymbol.name + ' ask', observedAt: marketData.quote.askObservedAt });
      if (marketData.valuation.valuation.conversionObservedAt != null) {
        quoteObservations.push({ label: 'Pending order ' + String(order.orderId) + ' ' + orderSymbol.name + ' account-currency conversion', observedAt: marketData.valuation.valuation.conversionObservedAt });
      }
    }
  }
  let quoteSnapshotDiagnostics: ReturnType<typeof assessCTraderPortfolioQuoteFreshness> | null = null;
  if (quoteObservations.length) {
    const quoteFreshness = assessCTraderPortfolioQuoteFreshness({ observations: quoteObservations, now: Date.now() });
    if (!quoteFreshness.ready) throw new Error(quoteFreshness.reason);
    quoteSnapshotDiagnostics = quoteFreshness;
  }
  const capitalFreshness = assessCTraderAccountSnapshotFreshness({ capturedAt: capital.capturedAt, now: Date.now() });
  if (!capitalFreshness.ready) throw new Error(capitalFreshness.reason);
  const currencyRiskConcentration = assessCTraderCurrencyRiskConcentration({
    exposures: [
      ...existingPositions.map((position) => ({ kind: 'POSITION', id: position.positionId, symbol: position.symbol, tradeSide: position.tradeSide, riskAtStop: position.riskAtStop })),
      ...pendingOrders.map((order) => ({ kind: 'ORDER', id: order.orderId, symbol: order.symbol, tradeSide: order.tradeSide, riskAtStop: order.riskAtStop }))
    ]
  });
  if (!currencyRiskConcentration.ready) throw new Error(currencyRiskConcentration.reason);
  const portfolioRisk = assessCTraderPortfolioRiskCapacity({
    sizingCapital: capital.sizingCapital,
    accountCurrency: capital.accountCurrency,
    maxPortfolioRiskPercent,
    proposedPositionRisk: sizing.estimatedRisk,
    existingPositions,
    pendingOrders
  });
  if (!portfolioRisk.ready) throw new Error(portfolioRisk.reason);
  const { openPositions: _openPositions, pendingOrders: _pendingOrders, ...accountCapital } = capital;
  return {
    symbol: instrument.symbol,
    environment,
    accountCapital,
    pipValuation: instrument.valuation,
    sizing,
    portfolioRisk,
    currencyRiskConcentration,
    riskExposures: [
      ...existingPositions.map((position) => ({ kind: 'POSITION' as const, id: position.positionId, symbol: position.symbol, side: position.tradeSide, riskAtStop: position.riskAtStop })),
      ...pendingOrders.map((order) => ({ kind: 'ORDER' as const, id: order.orderId, symbol: order.symbol, side: order.tradeSide, riskAtStop: order.riskAtStop }))
    ],
    quoteSnapshot: quoteSnapshotDiagnostics?.ready ? {
      quoteCount: quoteSnapshotDiagnostics.quoteCount,
      oldestObservedAt: quoteSnapshotDiagnostics.oldestObservedAt,
      newestObservedAt: quoteSnapshotDiagnostics.newestObservedAt,
      snapshotSkewMs: quoteSnapshotDiagnostics.snapshotSkewMs,
      maxObservedAgeMs: quoteSnapshotDiagnostics.maxObservedAgeMs,
      observations: quoteObservations,
      atomicBrokerSnapshot: false
    } : null,
    tradingEnabled: false,
    backtestingEnabled: false,
    note: 'Advisory sizing only. Verified existing Forex position and pending-order stop risk is included; unsupported or unprotected broker exposure blocks the calculation. Closing commission, slippage and gap risk are not included. No order is submitted.'
  };
}


/** Read broker balance and net unrealized PnL to derive conservative sizing capital. */
export async function getCTraderAccountSizingCapital(
  accessToken: string,
  accountId: string,
  environment: CTraderEnvironment
) {
  if (!/^\d{1,24}$/.test(accountId) || !Number.isSafeInteger(Number(accountId))) {
    throw new Error('The selected cTrader account ID is outside safe numeric precision.');
  }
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
      ? accountList.ctidTraderAccount as Array<Record<string, unknown>> : [];
    if (!granted.some((item) => String(item.ctidTraderAccountId || '') === accountId)) {
      throw new Error('The selected account is not an authorized ' + environment + ' account.');
    }
    await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
    const capitalSnapshotStartedAt = Date.now();
    const traderResponse = await sendRequest(socket, 2121, { ctidTraderAccountId: Number(accountId) }, 2122);
    const trader = traderResponse.trader && typeof traderResponse.trader === 'object'
      ? traderResponse.trader as Record<string, unknown> : {};
    if (trader.ctidTraderAccountId == null || String(trader.ctidTraderAccountId) !== accountId) {
      throw new Error('cTrader returned account metadata for a different account.');
    }
    const assetResponse = await sendRequest(socket, 2112, { ctidTraderAccountId: Number(accountId) }, 2113);
    const assets = Array.isArray(assetResponse.asset) ? assetResponse.asset : [];
    const accountCurrency = resolveCTraderAsset(trader.depositAssetId, assets);
    if (!accountCurrency.ready || !accountCurrency.currencyCode) {
      throw new Error('Broker account deposit currency is unresolved.');
    }
    const reconcileResponse = await sendRequest(socket, 2124, { ctidTraderAccountId: Number(accountId), returnProtectionOrders: false }, 2125);
    if (reconcileResponse.ctidTraderAccountId == null || String(reconcileResponse.ctidTraderAccountId) !== accountId) {
      throw new Error('cTrader returned a position inventory for a different account.');
    }
    const pnlResponse = await sendRequest(socket, 2187, { ctidTraderAccountId: Number(accountId) }, 2188);
    if (pnlResponse.ctidTraderAccountId == null || String(pnlResponse.ctidTraderAccountId) !== accountId) {
      throw new Error('cTrader returned unrealized PnL for a different account.');
    }
    const inventory = verifyCTraderOpenPositionInventory({
      reconcilePositions: reconcileResponse.position,
      pnlPositions: pnlResponse.positionUnrealizedPnL,
      pendingOrders: reconcileResponse.order
    });
    if (!inventory.ready) throw new Error(inventory.reason);
    const snapshot = calculateCTraderSizingCapital({
      balance: trader.balance,
      balanceMoneyDigits: trader.moneyDigits,
      positionUnrealizedPnL: pnlResponse.positionUnrealizedPnL,
      pnlMoneyDigits: pnlResponse.moneyDigits,
      accountCurrency: accountCurrency.currencyCode,
      capturedAt: capitalSnapshotStartedAt
    });
    if (!snapshot.ready) return snapshot;
    return { ...snapshot, openPositionCount: inventory.positionIds.length, openPositionIds: inventory.positionIds, pendingOrderCount: inventory.pendingOrderCount, openPositions: reconcileResponse.position, pendingOrders: reconcileResponse.order ?? [] };
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}


/** Read-only cTrader reconciliation snapshot; monetary stop risk remains unassessed. */
export async function getCTraderOpenPositions(accessToken: string, accountId: string, environment: CTraderEnvironment) {
  if (!/^\d{1,24}$/.test(accountId) || !Number.isSafeInteger(Number(accountId))) throw new Error('The selected cTrader account ID is outside safe numeric precision.');
  const socket = new WebSocket(getWsUrl(environment), { handshakeTimeout: REQUEST_TIMEOUT_MS });
  socket.on('error', () => undefined);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cTrader connection timed out.')), REQUEST_TIMEOUT_MS);
      socket.once('open', () => { clearTimeout(timer); resolve(); });
      socket.once('error', () => { clearTimeout(timer); reject(new Error('Could not connect to the selected cTrader environment.')); });
    });
    await sendRequest(socket, 2100, { clientId: process.env.CTRADER_CLIENT_ID || '', clientSecret: process.env.CTRADER_CLIENT_SECRET || '' }, 2101);
    const accountList = await sendRequest(socket, 2149, { accessToken }, 2150);
    const granted = Array.isArray(accountList.ctidTraderAccount) ? accountList.ctidTraderAccount as Array<Record<string, unknown>> : [];
    if (!granted.some((item) => String(item.ctidTraderAccountId || '') === accountId)) throw new Error('The selected account is not an authorized ' + environment + ' account.');
    await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
    const response = await sendRequest(socket, 2124, { ctidTraderAccountId: Number(accountId) }, 2125);
    if (response.ctidTraderAccountId != null && String(response.ctidTraderAccountId) !== accountId) throw new Error('cTrader returned positions for a different account.');
    const normalized = normalizeCTraderOpenPositions(response.position ?? []);
    if (!normalized.ready) throw new Error(normalized.reason);
    return { accountId, environment, capturedAt: Date.now(), positions: normalized.positions, positionCount: normalized.positions.length,
      source: 'cTrader Open API ProtoOAReconcileRes', readOnly: true, riskAssessmentReady: false,
      note: 'Broker position volume units and full instrument valuation must be verified before calculating stop risk.',
      tradingEnabled: false, backtestingEnabled: false };
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}


/** Read-only cTrader execution-deal history for a single authorized account. */
export async function getCTraderDealHistory(
  accessToken: string,
  accountId: string,
  environment: CTraderEnvironment,
  maxRows = 500,
  strategyIds: string[] = []
) {
  if (!/^\d{1,24}$/.test(accountId) || !Number.isSafeInteger(Number(accountId))) {
    throw new Error('The selected cTrader account ID is outside safe numeric precision.');
  }
  if (!Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 500) {
    throw new Error('Deal-history row limit must be between 1 and 500.');
  }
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
    if (!granted.some(item => String(item.ctidTraderAccountId || '') === accountId && accountMatchesEnvironment(item, environment))) {
      throw new Error(`The selected account is not an authorized ${environment} account.`);
    }
    await sendRequest(socket, 2102, { ctidTraderAccountId: Number(accountId), accessToken }, 2103);
    const response = await sendRequest(socket, 2133, {
      ctidTraderAccountId: Number(accountId),
      maxRows
    }, 2134);
    const symbolsResponse = await sendRequest(socket, 2114, {
      ctidTraderAccountId: Number(accountId),
      includeArchivedSymbols: false
    }, 2115);
    const symbols = Array.isArray(symbolsResponse.symbol)
      ? (symbolsResponse.symbol as Array<Record<string, unknown>>)
        .filter(item => item.symbolId != null && typeof item.symbolName === 'string')
        .map(item => ({ symbolId: String(item.symbolId), name: String(item.symbolName).trim() }))
      : [];
    const normalized = normalizeCTraderDealHistory({
      accountId, response, symbols, maxRows
    });
    if (!normalized.ready) throw new Error(normalized.error || 'cTrader deal history failed validation.');
    return {
      ...normalized,
      positionHistory: aggregateCTraderPositionDeals(normalized.records, normalized.hasMore, strategyIds),
      environment,
      capturedAt: Date.now(),
      rowLimit: maxRows,
      readOnly: true,
      backtestingEnabled: false,
      executionEnabled: false
    };
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}


/** Read one complete fresh quote for an exact broker-listed symbol. */
export async function getCTraderSymbolSpotQuote(accessToken: string, accountId: string, environment: CTraderEnvironment, symbolName: string, timeoutMs = 20_000) {
  const controller = new AbortController();
  return new Promise<{ bid: number; ask: number; observedAt: number; bidObservedAt: number; askObservedAt: number }>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error, quote?: { bid: number; ask: number; timestamp: number; bidTimestamp: number; askTimestamp: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      controller.abort();
      if (error) reject(error);
      else if (quote) resolve({
        bid: quote.bid, ask: quote.ask, observedAt: quote.timestamp,
        bidObservedAt: quote.bidTimestamp, askObservedAt: quote.askTimestamp
      });
      else reject(new Error('No complete broker spot quote was received.'));
    };
    const safeTimeoutMs = Number.isSafeInteger(timeoutMs) && timeoutMs >= 1_000 && timeoutMs <= 30_000 ? timeoutMs : 20_000;
    const timeout = setTimeout(() => finish(new Error('Timed out waiting for a fresh cTrader spot quote.')), safeTimeoutMs);
    streamCTraderSpot(accessToken, accountId, symbolName, environment, (quote) => {
      const now = Date.now();
      const freshness = assessCTraderSpotQuoteFreshness({
        bidTimestamp: quote.bidTimestamp, askTimestamp: quote.askTimestamp, now
      });
      if (!freshness.ready || !Number.isSafeInteger(quote.timestamp) || quote.timestamp! <= 0 ||
          quote.timestamp! > now || !Number.isFinite(quote.bid) || !Number.isFinite(quote.ask) ||
          quote.bid! <= 0 || quote.ask! < quote.bid!) return;
      finish(undefined, { bid: quote.bid!, ask: quote.ask!, timestamp: freshness.latestTimestamp, bidTimestamp: freshness.bidTimestamp, askTimestamp: freshness.askTimestamp });
    }, controller.signal).catch((error) => finish(error instanceof Error ? error : new Error('cTrader spot quote request failed.')));
  });
}
