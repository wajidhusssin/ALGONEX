import WebSocket from 'ws';
import { randomUUID } from 'crypto';

const DEMO_WS_URL = 'wss://demo.ctraderapi.com:5036';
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
        reject(new Error('cTrader Open API returned an error.'));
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
export async function discoverCTraderDemoAccounts(accessToken: string) {
  const socket = new WebSocket(DEMO_WS_URL, { handshakeTimeout: REQUEST_TIMEOUT_MS });
  // Keep late socket errors from becoming unhandled process-level events.
  socket.on('error', () => undefined);

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cTrader DEMO connection timed out.')), REQUEST_TIMEOUT_MS);
      socket.once('open', () => { clearTimeout(timer); resolve(); });
      socket.once('error', () => { clearTimeout(timer); reject(new Error('Could not connect to cTrader DEMO.')); });
    });

    await sendRequest(socket, 2100, {
      clientId: process.env.CTRADER_CLIENT_ID || '',
      clientSecret: process.env.CTRADER_CLIENT_SECRET || ''
    }, 2101);

    const result = await sendRequest(socket, 2149, { accessToken }, 2150);
    const accounts = Array.isArray(result.ctidTraderAccount) ? result.ctidTraderAccount as Array<Record<string, unknown>> : [];
    const demoAccounts = accounts
      .filter((account) => account.isLive === false)
      .map((account) => ({
        accountId: String(account.ctidTraderAccountId || ''),
        login: account.traderLogin == null ? null : String(account.traderLogin),
        brokerName: typeof account.brokerTitleShort === 'string' ? account.brokerTitleShort : null,
        environment: 'DEMO' as const
      }))
      .filter((account) => account.accountId.length > 0);

    return {
      accounts: demoAccounts,
      ignoredNonDemoAccounts: accounts.filter((account) => account.isLive === true).length,
      environment: 'DEMO',
      readOnly: true
    };
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  }
}
