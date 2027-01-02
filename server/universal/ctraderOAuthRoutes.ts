import express, { type Request, type Response, type NextFunction } from 'express';
import postgres from 'postgres';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'crypto';
import type { MT5GatewayService } from '../mt5/gateway.ts';
import { analyzeMarketStructure } from './marketResearch.ts';
import { discoverCTraderAccounts, getCTraderCurrencyConversionQuote, getCTraderForexPipValue, getCTraderForexPositionSize, getCTraderOpenPositions, getCTraderMarketData, getCTraderHistoricalBidAskQuotes, getCTraderDealHistory, listCTraderSymbols, getCTraderSymbolSpotQuote } from './ctraderOpenApi.ts';
import { normalizeClientIp } from '../mt5/accessControl.ts';
import { runOfflineForexBacktest } from './offlineForexBacktest.ts';
import { previewApprovedStrategySignal } from './strategySignalPreview.ts';
import { prepareConservativeBacktestHistory } from './backtestDataReadiness.ts';
import { validateApprovedBacktestBinding } from './approvedBacktestBinding.ts';
import { assessStrategyBotReadiness } from './strategyBotReadiness.ts';
import { validateStrategyRiskSettings } from './strategyRiskSettings.ts';
import { validateBacktestHistoryRequest } from './backtestHistoryRequest.ts';
import { summarizeAndReleaseCTraderHistoricalQuotes, convertCTraderSpreadPriceUnitsToPips } from './ctraderHistoricalTicks.ts';
import { createOwnerApprovedBacktestCostRecord, verifyOwnerApprovedBacktestCostRecord, compareObservedSpreadWithApprovedAssumption } from './backtestCostRecord.ts';
import { assessAccountEquityHistory, assessAccountEquityCapitalCoherence, buildCTraderAccountEquityHistoryRecord } from './accountEquityHistory.ts';
import { persistAccountEquityHistorySnapshot, verifyAccountEquityHistoryChain } from './accountEquityHistoryIntegrity.ts';
import { assessCTraderSpotQuoteFreshness } from './ctraderSpotQuote.ts';
import { assessCTraderPortfolioQuoteFreshness } from './ctraderForexValuation.ts';
import { assessCTraderOpenSlotCapacity } from './ctraderAccountRisk.ts';
import { validateCrossBrokerPortfolioMapping } from './crossBrokerPortfolioMapping.ts';
import { assessCrossBrokerCurrencyRiskConcentration } from './crossBrokerCurrencyRisk.ts';
import { assessMt5PortfolioRiskPreflight } from './mt5PortfolioRiskPreflight.ts';
import { assessCrossBrokerPortfolioReadiness } from './crossBrokerPortfolioReadiness.ts';
import { assessCrossBrokerInventoryFreshness } from './crossBrokerInventoryFreshness.ts';
import { assessCrossBrokerMappingSessionContinuity } from './crossBrokerMappingSessionContinuity.ts';
import { assessCrossBrokerSnapshotContinuity } from './crossBrokerSnapshotContinuity.ts';
import { assessDurableEquityHistoryContinuity } from './durableEquityHistoryContinuity.ts';

const DEFAULT_REDIRECT_URI = 'https://algonex-21df.onrender.com/api/ctrader/oauth/callback';
const AUTHORIZATION_ENDPOINT = 'https://id.ctrader.com/my/settings/openapi/grantingaccess/';
const TOKEN_ENDPOINT = 'https://openapi.ctrader.com/apps/token';
const STATE_TTL_MINUTES = 10;

let sqlClient: ReturnType<typeof postgres> | null = null;
let schemaReady: Promise<void> | null = null;
const marketSnapshotCache = new Map<string, { expiresAt: number; value: unknown }>();

function database() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured.');
  if (!sqlClient) sqlClient = postgres(process.env.DATABASE_URL, { max: 5, idle_timeout: 20, connect_timeout: 10, prepare: false });
  return sqlClient;
}

async function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const sql = database();
      await sql.unsafe('CREATE TABLE IF NOT EXISTS ctrader_oauth_states (state_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
      await sql.unsafe('CREATE INDEX IF NOT EXISTS ctrader_oauth_states_expiry_idx ON ctrader_oauth_states (expires_at)');
      await sql.unsafe("CREATE TABLE IF NOT EXISTS ctrader_oauth_connections (user_id TEXT PRIMARY KEY, access_token_encrypted TEXT NOT NULL, refresh_token_encrypted TEXT NOT NULL, token_expires_at TIMESTAMPTZ NOT NULL, token_scope TEXT NOT NULL DEFAULT 'trading', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
      await sql.unsafe('CREATE TABLE IF NOT EXISTS algonex_strategies (user_id TEXT NOT NULL, strategy_id TEXT NOT NULL, payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, strategy_id))');
      await sql.unsafe('CREATE TABLE IF NOT EXISTS algonex_strategy_snapshots (user_id TEXT NOT NULL, strategy_id TEXT NOT NULL, snapshot_id TEXT NOT NULL, payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, strategy_id, snapshot_id))');
      await sql.unsafe('CREATE TABLE IF NOT EXISTS ctrader_backtest_cost_assumptions (user_id TEXT NOT NULL, account_id TEXT NOT NULL, environment TEXT NOT NULL, symbol TEXT NOT NULL, payload JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, account_id, environment, symbol))');
      await sql.unsafe("CREATE TABLE IF NOT EXISTS algonex_cross_broker_portfolio_mappings (user_id TEXT NOT NULL, portfolio_ref TEXT NOT NULL, mt5_account_id TEXT NOT NULL, mt5_terminal_id TEXT NOT NULL, ctrader_account_id TEXT NOT NULL, ctrader_environment TEXT NOT NULL CHECK (ctrader_environment IN ('DEMO', 'REAL')), account_currency CHAR(3) NOT NULL, mt5_account_updated_at TIMESTAMPTZ NOT NULL, verified_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, portfolio_ref))");
      await sql.unsafe('ALTER TABLE algonex_cross_broker_portfolio_mappings ADD COLUMN IF NOT EXISTS mt5_terminal_registered_at TIMESTAMPTZ');
      await sql.unsafe('ALTER TABLE algonex_cross_broker_portfolio_mappings ADD COLUMN IF NOT EXISTS ctrader_connection_created_at TIMESTAMPTZ');
      await sql.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS algonex_cross_broker_mt5_account_unique ON algonex_cross_broker_portfolio_mappings (user_id, mt5_account_id)');
      await sql.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS algonex_cross_broker_ctrader_account_unique ON algonex_cross_broker_portfolio_mappings (user_id, ctrader_account_id, ctrader_environment)');

    })().catch((error) => { schemaReady = null; throw error; });
  }
  return schemaReady;
}

function encryptionKey(): Buffer {
  const raw = process.env.CTRADER_TOKEN_ENCRYPTION_KEY || '';
  const key = raw.length === 32 ? Buffer.from(raw, 'utf8') : (/^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64'));
  if (key.length !== 32) throw new Error('CTRADER_TOKEN_ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or base64.');
  return key;
}

function encryptSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv.toString('hex'), cipher.getAuthTag().toString('hex'), encrypted.toString('hex')].join(':');
}

function decryptSecret(value: string): string {
  const [ivHex, tagHex, encryptedHex] = value.split(':');
  if (!ivHex || !tagHex || !encryptedHex) throw new Error('Stored cTrader token is invalid.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedHex, 'hex')), decipher.final()]).toString('utf8');
}

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function bearer(req: Request) {
  const header = req.headers.authorization;
  return header && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function page(title: string, message: string) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ALGONEX cTrader</title><body style="font-family:Arial,sans-serif;background:#f7f9fc;color:#172033;display:grid;min-height:100vh;place-items:center;margin:0"><main style="background:white;padding:32px;border-radius:16px;max-width:440px;margin:20px;box-shadow:0 8px 32px #14213d14"><h2>' + title + '</h2><p>' + message + '</p><p>You can close this tab and return to ALGONEX.</p></main></body></html>';
}

export function createCTraderOAuthRouter(authGateway: MT5GatewayService) {
  const router = express.Router();

  const requireWorkspaceUser = (req: Request, res: Response, next: NextFunction) => {
    try {
      // Use the original client IP consistently with the WebSocket gateway.
      // Render appends proxy hops to X-Forwarded-For; req.ip can resolve to a
      // different hop and incorrectly invalidate a valid workspace session.
      const forwarded = req.headers['x-forwarded-for'];
      const clientIp = typeof forwarded === 'string' && forwarded.trim()
        ? normalizeClientIp(forwarded.split(',')[0]?.trim())
        : normalizeClientIp(req.ip || req.socket.remoteAddress);
      const session = authGateway.verifyWorkspaceToken(bearer(req), clientIp);
      (req as Request & { workspaceUser?: typeof session }).workspaceUser = session;
      next();
    } catch (error) {
      const status = typeof (error as any)?.status === 'number' ? (error as any).status : 401;
      const code = typeof (error as any)?.code === 'string' ? (error as any).code : 'AUTH_REQUIRED';
      const message = error instanceof Error ? error.message : 'A valid ALGONEX workspace session is required.';
      res.status(status).json({ error: message, code });
    }
  };

  router.get('/oauth/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      configured: Boolean(process.env.DATABASE_URL && process.env.CTRADER_CLIENT_ID && process.env.CTRADER_CLIENT_SECRET && process.env.CTRADER_TOKEN_ENCRYPTION_KEY),
      redirectUri: process.env.CTRADER_REDIRECT_URI || DEFAULT_REDIRECT_URI,
      authorization: 'OAuth 2.0',
      tokenStorage: 'AES-256-GCM encrypted in Neon PostgreSQL',
      tradingEnabled: false,
      note: 'Account discovery and broker streaming are not enabled in this OAuth-only stage.'
    });
  });

  router.post('/oauth/start', requireWorkspaceUser, async (req, res) => {
    try {
      if (!process.env.CTRADER_CLIENT_ID || !process.env.CTRADER_CLIENT_SECRET) return res.status(503).json({ error: 'cTrader application credentials are not configured in Render.', code: 'CTRADER_CREDENTIALS_REQUIRED' });
      if (!process.env.DATABASE_URL) return res.status(503).json({ error: 'Neon database is not configured.', code: 'DATABASE_NOT_CONFIGURED' });
      encryptionKey();
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser;
      if (!session?.userId) return res.status(401).json({ error: 'Workspace session is required.' });
      const redirectUri = process.env.CTRADER_REDIRECT_URI || DEFAULT_REDIRECT_URI;
      const state = randomBytes(32).toString('base64url');
      const sql = database();
      await sql.unsafe('DELETE FROM ctrader_oauth_states WHERE expires_at < NOW()');
      await sql.unsafe("INSERT INTO ctrader_oauth_states (state_hash, user_id, redirect_uri, expires_at) VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes')", [sha256(state), session.userId, redirectUri]);
      const url = new URL(AUTHORIZATION_ENDPOINT);
      url.searchParams.set('client_id', process.env.CTRADER_CLIENT_ID);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('scope', 'accounts');
      url.searchParams.set('product', 'web');
      url.searchParams.set('state', state);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ authorizationUrl: url.toString(), expiresInSeconds: STATE_TTL_MINUTES * 60 });
    } catch {
      return res.status(503).json({ error: 'cTrader OAuth is not ready. Check Neon and the required Render environment variables.', code: 'CTRADER_OAUTH_UNAVAILABLE' });
    }
  });

  router.get('/oauth/callback', async (req, res) => {
    try {
      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const state = typeof req.query.state === 'string' ? req.query.state : '';
      if (req.query.error) return res.status(400).type('html').send(page('Authorization not completed', 'cTrader did not grant ALGONEX access. No tokens were stored.'));
      if (!code || !state || code.length > 2048 || state.length > 256) return res.status(400).type('html').send(page('Invalid authorization response', 'The authorization response was incomplete or invalid.'));
      if (!process.env.CTRADER_CLIENT_ID || !process.env.CTRADER_CLIENT_SECRET) return res.status(503).type('html').send(page('ALGONEX is not configured', 'The cTrader application credentials are not configured on the server.'));
      encryptionKey();
      await ensureSchema();
      const sql = database();
      const states = await sql.unsafe('DELETE FROM ctrader_oauth_states WHERE state_hash = $1 AND expires_at > NOW() RETURNING user_id, redirect_uri', [sha256(state)]);
      if (states.length !== 1) return res.status(400).type('html').send(page('Authorization expired', 'This one-time request is invalid or expired. Please start again from ALGONEX.'));
      const saved = states[0] as { user_id: string; redirect_uri: string };
      const tokenUrl = new URL(TOKEN_ENDPOINT);
      tokenUrl.searchParams.set('grant_type', 'authorization_code');
      tokenUrl.searchParams.set('code', code);
      tokenUrl.searchParams.set('redirect_uri', saved.redirect_uri);
      tokenUrl.searchParams.set('client_id', process.env.CTRADER_CLIENT_ID);
      tokenUrl.searchParams.set('client_secret', process.env.CTRADER_CLIENT_SECRET);
      const response = await fetch(tokenUrl.toString(), { method: 'GET', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
      if (!response.ok) return res.status(502).type('html').send(page('cTrader token exchange failed', 'cTrader did not accept the authorization code. Please restart the connection from ALGONEX.'));
      const tokenData: any = await response.json();
      if (tokenData?.errorCode || typeof tokenData?.accessToken !== 'string' || typeof tokenData?.refreshToken !== 'string') return res.status(502).type('html').send(page('Token exchange failed', 'cTrader returned an invalid token response. No connection was saved.'));
      const expiresIn = Number(tokenData.expiresIn);
      if (!Number.isFinite(expiresIn) || expiresIn < 60 || expiresIn > 5184000) return res.status(502).type('html').send(page('Invalid token lifetime', 'cTrader returned an unexpected token lifetime. No connection was saved.'));
      await sql.unsafe(
        'INSERT INTO ctrader_oauth_connections (user_id, access_token_encrypted, refresh_token_encrypted, token_expires_at, token_scope, updated_at) VALUES ($1, $2, $3, $4, $5, NOW()) ON CONFLICT (user_id) DO UPDATE SET access_token_encrypted = EXCLUDED.access_token_encrypted, refresh_token_encrypted = EXCLUDED.refresh_token_encrypted, token_expires_at = EXCLUDED.token_expires_at, token_scope = EXCLUDED.token_scope, created_at = NOW(), updated_at = NOW()',
        [saved.user_id, encryptSecret(tokenData.accessToken), encryptSecret(tokenData.refreshToken), new Date(Date.now() + expiresIn * 1000), 'accounts']
      );
      return res.status(200).type('html').send(page('cTrader authorized', 'Your cTrader read-only authorization was received and tokens were encrypted and saved in Neon. Account and market-data access only; trading is not enabled.'));
    } catch {
      return res.status(503).type('html').send(page('Connection not saved', 'ALGONEX could not safely complete authorization. Please try again later.'));
    }
  });

  router.post('/oauth/accounts/discover', requireWorkspaceUser, async (req, res) => {
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const rows = await database().unsafe(
        'SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1',
        [session.userId]
      );
      if (rows.length !== 1) {
        return res.status(409).json({ error: 'Connect a cTrader account first.', code: 'CTRADER_NOT_CONNECTED' });
      }
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const result = await discoverCTraderAccounts(accessToken);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ...result, tradingEnabled: false });
    } catch {
      return res.status(503).json({ error: 'Could not discover cTrader accounts. Check the connection and try again.', code: 'CTRADER_ACCOUNT_DISCOVERY_FAILED' });
    }
  });


  // Explicit owner-authorized MT5/cTrader account pairing. This records identity
  // only; it does not enable broker writes or assume the two accounts are one legal account.
  router.get('/portfolio/cross-broker-mappings', requireWorkspaceUser, async (req, res) => {
    try {
      const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
      if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required to view cross-broker portfolio mappings.' });
      await ensureSchema();
      const rows = await database().unsafe(
        'SELECT portfolio_ref, mt5_account_id, mt5_terminal_id, ctrader_account_id, ctrader_environment, account_currency, mt5_account_updated_at, verified_at, created_at, updated_at FROM algonex_cross_broker_portfolio_mappings WHERE user_id = $1 ORDER BY portfolio_ref',
        [session.userId]
      );
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ mappings: rows, readOnly: true, tradingEnabled: false, executionEnabled: false });
    } catch {
      return res.status(503).json({ error: 'Could not read owner-scoped cross-broker mappings.', code: 'CROSS_BROKER_MAPPING_READ_FAILED' });
    }
  });

  router.post('/portfolio/cross-broker-mappings', requireWorkspaceUser, async (req, res) => {
    try {
      const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
      if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required to create cross-broker portfolio mappings.' });
      await ensureSchema();
      const portfolioRef = typeof req.body?.portfolioRef === 'string' ? req.body.portfolioRef.trim() : '';
      const mt5AccountId = typeof req.body?.mt5AccountId === 'string' ? req.body.mt5AccountId.trim() : '';
      const ctraderAccountId = typeof req.body?.ctraderAccountId === 'string' ? req.body.ctraderAccountId.trim() : '';
      const environment = req.body?.ctraderEnvironment === 'DEMO' ? 'DEMO' : req.body?.ctraderEnvironment === 'REAL' ? 'REAL' : '';
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(portfolioRef) ||
          !/^[A-Za-z0-9_-]{1,128}$/.test(mt5AccountId) ||
          !/^\d{1,24}$/.test(ctraderAccountId) || !environment) {
        return res.status(400).json({ error: 'Provide a portfolio reference, authenticated MT5 account ID, cTrader account ID and exact DEMO/REAL environment.', code: 'CROSS_BROKER_MAPPING_INVALID' });
      }
      const mt5Accounts = authGateway.store.getAccounts().filter((account) =>
        account.accountId === mt5AccountId && account.userId === session.userId
      );
      if (mt5Accounts.length !== 1) return res.status(409).json({ error: 'The MT5 account is not uniquely present in this owner workspace.', code: 'MT5_ACCOUNT_NOT_VERIFIED' });
      const mt5Account = mt5Accounts[0];
      const mt5Terminals = authGateway.store.getTerminals().filter((terminal) =>
        terminal.terminalId === mt5Account.terminalId && terminal.userId === session.userId
      );
      if (mt5Terminals.length !== 1 || typeof mt5Terminals[0].registeredAtUtc !== 'string') {
        return res.status(409).json({ error: 'The MT5 terminal session is not uniquely authenticated.', code: 'MT5_TERMINAL_SESSION_NOT_VERIFIED' });
      }
      const connectionRows = await database().unsafe(
        'SELECT access_token_encrypted, created_at FROM ctrader_oauth_connections WHERE user_id = $1',
        [session.userId]
      );
      if (connectionRows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before mapping an account.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((connectionRows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const ctraderConnectionCreatedAt = new Date(connectionRows[0].created_at).toISOString();
      const mt5TerminalRegisteredAt = mt5Terminals[0].registeredAtUtc;
      const discovered = await discoverCTraderAccounts(accessToken);
      const selected = discovered.accounts.find((account) =>
        account.accountId === ctraderAccountId && account.environment === environment
      );
      if (!selected || typeof selected.accountCurrency !== 'string') {
        return res.status(409).json({ error: 'The selected cTrader account was not independently verified for this environment or its deposit currency is unavailable.', code: 'CTRADER_ACCOUNT_NOT_VERIFIED' });
      }
      const mapping = validateCrossBrokerPortfolioMapping({
        ownerUserId: session.userId, portfolioRef, mt5AccountId,
        mt5TerminalId: mt5Account.terminalId,
        mt5AccountUserId: mt5Account.userId,
        mt5AccountCurrency: mt5Account.currency,
        mt5AccountSource: mt5Account.source,
        mt5AccountUpdatedAtUtc: mt5Account.updatedAtUtc,
        ctraderAccountId, ctraderEnvironment: environment,
        ctraderAccountCurrency: selected.accountCurrency,
        nowMs: Date.now(), maxAccountAgeMs: 15_000
      });
      if (!mapping.ready) return res.status(409).json({ error: mapping.reason, code: 'CROSS_BROKER_MAPPING_EVIDENCE_INVALID' });
      const saved = await database().begin(async (tx) => {
        await tx.unsafe('SELECT pg_advisory_xact_lock(hashtext($1))', [session.userId + ':' + portfolioRef]);
        return tx.unsafe(
          'INSERT INTO algonex_cross_broker_portfolio_mappings (user_id, portfolio_ref, mt5_account_id, mt5_terminal_id, ctrader_account_id, ctrader_environment, account_currency, mt5_account_updated_at, verified_at, mt5_terminal_registered_at, ctrader_connection_created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::timestamptz, $10::timestamptz, $11::timestamptz) ON CONFLICT (user_id, portfolio_ref) DO UPDATE SET mt5_account_id = EXCLUDED.mt5_account_id, mt5_terminal_id = EXCLUDED.mt5_terminal_id, ctrader_account_id = EXCLUDED.ctrader_account_id, ctrader_environment = EXCLUDED.ctrader_environment, account_currency = EXCLUDED.account_currency, mt5_account_updated_at = EXCLUDED.mt5_account_updated_at, verified_at = EXCLUDED.verified_at, mt5_terminal_registered_at = EXCLUDED.mt5_terminal_registered_at, ctrader_connection_created_at = EXCLUDED.ctrader_connection_created_at, updated_at = NOW() RETURNING portfolio_ref, mt5_account_id, mt5_terminal_id, ctrader_account_id, ctrader_environment, account_currency, mt5_account_updated_at, verified_at, mt5_terminal_registered_at, ctrader_connection_created_at, created_at, updated_at',
          [session.userId, portfolioRef, mt5AccountId, mt5Account.terminalId, ctraderAccountId, environment, mapping.accountCurrency, mapping.mt5AccountUpdatedAtUtc, mapping.verifiedAtUtc, mt5TerminalRegisteredAt, ctraderConnectionCreatedAt]
        );
      });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ mapping: saved[0], mappingVerified: true, readOnly: true, tradingEnabled: false, executionEnabled: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('algonex_cross_broker_') || message.includes('duplicate key')) {
        return res.status(409).json({ error: 'One of these broker accounts is already linked to another portfolio. Remove or update the existing mapping first.', code: 'CROSS_BROKER_ACCOUNT_ALREADY_MAPPED' });
      }
      return res.status(503).json({ error: 'Could not verify and save the cross-broker account mapping.', code: 'CROSS_BROKER_MAPPING_SAVE_FAILED' });
    }
  });

  router.delete('/portfolio/cross-broker-mappings/:portfolioRef', requireWorkspaceUser, async (req, res) => {
    try {
      const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
      if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required to remove cross-broker mappings.' });
      await ensureSchema();
      const portfolioRef = typeof req.params.portfolioRef === 'string' ? req.params.portfolioRef : '';
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(portfolioRef)) return res.status(400).json({ error: 'A valid portfolio reference is required.' });
      const deleted = await database().unsafe(
        'DELETE FROM algonex_cross_broker_portfolio_mappings WHERE user_id = $1 AND portfolio_ref = $2 RETURNING portfolio_ref',
        [session.userId, portfolioRef]
      );
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ removed: deleted.length === 1, readOnly: true, tradingEnabled: false, executionEnabled: false });
    } catch {
      return res.status(503).json({ error: 'Could not remove the owner-scoped cross-broker mapping.', code: 'CROSS_BROKER_MAPPING_DELETE_FAILED' });
    }
  });


  // Unified, owner-only cross-broker risk assessment. Read-only broker access only.
  router.post('/portfolio/cross-broker-risk', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
      if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required.', code: 'OWNER_REQUIRED', executionEnabled: false });
      await ensureSchema();
      const portfolioRef = typeof req.body?.portfolioRef === 'string' ? req.body.portfolioRef.trim() : '';
      const strategyId = typeof req.body?.strategyId === 'string' ? req.body.strategyId.trim() : '';
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(portfolioRef) || !/^[A-Za-z0-9_-]{1,100}$/.test(strategyId)) {
        return res.status(400).json({ error: 'Provide a valid portfolio reference and strategy ID.', code: 'CROSS_BROKER_RISK_REQUEST_INVALID', executionEnabled: false });
      }
      const [mappingRows, strategyRows, tokenRows] = await Promise.all([
        database().unsafe('SELECT portfolio_ref, mt5_account_id, mt5_terminal_id, ctrader_account_id, ctrader_environment, account_currency, mt5_terminal_registered_at, ctrader_connection_created_at, updated_at FROM algonex_cross_broker_portfolio_mappings WHERE user_id = $1 AND portfolio_ref = $2', [session.userId, portfolioRef]),
        database().unsafe('SELECT payload, updated_at FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2', [session.userId, strategyId]),
        database().unsafe('SELECT access_token_encrypted, created_at, updated_at, token_expires_at FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId])
      ]);
      if (mappingRows.length !== 1) return res.status(404).json({ error: 'No unique owner-scoped broker mapping exists.', code: 'CROSS_BROKER_MAPPING_NOT_FOUND', executionEnabled: false });
      if (strategyRows.length !== 1) return res.status(404).json({ error: 'The owner-scoped strategy was not found.', code: 'STRATEGY_NOT_FOUND', executionEnabled: false });
      if (tokenRows.length !== 1) return res.status(409).json({ error: 'The cTrader OAuth connection is unavailable.', code: 'CTRADER_NOT_CONNECTED', executionEnabled: false });
      const mapping = mappingRows[0] as Record<string, any>;
      const strategy = strategyRows[0].payload as Record<string, any>;
      const riskSettings = validateStrategyRiskSettings(strategy?.botSettings);
      if (!riskSettings.ready) return res.status(409).json({ error: 'Saved strategy risk settings are invalid.', code: 'STRATEGY_RISK_SETTINGS_INVALID', blockers: riskSettings.errors, executionEnabled: false });
      const nowMs = Date.now();
      const mt5Accounts = authGateway.store.getAccounts().filter((account) => account.accountId === String(mapping.mt5_account_id) && account.userId === session.userId);
      const mt5Terminals = authGateway.store.getTerminals().filter((terminal) => terminal.terminalId === String(mapping.mt5_terminal_id) && terminal.userId === session.userId);
      if (mt5Accounts.length !== 1 || mt5Terminals.length !== 1) return res.status(409).json({ error: 'Mapped MT5 account or terminal is no longer uniquely owner-authenticated.', code: 'MT5_MAPPING_EVIDENCE_UNAVAILABLE', executionEnabled: false });
      const mt5Account = mt5Accounts[0];
      const mt5Terminal = mt5Terminals[0];
      const mappingCheck = validateCrossBrokerPortfolioMapping({
        ownerUserId: session.userId, portfolioRef,
        mt5AccountId: mt5Account.accountId, mt5TerminalId: mt5Account.terminalId,
        mt5AccountUserId: mt5Account.userId, mt5AccountCurrency: mt5Account.currency,
        mt5AccountSource: mt5Account.source, mt5AccountUpdatedAtUtc: mt5Account.updatedAtUtc,
        ctraderAccountId: String(mapping.ctrader_account_id), ctraderEnvironment: mapping.ctrader_environment,
        ctraderAccountCurrency: mapping.account_currency, nowMs, maxAccountAgeMs: 15_000
      });
      if (!mappingCheck.ready || mt5Account.terminalId !== String(mapping.mt5_terminal_id)) return res.status(409).json({ error: mappingCheck.ready ? 'Mapped MT5 terminal identity has changed.' : mappingCheck.reason, code: 'CROSS_BROKER_MAPPING_STALE', executionEnabled: false });
      const sessionContinuity = assessCrossBrokerMappingSessionContinuity({
        verifiedMt5TerminalRegisteredAtUtc: mapping.mt5_terminal_registered_at ? new Date(mapping.mt5_terminal_registered_at).toISOString() : null,
        currentMt5TerminalRegisteredAtUtc: mt5Terminal.registeredAtUtc,
        verifiedCTraderConnectionCreatedAtUtc: mapping.ctrader_connection_created_at ? new Date(mapping.ctrader_connection_created_at).toISOString() : null,
        currentCTraderConnectionCreatedAtUtc: tokenRows[0].created_at ? new Date(tokenRows[0].created_at).toISOString() : null,
        nowMs
      });
      if (!sessionContinuity.ready) return res.status(409).json({ error: sessionContinuity.reason, code: 'CROSS_BROKER_MAPPING_SESSION_CHANGED', executionEnabled: false, readOnly: true });
      const accessToken = decryptSecret(String((tokenRows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const environment = mapping.ctrader_environment === 'DEMO' ? 'DEMO' : mapping.ctrader_environment === 'REAL' ? 'REAL' : null;
      if (!environment) return res.status(409).json({ error: 'Saved cTrader environment is invalid.', code: 'CTRADER_ENVIRONMENT_INVALID', executionEnabled: false });
      const discovered = await discoverCTraderAccounts(accessToken);
      const selectedAccount = discovered.accounts.find((item) => item.accountId === String(mapping.ctrader_account_id) && item.environment === environment && item.accountCurrency === String(mapping.account_currency));
      if (!selectedAccount) return res.status(409).json({ error: 'Mapped cTrader account, environment or deposit currency could not be reverified.', code: 'CTRADER_MAPPING_EVIDENCE_UNAVAILABLE', executionEnabled: false });
      const symbol = typeof strategy.instrument === 'string' ? strategy.instrument.trim().toUpperCase() : '';
      if (!/^[A-Z0-9._/-]{2,32}$/.test(symbol)) return res.status(409).json({ error: 'Saved strategy instrument is invalid.', code: 'STRATEGY_INSTRUMENT_INVALID', executionEnabled: false });

      const mt5Positions = authGateway.store.getPositions().filter((item) => item.accountId === mt5Account.accountId);
      const mt5InventoryIdentity = () => sha256(JSON.stringify({
        account: authGateway.store.getAccounts().filter((item) => item.accountId === mt5Account.accountId && item.userId === session.userId),
        terminal: authGateway.store.getTerminals().filter((item) => item.terminalId === mt5Terminal.terminalId && item.userId === session.userId),
        positions: authGateway.store.getPositions().filter((item) => item.accountId === mt5Account.accountId).slice().sort((a, b) => String((a as any).positionId || (a as any).id || '').localeCompare(String((b as any).positionId || (b as any).id || ''))),
        orders: authGateway.store.getOrders().filter((item) => item.accountId === mt5Account.accountId).slice().sort((a, b) => String((a as any).orderId || (a as any).id || '').localeCompare(String((b as any).orderId || (b as any).id || ''))),
        symbols: authGateway.store.getSymbols().filter((item) => item.accountId === mt5Account.accountId).slice().sort((a, b) => String((a as any).symbol || '').localeCompare(String((b as any).symbol || '')))
      }));
      const initialSnapshotIdentity = {
        ownerUserId: session.userId, portfolioRef,
        mappingUpdatedAt: new Date(mapping.updated_at).toISOString(),
        strategyUpdatedAt: new Date(strategyRows[0].updated_at).toISOString(),
        ctraderConnectionCreatedAt: new Date(tokenRows[0].created_at).toISOString(),
        ctraderTokenUpdatedAt: new Date(tokenRows[0].updated_at).toISOString(),
        ctraderTokenExpiresAt: new Date(tokenRows[0].token_expires_at).toISOString(),
        mt5InventoryIdentity: mt5InventoryIdentity()
      };
      const initialOAuthContinuity = assessCrossBrokerSnapshotContinuity({
        initial: initialSnapshotIdentity, current: initialSnapshotIdentity, nowMs: Date.now()
      });
      if (!initialOAuthContinuity.ready) return res.status(409).json({
        error: initialOAuthContinuity.reason, code: 'CTRADER_OAUTH_SESSION_INVALID',
        readOnly: true, tradingEnabled: false, executionEnabled: false
      });
      const mt5Orders = authGateway.store.getOrders().filter((item) => item.accountId === mt5Account.accountId);
      const mt5Symbols = authGateway.store.getSymbols().filter((item) => item.accountId === mt5Account.accountId);
      const mt5HistoryRows = await database().unsafe('SELECT user_id, account_id, terminal_id, bucket_at, captured_at, currency, balance::text AS balance, equity::float8 AS equity, source, hash_version, previous_hash, record_hash FROM algonex_account_equity_history WHERE user_id = $1 AND account_id = $2 AND terminal_id = $3 ORDER BY captured_at DESC LIMIT 100000', [session.userId, mt5Account.accountId, mt5Terminal.terminalId]);
      const mt5CapturedAt = Date.parse(mt5Account.updatedAtUtc);
      const priorMt5Capital = mt5HistoryRows.find((row) => new Date(row.captured_at).getTime() < mt5CapturedAt) as Record<string, any> | undefined;
      const mt5CapitalCoherence = assessAccountEquityCapitalCoherence({
        current: { userId: session.userId, accountId: mt5Account.accountId, terminalId: mt5Terminal.terminalId, source: 'MT5_AUTHENTICATED', currency: mt5Account.currency, balance: Number(mt5Account.balance), equity: Number(mt5Account.equity), capturedAt: mt5CapturedAt },
        durable: priorMt5Capital ? { userId: String(priorMt5Capital.user_id), accountId: String(priorMt5Capital.account_id), terminalId: String(priorMt5Capital.terminal_id), source: String(priorMt5Capital.source), currency: String(priorMt5Capital.currency), balance: Number(priorMt5Capital.balance), equity: Number(priorMt5Capital.equity), capturedAt: new Date(priorMt5Capital.captured_at).toISOString() } : null,
        nowMs, minimumCapturedAt: mt5Terminal.registeredAtUtc, maxAgeMs: 60_000, maxDriftPercent: 0.25
      });
      const mt5EquityHistory = assessAccountEquityHistory({
        ownerUserId: session.userId, accountId: mt5Account.accountId, terminalId: mt5Terminal.terminalId,
        accountCurrency: mt5Account.currency, accountUpdatedAtUtc: mt5Account.updatedAtUtc,
        terminalRegisteredAtUtc: mt5Terminal.registeredAtUtc,
        snapshots: mt5HistoryRows.map((row) => ({ userId: row.user_id, accountId: row.account_id, terminalId: row.terminal_id, capturedAt: new Date(row.captured_at).toISOString(), currency: row.currency, equity: Number(row.equity), source: row.source })),
        integrity: verifyAccountEquityHistoryChain(mt5HistoryRows)
      });
      const mt5Risk = assessMt5PortfolioRiskPreflight({
        ownerUserId: session.userId, account: mt5Account, strategyRiskSettings: strategy.botSettings,
        positions: mt5Positions, orders: mt5Orders, symbols: mt5Symbols,
        capitalCoherence: mt5CapitalCoherence, equityHistory: mt5EquityHistory, nowMs
      });

      const ctraderRisk = await getCTraderForexPositionSize(accessToken, String(mapping.ctrader_account_id), environment, symbol,
        riskSettings.riskPercent, riskSettings.stopLossPips, Math.min(2, riskSettings.riskPercent * riskSettings.settings.maxOpenPositions)) as unknown as Record<string, any>;
      const ctraderCapital = ctraderRisk.accountCapital as Record<string, any>;
      const ctraderEquityRecord = buildCTraderAccountEquityHistoryRecord({
        ownerUserId: session.userId, accountId: String(mapping.ctrader_account_id), environment,
        currency: ctraderCapital.accountCurrency, balance: ctraderCapital.balance, equity: ctraderCapital.derivedEquity, capturedAt: ctraderCapital.capturedAt
      });
      if (!ctraderEquityRecord) return res.status(409).json({ error: 'Fresh cTrader capital failed durable-history validation.', code: 'CTRADER_CAPITAL_INVALID', executionEnabled: false });
      const persisted = await persistAccountEquityHistorySnapshot(database() as any, ctraderEquityRecord);
      if (!persisted.saved && !persisted.duplicate) throw new Error(persisted.reason || 'cTrader equity history append failed.');
      const ctraderHistoryRows = await database().unsafe('SELECT user_id, account_id, terminal_id, bucket_at, captured_at, currency, balance::text AS balance, equity::float8 AS equity, source, hash_version, previous_hash, record_hash FROM algonex_account_equity_history WHERE user_id = $1 AND account_id = $2 AND terminal_id = $3 ORDER BY captured_at DESC LIMIT 100000', [session.userId, String(mapping.ctrader_account_id), 'CTRADER_' + environment]);
      const priorCtraderCapital = ctraderHistoryRows.find((row) => new Date(row.captured_at).getTime() < Date.parse(ctraderEquityRecord.capturedAt)) as Record<string, any> | undefined;
      const ctraderCapitalCoherence = assessAccountEquityCapitalCoherence({
        current: { userId: session.userId, accountId: String(mapping.ctrader_account_id), terminalId: 'CTRADER_' + environment, source: 'CTRADER_OAUTH_AUTHENTICATED', currency: ctraderCapital.accountCurrency, balance: ctraderCapital.balance, equity: ctraderCapital.derivedEquity, capturedAt: ctraderCapital.capturedAt },
        durable: priorCtraderCapital ? { userId: String(priorCtraderCapital.user_id), accountId: String(priorCtraderCapital.account_id), terminalId: String(priorCtraderCapital.terminal_id), source: String(priorCtraderCapital.source), currency: String(priorCtraderCapital.currency), balance: Number(priorCtraderCapital.balance), equity: Number(priorCtraderCapital.equity), capturedAt: new Date(priorCtraderCapital.captured_at).toISOString() } : null,
        nowMs: Date.now(), minimumCapturedAt: new Date(tokenRows[0].created_at).toISOString(), maxAgeMs: 60_000, maxDriftPercent: 0.25
      });
      const ctraderEquityHistory = assessAccountEquityHistory({
        ownerUserId: session.userId, accountId: String(mapping.ctrader_account_id), terminalId: 'CTRADER_' + environment,
        accountCurrency: ctraderCapital.accountCurrency, accountUpdatedAtUtc: ctraderEquityRecord.capturedAt,
        terminalRegisteredAtUtc: new Date(tokenRows[0].created_at).toISOString(),
        snapshots: ctraderHistoryRows.map((row) => ({ userId: row.user_id, accountId: row.account_id, terminalId: row.terminal_id, capturedAt: new Date(row.captured_at).toISOString(), currency: row.currency, equity: Number(row.equity), source: row.source })),
        integrity: verifyAccountEquityHistoryChain(ctraderHistoryRows), source: 'CTRADER_OAUTH_AUTHENTICATED'
      });
      const quoteObservations = ctraderRisk.quoteSnapshot?.observations;
      const ctraderQuoteFreshness = Array.isArray(quoteObservations) && quoteObservations.length > 0
        ? assessCTraderPortfolioQuoteFreshness({ observations: quoteObservations, now: Date.now(), maxAgeMs: 15_000 })
        : null;
      const ctraderObservationValues = Array.isArray(quoteObservations)
        ? quoteObservations.map((item: any) => item?.observedAt).concat(ctraderCapital.capturedAt)
        : [ctraderCapital.capturedAt];
      const ctraderInventoryFreshness = assessCrossBrokerInventoryFreshness({
        observations: ctraderObservationValues, nowMs: Date.now(), maxAgeMs: 15_000, maxSkewMs: 5_000
      });
      const ctraderQuotesFresh = ctraderInventoryFreshness.ready &&
        (ctraderQuoteFreshness === null ? ctraderCapital.openPositionCount === 0 && ctraderCapital.pendingOrderCount === 0 : ctraderQuoteFreshness.ready);
      const ctraderRiskReady = Boolean(
        ctraderRisk.portfolioRisk?.ready === true && ctraderRisk.sizing?.ready === true &&
        ctraderCapitalCoherence.ready && ctraderEquityHistory.dailyLossVerified && ctraderEquityHistory.maxDrawdownVerified &&
        ctraderEquityHistory.dailyLossPercent !== null && ctraderEquityHistory.dailyLossPercent <= riskSettings.settings.dailyLossLimitPercent &&
        ctraderEquityHistory.observedMaxDrawdownPercent !== null && ctraderEquityHistory.observedMaxDrawdownPercent <= riskSettings.settings.maxDrawdownPercent &&
        ctraderQuotesFresh
      );
      const usedMt5Symbols = new Set((mt5Risk.currencyRiskExposures || []).map((item: any) => String(item.symbol || '').toUpperCase()));
      const usedMt5SymbolSpecs = mt5Symbols.filter((item) => usedMt5Symbols.has(String(item.symbol || '').toUpperCase()));
      const mt5ObservationValues: unknown[] = [
        mt5Account.updatedAtUtc,
        ...mt5Positions.map((item) => item.updatedAtUtc),
        ...mt5Orders.map((item) => item.updatedAtUtc),
        ...usedMt5SymbolSpecs.map((item) => item.tickTimeUtc)
      ];
      const mt5InventoryFreshness = assessCrossBrokerInventoryFreshness({
        observations: mt5ObservationValues, nowMs: Date.now(), maxAgeMs: 15_000, maxSkewMs: 5_000
      });
      const mt5SnapshotCapturedAtUtc = mt5InventoryFreshness.ready && mt5InventoryFreshness.oldestObservedAt !== null
        ? new Date(mt5InventoryFreshness.oldestObservedAt).toISOString()
        : mt5Account.updatedAtUtc;
      const combined = assessCrossBrokerCurrencyRiskConcentration({
        left: { provider: 'MT5', ownerUserId: session.userId, portfolioRef, accountId: mt5Account.accountId, accountCurrency: mt5Account.currency, capturedAtUtc: mt5SnapshotCapturedAtUtc, exposures: mt5Risk.currencyRiskExposures },
        right: { provider: 'CTRADER', ownerUserId: session.userId, portfolioRef, accountId: String(mapping.ctrader_account_id), accountCurrency: ctraderCapital.accountCurrency, capturedAtUtc: new Date(ctraderCapital.capturedAt).toISOString(), exposures: ctraderRisk.riskExposures },
        nowMs: Date.now(), maxAgeMs: 15_000, maxSnapshotSkewMs: 5_000
      });
      const mt5RiskReady = mt5Risk.portfolioRiskReady === true && mt5InventoryFreshness.ready;
      const unifiedReadiness = assessCrossBrokerPortfolioReadiness({
        combinedRisk: combined, mt5RiskReady, ctraderRiskReady
      });
      const ready = unifiedReadiness.ready;
      const blockers = unifiedReadiness.blockers;
      const [currentMappingRows, currentStrategyRows, currentTokenRows] = await Promise.all([
        database().unsafe('SELECT updated_at FROM algonex_cross_broker_portfolio_mappings WHERE user_id = $1 AND portfolio_ref = $2', [session.userId, portfolioRef]),
        database().unsafe('SELECT updated_at FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2', [session.userId, strategyId]),
        database().unsafe('SELECT created_at, updated_at, token_expires_at FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId])
      ]);
      if (currentMappingRows.length !== 1 || currentStrategyRows.length !== 1 || currentTokenRows.length !== 1) {
        return res.status(409).json({ error: 'A broker mapping, strategy or cTrader session changed during assessment; retry after refreshing.', code: 'CROSS_BROKER_SNAPSHOT_CHANGED', readOnly: true, tradingEnabled: false, executionEnabled: false });
      }
      const snapshotContinuity = assessCrossBrokerSnapshotContinuity({
        initial: initialSnapshotIdentity,
        nowMs: Date.now(),
        current: {
          ownerUserId: session.userId, portfolioRef,
          mappingUpdatedAt: new Date(currentMappingRows[0].updated_at).toISOString(),
          strategyUpdatedAt: new Date(currentStrategyRows[0].updated_at).toISOString(),
          ctraderConnectionCreatedAt: new Date(currentTokenRows[0].created_at).toISOString(),
          ctraderTokenUpdatedAt: new Date(currentTokenRows[0].updated_at).toISOString(),
          ctraderTokenExpiresAt: new Date(currentTokenRows[0].token_expires_at).toISOString(),
          mt5InventoryIdentity: mt5InventoryIdentity()
        }
      });
      if (!snapshotContinuity.ready) return res.status(409).json({ error: snapshotContinuity.reason, code: 'CROSS_BROKER_SNAPSHOT_CHANGED', readOnly: true, tradingEnabled: false, executionEnabled: false });
      const [finalMt5HistoryHeadRows, finalCTraderHistoryHeadRows] = await Promise.all([
        database().unsafe('SELECT COUNT(*)::text AS row_count, MAX(captured_at) AS latest_captured_at, (SELECT record_hash FROM algonex_account_equity_history h2 WHERE h2.user_id = h1.user_id AND h2.account_id = h1.account_id AND h2.terminal_id = h1.terminal_id ORDER BY captured_at DESC LIMIT 1) AS latest_record_hash FROM algonex_account_equity_history h1 WHERE user_id = $1 AND account_id = $2 AND terminal_id = $3', [session.userId, mt5Account.accountId, mt5Terminal.terminalId]),
        database().unsafe('SELECT COUNT(*)::text AS row_count, MAX(captured_at) AS latest_captured_at, (SELECT record_hash FROM algonex_account_equity_history h2 WHERE h2.user_id = h1.user_id AND h2.account_id = h1.account_id AND h2.terminal_id = h1.terminal_id ORDER BY captured_at DESC LIMIT 1) AS latest_record_hash FROM algonex_account_equity_history h1 WHERE user_id = $1 AND account_id = $2 AND terminal_id = $3', [session.userId, String(mapping.ctrader_account_id), 'CTRADER_' + environment])
      ]);
      const toHistoryHead = (rows: any[]) => ({
        rowCount: Number(rows[0]?.row_count),
        latestCapturedAt: rows[0]?.latest_captured_at ? new Date(rows[0].latest_captured_at).toISOString() : null,
        latestRecordHash: rows[0]?.latest_record_hash ?? null
      });
      const durableHistoryContinuity = assessDurableEquityHistoryContinuity({
        initial: {
          mt5: {
            rowCount: mt5HistoryRows.length >= 100000 ? -1 : mt5HistoryRows.length,
            latestCapturedAt: mt5HistoryRows[0]?.captured_at ? new Date(mt5HistoryRows[0].captured_at).toISOString() : null,
            latestRecordHash: mt5HistoryRows[0]?.record_hash ?? null
          },
          ctrader: {
            rowCount: ctraderHistoryRows.length >= 100000 ? -1 : ctraderHistoryRows.length,
            latestCapturedAt: ctraderHistoryRows[0]?.captured_at ? new Date(ctraderHistoryRows[0].captured_at).toISOString() : null,
            latestRecordHash: ctraderHistoryRows[0]?.record_hash ?? null
          }
        },
        current: { mt5: toHistoryHead(finalMt5HistoryHeadRows), ctrader: toHistoryHead(finalCTraderHistoryHeadRows) }
      });
      if (!durableHistoryContinuity.ready) return res.status(409).json({
        error: durableHistoryContinuity.reason, code: 'CROSS_BROKER_DURABLE_HISTORY_CHANGED',
        readOnly: true, tradingEnabled: false, executionEnabled: false
      });
      return res.json({
        portfolioRef, strategyId, accountCurrency: mapping.account_currency,
        combinedRisk: { ...combined, tradingReady: false, executionEnabled: false },
        brokerReadiness: {
          MT5: { ready: mt5RiskReady, inventoryFreshness: mt5InventoryFreshness, portfolioRisk: mt5Risk, capitalCoherence: mt5CapitalCoherence, equityHistory: mt5EquityHistory },
          CTRADER: { ready: ctraderRiskReady, inventoryFreshness: { ...ctraderInventoryFreshness, quotes: ctraderQuoteFreshness }, portfolioRisk: ctraderRisk, capitalCoherence: ctraderCapitalCoherence, equityHistory: ctraderEquityHistory }
        },
        ...unifiedReadiness,
      });
    } catch {
      return res.status(503).json({ error: 'Combined portfolio-risk assessment could not be completed safely.', code: 'CROSS_BROKER_RISK_ASSESSMENT_FAILED', readOnly: true, tradingEnabled: false, executionEnabled: false });
    }
  });

  router.post('/market/symbols', requireWorkspaceUser, async (req, res) => {
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
      const environment = req.body?.environment === 'REAL' ? 'REAL' : req.body?.environment === 'DEMO' ? 'DEMO' : '';
      if (!accountId || !environment) return res.status(400).json({ error: 'Select a cTrader environment and account first.', code: 'MARKET_ACCOUNT_REQUIRED' });
      const rows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (rows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting symbols.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const symbols = await listCTraderSymbols(accessToken, accountId, environment);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ environment, symbols, tradingEnabled: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown cTrader symbol-list error';
      console.error('[cTrader] instrument list request failed', { environment: req.body?.environment, message });
      const safeMessage = /not an authorized (DEMO|REAL)|invalid/i.test(message)
        ? message
        : message.startsWith('cTrader Open API error:')
          ? message
          : message.includes('timed out')
            ? 'cTrader did not respond to the instrument request before the timeout. Retry in a moment.'
            : 'Could not load instruments from cTrader. Check the selected account authorization and retry.';
      return res.status(503).json({ error: safeMessage, code: 'CTRADER_SYMBOLS_UNAVAILABLE' });
    }
  });

  router.post('/market/forex-position-size', requireWorkspaceUser, async (req, res) => {
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
      const environment = req.body?.environment === 'REAL' ? 'REAL' : req.body?.environment === 'DEMO' ? 'DEMO' : '';
      const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim() : '';
      const riskPercent = typeof req.body?.riskPercent === 'number' ? req.body.riskPercent : NaN;
      const stopLossPips = typeof req.body?.stopLossPips === 'number' ? req.body.stopLossPips : NaN;
      const maxPortfolioRiskPercent = typeof req.body?.maxPortfolioRiskPercent === 'number' ? req.body.maxPortfolioRiskPercent : NaN;
      if (!/^\d{1,24}$/.test(accountId) || !Number.isSafeInteger(Number(accountId)) || !environment ||
          !/^[A-Za-z0-9._/-]{2,32}$/.test(symbol) || !Number.isFinite(riskPercent) ||
          !Number.isFinite(stopLossPips) || !Number.isFinite(maxPortfolioRiskPercent) || riskPercent <= 0 || riskPercent > 2 || stopLossPips <= 0 || maxPortfolioRiskPercent <= 0 || maxPortfolioRiskPercent > 5) {
        return res.status(400).json({ error: 'Provide a valid account, environment, symbol, risk percentage up to 2%, stop-loss distance in pips, and portfolio risk cap (0–5%).', code: 'FOREX_POSITION_SIZE_PARAMS_INVALID' });
      }
      const rows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (rows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting position sizing.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const result = await getCTraderForexPositionSize(accessToken, accountId, environment, symbol, riskPercent, stopLossPips, maxPortfolioRiskPercent);
      res.setHeader('Cache-Control', 'no-store');
      return res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not calculate Forex position size.';
      const safeMessage = message.startsWith('cTrader Open API error:') || message.includes('timed out') ||
        message.includes('unresolved') || message.includes('not authorized') || message.includes('not available')
        ? message
        : 'Could not calculate a conservative lot size from the selected broker account and symbol.';
      return res.status(503).json({ error: safeMessage, code: 'CTRADER_FOREX_POSITION_SIZE_UNAVAILABLE', tradingEnabled: false, backtestingEnabled: false });
    }
  });

  router.post('/market/forex-pip-value', requireWorkspaceUser, async (req, res) => {
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
      const environment = req.body?.environment === 'REAL' ? 'REAL' : req.body?.environment === 'DEMO' ? 'DEMO' : '';
      const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim() : '';
      if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Za-z0-9._/-]{2,32}$/.test(symbol)) {
        return res.status(400).json({ error: 'Select a cTrader account, environment and valid symbol.', code: 'FOREX_VALUATION_PARAMS_REQUIRED' });
      }
      const rows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (rows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting Forex valuation.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const result = await getCTraderForexPipValue(accessToken, accountId, environment, symbol);
      res.setHeader('Cache-Control', 'no-store');
      return res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not calculate Forex pip value.';
      const safeMessage = message.startsWith('cTrader Open API error:') ||
        message.includes('timed out') || message.includes('ambiguous') ||
        message.includes('unresolved') || message.includes('not available')
        ? message
        : 'Could not calculate pip value from verified broker metadata and a fresh conversion quote.';
      return res.status(503).json({ error: safeMessage, code: 'CTRADER_FOREX_VALUATION_UNAVAILABLE', tradingEnabled: false, backtestingEnabled: false });
    }
  });

  router.post('/market/conversion-quote', requireWorkspaceUser, async (req, res) => {
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
      const environment = req.body?.environment === 'REAL' ? 'REAL' : req.body?.environment === 'DEMO' ? 'DEMO' : '';
      const fromCurrency = typeof req.body?.fromCurrency === 'string' ? req.body.fromCurrency.trim().toUpperCase() : '';
      const toCurrency = typeof req.body?.toCurrency === 'string' ? req.body.toCurrency.trim().toUpperCase() : '';
      if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Z]{3}$/.test(fromCurrency) || !/^[A-Z]{3}$/.test(toCurrency) || fromCurrency === toCurrency) {
        return res.status(400).json({ error: 'Select an account and two distinct valid currencies.', code: 'CONVERSION_PARAMS_REQUIRED' });
      }
      const rows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (rows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting a conversion quote.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const quote = await getCTraderCurrencyConversionQuote(accessToken, accountId, environment, fromCurrency, toCurrency);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ quote, tradingEnabled: false, backtestingEnabled: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not retrieve a conversion quote.';
      const safeMessage = message.includes('timed out') || message.includes('ambiguous') || message.includes('No exact broker-listed')
        ? message
        : message.startsWith('cTrader Open API error:')
          ? message
          : 'Could not retrieve a fresh broker conversion quote. Verify the account and available Forex symbols.';
      return res.status(503).json({ error: safeMessage, code: 'CTRADER_CONVERSION_QUOTE_UNAVAILABLE' });
    }
  });

  router.post('/market/open-positions', requireWorkspaceUser, async (req, res) => {
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
      const environment = req.body?.environment === 'REAL' ? 'REAL' : req.body?.environment === 'DEMO' ? 'DEMO' : '';
      if (!/^\d{1,24}$/.test(accountId) || !environment) return res.status(400).json({ error: 'Select a valid cTrader account and environment.', code: 'CTRADER_POSITIONS_PARAMS_INVALID' });
      const rows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (rows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting open positions.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const result = await getCTraderOpenPositions(accessToken, accountId, environment);
      res.setHeader('Cache-Control', 'no-store');
      return res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not retrieve broker open positions.';
      const safeMessage = message.startsWith('cTrader Open API error:') || message.includes('timed out') || message.includes('authorized')
        ? message : 'Could not retrieve verified open positions from the selected cTrader account.';
      return res.status(503).json({ error: safeMessage, code: 'CTRADER_POSITIONS_UNAVAILABLE', tradingEnabled: false, backtestingEnabled: false });
    }
  });

  router.post('/market/snapshot', requireWorkspaceUser, async (req, res) => {
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
      const environment = req.body?.environment === 'REAL' ? 'REAL' : req.body?.environment === 'DEMO' ? 'DEMO' : '';
      const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol : '';
      const timeframe = typeof req.body?.timeframe === 'string' ? req.body.timeframe : '';
      const beforeTimestamp = Number.isFinite(Number(req.body?.beforeTimestamp)) ? Number(req.body.beforeTimestamp) : undefined;
      if (!accountId || !environment || !symbol || !timeframe) return res.status(400).json({ error: 'Environment, account, symbol and timeframe are required.', code: 'MARKET_PARAMS_REQUIRED' });
      const rows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (rows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting market data.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      if (beforeTimestamp !== undefined && (!Number.isSafeInteger(beforeTimestamp) || beforeTimestamp <= 0 || beforeTimestamp > Date.now())) return res.status(400).json({ error: 'Invalid history cursor.', code: 'MARKET_HISTORY_CURSOR_INVALID' });
      const cacheKey = `${session.userId}:${accountId}:${environment}:${symbol}:${timeframe}:${beforeTimestamp || 'latest'}`;
      const cached = marketSnapshotCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.setHeader('Cache-Control', 'private, max-age=2');
        return res.json(cached.value);
      }
      const snapshot = await getCTraderMarketData(accessToken, accountId, symbol, timeframe, environment, 500, beforeTimestamp);
      for (const [key, value] of marketSnapshotCache) if (value.expiresAt <= Date.now()) marketSnapshotCache.delete(key);
      marketSnapshotCache.set(cacheKey, { expiresAt: Date.now() + 3_000, value: snapshot });
      res.setHeader('Cache-Control', 'private, max-age=2');
      return res.json(snapshot);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not retrieve cTrader DEMO market data.';
      const safeMessage = /not an authorized (DEMO|REAL)|not available|unsupported|invalid|no historical candles/i.test(message)
        || message.startsWith('cTrader Open API error:')
        || message.toLowerCase().includes('timed out')
        ? message
        : 'Could not retrieve cTrader market data. Check token validity and selected account environment.';
      return res.status(503).json({ error: safeMessage, code: 'CTRADER_MARKET_DATA_UNAVAILABLE' });
    }
  });


  router.post('/research/market-structure', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
      const environment = req.body?.environment === 'REAL' ? 'REAL' : req.body?.environment === 'DEMO' ? 'DEMO' : '';
      const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim().toUpperCase() : '';
      const timeframe = typeof req.body?.timeframe === 'string' ? req.body.timeframe : '';
      if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Z0-9._/-]{2,32}$/.test(symbol) ||
          !['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'].includes(timeframe)) {
        return res.status(400).json({ error: 'Select a valid authorized cTrader account, symbol and timeframe.', code: 'MARKET_RESEARCH_PARAMS_INVALID' });
      }
      const rows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (rows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before running broker-backed market research.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const marketData = await getCTraderMarketData(accessToken, accountId, symbol, timeframe, environment, 500);
      if (marketData.source !== 'cTrader Open API' || marketData.environment !== environment ||
          marketData.symbol !== symbol || marketData.timeframe !== timeframe) {
        return res.status(409).json({ error: 'Broker market data did not match the requested account selection.', code: 'MARKET_RESEARCH_SOURCE_MISMATCH' });
      }
      const candles = marketData.candles.map((candle) => ({
        time: candle.time, open: candle.open, high: candle.high, low: candle.low,
        close: candle.close, volume: candle.volume
      }));
      const report = analyzeMarketStructure(candles);
      return res.json({
        report,
        source: {
          provider: marketData.source, symbol: marketData.symbol, timeframe: marketData.timeframe,
          environment: marketData.environment, brokerName: marketData.brokerName,
          receivedAt: marketData.receivedAt, candleCount: candles.length,
          historyComplete: marketData.historyComplete,
          volumeMeaning: marketData.candleIntegrity?.volumeMeaning || 'BROKER_TICK_VOLUME'
        },
        readOnly: true, backtestingEnabled: false, executionEnabled: false
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Broker-backed market research is unavailable.';
      const safeMessage = message.startsWith('cTrader Open API error:') ||
        /not authorized|not available|unsupported|invalid|timed out|historical|between 12 and 10,000/i.test(message)
        ? message : 'Could not run research on verified cTrader market data.';
      return res.status(503).json({ error: safeMessage, code: 'MARKET_RESEARCH_UNAVAILABLE', readOnly: true, executionEnabled: false });
    }
  });

  router.post('/bots/preflight', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
    if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required for bot preflight.', code: 'OWNER_REQUIRED', executionEnabled: false });
    try {
      await ensureSchema();
      const body = req.body || {};
      const accountId = typeof body.accountId === 'string' ? body.accountId : '';
      const environment = body.environment === 'DEMO' ? 'DEMO' : body.environment === 'REAL' ? 'REAL' : '';
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      const timeframe = typeof body.timeframe === 'string' ? body.timeframe : '';
      const strategyId = typeof body.strategyId === 'string' ? body.strategyId : '';
      const snapshotId = typeof body.snapshotId === 'string' ? body.snapshotId : '';
      if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Z0-9._/-]{2,32}$/.test(symbol) ||
          !['M1','M5','M15','M30','H1','H4','D1','W1'].includes(timeframe) ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(strategyId) || !/^[a-f0-9]{64}$/.test(snapshotId)) {
        return res.status(400).json({ error: 'Provide a valid account, environment, symbol, timeframe, strategy and approved snapshot.', code: 'BOT_PREFLIGHT_PARAMS_INVALID', executionEnabled: false });
      }
      const [snapshotRows, strategyRows, tokenRows] = await Promise.all([
        database().unsafe('SELECT payload FROM algonex_strategy_snapshots WHERE user_id = $1 AND strategy_id = $2 AND snapshot_id = $3', [session.userId, strategyId, snapshotId]),
        database().unsafe('SELECT payload FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2', [session.userId, strategyId]),
        database().unsafe('SELECT access_token_encrypted, created_at FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId])
      ]);
      if (snapshotRows.length !== 1 || strategyRows.length !== 1) return res.status(404).json({ error: 'The exact approved snapshot and current strategy must exist in this Owner workspace.', code: 'STRATEGY_SNAPSHOT_NOT_FOUND', executionEnabled: false });
      if (tokenRows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before bot preflight.', code: 'CTRADER_NOT_CONNECTED', executionEnabled: false });
      const snapshot = snapshotRows[0].payload;
      const currentStrategy = strategyRows[0].payload;
      const binding = validateApprovedBacktestBinding({ ownerUserId: session.userId, strategyId, snapshotId, snapshot, currentStrategy });
      if (!binding.ready) return res.status(409).json({ error: 'Approved snapshot does not match the exact current strategy.', code: 'APPROVED_SNAPSHOT_BINDING_FAILED', details: binding.errors, readOnly: true, executionEnabled: false });
      const approvedStrategy = (snapshot as any).strategy;
      const approvedTimeframe = approvedStrategy?.botSettings?.executionTimeframe || approvedStrategy?.timeframe;
      if (String(approvedStrategy?.instrument || '').trim().toUpperCase() !== symbol || approvedTimeframe !== timeframe) {
        return res.status(409).json({ error: 'Account symbol and timeframe must match the approved strategy.', code: 'STRATEGY_MARKET_SELECTION_MISMATCH', readOnly: true, executionEnabled: false });
      }
      const accessToken = decryptSecret(String((tokenRows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const accounts = await discoverCTraderAccounts(accessToken);
      const account = accounts.accounts.find(item => String(item.accountId) === accountId && item.environment === environment);
      if (!account) return res.status(409).json({ error: 'The selected cTrader account was not freshly verified in the requested environment.', code: 'CTRADER_ACCOUNT_NOT_VERIFIED', readOnly: true, executionEnabled: false });
      const [marketData, symbols] = await Promise.all([
        getCTraderMarketData(accessToken, accountId, symbol, timeframe, environment, 500),
        listCTraderSymbols(accessToken, accountId, environment, true)
      ]);
      const symbolRecord = symbols.find((item: any) => String(item.name || '').trim().toUpperCase() === symbol);
      const integrity = marketData.candleIntegrity;
      const historyReady = marketData.source === 'cTrader Open API' && marketData.environment === environment &&
        marketData.symbol === symbol && marketData.timeframe === timeframe && marketData.historyComplete === true &&
        Boolean(integrity) && integrity.invalidTimestamps === 0 && integrity.invalidOhlc === 0 &&
        integrity.invalidVolumes === 0 && integrity.duplicateTimestamps === 0 && integrity.outOfOrder === 0 && integrity.completedCandles >= 2;
      let quote: { bid: number; ask: number; observedAt: number; bidObservedAt: number; askObservedAt: number } | null = null;
      try {
        quote = await getCTraderSymbolSpotQuote(accessToken, accountId, environment, symbol, 8000);
      } catch {
        // A missing or stale live quote is a readiness blocker, not an execution fallback.
        quote = null;
      }
      const riskSettings = validateStrategyRiskSettings((currentStrategy as any)?.botSettings);
      const maxOpenPositions = riskSettings.ready ? riskSettings.settings.maxOpenPositions : 0;
      let portfolioRisk: Record<string, unknown> | null = null;
      let portfolioRiskError: string | null = null;
      if (riskSettings.ready) {
        try {
          // Read-only broker sizing validates conservative capital, verified open-position
          // stop risk, pending-order inventory, valuation quotes and the portfolio cap.
          // The cap is derived conservatively from configured per-trade risk × max positions,
          // bounded by the existing 5% portfolio-risk ceiling.
          portfolioRisk = await getCTraderForexPositionSize(
            accessToken, accountId, environment, symbol,
            riskSettings.riskPercent, riskSettings.stopLossPips,
            Math.min(5, riskSettings.riskPercent * maxOpenPositions)
          ) as unknown as Record<string, unknown>;
        } catch (error) {
          portfolioRiskError = error instanceof Error ? error.message : 'Portfolio risk verification failed.';
        }
      } else {
        portfolioRiskError = 'Strategy risk settings are invalid: ' + riskSettings.errors.join(', ');
      }
      let equityHistory: ReturnType<typeof assessAccountEquityHistory> | null = null;
      let equityHistoryError: string | null = null;
      let capitalCoherence: ReturnType<typeof assessAccountEquityCapitalCoherence> | null = null;
      const accountCapital = (portfolioRisk as any)?.accountCapital;
      if (portfolioRisk && accountCapital && Number.isSafeInteger(accountCapital.capturedAt)) {
        const equityRecord = buildCTraderAccountEquityHistoryRecord({
          ownerUserId: session.userId,
          accountId,
          environment,
          currency: accountCapital.accountCurrency,
          balance: accountCapital.balance,
          equity: accountCapital.derivedEquity,
          capturedAt: accountCapital.capturedAt
        });
        if (equityRecord) {
          const persisted = await persistAccountEquityHistorySnapshot(database() as any, equityRecord);
          if (!persisted.saved && !persisted.duplicate) throw new Error(persisted.reason || 'cTrader equity history append failed.');
          const historyRows = await database().unsafe(
            `SELECT user_id, account_id, terminal_id, bucket_at, captured_at, currency,
                    balance::text AS balance, equity::float8 AS equity, source,
                    hash_version, previous_hash, record_hash
             FROM algonex_account_equity_history
             WHERE user_id = $1 AND account_id = $2 AND terminal_id = $3
             ORDER BY captured_at DESC
             LIMIT 100000`,
            [session.userId, accountId, 'CTRADER_' + environment]
          );
          // Compare against the prior persisted observation, not the row just appended
          // from this same request; otherwise the live-vs-durable check would be tautological.
          const priorDurableCapital = historyRows.find((row) =>
            new Date(row.captured_at).getTime() < Date.parse(equityRecord.capturedAt)
          ) as Record<string, any> | undefined;
          capitalCoherence = assessAccountEquityCapitalCoherence({
            current: {
              userId: session.userId, accountId, terminalId: 'CTRADER_' + environment,
              source: 'CTRADER_OAUTH_AUTHENTICATED', currency: accountCapital.accountCurrency,
              balance: accountCapital.balance, equity: accountCapital.derivedEquity,
              capturedAt: accountCapital.capturedAt
            },
            durable: priorDurableCapital ? {
              userId: String(priorDurableCapital.user_id), accountId: String(priorDurableCapital.account_id),
              terminalId: String(priorDurableCapital.terminal_id), source: String(priorDurableCapital.source),
              currency: String(priorDurableCapital.currency), balance: Number(priorDurableCapital.balance),
              equity: Number(priorDurableCapital.equity), capturedAt: new Date(priorDurableCapital.captured_at).toISOString()
            } : null,
            nowMs: Date.now(), minimumCapturedAt: new Date(tokenRows[0].created_at).toISOString(), maxAgeMs: 60_000, maxDriftPercent: 0.25
          });
          equityHistory = assessAccountEquityHistory({
            ownerUserId: session.userId,
            accountId,
            terminalId: 'CTRADER_' + environment,
            accountCurrency: accountCapital.accountCurrency,
            accountUpdatedAtUtc: equityRecord.capturedAt,
            terminalRegisteredAtUtc: new Date(tokenRows[0].created_at).toISOString(),
            snapshots: historyRows.map((row) => ({
              userId: row.user_id, accountId: row.account_id, terminalId: row.terminal_id,
              capturedAt: new Date(row.captured_at).toISOString(), currency: row.currency,
              equity: Number(row.equity), source: row.source
            })),
            integrity: verifyAccountEquityHistoryChain(historyRows),
            source: 'CTRADER_OAUTH_AUTHENTICATED'
          });
        } else {
          equityHistoryError = 'The cTrader account capital snapshot failed durable history validation.';
        }
      } else {
        equityHistoryError = 'Fresh authenticated cTrader account capital is unavailable.';
      }
      const dailyLossWithinLimit = Boolean(capitalCoherence?.ready === true && equityHistory?.dailyLossVerified && riskSettings.ready &&
        equityHistory.dailyLossPercent !== null && equityHistory.dailyLossPercent <= riskSettings.settings.dailyLossLimitPercent);
      const maxDrawdownWithinLimit = Boolean(equityHistory?.maxDrawdownVerified && riskSettings.ready &&
        equityHistory.observedMaxDrawdownPercent !== null && equityHistory.observedMaxDrawdownPercent <= riskSettings.settings.maxDrawdownPercent);
      // The quote may have aged during the subsequent portfolio and equity-history requests.
      // Re-check both sides at the actual readiness decision, not only when the stream first returns.
      const quoteFreshness = quote ? assessCTraderSpotQuoteFreshness({
        bidTimestamp: quote.bidObservedAt, askTimestamp: quote.askObservedAt,
        now: Date.now(), maxAgeMs: 15_000, maxSkewMs: 2_000
      }) : null;
      const quoteFresh = quoteFreshness?.ready === true;
      // Existing-position quotes can also age while durable equity history is being verified.
      // Recheck every bid, ask and conversion quote used by portfolio risk at this final decision.
      const portfolioQuoteSnapshot = (portfolioRisk as any)?.quoteSnapshot;
      const portfolioQuoteObservations = portfolioQuoteSnapshot?.observations;
      const portfolioQuoteFreshness = Array.isArray(portfolioQuoteObservations) && portfolioQuoteObservations.length > 0
        ? assessCTraderPortfolioQuoteFreshness({ observations: portfolioQuoteObservations, now: Date.now(), maxAgeMs: 15_000 })
        : null;
      const portfolioQuotesFresh = Array.isArray(portfolioQuoteObservations)
        ? portfolioQuoteObservations.length === 0 || portfolioQuoteFreshness?.ready === true
        : accountCapital?.openPositionCount === 0 && portfolioQuoteSnapshot === null;
      const positionSlotCapacity = assessCTraderOpenSlotCapacity({
        openPositionCount: accountCapital?.openPositionCount,
        pendingOrderCount: accountCapital?.pendingOrderCount,
        maxOpenPositions
      });
      const portfolioRiskReady = Boolean(quoteFresh && portfolioQuotesFresh && portfolioRisk && (portfolioRisk as any).portfolioRisk?.ready === true &&
        (portfolioRisk as any).sizing?.ready === true && positionSlotCapacity.ready &&
        dailyLossWithinLimit && maxDrawdownWithinLimit);
      const equityHistoryBlockers = equityHistory
        ? [...equityHistory.blockers,
            ...(capitalCoherence?.ready ? [] : [capitalCoherence?.reason || 'Live and durable account capital could not be reconciled.']),
            ...(equityHistory.dailyLossVerified && !dailyLossWithinLimit ? ['Observed current UTC-day equity loss exceeds the configured daily loss limit.'] : []),
            ...(equityHistory.maxDrawdownVerified && !maxDrawdownWithinLimit ? ['Observed drawdown since cTrader OAuth connection exceeds the configured maximum drawdown limit.'] : [])]
        : [equityHistoryError || 'Durable cTrader equity history is unavailable.'];
      const result = assessStrategyBotReadiness({
        strategy: currentStrategy as Record<string, unknown>, ownerUserId: session.userId, snapshotId,
        approvedSnapshot: snapshot,
        broker: {
          accountConnected: true,
          accountFresh: accounts.environmentErrors?.[environment] === null,
          symbolMapped: Boolean(symbolRecord?.symbolId && marketData.symbolId === Number(symbolRecord.symbolId)),
          // The forced symbol-list request above bypasses cached metadata and refreshes it from cTrader.
          symbolMetadataFresh: Boolean(symbolRecord?.symbolId),
          quoteFresh,
          historyReady,
          portfolioRiskReady
        },
        worker: { workerEnabled: false }
      });
      return res.json({
        ...result,
        source: { provider: marketData.source, brokerName: marketData.brokerName, accountId, environment, symbol, symbolId: marketData.symbolId, timeframe, receivedAt: marketData.receivedAt, candleCount: marketData.candles.length, historyComplete: marketData.historyComplete },
        quote: quote ? { bid: quote.bid, ask: quote.ask, observedAt: quote.observedAt, receivedAt: new Date(quote.observedAt).toISOString(), bidObservedAt: quote.bidObservedAt, askObservedAt: quote.askObservedAt, freshAtReadiness: quoteFresh, freshnessReason: quoteFreshness?.ready ? null : (quoteFreshness?.reason || 'A current broker quote is unavailable.') } : null,
        portfolioRiskQuoteFreshness: { ready: portfolioQuotesFresh, reason: portfolioQuoteFreshness?.ready ? null : (portfolioQuoteFreshness?.reason || (portfolioQuotesFresh ? null : 'Existing-position quote observations are unavailable for final readiness verification.')) },
        positionSlotCapacity,
        portfolioRisk: portfolioRisk ? { ready: portfolioRiskReady, accountCapital: portfolioRisk.accountCapital, capitalCoherence, sizing: portfolioRisk.sizing, portfolioRisk: portfolioRisk.portfolioRisk, quoteSnapshot: portfolioRisk.quoteSnapshot, equityHistory: equityHistory ? { dailyLossVerified: equityHistory.dailyLossVerified, dailyLossPercent: equityHistory.dailyLossPercent, maxDrawdownVerified: equityHistory.maxDrawdownVerified, observedMaxDrawdownPercent: equityHistory.observedMaxDrawdownPercent, snapshotCount: equityHistory.snapshotCount, maxObservedGapMs: equityHistory.maxObservedGapMs, hashChainIntegrity: equityHistory.hashChainIntegrity, hashChainVerifiedRows: equityHistory.hashChainVerifiedRows, hashChainLegacyRows: equityHistory.hashChainLegacyRows, hashChainInvalidRows: equityHistory.hashChainInvalidRows, scope: 'since cTrader OAuth connection creation', source: equityHistory.source, blockers: equityHistoryBlockers } : { dailyLossVerified: false, maxDrawdownVerified: false, blockers: equityHistoryBlockers }, blockers: [...(Array.isArray((portfolioRisk as any).portfolioRisk?.blockers) ? (portfolioRisk as any).portfolioRisk.blockers : []), ...equityHistoryBlockers], readOnly: true } : { ready: false, reason: portfolioRiskError || equityHistoryError || 'Portfolio risk could not be verified.', equityHistory: { dailyLossVerified: false, maxDrawdownVerified: false, blockers: equityHistoryBlockers }, readOnly: true },
        readOnly: true, workerRuntimeEnabled: false, jobStagingEnabled: false, schedulerEnabled: false, backtestingEnabled: false, executionEnabled: false
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Bot preflight is unavailable.';
      const safeMessage = message.startsWith('cTrader Open API error:') || /not authorized|not available|unsupported|invalid|timed out/i.test(message)
        ? message : 'Could not verify the approved strategy against current cTrader account and market data.';
      return res.status(503).json({ error: safeMessage, code: 'BOT_PREFLIGHT_UNAVAILABLE', readOnly: true, workerRuntimeEnabled: false, executionEnabled: false });
    }
  });

  router.post('/bots/signal-preview', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
    if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required for approved strategy signal previews.', code: 'OWNER_REQUIRED', executionEnabled: false });
    try {
      await ensureSchema();
      const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
      const environment = req.body?.environment === 'REAL' ? 'REAL' : req.body?.environment === 'DEMO' ? 'DEMO' : '';
      const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim().toUpperCase() : '';
      const timeframe = typeof req.body?.timeframe === 'string' ? req.body.timeframe : '';
      const strategyId = typeof req.body?.strategyId === 'string' ? req.body.strategyId : '';
      const snapshotId = typeof req.body?.snapshotId === 'string' ? req.body.snapshotId : '';
      if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Z0-9._/-]{2,32}$/.test(symbol) ||
          !['M1','M5','M15','M30','H1','H4','D1','W1'].includes(timeframe) ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(strategyId) || !/^[a-f0-9]{64}$/.test(snapshotId)) {
        return res.status(400).json({ error: 'Provide a valid account, environment, symbol, timeframe, strategy ID and exact approved snapshot ID.', code: 'SIGNAL_PREVIEW_PARAMS_INVALID', executionEnabled: false });
      }
      const [snapshotRows, strategyRows, tokenRows] = await Promise.all([
        database().unsafe('SELECT payload FROM algonex_strategy_snapshots WHERE user_id = $1 AND strategy_id = $2 AND snapshot_id = $3', [session.userId, strategyId, snapshotId]),
        database().unsafe('SELECT payload FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2', [session.userId, strategyId]),
        database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId])
      ]);
      if (snapshotRows.length !== 1) return res.status(404).json({ error: 'The exact approved strategy snapshot was not found in this Owner workspace.', code: 'STRATEGY_SNAPSHOT_NOT_FOUND', executionEnabled: false });
      if (strategyRows.length !== 1) return res.status(404).json({ error: 'The current saved strategy was not found in this Owner workspace.', code: 'CURRENT_STRATEGY_NOT_FOUND', executionEnabled: false });
      if (tokenRows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting a broker-backed signal preview.', code: 'CTRADER_NOT_CONNECTED', executionEnabled: false });
      const snapshot = snapshotRows[0].payload;
      const currentStrategy = strategyRows[0].payload;
      const binding = validateApprovedBacktestBinding({ ownerUserId: session.userId, strategyId, snapshotId, snapshot, currentStrategy });
      if (!binding.ready) return res.status(409).json({ error: 'Approved strategy snapshot does not match the exact current saved strategy.', code: 'APPROVED_SNAPSHOT_BINDING_FAILED', details: binding.errors, readOnly: true, executionEnabled: false });
      const approvedStrategy = (snapshot as any).strategy;
      const configuredTimeframe = approvedStrategy?.botSettings?.executionTimeframe || approvedStrategy?.timeframe;
      if (String(approvedStrategy?.instrument || '').trim().toUpperCase() !== symbol || configuredTimeframe !== timeframe) {
        return res.status(409).json({ error: 'Selected symbol and timeframe must exactly match the approved strategy and its saved bot configuration.', code: 'STRATEGY_MARKET_SELECTION_MISMATCH', readOnly: true, executionEnabled: false });
      }
      const accessToken = decryptSecret(String((tokenRows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const marketData = await getCTraderMarketData(accessToken, accountId, symbol, timeframe, environment, 500);
      if (marketData.source !== 'cTrader Open API' || marketData.environment !== environment ||
          marketData.symbol !== symbol || marketData.timeframe !== timeframe) {
        return res.status(409).json({ error: 'Broker market data did not match the requested account selection.', code: 'SIGNAL_PREVIEW_SOURCE_MISMATCH', readOnly: true, executionEnabled: false });
      }
      const candleIntegrity = marketData.candleIntegrity;
      if (!candleIntegrity || candleIntegrity.invalidTimestamps > 0 || candleIntegrity.invalidOhlc > 0 ||
          candleIntegrity.duplicateTimestamps > 0 || candleIntegrity.outOfOrder > 0 || candleIntegrity.completedCandles < 2) {
        return res.status(422).json({
          error: 'Raw broker candle integrity checks failed. No signal was evaluated.',
          code: 'SIGNAL_PREVIEW_CANDLE_INTEGRITY_FAILED',
          candleIntegrity,
          readOnly: true, backtestingEnabled: false, executionEnabled: false
        });
      }
      const preview = previewApprovedStrategySignal({
        ownerUserId: session.userId, strategyId, snapshotId, snapshot, currentStrategy,
        timeframe, nowMs: Date.now(),
        candles: marketData.candles.map(candle => ({ time: candle.time, open: candle.open, high: candle.high, low: candle.low, close: candle.close }))
      });
      return res.status(preview.ready ? 200 : 422).json({
        preview,
        source: { provider: marketData.source, brokerName: marketData.brokerName, environment: marketData.environment,
          accountId, symbol: marketData.symbol, timeframe: marketData.timeframe,
          receivedAt: marketData.receivedAt, receivedCandleCount: marketData.candles.length,
          historyComplete: marketData.historyComplete },
        readOnly: true, backtestingEnabled: false, executionEnabled: false
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Strategy signal preview is unavailable.';
      const safeMessage = message.startsWith('cTrader Open API error:') ||
        /not authorized|not available|unsupported|invalid|timed out/i.test(message)
        ? message : 'Could not evaluate the approved strategy against verified broker candles.';
      return res.status(503).json({ error: safeMessage, code: 'SIGNAL_PREVIEW_UNAVAILABLE', readOnly: true, backtestingEnabled: false, executionEnabled: false });
    }
  });

  router.post('/market/historical-spread', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
    if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required to inspect historical broker spreads.' });
    const body = req.body || {};
    const accountId = typeof body.accountId === 'string' ? body.accountId : '';
    const environment = body.environment === 'REAL' ? 'REAL' : body.environment === 'DEMO' ? 'DEMO' : '';
    const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
    const fromTimestamp = Number(body.fromTimestamp);
    const toTimestamp = Number(body.toTimestamp);
    if (!/^\d{1,24}$/.test(accountId) || !Number.isSafeInteger(Number(accountId)) || !environment || !/^[A-Z0-9._/-]{2,32}$/.test(symbol)
      || !Number.isSafeInteger(fromTimestamp) || !Number.isSafeInteger(toTimestamp)
      || fromTimestamp < 0 || toTimestamp <= fromTimestamp || toTimestamp > Date.now()
      || toTimestamp - fromTimestamp > 180 * 24 * 60 * 60 * 1000) {
      return res.status(400).json({ error: 'A valid broker account, environment, symbol and historical range of up to 180 days ending no later than now are required.', code: 'HISTORICAL_SPREAD_PARAMS_INVALID' });
    }
    try {
      await ensureSchema();
      const tokenRows = await database().unsafe(
        'SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1',
        [session.userId]
      );
      if (tokenRows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting historical quote data.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((tokenRows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const history = await getCTraderHistoricalBidAskQuotes(
        accessToken, accountId, symbol, environment, fromTimestamp, toTimestamp
      );
      const summary = summarizeAndReleaseCTraderHistoricalQuotes(history.quotes);
      const valuation = await getCTraderForexPipValue(accessToken, accountId, environment, symbol);
      const pipSize = valuation.valuation.pipSize;
      if (!Number.isFinite(pipSize) || pipSize <= 0) throw new Error('Broker pip-size metadata is unresolved; spread comparison in pips is unavailable.');
      const spreadInPips = convertCTraderSpreadPriceUnitsToPips(summary.spreadPriceUnits, pipSize);
      const utcBandSpreadPips = summary.utcBandSpread.bands.map(band => ({
        ...band,
        spreadPips: band.spreadPriceUnits ? {
          median: Number((band.spreadPriceUnits.median / pipSize).toFixed(4)),
          p90: Number((band.spreadPriceUnits.p90 / pipSize).toFixed(4))
        } : null
      }));
      const costRows = await database().unsafe(
        'SELECT payload FROM ctrader_backtest_cost_assumptions WHERE user_id = $1 AND account_id = $2 AND environment = $3 AND symbol = $4',
        [session.userId, accountId, environment, symbol]
      );
      const approvedCosts = costRows.length === 1
        ? verifyOwnerApprovedBacktestCostRecord(costRows[0].payload, {
            ownerUserId: session.userId, accountId, environment, symbol,
            accountCurrency: valuation.valuation.accountCurrency, nowMs: Date.now()
          })
        : null;
      const approvedSpreadPips = approvedCosts?.valid ? approvedCosts.assumptions.spreadPips : null;
      return res.json({
        source: history.source, symbol: history.symbol, environment,
        requestedStart: fromTimestamp, requestedEnd: toTimestamp,
        bidTickCount: history.bidTickCount, askTickCount: history.askTickCount,
        requestCount: history.requestCount, summary, spreadPips: spreadInPips, utcBandSpreadPips,
        pipSize, accountCurrency: valuation.valuation.accountCurrency,
        approvedSpreadComparison: approvedSpreadPips == null ? { available: false, reason: costRows.length ? 'Saved owner-approved cost assumptions are stale or invalid.' : 'No saved owner-approved cost assumptions exist for this account, environment and symbol.' } : {
          available: true, ...compareObservedSpreadWithApprovedAssumption({
            median: spreadInPips.median, p90: spreadInPips.p90
          }, approvedSpreadPips)
        },
        historicalQuoteReplayAvailable: true, rawQuotesReturned: false,
        backtestingEnabled: false, executionEnabled: false
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Historical broker quote retrieval failed.';
      const safeMessage = /not authorized|not available|invalid|incomplete|truncated|exceeded|no synchronized|crossed|timed out/i.test(message)
        || message.startsWith('cTrader Open API error:')
        ? message
        : 'Historical broker quote data could not be retrieved or validated.';
      return res.status(503).json({ error: safeMessage, code: 'HISTORICAL_SPREAD_UNAVAILABLE', backtestingEnabled: false, executionEnabled: false });
    }
  });

  router.post('/market/deal-history', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
      const environment = req.body?.environment === 'REAL' ? 'REAL' : req.body?.environment === 'DEMO' ? 'DEMO' : '';
      const maxRows = req.body?.maxRows === undefined ? 500 : req.body.maxRows;
      if (!/^\d{1,24}$/.test(accountId) || !environment ||
          !Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 500) {
        return res.status(400).json({ error: 'Select a valid authorized cTrader account and a deal-history limit from 1 to 500.', code: 'CTRADER_DEAL_HISTORY_PARAMS_INVALID' });
      }
      const tokenRows = await database().unsafe(
        'SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1',
        [session.userId]
      );
      if (tokenRows.length !== 1) {
        return res.status(409).json({ error: 'Connect cTrader before requesting broker deal history.', code: 'CTRADER_NOT_CONNECTED' });
      }
      const accessToken = decryptSecret(String((tokenRows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const strategyRows = await database().unsafe(
        'SELECT strategy_id FROM algonex_strategies WHERE user_id = $1',
        [session.userId]
      );
      const strategyIds = strategyRows.map((row: { strategy_id: string }) => String(row.strategy_id));
      const history = await getCTraderDealHistory(accessToken, accountId, environment, maxRows, strategyIds);
      return res.json(history);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'cTrader deal history is unavailable.';
      const safeMessage = message.startsWith('cTrader Open API error:') ||
        /not authorized|not available|unsupported|invalid|timed out|history|deal/i.test(message)
        ? message : 'Could not retrieve verified read-only cTrader deal history.';
      return res.status(503).json({
        error: safeMessage, code: 'CTRADER_DEAL_HISTORY_UNAVAILABLE',
        readOnly: true, backtestingEnabled: false, executionEnabled: false
      });
    }
  });

  router.get('/market/backtest-costs', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
    if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required to view backtest cost assumptions.' });
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : '';
    const environment = req.query.environment === 'REAL' ? 'REAL' : req.query.environment === 'DEMO' ? 'DEMO' : '';
    const symbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : '';
    if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Z0-9._/-]{2,32}$/.test(symbol)) {
      return res.status(400).json({ error: 'A valid account, environment and broker symbol are required.' });
    }
    try {
      await ensureSchema();
      const rows = await database().unsafe(
        'SELECT payload FROM ctrader_backtest_cost_assumptions WHERE user_id = $1 AND account_id = $2 AND environment = $3 AND symbol = $4',
        [session.userId, accountId, environment, symbol]
      );
      return res.json({ assumptions: rows.length ? rows[0].payload : null });
    } catch (error) {
      console.error('Backtest cost assumption read failed:', error instanceof Error ? error.message : 'unknown');
      return res.status(503).json({ error: 'Backtest cost assumptions could not be loaded.' });
    }
  });

  router.post('/market/backtest-costs', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
    if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required to approve backtest cost assumptions.' });
    const body = req.body || {};
    const accountId = typeof body.accountId === 'string' ? body.accountId : '';
    const environment = body.environment === 'REAL' ? 'REAL' : body.environment === 'DEMO' ? 'DEMO' : '';
    const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
    if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Z0-9._/-]{2,32}$/.test(symbol)) {
      return res.status(400).json({ error: 'A valid cTrader account, environment and broker symbol are required.', code: 'BACKTEST_COST_PARAMS_INVALID' });
    }
    try {
      await ensureSchema();
      const tokenRows = await database().unsafe(
        'SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1',
        [session.userId]
      );
      if (tokenRows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before approving broker-specific cost assumptions.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((tokenRows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const instrument = await getCTraderForexPipValue(accessToken, accountId, environment, symbol);
      const accountCurrency = instrument.valuation.accountCurrency;
      const approval = createOwnerApprovedBacktestCostRecord({
        ownerUserId: session.userId, accountId, environment, symbol, accountCurrency,
        costs: body.costs, confirmApproval: body.confirmApproval === true, nowMs: Date.now()
      });
      if (!approval.ready || !approval.record) return res.status(400).json({
        error: 'Cost assumptions are incomplete, not explicitly approved, or do not match the broker account currency.',
        details: approval.errors, accountCurrency
      });
      await database().unsafe(
        'INSERT INTO ctrader_backtest_cost_assumptions (user_id, account_id, environment, symbol, payload) VALUES ($1, $2, $3, $4, $5::jsonb) ON CONFLICT (user_id, account_id, environment, symbol) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()',
        [session.userId, accountId, environment, symbol, JSON.stringify(approval.record)]
      );
      return res.status(201).json({ assumptions: approval.record, accountCurrency, approvedByOwner: true, backtestingEnabled: false, executionEnabled: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Broker account currency verification failed.';
      const safeMessage = message.startsWith('cTrader Open API error:') || /not authorized|not available|unsupported|invalid|timed out|unresolved|ambiguous/i.test(message)
        ? message
        : 'Broker account currency could not be verified. Cost assumptions were not saved.';
      return res.status(503).json({ error: safeMessage, code: 'BACKTEST_COST_CURRENCY_UNVERIFIED', backtestingEnabled: false, executionEnabled: false });
    }
  });

  router.post('/market/backtest-preflight', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
    if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required to verify broker history.' });
    try {
      const body = req.body || {};
      const accountId = typeof body.accountId === 'string' ? body.accountId : '';
      const environment = body.environment === 'REAL' ? 'REAL' : body.environment === 'DEMO' ? 'DEMO' : '';
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      const timeframe = typeof body.timeframe === 'string' ? body.timeframe : '';
      const validation = validateBacktestHistoryRequest({
        startMs: body.requestedStart, endMs: body.requestedEnd, timeframe, maxPages: body.maxPages
      }, Date.now());
      if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Z0-9._/-]{2,32}$/.test(symbol)) {
        return res.status(400).json({ error: 'Provide a valid cTrader account, environment and broker symbol.', code: 'BACKTEST_PREFLIGHT_PARAMS_INVALID' });
      }
      if (!validation.ready) {
        return res.status(400).json({ error: validation.errors.join(' '), code: 'BACKTEST_PREFLIGHT_RANGE_INVALID', details: validation.errors });
      }
      await ensureSchema();
      const rows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (rows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before checking broker history.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const range = validation.request;
      const [marketData, instrument] = await Promise.all([
        getCTraderMarketData(accessToken, accountId, symbol, timeframe, environment, 500, undefined, {
          startMs: range.startMs, endMs: range.endMs, maxPages: range.maxPages
        }),
        getCTraderForexPipValue(accessToken, accountId, environment, symbol)
      ]);
      const volumeReady = Boolean(instrument.volumeLimits?.ready && instrument.volumeLimits.rawCents);
      const valuationReady = Boolean(instrument.valuation?.ready && instrument.valuation.valuePerLot > 0);
      const historyReadiness = prepareConservativeBacktestHistory({
        source: marketData.source,
        environment: marketData.environment,
        brokerName: marketData.brokerName,
        symbol: marketData.symbol,
        instrumentType: instrument.instrumentType,
        timeframe: marketData.timeframe,
        historyStart: marketData.historyStart,
        historyEnd: marketData.historyEnd,
        historyComplete: marketData.historyComplete,
        requestedStart: range.startMs,
        requestedEnd: range.endMs,
        asOfMs: Date.now(),
        candles: marketData.candles.map(candle => ({
          time: candle.time, open: candle.open, high: candle.high, low: candle.low, close: candle.close
        }))
      });
      const historyReady = historyReadiness.ready;
      return res.json({
        ready: historyReady && volumeReady && valuationReady,
        history: {
          source: marketData.source, symbol: marketData.symbol, timeframe: marketData.timeframe,
          requestedStart: range.startMs, requestedEnd: range.endMs,
          historyStart: marketData.historyStart, historyEnd: marketData.historyEnd,
          historyComplete: marketData.historyComplete,
          priceBasis: 'CTRADER_BROKER_TRENDBAR_OHLC; BID_ASK_SIDE_NOT_IDENTIFIED',
          priceBasisNote: 'Historical bars are broker trendbar OHLC. The adapter does not identify a separate bid or ask OHLC series; do not interpret this as bid/ask-side historical execution replay.',
          volumeMeaning: marketData.candleIntegrity?.volumeMeaning || 'BROKER_TICK_VOLUME',
          volumeSource: 'cTrader Open API trendbar volume field; not centralized exchange-traded volume',
          candleCount: historyReadiness.receivedCandleCount,
          completedCandleCount: historyReadiness.completedCandleCount,
          excludedFormingCandleCount: historyReadiness.excludedFormingCandleCount,
          pagesUsed: marketData.historyPages, pageLimit: marketData.historyPageLimit,
          estimatedRequiredPages: marketData.historyEstimatedRequiredPages,
          firstCandleTime: marketData.historyFirstCandle, lastCandleTime: marketData.historyLastCandle
        },
        instrument: {
          instrumentType: instrument.instrumentType,
          accountCurrency: instrument.valuation.accountCurrency,
          pipSize: instrument.valuation.pipSize,
          pipValuePerLot: instrument.valuation.valuePerLot,
          volumeLimitsReady: volumeReady,
          observedAtUtc: instrument.observedAtUtc,
          symbolMetadataSource: instrument.symbolMetadataSource,
          valuationSource: instrument.valuationSource
        },
        checks: { historyReady, historyErrors: historyReadiness.errors, valuationReady, volumeReady },
        backtestingEnabled: false, executionEnabled: false, readOnly: true
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Broker history verification failed.';
      const safeMessage = message.startsWith('cTrader Open API error:') || /not authorized|not available|unsupported|invalid|timed out|historical/i.test(message)
        ? message
        : 'Broker history or instrument metadata could not be verified. No simulation was run.';
      return res.status(503).json({ error: safeMessage, code: 'BACKTEST_PREFLIGHT_UNAVAILABLE', backtestingEnabled: false, executionEnabled: false });
    }
  });

  router.post('/market/backtest', requireWorkspaceUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = (req as Request & { workspaceUser?: { userId: string; role?: string } }).workspaceUser!;
    if (session.role !== 'OWNER') return res.status(403).json({ error: 'Owner access is required to approve costs and run offline backtests.', code: 'OWNER_REQUIRED' });
    if (process.env.ALGONEX_OFFLINE_BACKTEST_ENABLED !== 'true') {
      return res.status(503).json({
        error: 'Offline backtest execution remains locked pending final integration review.',
        code: 'OFFLINE_BACKTEST_LOCKED', backtestingEnabled: false, executionEnabled: false
      });
    }
    try {
      await ensureSchema();
      const body = req.body || {};
      const accountId = typeof body.accountId === 'string' ? body.accountId : '';
      const environment = body.environment === 'REAL' ? 'REAL' : body.environment === 'DEMO' ? 'DEMO' : '';
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      const timeframe = typeof body.timeframe === 'string' ? body.timeframe : '';
      const strategyId = typeof body.strategyId === 'string' ? body.strategyId : '';
      const snapshotId = typeof body.snapshotId === 'string' ? body.snapshotId : '';
      const initialCapital = body.initialCapital;
      const historyValidation = validateBacktestHistoryRequest({
        startMs: body.requestedStart, endMs: body.requestedEnd, timeframe, maxPages: body.maxPages
      }, Date.now());
      if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Z0-9._/-]{2,32}$/.test(symbol) ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(strategyId) || !/^[a-f0-9]{64}$/.test(snapshotId) ||
          typeof initialCapital !== 'number' || !Number.isFinite(initialCapital) || initialCapital <= 0 ||
          body.confirmCostAssumptions !== true) {
        return res.status(400).json({
          error: 'Provide a valid account, exact symbol, approved snapshot, positive initial capital and explicit owner confirmation of cost assumptions.',
          code: 'BACKTEST_PARAMS_INVALID'
        });
      }
      if (!historyValidation.ready) {
        return res.status(400).json({
          error: historyValidation.errors.join(' '),
          code: 'BACKTEST_HISTORY_RANGE_INVALID',
          details: historyValidation.errors
        });
      }
      const costRows = await database().unsafe(
        'SELECT payload FROM ctrader_backtest_cost_assumptions WHERE user_id = $1 AND account_id = $2 AND environment = $3 AND symbol = $4',
        [session.userId, accountId, environment, symbol]
      );
      if (costRows.length !== 1) return res.status(409).json({ error: 'Save and approve fresh cost assumptions for this account, environment and symbol before backtesting.', code: 'BACKTEST_COSTS_NOT_APPROVED' });
      const snapshotRows = await database().unsafe(
        'SELECT payload FROM algonex_strategy_snapshots WHERE user_id = $1 AND strategy_id = $2 AND snapshot_id = $3',
        [session.userId, strategyId, snapshotId]
      );
      if (snapshotRows.length !== 1) return res.status(404).json({ error: 'The approved strategy snapshot was not found in this Owner workspace.', code: 'STRATEGY_SNAPSHOT_NOT_FOUND' });
      const snapshot = snapshotRows[0].payload;
      const currentStrategyRows = await database().unsafe(
        'SELECT payload FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2',
        [session.userId, strategyId]
      );
      if (currentStrategyRows.length !== 1) return res.status(404).json({ error: 'The current saved strategy was not found in this Owner workspace.', code: 'CURRENT_STRATEGY_NOT_FOUND' });
      const binding = validateApprovedBacktestBinding({
        ownerUserId: session.userId,
        strategyId,
        snapshotId,
        snapshot,
        currentStrategy: currentStrategyRows[0].payload
      });
      if (!binding.ready) return res.status(409).json({
        error: 'The approved snapshot does not match the exact current saved strategy version. Re-approve the current version before backtest preparation.',
        code: 'APPROVED_SNAPSHOT_BINDING_FAILED',
        details: binding.errors,
        backtestingEnabled: false,
        executionEnabled: false
      });
      const tokenRows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (tokenRows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting a broker-verified backtest.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((tokenRows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const nowMs = Date.now();
      const range = historyValidation.request;
      const [marketData, instrument] = await Promise.all([
        getCTraderMarketData(accessToken, accountId, symbol, timeframe, environment, 500, undefined, {
          startMs: range.startMs, endMs: range.endMs, maxPages: range.maxPages
        }),
        getCTraderForexPipValue(accessToken, accountId, environment, symbol)
      ]);
      if (!instrument.volumeLimits?.ready || !instrument.volumeLimits.rawCents) {
        return res.status(422).json({ error: instrument.volumeLimits?.reason || 'Broker standard-lot limits are unresolved.', code: 'BACKTEST_VOLUME_METADATA_UNAVAILABLE', backtestingEnabled: false, executionEnabled: false });
      }
      const accountCurrency = instrument.valuation.accountCurrency;
      const costVerification = verifyOwnerApprovedBacktestCostRecord(costRows[0].payload, {
        ownerUserId: session.userId, accountId, environment, symbol, accountCurrency, nowMs
      });
      if (!costVerification.valid) return res.status(422).json({ error: 'Saved cost assumptions failed owner, freshness or account-currency verification.', code: 'BACKTEST_COSTS_INVALID', details: costVerification.reason });
      const costs = { ...costVerification.assumptions, approvedByOwner: true };
      const result = runOfflineForexBacktest({
        snapshot, ownerUserId: session.userId,
        history: {
          source: marketData.source, environment: marketData.environment, symbol: marketData.symbol,
          instrumentType: instrument.instrumentType,
          timeframe: marketData.timeframe, historyStart: marketData.historyStart, historyEnd: marketData.historyEnd,
          historyComplete: marketData.historyComplete,
          requestedStart: range.startMs, requestedEnd: range.endMs, asOfMs: nowMs,
          candles: marketData.candles.map(candle => ({
            time: candle.time, open: candle.open, high: candle.high, low: candle.low, close: candle.close
          }))
        },
        costs,
        instrumentMetadata: {
          symbol: instrument.symbol, instrumentType: instrument.instrumentType,
          accountCurrency, pipSize: instrument.valuation.pipSize,
          pipValuePerLot: instrument.valuation.valuePerLot, volumeLimits: instrument.volumeLimits,
          observedAtUtc: instrument.observedAtUtc,
          symbolMetadataSource: instrument.symbolMetadataSource,
          valuationSource: instrument.valuationSource
        },
        initialCapital, initialCapitalCurrency: accountCurrency, nowMs
      });
      if (!result.ready) return res.status(422).json({ result, errors: result.errors, backtestingEnabled: false, executionEnabled: false });
      return res.json({ result, backtestingEnabled: false, executionEnabled: false, readOnly: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Offline backtest could not be completed.';
      const safeMessage = message.startsWith('cTrader Open API error:') || /not authorized|not available|unsupported|invalid|timed out|historical/i.test(message)
        ? message
        : 'Broker history, instrument valuation or cost verification failed. No backtest result was generated.';
      return res.status(503).json({ error: safeMessage, code: 'OFFLINE_BACKTEST_DATA_UNAVAILABLE', backtestingEnabled: false, executionEnabled: false });
    }
  });

  router.get('/market/stream', requireWorkspaceUser, async (req, res) => {
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : '';
    const environment = req.query.environment === 'REAL' ? 'REAL' : req.query.environment === 'DEMO' ? 'DEMO' : '';
    const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : '';
    if (!/^\d{1,24}$/.test(accountId) || !environment || !/^[A-Za-z0-9._/-]{2,32}$/.test(symbol)) return res.status(400).json({ error: 'A valid account, environment and symbol are required.', code: 'MARKET_PARAMS_REQUIRED' });
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const rows = await database().unsafe('SELECT access_token_encrypted FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      if (rows.length !== 1) return res.status(409).json({ error: 'Connect cTrader before requesting live prices.', code: 'CTRADER_NOT_CONNECTED' });
      const accessToken = decryptSecret(String((rows[0] as { access_token_encrypted: string }).access_token_encrypted));
      const controller = new AbortController();
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      res.write('event: status
data: {"status":"connecting","source":"cTrader Open API"}

');
      const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(': keep-alive

'); }, 20000);
      res.on('close', () => { clearInterval(heartbeat); controller.abort(); });
      try {
        await streamCTraderSpot(accessToken, accountId, symbol, environment, (quote) => {
          if (!res.writableEnded) res.write(`event: quote
data: ${JSON.stringify(quote)}

`);
        }, controller.signal);
      } catch (error) {
        if (!controller.signal.aborted && !res.writableEnded) res.write(`event: error
data: ${JSON.stringify({ message: error instanceof Error ? error.message : 'Live price stream failed.' })}

`);
      } finally {
        clearInterval(heartbeat);
        if (!res.writableEnded) res.end();
      }
    } catch {
      if (!res.headersSent) return res.status(503).json({ error: 'Could not start cTrader live price stream.', code: 'CTRADER_STREAM_UNAVAILABLE' });
      if (!res.writableEnded) res.end();
    }
  });

  router.get('/oauth/status', requireWorkspaceUser, async (req, res) => {
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      const rows = await database().unsafe('SELECT token_expires_at, token_scope, updated_at FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ connected: rows.length === 1, environment: 'DEMO_FIRST', tokenExpiresAt: rows[0]?.token_expires_at ?? null, scope: rows[0]?.token_scope ?? null, updatedAt: rows[0]?.updated_at ?? null, tradingEnabled: false });
    } catch {
      return res.status(503).json({ error: 'Could not read cTrader connection status.', code: 'CTRADER_STATUS_UNAVAILABLE' });
    }
  });

  router.delete('/oauth/connection', requireWorkspaceUser, async (req, res) => {
    try {
      await ensureSchema();
      const session = (req as Request & { workspaceUser?: { userId: string } }).workspaceUser!;
      await database().unsafe('DELETE FROM ctrader_oauth_connections WHERE user_id = $1', [session.userId]);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ disconnected: true, tradingEnabled: false });
    } catch {
      return res.status(503).json({ error: 'Could not disconnect the cTrader connection.', code: 'CTRADER_DISCONNECT_FAILED' });
    }
  });

  return router;
}