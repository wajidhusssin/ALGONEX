import express from 'express';
import http from 'http';
import { timingSafeEqual, randomBytes, scryptSync } from 'node:crypto';
import { createApprovedStrategySnapshot, verifyApprovedStrategySnapshot, hashStrategyDefinition } from './server/universal/approvedStrategySnapshot.ts';
import { validateApprovedBacktestBinding } from './server/universal/approvedBacktestBinding.ts';
import { validateStrategyRiskSettings } from './server/universal/strategyRiskSettings.ts';
import postgres from 'postgres';
import path from 'path';
import { fileURLToPath } from 'url';
import { MT5GatewayService } from './server/mt5/gateway.ts';
import { createMT5Router } from './server/mt5/routes.ts';
import { createDefaultAdapterManager } from './server/universal/adapterManager.ts';
import { createUniversalRouter } from './server/universal/routes.ts';
import { createCTraderOAuthRouter } from './server/universal/ctraderOAuthRoutes.ts';
import { analyzeMarketStructure } from './server/universal/marketResearch.ts';
import { buildMarketSignal } from './src/lib/marketSignalEngine.ts';
import { assessStrategyReadiness } from './server/universal/strategyReadiness.ts';
import { buildSourceEvidenceLines } from './server/universal/sourceEvidence.ts';
import { groupStrategySourceLines } from './server/universal/strategySourceGrouping.ts';
import { isOwnerSourceExtractionRole } from './server/universal/strategySourceAccess.ts';
import { suggestStructuredStrategyRules } from './server/universal/strategySourceRuleSuggestions.ts';
import { buildSourceSignalIndicator } from './server/universal/strategySourcePineScript.ts';
import { isValidYouTubeVideoUrl } from './src/utils/youtubeSourceUrl.ts';
import { fetchYouTubeTranscript } from './server/universal/youtubeTranscript.ts';
import { assessStrategyBotLifecycle } from './server/universal/strategyBotLifecycle.ts';
import { assessStrategyBotReadiness } from './server/universal/strategyBotReadiness.ts';
import { assessTrustedMt5ReadinessEvidence, normalizeBrokerSymbol } from './server/universal/trustedBrokerReadinessEvidence.ts';
import { assessMt5PortfolioRiskPreflight } from './server/universal/mt5PortfolioRiskPreflight.ts';
import { ACCOUNT_EQUITY_HISTORY_INDEX_SQL, ACCOUNT_EQUITY_HISTORY_SOURCE_MIGRATION_SQL, ACCOUNT_EQUITY_HISTORY_TABLE_SQL, assessAccountEquityHistory, assessAccountEquityCapitalCoherence, buildAccountEquityHistoryRecord } from './server/universal/accountEquityHistory.ts';
import { ACCOUNT_EQUITY_HISTORY_HASH_COLUMNS_MIGRATION_SQL, ACCOUNT_EQUITY_HISTORY_HASH_CONSTRAINTS_SQL, ACCOUNT_EQUITY_HISTORY_IMMUTABILITY_FUNCTION_SQL, ACCOUNT_EQUITY_HISTORY_IMMUTABILITY_TRIGGER_SQL, persistAccountEquityHistorySnapshot, verifyAccountEquityHistoryChain } from './server/universal/accountEquityHistoryIntegrity.ts';
import { assessBotWorkerHealth } from './server/universal/botWorkerHealth.ts';
import { BOT_JOB_CANCELLED_AT_CONSTRAINT_ADD_SQL, BOT_JOB_CANCELLED_AT_CONSTRAINT_DROP_SQL, BOT_JOB_CANCELLED_AT_MIGRATION_SQL, BOT_JOB_EXPIRY_INDEX_SQL, BOT_JOB_LEASE_COLUMNS_MIGRATION_SQL, BOT_JOB_LEASE_CONSTRAINT_ADD_SQL, BOT_JOB_LEASE_CONSTRAINT_DROP_SQL, BOT_JOB_LEASE_EXPIRY_INDEX_SQL, BOT_JOB_RECORDS_TABLE_SQL, BOT_JOB_STATE_MIGRATION_ADD_SQL, BOT_JOB_STATE_MIGRATION_DROP_SQL, validateStoredStagedBotJob } from './server/universal/botWorkerJobPersistence.ts';
import { pageStagedBotJobDiagnostics, summarizeStagedBotJobs } from './server/universal/botWorkerJobDiagnostics.ts';
import { assessBotSchedulerReadiness } from './server/universal/botWorkerSchedulingReadiness.ts';
import { diagnoseBotWorkerFleet } from './server/universal/botWorkerFleetDiagnostics.ts';
import { BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_ADD_SQL, BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_DROP_SQL, BOT_LIFECYCLE_AUDIT_INDEX_SQL, BOT_LIFECYCLE_AUDIT_TABLE_SQL, validateBotLifecycleAuditEvent } from './server/universal/botLifecycleAudit.ts';
import { BOT_LIFECYCLE_AUDIT_HASH_COLUMNS_MIGRATION_SQL, BOT_LIFECYCLE_AUDIT_HASH_CONSTRAINTS_SQL, BOT_LIFECYCLE_AUDIT_IMMUTABILITY_FUNCTION_SQL, BOT_LIFECYCLE_AUDIT_IMMUTABILITY_TRIGGER_SQL, buildBotLifecycleAuditHash, verifyBotLifecycleAuditChain } from './server/universal/botLifecycleAuditIntegrity.ts';
import { validateBotOperatorControl } from './server/universal/botOperatorLifecycleControl.ts';
import { validateBotJobCancellation } from './server/universal/botWorkerJobCancellation.ts';
import { BOT_JOB_OUTCOME_TABLE_SQL, BOT_JOB_OUTCOME_INDEX_SQL, BOT_JOB_OUTCOME_IMMUTABILITY_FUNCTION_SQL, BOT_JOB_OUTCOME_IMMUTABILITY_TRIGGER_SQL } from './server/universal/botWorkerJobOutcomes.ts';
import { diagnoseBotJobOutcomes } from './server/universal/botWorkerJobOutcomeDiagnostics.ts';
import { reconcileBotJobOutcomeDiagnostics } from './server/universal/botWorkerJobOutcomeReconciliation.ts';
import { validateBotBackgroundJob } from './server/universal/botWorkerJobPolicy.ts';
import { BACKTEST_REPORTS_OWNER_INDEX_SQL, BACKTEST_REPORTS_TABLE_SQL } from './server/universal/backtestReportRecord.ts';
import { BACKTEST_REPORT_INTEGRITY_IMMUTABILITY_FUNCTION_SQL, BACKTEST_REPORT_INTEGRITY_IMMUTABILITY_TRIGGER_SQL, BACKTEST_REPORT_INTEGRITY_OWNER_INDEX_SQL, BACKTEST_REPORT_INTEGRITY_TABLE_SQL, verifyPersistedBacktestReportRows } from './server/universal/persistedBacktestReportIntegrity.ts';
import { buildBacktestReportHistoryQuery, parseBacktestReportHistoryPagination } from './server/universal/backtestReportHistoryPagination.ts';
import { verifyBacktestReportDetailEvidence } from './server/universal/backtestReportDetailEvidence.ts';
import { analyzeBrokerSyncHealth } from './server/universal/brokerSyncHealthTrends.ts';
import { validateBrokerTelemetryAgainstSnapshot } from './server/universal/brokerTelemetrySnapshotValidation.ts';
import { BROKER_TELEMETRY_HISTORY_INDEX_SQL, BROKER_TELEMETRY_PRUNE_EXPIRED_SQL, BROKER_TELEMETRY_PRUNE_OWNER_EXPIRED_SQL, BROKER_TELEMETRY_TABLE_SQL, BROKER_TELEMETRY_TRIM_SCOPE_SQL, validateBrokerTelemetryBatch } from './server/universal/brokerTelemetryHistory.ts';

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
    'CREATE TABLE IF NOT EXISTS algonex_owner_credentials (id SMALLINT PRIMARY KEY CHECK (id = 1), password_hash TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_by TEXT NOT NULL DEFAULT \'environment_bootstrap\')'
  );
  // One-time migration: seed PostgreSQL from the existing Render secret only when no DB credential exists.
  if (process.env.OWNER_PASSWORD_HASH) {
    await webTerminalDb.unsafe(
      'INSERT INTO algonex_owner_credentials (id, password_hash, updated_by) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING',
      [process.env.OWNER_PASSWORD_HASH, 'render_environment_bootstrap']
    );
  }
  await webTerminalDb.unsafe(
    'CREATE TABLE IF NOT EXISTS algonex_landing_login_credentials (id SMALLINT PRIMARY KEY CHECK (id = 1), password_hash TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_by TEXT NOT NULL DEFAULT \'owner\')'
  );
  await webTerminalDb.unsafe(
    'CREATE TABLE IF NOT EXISTS algonex_web_terminal_credentials (id SMALLINT PRIMARY KEY CHECK (id = 1), password_hash TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_by TEXT NOT NULL DEFAULT \'system\')'
  );
  await webTerminalDb.unsafe(
    'CREATE TABLE IF NOT EXISTS algonex_strategies (user_id TEXT NOT NULL, strategy_id TEXT NOT NULL, payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, strategy_id))'
  );
  await webTerminalDb.unsafe(
    "CREATE TABLE IF NOT EXISTS algonex_strategy_bots (user_id TEXT NOT NULL, strategy_id TEXT NOT NULL, bot_id TEXT NOT NULL, lifecycle_state TEXT NOT NULL CHECK (lifecycle_state IN ('NEEDS_CONFIGURATION','CONFIGURED_DRAFT','PAUSED','STOPPED','BLOCKED')), intended_environment TEXT NOT NULL DEFAULT 'DEMO' CHECK (intended_environment = 'DEMO'), backtesting_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (backtesting_enabled = FALSE), execution_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (execution_enabled = FALSE), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, strategy_id), UNIQUE (user_id, bot_id), FOREIGN KEY (user_id, strategy_id) REFERENCES algonex_strategies(user_id, strategy_id) ON DELETE CASCADE)"
  );
  await webTerminalDb.unsafe(
    "CREATE TABLE IF NOT EXISTS algonex_bot_worker_control (user_id TEXT NOT NULL, strategy_id TEXT NOT NULL, worker_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (worker_enabled = FALSE), pause_requested BOOLEAN NOT NULL DEFAULT FALSE, heartbeat_at TIMESTAMPTZ, restart_count INTEGER NOT NULL DEFAULT 0 CHECK (restart_count = 0), last_error TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, strategy_id), FOREIGN KEY (user_id, strategy_id) REFERENCES algonex_strategy_bots(user_id, strategy_id) ON DELETE CASCADE)"
  );
  await webTerminalDb.unsafe(
    'CREATE TABLE IF NOT EXISTS algonex_strategy_snapshots (user_id TEXT NOT NULL, strategy_id TEXT NOT NULL, snapshot_id TEXT NOT NULL, payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, strategy_id, snapshot_id))'
  );
  // Durable staged records only: no dispatcher, claim path, or worker runtime is enabled.
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_TABLE_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_INDEX_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_SOURCE_MIGRATION_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_HASH_COLUMNS_MIGRATION_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_HASH_CONSTRAINTS_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_IMMUTABILITY_FUNCTION_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_IMMUTABILITY_TRIGGER_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_HASH_COLUMNS_MIGRATION_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_HASH_CONSTRAINTS_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_IMMUTABILITY_FUNCTION_SQL);
  await webTerminalDb.unsafe(ACCOUNT_EQUITY_HISTORY_IMMUTABILITY_TRIGGER_SQL);
  await webTerminalDb.unsafe(BOT_JOB_RECORDS_TABLE_SQL);
  await webTerminalDb.unsafe(BOT_JOB_STATE_MIGRATION_DROP_SQL);
  await webTerminalDb.unsafe(BOT_JOB_CANCELLED_AT_MIGRATION_SQL);
  await webTerminalDb.unsafe(BOT_JOB_STATE_MIGRATION_ADD_SQL);
  await webTerminalDb.unsafe(BOT_JOB_CANCELLED_AT_CONSTRAINT_DROP_SQL);
  await webTerminalDb.unsafe(BOT_JOB_CANCELLED_AT_CONSTRAINT_ADD_SQL);
  await webTerminalDb.unsafe(BOT_JOB_LEASE_COLUMNS_MIGRATION_SQL);
  await webTerminalDb.unsafe(BOT_JOB_LEASE_CONSTRAINT_DROP_SQL);
  await webTerminalDb.unsafe(BOT_JOB_LEASE_CONSTRAINT_ADD_SQL);
  await webTerminalDb.unsafe(BOT_JOB_LEASE_EXPIRY_INDEX_SQL);
  await webTerminalDb.unsafe(BOT_JOB_OUTCOME_TABLE_SQL);
  await webTerminalDb.unsafe(BOT_JOB_OUTCOME_INDEX_SQL);
  await webTerminalDb.unsafe(BOT_JOB_OUTCOME_IMMUTABILITY_FUNCTION_SQL);
  await webTerminalDb.unsafe(BOT_JOB_OUTCOME_IMMUTABILITY_TRIGGER_SQL);
  // Owner-submitted normalized telemetry only; no automatic broker polling or ingestion is started.
  await webTerminalDb.unsafe(BROKER_TELEMETRY_TABLE_SQL);
  await webTerminalDb.unsafe(BROKER_TELEMETRY_HISTORY_INDEX_SQL);
  await webTerminalDb.unsafe(BOT_JOB_EXPIRY_INDEX_SQL);
  await webTerminalDb.unsafe(BOT_LIFECYCLE_AUDIT_TABLE_SQL);
  await webTerminalDb.unsafe(BOT_LIFECYCLE_AUDIT_HASH_COLUMNS_MIGRATION_SQL);
  await webTerminalDb.unsafe(BOT_LIFECYCLE_AUDIT_HASH_CONSTRAINTS_SQL);
  await webTerminalDb.unsafe(BOT_LIFECYCLE_AUDIT_IMMUTABILITY_FUNCTION_SQL);
  await webTerminalDb.unsafe(BOT_LIFECYCLE_AUDIT_IMMUTABILITY_TRIGGER_SQL);
  await webTerminalDb.unsafe(BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_DROP_SQL);
  await webTerminalDb.unsafe(BOT_LIFECYCLE_AUDIT_EVENT_MIGRATION_ADD_SQL);
  await webTerminalDb.unsafe(BOT_LIFECYCLE_AUDIT_INDEX_SQL);
  await webTerminalDb.unsafe(BACKTEST_REPORTS_TABLE_SQL);
  await webTerminalDb.unsafe(BACKTEST_REPORTS_OWNER_INDEX_SQL);
  await webTerminalDb.unsafe(BACKTEST_REPORT_INTEGRITY_TABLE_SQL);
  await webTerminalDb.unsafe(BACKTEST_REPORT_INTEGRITY_OWNER_INDEX_SQL);
  await webTerminalDb.unsafe(BACKTEST_REPORT_INTEGRITY_IMMUTABILITY_FUNCTION_SQL);
  await webTerminalDb.unsafe(BACKTEST_REPORT_INTEGRITY_IMMUTABILITY_TRIGGER_SQL);
  if (process.env.WEB_TERMINAL_PASSWORD) {
    await webTerminalDb.unsafe(
      'INSERT INTO algonex_web_terminal_credentials (id, password_hash, updated_by) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING',
      [hashWebTerminalPassword(process.env.WEB_TERMINAL_PASSWORD), 'render_environment']
    );
  }
}

const landingLoginAttempts = new Map<string, { count: number; resetAt: number }>();

app.post('/api/landing-login/unlock', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
  const now = Date.now();
  const bucket = landingLoginAttempts.get(ip);
  if (bucket && bucket.resetAt > now && bucket.count >= 8) return res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Password database is unavailable. Please contact the Owner.' });
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password || password.length > 256) return res.status(400).json({ error: 'Enter your password.' });
  try {
    const rows = await webTerminalDb.unsafe('SELECT password_hash FROM algonex_landing_login_credentials WHERE id = 1');
    if (!rows.length) return res.status(409).json({ error: 'Landing-page password has not been set. Use Owner recovery to create it.' });
    if (!verifyWebTerminalPassword(password, rows[0].password_hash)) {
      if (!bucket || bucket.resetAt <= now) landingLoginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60_000 });
      else bucket.count++;
      return res.status(401).json({ error: 'Incorrect landing-page password.' });
    }
    landingLoginAttempts.delete(ip);
    return res.json({ ok: true });
  } catch (error) {
    console.error('Landing login verification failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Password verification is temporarily unavailable.' });
  }
});

app.post('/api/landing-login/owner-reset', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!getWebTerminalOwner(req)) return res.status(401).json({ error: 'Valid ALGONEX Owner login is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Password database is unavailable.' });
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 8 || newPassword.length > 256) return res.status(400).json({ error: 'New password must be 8–256 characters.' });
  try {
    await webTerminalDb.unsafe(
      'INSERT INTO algonex_landing_login_credentials (id, password_hash, updated_at, updated_by) VALUES (1, $1, NOW(), $2) ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = NOW(), updated_by = EXCLUDED.updated_by',
      [hashWebTerminalPassword(newPassword), 'owner_recovery']
    );
    landingLoginAttempts.clear();
    return res.json({ ok: true });
  } catch (error) {
    console.error('Landing password reset failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Password could not be saved. Please try again.' });
  }
});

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

app.post('/api/ctrader/research/analyze', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return res.status(401).json({ error: 'ALGONEX workspace authentication is required.' });
  try {
    mt5Gateway.verifyWorkspaceToken(header.slice(7).trim(), req.ip || req.socket.remoteAddress);
  } catch {
    return res.status(401).json({ error: 'ALGONEX workspace session is invalid or expired.' });
  }
  try {
    const candles = req.body?.candles;
    const report = analyzeMarketStructure(candles, req.body?.options || {});
    return res.json({
      report,
      source: { provider: 'AUTHENTICATED_CANDLE_INPUT', suppliedBy: 'CALLER', liveFeedConnected: false },
      tradingEnabled: false
    });
  } catch (error) {
    return res.status(400).json({
      error: error instanceof Error ? error.message : 'Market research input is invalid.',
      code: 'MARKET_RESEARCH_INPUT_INVALID'
    });
  }
});




const getStrategyWorkspaceUser = (req: express.Request) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    return mt5Gateway.verifyWorkspaceToken(header.slice(7).trim(), req.ip || req.socket.remoteAddress);
  } catch { return null; }
};

const validateSavedStrategy = (input: any) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (typeof input.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(input.id)) return null;
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 120) return null;
  if (typeof input.description !== 'string' || input.description.length > 50000) return null;
  if (typeof input.instrument !== 'string' || input.instrument.length > 40) return null;
  if (typeof input.timeframe !== 'string' || input.timeframe.length > 20) return null;
  if (!input.rules || !Array.isArray(input.rules.entry) || !Array.isArray(input.rules.exit) ||
      input.rules.entry.length > 100 || input.rules.exit.length > 100 ||
      !Number.isFinite(input.rules.riskPercent) || input.rules.riskPercent < 0.1 || input.rules.riskPercent > 2) return null;
  if (![ 'Draft', 'Paused', 'Stopped' ].includes(input.state)) return null;
  const validRules = [...input.rules.entry, ...input.rules.exit].every((rule: any) =>
    rule && typeof rule.indicator === 'string' && rule.indicator.length <= 1000);
  if (!validRules) return null;
  // Structured conditions are descriptive drafts only; they cannot enable execution.
  const allowedConditionKinds = new Set([
    'CLOSE_ABOVE_PREVIOUS_HIGH', 'CLOSE_BELOW_PREVIOUS_LOW',
    'BULLISH_ENGULFING', 'BEARISH_ENGULFING',
    'BULLISH_FVG', 'BEARISH_FVG', 'BOS_UP', 'BOS_DOWN', 'CHOCH_UP', 'CHOCH_DOWN', 'EMA_CROSS_ABOVE', 'EMA_CROSS_BELOW', 'RSI_ABOVE', 'RSI_BELOW', 'RSI_CROSS_ABOVE', 'RSI_CROSS_BELOW', 'MACD_CROSS_ABOVE', 'MACD_CROSS_BELOW'
  ]);
  const sourceEvidence = input.sourceEvidence;
  const sourceKind = input.sourceKind;
  const sourceUrl = input.sourceUrl;
  const sourceTitle = input.sourceTitle;
  if (sourceKind !== undefined && !['youtube', 'document', 'transcript', 'custom'].includes(sourceKind)) return null;
  if (sourceUrl !== undefined && !isValidYouTubeVideoUrl(sourceUrl)) return null;
  if (sourceTitle !== undefined && (typeof sourceTitle !== 'string' || sourceTitle.length > 300)) return null;
  if (sourceEvidence !== undefined && (!Array.isArray(sourceEvidence) || sourceEvidence.length > 100 ||
      !sourceEvidence.every((item: any) => item && typeof item.id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(item.id) &&
        typeof item.rule === 'string' && item.rule.length > 0 && item.rule.length <= 1000 &&
        typeof item.quote === 'string' && item.quote.length > 0 && item.quote.length <= 2000 &&
        typeof item.locator === 'string' && item.locator.length > 0 && item.locator.length <= 300) ||
      new Set(sourceEvidence.map((item: any) => item.id)).size !== sourceEvidence.length)) return null;
  const botSettings = input.botSettings;
  if (botSettings !== undefined && !validateStrategyRiskSettings(botSettings).ready) return null;
  const executionSpec = input.executionSpec;
  if (executionSpec !== undefined) {
    if (!executionSpec || executionSpec.version !== 1 || executionSpec.status !== 'INCOMPLETE' ||
        !Array.isArray(executionSpec.entryConditions) || !Array.isArray(executionSpec.exitConditions) ||
        executionSpec.entryConditions.length > 50 || executionSpec.exitConditions.length > 50 ||
        (executionSpec.entryConditions.length > 0 && !['ALL', 'ANY'].includes(executionSpec.entryMatchMode)) ||
        (executionSpec.exitConditions.length > 0 && !['ALL', 'ANY'].includes(executionSpec.exitMatchMode))) return null;
    const validCondition = (condition: any) => {
      if (!condition || typeof condition.id !== 'string' ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(condition.id) || !allowedConditionKinds.has(condition.kind) ||
          !['LONG', 'SHORT', 'ANY'].includes(condition.side) ||
          !['SOURCE', 'MANUAL'].includes(condition.provenance) ||
          !(condition.sourceEvidenceRef == null || (typeof condition.sourceEvidenceRef === 'string' && condition.sourceEvidenceRef.length <= 200))) return false;
      const isStructure = ['BOS_UP','BOS_DOWN','CHOCH_UP','CHOCH_DOWN'].includes(condition.kind);
      const isEma = ['EMA_CROSS_ABOVE','EMA_CROSS_BELOW'].includes(condition.kind);
      const isRsi = ['RSI_ABOVE','RSI_BELOW','RSI_CROSS_ABOVE','RSI_CROSS_BELOW'].includes(condition.kind);
      const isMacd = ['MACD_CROSS_ABOVE','MACD_CROSS_BELOW'].includes(condition.kind);
      const structureValid = isStructure
        ? Number.isInteger(condition.swingStrength) && condition.swingStrength >= 2 && condition.swingStrength <= 8
        : condition.swingStrength === undefined;
      const emaValid = isEma
        ? Number.isInteger(condition.fastPeriod) && condition.fastPeriod >= 2 && condition.fastPeriod <= 50 &&
          Number.isInteger(condition.slowPeriod) && condition.slowPeriod >= 3 && condition.slowPeriod <= 200 &&
          condition.fastPeriod < condition.slowPeriod && condition.indicatorPeriod === undefined && condition.threshold === undefined && condition.signalPeriod === undefined
        : (isMacd || (condition.fastPeriod === undefined && condition.slowPeriod === undefined));
      const emaSideValid = !isEma || condition.side === 'ANY' || (condition.kind === 'EMA_CROSS_ABOVE' ? condition.side === 'LONG' : condition.side === 'SHORT');
      const rsiValid = isRsi
        ? Number.isInteger(condition.indicatorPeriod) && condition.indicatorPeriod >= 2 && condition.indicatorPeriod <= 100 &&
          Number.isFinite(condition.threshold) && condition.threshold > 0 && condition.threshold < 100 &&
          condition.side !== 'ANY'
        : condition.indicatorPeriod === undefined && condition.threshold === undefined;
      const macdValid = isMacd
        ? Number.isInteger(condition.fastPeriod) && condition.fastPeriod >= 2 && condition.fastPeriod <= 50 &&
          Number.isInteger(condition.slowPeriod) && condition.slowPeriod >= 3 && condition.slowPeriod <= 200 &&
          condition.fastPeriod < condition.slowPeriod && Number.isInteger(condition.signalPeriod) && condition.signalPeriod >= 2 && condition.signalPeriod <= 50 &&
          condition.indicatorPeriod === undefined && condition.threshold === undefined
        : condition.signalPeriod === undefined;
      const macdSideValid = !isMacd || condition.side === 'ANY' || (condition.kind === 'MACD_CROSS_ABOVE' ? condition.side === 'LONG' : condition.side === 'SHORT');
      return structureValid && emaValid && emaSideValid && rsiValid && macdValid && macdSideValid;
    };
    if (![...executionSpec.entryConditions, ...executionSpec.exitConditions].every(validCondition)) return null;
  }
  const createdAt = typeof input.createdAt === 'string' && !Number.isNaN(Date.parse(input.createdAt))
    ? input.createdAt : new Date().toISOString();
  return {
    id: input.id, name: input.name.trim(), description: input.description,
    instrument: input.instrument, timeframe: input.timeframe, state: input.state,
    rules: input.rules, botSettings: botSettings && typeof botSettings === 'object' ? botSettings : undefined,
    executionSpec: executionSpec ? { version: 1, status: 'INCOMPLETE', entryConditions: executionSpec.entryConditions, exitConditions: executionSpec.exitConditions, entryMatchMode: executionSpec.entryMatchMode, exitMatchMode: executionSpec.exitMatchMode } : undefined,
    sourceEvidence: sourceEvidence || [],
    ...(sourceKind ? { sourceKind } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(sourceTitle ? { sourceTitle } : {}),
    performance: { netProfit: 0, winRate: 0, totalTrades: 0, profitFactor: 0, maxDrawdown: 0 },
    createdAt
  };
};

app.post('/api/strategies/validate', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  const strategy = validateSavedStrategy(req.body?.strategy);
  if (!strategy) return res.status(400).json({ error: 'Strategy draft is invalid and cannot be assessed.' });
  const readiness = assessStrategyReadiness(strategy);
  return res.json({ readiness, tradingEnabled: false, backtestingEnabled: false });
});

const appendBotLifecycleAudit = async (tx: any, input: {
  ownerId: string; strategyId: string; botId: string | null; eventType: string; lifecycleState: string; metadata?: Record<string, unknown>;
}) => {
  const checked = validateBotLifecycleAuditEvent(input);
  if (!checked.valid) throw new Error(checked.reason);
  // Serialize appends per owner so concurrent transactions cannot fork the hash chain.
  await tx.unsafe('SELECT pg_advisory_xact_lock(hashtext($1))', [checked.event.ownerId]);
  const prior = await tx.unsafe(
    'SELECT event_hash AS "eventHash" FROM algonex_bot_lifecycle_audit WHERE user_id = $1 AND hash_version = 1 ORDER BY event_id DESC LIMIT 1',
    [checked.event.ownerId]
  );
  const previousHash = prior.length ? prior[0].eventHash : null;
  const hashed = buildBotLifecycleAuditHash({
    ownerId: checked.event.ownerId, strategyId: checked.event.strategyId, botId: checked.event.botId,
    eventType: checked.event.eventType, lifecycleState: checked.event.lifecycleState,
    occurredAt: checked.event.occurredAt, metadata: checked.event.metadata, previousHash
  });
  if (!hashed.valid) throw new Error(hashed.reason);
  await tx.unsafe(
    'INSERT INTO algonex_bot_lifecycle_audit (user_id, strategy_id, bot_id, event_type, lifecycle_state, occurred_at, metadata, hash_version, previous_hash, event_hash) VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::jsonb, 1, $8, $9)',
    [checked.event.ownerId, checked.event.strategyId, checked.event.botId, checked.event.eventType, checked.event.lifecycleState, checked.event.occurredAt, JSON.stringify(checked.event.metadata), previousHash, hashed.hash]
  );
};

const persistStrategyBotRecord = async (tx: any, userId: string, strategy: any) => {
  if (!tx) throw new Error('Bot registry storage is unavailable.');
  const lifecycle = assessStrategyBotLifecycle(strategy);
  await tx.unsafe(
    "INSERT INTO algonex_strategy_bots (user_id, strategy_id, bot_id, lifecycle_state, intended_environment, backtesting_enabled, execution_enabled) VALUES ($1, $2, $3, $4, 'DEMO', FALSE, FALSE) ON CONFLICT (user_id, strategy_id) DO UPDATE SET bot_id = EXCLUDED.bot_id, lifecycle_state = CASE WHEN algonex_strategy_bots.lifecycle_state IN ('PAUSED','STOPPED') AND EXCLUDED.lifecycle_state IN ('CONFIGURED_DRAFT','NEEDS_CONFIGURATION') THEN algonex_strategy_bots.lifecycle_state ELSE EXCLUDED.lifecycle_state END, intended_environment = 'DEMO', backtesting_enabled = FALSE, execution_enabled = FALSE, updated_at = NOW() WHERE algonex_strategy_bots.bot_id IS DISTINCT FROM EXCLUDED.bot_id OR algonex_strategy_bots.lifecycle_state IS DISTINCT FROM CASE WHEN algonex_strategy_bots.lifecycle_state IN ('PAUSED','STOPPED') AND EXCLUDED.lifecycle_state IN ('CONFIGURED_DRAFT','NEEDS_CONFIGURATION') THEN algonex_strategy_bots.lifecycle_state ELSE EXCLUDED.lifecycle_state END",
    [userId, strategy.id, lifecycle.botId, lifecycle.state]
  );
  await tx.unsafe(
    'INSERT INTO algonex_bot_worker_control (user_id, strategy_id) VALUES ($1, $2) ON CONFLICT (user_id, strategy_id) DO NOTHING',
    [userId, strategy.id]
  );
};

app.get('/api/bots/lifecycle-audit-integrity', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Bot lifecycle audit storage is unavailable because DATABASE_URL is not configured.' });
  try {
    const rows = await webTerminalDb.unsafe(
      'SELECT event_id, user_id, strategy_id, bot_id, event_type, lifecycle_state, occurred_at, metadata, hash_version, previous_hash, event_hash FROM (SELECT * FROM algonex_bot_lifecycle_audit WHERE user_id = $1 ORDER BY event_id ASC LIMIT 1001) audit_sample ORDER BY event_id ASC',
      [user.userId]
    );
    const truncated = rows.length > 1000;
    const result = verifyBotLifecycleAuditChain(rows.slice(0, 1000));
    return res.json({
      ...result, truncated,
      integrity: truncated ? 'PARTIAL_SAMPLE' : result.integrity,
      message: truncated ? 'Only the first 1,000 events were checked; full history verification requires pagination.' : undefined,
      executionEnabled: false, backtestingEnabled: false
    });
  } catch (error) {
    console.error('Bot lifecycle audit integrity check failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Bot lifecycle audit integrity is temporarily unavailable.' });
  }
});

app.get('/api/bots/lifecycle-events', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Bot lifecycle audit storage is unavailable because DATABASE_URL is not configured.' });
  const requested = Number(req.query.limit ?? 50);
  const limit = Number.isSafeInteger(requested) && requested >= 1 && requested <= 100 ? requested : 50;
  try {
    const rows = await webTerminalDb.unsafe(
      'SELECT event_id AS "eventId", strategy_id AS "strategyId", bot_id AS "botId", event_type AS "eventType", lifecycle_state AS "lifecycleState", occurred_at AS "occurredAt", metadata FROM algonex_bot_lifecycle_audit WHERE user_id = $1 ORDER BY occurred_at DESC, event_id DESC LIMIT $2',
      [user.userId, limit + 1]
    );
    return res.json({ events: rows.slice(0, limit), count: Math.min(rows.length, limit), truncated: rows.length > limit, readOnly: true, executionEnabled: false, backtestingEnabled: false });
  } catch (error) {
    console.error('Bot lifecycle audit read failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Bot lifecycle audit history is temporarily unavailable.' });
  }
});

app.get('/api/bots/fleet-diagnostics', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getWebTerminalOwner(req);
  if (!user) return res.status(403).json({ error: 'Owner access is required for fleet-wide diagnostics.', code: 'OWNER_REQUIRED' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Bot registry storage is unavailable because DATABASE_URL is not configured.' });
  try {
    // Read-only bounded query. Each bot receives at most 1,001 newest job rows;
    // the extra row lets the diagnostic layer fail closed on an oversized page.
    const rows = await webTerminalDb.unsafe(
      `SELECT b.user_id AS owner_id, b.strategy_id, b.bot_id, w.worker_enabled, w.pause_requested, w.heartbeat_at, COALESCE(j.jobs, '[]'::json) AS jobs
       FROM algonex_strategy_bots b
       LEFT JOIN algonex_bot_worker_control w ON w.user_id = b.user_id AND w.strategy_id = b.strategy_id
       LEFT JOIN LATERAL (
         SELECT json_agg(job_row) AS jobs FROM (
           SELECT job.user_id, job.strategy_id, job.bot_id, job.job_id, job.job_kind, job.record_state,
             to_char(job.cancelled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS cancelled_at,
             job.lease_owner_id, job.lease_token_hash,
             to_char(job.lease_started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS lease_started_at,
             to_char(job.lease_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS lease_expires_at,
             job.attempt_count, job.max_attempts, job.lease_generation, job.worker_runtime_enabled, job.execution_enabled,
             to_char(job.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
             to_char(job.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at,
             job.payload
           FROM algonex_bot_job_records job
           WHERE job.user_id = b.user_id AND job.strategy_id = b.strategy_id
           ORDER BY job.created_at DESC LIMIT 1001
         ) job_row
       ) j ON TRUE
       WHERE b.user_id = $1 ORDER BY b.updated_at DESC LIMIT 251`,
      [user.userId]
    );
    const report = diagnoseBotWorkerFleet({ ownerId: user.userId, records: rows, nowMs: Date.now(), maxBots: 250, maxJobsPerBot: 1000 });
    return res.json({ ...report, readOnly: true, truncated: rows.length > 250 || rows.some((row: any) => Array.isArray(row.jobs) && row.jobs.length > 1000), schedulerEnabled: false, workerRuntimeEnabled: false, executionEnabled: false });
  } catch (error) {
    console.error('Bot fleet diagnostics failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Bot fleet diagnostics are temporarily unavailable.' });
  }
});

app.get('/api/bots/scheduler-readiness', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Bot registry storage is unavailable because DATABASE_URL is not configured.' });
  try {
    // SELECT-only owner-scoped assessment. It never schedules or dispatches jobs.
    const rows = await webTerminalDb.unsafe(
      'SELECT b.bot_id AS "botId", b.strategy_id AS "strategyId", b.lifecycle_state AS "lifecycleState", b.execution_enabled AS "executionEnabled", w.worker_enabled AS "workerEnabled", w.pause_requested AS "pauseRequested", w.heartbeat_at AS "heartbeatAt", COALESCE(j.pending_staged_jobs, 0)::int AS "pendingStagedJobs", COALESCE(j.expired_staged_jobs, 0)::int AS "expiredStagedJobs" FROM algonex_strategy_bots b LEFT JOIN algonex_bot_worker_control w ON w.user_id = b.user_id AND w.strategy_id = b.strategy_id LEFT JOIN (SELECT user_id, strategy_id, COUNT(*) FILTER (WHERE record_state = 'STAGED' AND expires_at > NOW()) AS pending_staged_jobs, COUNT(*) FILTER (WHERE record_state = 'STAGED' AND expires_at <= NOW()) AS expired_staged_jobs FROM algonex_bot_job_records WHERE user_id = $1 GROUP BY user_id, strategy_id) j ON j.user_id = b.user_id AND j.strategy_id = b.strategy_id WHERE b.user_id = $1 ORDER BY b.updated_at DESC',
      [user.userId]
    );
    const bots = rows.map((row: any) => ({
      botId: row.botId,
      strategyId: row.strategyId,
      lifecycleState: row.lifecycleState,
      ...assessBotSchedulerReadiness({
        lifecycleState: row.lifecycleState,
        workerEnabled: row.workerEnabled,
        pauseRequested: row.pauseRequested,
        heartbeatAt: row.heartbeatAt,
        pendingStagedJobs: Number(row.pendingStagedJobs),
        expiredStagedJobs: Number(row.expiredStagedJobs),
        executionEnabled: row.executionEnabled
      })
    }));
    return res.json({ bots, count: bots.length, eligibleCount: 0, schedulerEnabled: false, workerRuntimeEnabled: false, executionEnabled: false, readOnly: true });
  } catch (error) {
    console.error('Bot scheduler readiness assessment failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Bot scheduler readiness is temporarily unavailable.' });
  }
});


// Owner-only creation of short-lived, non-trading staged job records. No worker claims or dispatches these jobs.
app.post('/api/bots/:strategyId/jobs', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getWebTerminalOwner(req);
  if (!user) return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.', code: 'OWNER_REQUIRED' });
  const strategyId = req.params.strategyId;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(strategyId)) return res.status(400).json({ error: 'Invalid strategy ID.' });
  const kind = req.body?.kind;
  if (!['REFRESH_MARKET_DATA', 'RECONCILE_READ_ONLY_STATE', 'GENERATE_RESEARCH_REPORT'].includes(kind)) {
    return res.status(400).json({ error: 'Job kind is not on the non-trading allowlist.' });
  }
  const idempotencyKey = req.body?.idempotencyKey;
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(idempotencyKey)) {
    return res.status(400).json({ error: 'A valid idempotency key is required.' });
  }
  if (!webTerminalDb) return res.status(503).json({ error: 'Bot job storage is unavailable.' });
  try {
    const outcome = await webTerminalDb.begin(async (tx) => {
      // Use the same strategy-then-bot row-lock order as operator controls and strategy edits.
      const strategyRows = await tx.unsafe(
        'SELECT payload FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2 FOR UPDATE',
        [user.userId, strategyId]
      );
      if (!strategyRows.length) return { ok: false as const, status: 404, error: 'Strategy was not found in this owner workspace.' };
      const rows = await tx.unsafe(
        'SELECT b.bot_id AS "botId", b.lifecycle_state AS "lifecycleState", b.backtesting_enabled AS "backtestingEnabled", b.execution_enabled AS "executionEnabled", w.worker_enabled AS "workerEnabled" FROM algonex_strategy_bots b LEFT JOIN algonex_bot_worker_control w ON w.user_id = b.user_id AND w.strategy_id = b.strategy_id WHERE b.user_id = $1 AND b.strategy_id = $2 FOR UPDATE OF b',
        [user.userId, strategyId]
      );
      if (!rows.length) return { ok: false as const, status: 404, error: 'Registered bot was not found in this owner workspace.' };
      const row = rows[0];
      if (row.lifecycleState !== 'CONFIGURED_DRAFT') {
        return { ok: false as const, status: 409, error: 'Only a configured draft bot can stage a non-trading job.' };
      }
      if (row.workerEnabled !== false || row.backtestingEnabled !== false || row.executionEnabled !== false) {
        return { ok: false as const, status: 409, error: 'Worker runtime, backtesting and broker execution must remain explicitly disabled.' };
      }
      const strategy = validateSavedStrategy(strategyRows[0].payload);
      if (!strategy) return { ok: false as const, status: 409, error: 'Saved strategy configuration is invalid.' };
      const nowMs = Date.now();
      const createdAt = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + 10 * 60_000).toISOString();
      const symbol = typeof strategy.instrument === 'string' ? strategy.instrument.trim().toUpperCase() : '';
      const timeframe = typeof strategy.botSettings?.executionTimeframe === 'string'
        ? strategy.botSettings.executionTimeframe : strategy.timeframe;
      if (!/^[A-Z0-9._/-]{2,32}$/.test(symbol) ||
          !['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'].includes(timeframe)) {
        return { ok: false as const, status: 409, error: 'Strategy symbol or execution timeframe is not valid for a staged read-only task.' };
      }
      const payload = { symbol, timeframe, source: 'cTrader Open API', readOnly: true };
      const jobId = 'job_' + randomBytes(16).toString('hex');
      const checked = validateBotBackgroundJob({
        jobId, ownerId: user.userId, botId: row.botId, strategyId,
        kind, createdAt, expiresAt, payload
      }, nowMs);
      if (!checked.valid || !checked.kind) return { ok: false as const, status: 409, error: checked.reason || 'Staged job validation failed.' };
      const inserted = await tx.unsafe(
        "INSERT INTO algonex_bot_job_records (user_id, strategy_id, bot_id, job_id, idempotency_key, job_kind, payload, record_state, worker_runtime_enabled, execution_enabled, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'STAGED', FALSE, FALSE, $8::timestamptz, $9::timestamptz) ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING job_id",
        [user.userId, strategyId, row.botId, jobId, idempotencyKey, checked.kind, JSON.stringify(payload), createdAt, expiresAt]
      );
      const existing = await tx.unsafe(
        'SELECT user_id AS "ownerId", job_id AS "jobId", strategy_id AS "strategyId", bot_id AS "botId", job_kind AS "kind", payload = $3::jsonb AS "samePayload", record_state AS "recordState", worker_runtime_enabled AS "workerRuntimeEnabled", execution_enabled AS "executionEnabled", expires_at AS "expiresAt" FROM algonex_bot_job_records WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1',
        [user.userId, idempotencyKey, JSON.stringify(payload)]
      );
      if (!existing.length) return { ok: false as const, status: 503, error: 'Staged job was not confirmed in persistent storage.' };
      const stored = existing[0];
      const storedValidation = validateStoredStagedBotJob(stored, {
        ownerId: user.userId, strategyId, botId: row.botId, kind
      }, nowMs);
      if (!storedValidation.valid) return { ok: false as const, status: 409, error: storedValidation.reason };
      return {
        ok: true as const,
        jobId: stored.jobId,
        kind,
        strategyId,
        botId: row.botId,
        created: inserted.length > 0,
        reused: inserted.length === 0,
        expiresAt: storedValidation.expiresAtUtc
      };
    });
    if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.error, workerRuntimeEnabled: false, schedulerEnabled: false, executionEnabled: false });
    return res.status(outcome.created ? 201 : 200).json({
      ...outcome, state: 'STAGED', readOnly: true,
      workerRuntimeEnabled: false, schedulerEnabled: false, backtestingEnabled: false, executionEnabled: false,
      dispatchEnabled: false, jobsClaimed: false
    });
  } catch (error) {
    console.error('Bot job staging failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Non-trading staged job could not be saved.' });
  }
});



// Owner-only cancellation of a staged queue record. This never cancels broker orders or active positions.
app.post('/api/bots/:strategyId/jobs/:jobId/cancel', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getWebTerminalOwner(req);
  if (!user) return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.', code: 'OWNER_REQUIRED' });
  const strategyId = req.params.strategyId;
  const jobId = req.params.jobId;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(strategyId) || !/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) {
    return res.status(400).json({ error: 'Invalid strategy or job identity.' });
  }
  if (!webTerminalDb) return res.status(503).json({ error: 'Bot job storage is unavailable.' });
  try {
    const outcome = await webTerminalDb.begin(async (tx) => {
      // Lock order is strategy, bot, then job to serialize against strategy edits and operator controls.
      const strategyRows = await tx.unsafe(
        'SELECT strategy_id FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2 FOR UPDATE',
        [user.userId, strategyId]
      );
      if (!strategyRows.length) return { ok: false as const, status: 404, error: 'Strategy was not found in this owner workspace.' };
      const bots = await tx.unsafe(
        'SELECT b.bot_id AS "botId", b.lifecycle_state AS "lifecycleState", b.backtesting_enabled AS "backtestingEnabled", b.execution_enabled AS "executionEnabled", w.worker_enabled AS "workerEnabled" FROM algonex_strategy_bots b LEFT JOIN algonex_bot_worker_control w ON w.user_id = b.user_id AND w.strategy_id = b.strategy_id WHERE b.user_id = $1 AND b.strategy_id = $2 FOR UPDATE OF b',
        [user.userId, strategyId]
      );
      if (!bots.length) return { ok: false as const, status: 404, error: 'Registered bot was not found in this owner workspace.' };
      const bot = bots[0];
      if (bot.workerEnabled !== false || bot.backtestingEnabled !== false || bot.executionEnabled !== false) {
        return { ok: false as const, status: 409, error: 'Worker runtime, backtesting and broker execution must remain explicitly disabled.' };
      }
      const jobs = await tx.unsafe(
        'SELECT job_id AS "jobId", record_state AS "recordState", created_at AS "createdAt", worker_runtime_enabled AS "workerRuntimeEnabled", execution_enabled AS "executionEnabled", cancelled_at AS "cancelledAt" FROM algonex_bot_job_records WHERE user_id = $1 AND strategy_id = $2 AND bot_id = $3 AND job_id = $4 FOR UPDATE',
        [user.userId, strategyId, bot.botId, jobId]
      );
      if (!jobs.length) return { ok: false as const, status: 404, error: 'Staged job was not found for this bot.' };
      const job = jobs[0];
      const nowMs = Date.now();
      const checked = validateBotJobCancellation({
        ownerId: user.userId, strategyId, botId: bot.botId, jobId,
        recordState: job.recordState, createdAt: job.createdAt, cancelledAt: job.cancelledAt, workerRuntimeEnabled: job.workerRuntimeEnabled,
        executionEnabled: job.executionEnabled, nowMs
      });
      if (!checked.valid) return { ok: false as const, status: 409, error: checked.errors.join(' ') };
      const cancellation = checked.cancellation;
      if (cancellation.unchanged) {
        return {
          ok: true as const, jobId, strategyId, botId: bot.botId,
          cancelledAtUtc: cancellation.cancelledAtUtc,
          unchanged: true
        };
      }
      const updated = await tx.unsafe(
        "UPDATE algonex_bot_job_records SET record_state = 'CANCELLED', cancelled_at = $5::timestamptz, lease_owner_id = NULL, lease_token_hash = NULL, lease_started_at = NULL, lease_expires_at = NULL WHERE user_id = $1 AND strategy_id = $2 AND bot_id = $3 AND job_id = $4 AND record_state = 'STAGED' AND worker_runtime_enabled = FALSE AND execution_enabled = FALSE RETURNING job_id",
        [user.userId, strategyId, bot.botId, jobId, cancellation.cancelledAtUtc]
      );
      if (!updated.length) throw new Error('Staged job changed during cancellation; no cancellation was confirmed.');
      await appendBotLifecycleAudit(tx, {
        ownerId: user.userId, strategyId, botId: bot.botId,
        eventType: 'BOT_JOB_CANCELLED', lifecycleState: bot.lifecycleState,
        metadata: { action: 'CANCEL_STAGED_JOB', jobId, previousState: 'STAGED', workerRuntimeEnabled: false, executionEnabled: false }
      });
      return {
        ok: true as const, jobId, strategyId, botId: bot.botId,
        cancelledAtUtc: cancellation.cancelledAtUtc, unchanged: false
      };
    });
    if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.error, workerRuntimeEnabled: false, executionEnabled: false });
    return res.json({
      ...outcome, success: true, recordState: 'CANCELLED', readOnlyControlPlane: true,
      workerRuntimeEnabled: false, schedulerEnabled: false, backtestingEnabled: false, executionEnabled: false,
      brokerOrdersCancelled: false, positionsChanged: false
    });
  } catch (error) {
    console.error('Staged bot job cancellation failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Staged job cancellation could not be safely saved.' });
  }
});

// Explicit owner-submitted telemetry persistence. This endpoint never connects to a broker.
app.post('/api/brokers/sync-health-history', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getWebTerminalOwner(req);
  if (!user) return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.', code: 'OWNER_REQUIRED' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Broker telemetry storage is unavailable.' });
  const checked = validateBrokerTelemetryBatch(req.body?.samples, Date.now());
  if (!checked.valid) return res.status(400).json({ error: checked.reason, persisted: false });
  try {
    const result = await webTerminalDb.begin(async (tx) => {
      await tx.unsafe(BROKER_TELEMETRY_PRUNE_OWNER_EXPIRED_SQL, [user.userId]);
      let inserted = 0;
      const scopes = new Map<string, { provider: string; accountRef: string; stream: string }>();
      for (const sample of checked.samples) {
        const key = [sample.provider, sample.canonicalAccountRef, sample.stream].join('|');
        scopes.set(key, { provider: sample.provider, accountRef: sample.canonicalAccountRef, stream: sample.stream });
      }
      // Acquire scope locks in stable order so concurrent batches cannot exceed the per-stream cap.
      for (const [key] of [...scopes.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        await tx.unsafe('SELECT pg_advisory_xact_lock(hashtext($1))', [[user.userId, key].join('|')]);
      }
      for (const sample of checked.samples) {
        const rows = await tx.unsafe(
          'INSERT INTO algonex_broker_sync_telemetry (user_id, provider, canonical_account_ref, stream, observed_at, latency_ms, record_count) VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7) ON CONFLICT (user_id, provider, canonical_account_ref, stream, observed_at) DO NOTHING RETURNING telemetry_id',
          [user.userId, sample.provider, sample.canonicalAccountRef, sample.stream, sample.observedAtUtc, sample.latencyMs, sample.recordCount]
        );
        inserted += rows.length;
      }
      for (const scope of scopes.values()) {
        const args = [user.userId, scope.provider, scope.accountRef, scope.stream];
        await tx.unsafe(BROKER_TELEMETRY_PRUNE_EXPIRED_SQL, args);
        await tx.unsafe(BROKER_TELEMETRY_TRIM_SCOPE_SQL, args);
      }
      return { inserted, duplicates: checked.samples.length - inserted, scopes: scopes.size };
    });
    return res.status(201).json({
      ...result, accepted: checked.samples.length, persisted: true, retentionDays: 30,
      maxRowsPerStream: 500, readOnlyTelemetry: true, brokerRequestsMade: false,
      workerRuntimeEnabled: false, executionEnabled: false, tradingReady: false
    });
  } catch (error) {
    console.error('Broker telemetry persistence failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Broker telemetry history could not be saved.', persisted: false });
  }
});

// Owner-only comparison of stored telemetry with a separately supplied broker snapshot.
app.post('/api/brokers/sync-health-history/validate-snapshot', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getWebTerminalOwner(req);
  if (!user) return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.', code: 'OWNER_REQUIRED' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Broker telemetry storage is unavailable.' });
  const snapshot = req.body?.snapshot;
  if (!snapshot || !['MT5','CTRADER'].includes(snapshot.provider) ||
      typeof snapshot.canonicalAccountRef !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(snapshot.canonicalAccountRef)) {
    return res.status(400).json({ error: 'A normalized snapshot with provider and canonical account reference is required.' });
  }
  try {
    const rows = await webTerminalDb.unsafe(
      'SELECT provider, canonical_account_ref AS "canonicalAccountRef", stream, to_char(observed_at AT TIME ZONE \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') AS "observedAtUtc", latency_ms AS "latencyMs", record_count::int AS "recordCount" FROM algonex_broker_sync_telemetry WHERE user_id = $1 AND provider = $2 AND canonical_account_ref = $3 AND observed_at >= NOW() - INTERVAL \'30 days\' ORDER BY observed_at DESC, telemetry_id DESC LIMIT 501',
      [user.userId, snapshot.provider, snapshot.canonicalAccountRef]
    );
    const truncated = rows.length > 500;
    const samples = rows.slice(0, 500).reverse();
    const validation = validateBrokerTelemetryAgainstSnapshot({
      samples, snapshot, nowMs: Date.now(), maxSamples: 500
    });
    return res.json({
      validation, telemetrySampleCount: samples.length, telemetryTruncated: truncated,
      snapshotSource: 'OWNER_CALLER_SUPPLIED', snapshotVerifiedByServer: false,
      readOnly: true, brokerRequestsMade: false, automaticCollectionEnabled: false,
      workerRuntimeEnabled: false, executionEnabled: false, tradingReady: false
    });
  } catch (error) {
    console.error('Broker telemetry snapshot validation failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Broker telemetry snapshot validation is temporarily unavailable.' });
  }
});

app.get('/api/brokers/sync-health-history', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getWebTerminalOwner(req);
  if (!user) return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.', code: 'OWNER_REQUIRED' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Broker telemetry storage is unavailable.' });
  const provider = req.query.provider === undefined ? null : String(req.query.provider);
  const accountRef = req.query.accountRef === undefined ? null : String(req.query.accountRef);
  const limitValue = Number(req.query.limit ?? 500);
  const limit = Number.isSafeInteger(limitValue) && limitValue >= 1 && limitValue <= 500 ? limitValue : 500;
  if ((provider !== null && !['MT5','CTRADER'].includes(provider)) ||
      (accountRef !== null && !/^[A-Za-z0-9_-]{1,128}$/.test(accountRef))) {
    return res.status(400).json({ error: 'Provider or canonical account reference is invalid.' });
  }
  try {
    const rows = await webTerminalDb.unsafe(
      'SELECT provider, canonical_account_ref AS "canonicalAccountRef", stream, to_char(observed_at AT TIME ZONE \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') AS "observedAtUtc", latency_ms AS "latencyMs", record_count::int AS "recordCount" FROM algonex_broker_sync_telemetry WHERE user_id = $1 AND observed_at >= NOW() - INTERVAL '30 days' AND ($2::text IS NULL OR provider = $2) AND ($3::text IS NULL OR canonical_account_ref = $3) ORDER BY observed_at DESC, telemetry_id DESC LIMIT $4',
      [user.userId, provider, accountRef, limit + 1]
    );
    const truncated = rows.length > limit;
    const samples = rows.slice(0, limit).reverse();
    const report = analyzeBrokerSyncHealth(samples, { nowMs: Date.now(), maxSamples: 500 });
    return res.json({
      report, count: samples.length, truncated, retentionDays: 30, maxRowsPerStream: 500,
      source: 'OWNER_SUBMITTED_PERSISTED_TELEMETRY', readOnly: true,
      automaticCollectionEnabled: false, brokerRequestsMade: false,
      workerRuntimeEnabled: false, executionEnabled: false, tradingReady: false
    });
  } catch (error) {
    console.error('Broker telemetry history read failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Broker telemetry history is temporarily unavailable.' });
  }
});

app.get('/api/bots/jobs/diagnostics', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Bot job storage is unavailable because DATABASE_URL is not configured.' });
  try {
    // Owner-scoped, read-only diagnostics. Never claim, retry, mutate, or delete staged jobs.
    const rows = await webTerminalDb.unsafe(
      'SELECT job_id, strategy_id, bot_id, job_kind, record_state, cancelled_at, lease_owner_id, lease_token_hash, lease_started_at, lease_expires_at, attempt_count, max_attempts, lease_generation, worker_runtime_enabled, execution_enabled, created_at, expires_at, payload FROM algonex_bot_job_records WHERE user_id = $1 ORDER BY created_at DESC LIMIT 101',
      [user.userId]
    );
    const page = pageStagedBotJobDiagnostics(rows, 100);
    const summary = summarizeStagedBotJobs(page.records);
    const outcomeRows = await webTerminalDb.unsafe(
      'SELECT user_id, strategy_id, bot_id, job_id, lease_generation, attempt_count, outcome_idempotency_key, outcome_status, result_code, result_digest, completed_at, recorded_at FROM algonex_bot_job_outcomes WHERE user_id = $1 ORDER BY completed_at DESC LIMIT 51',
      [user.userId]
    );
    const outcomes = diagnoseBotJobOutcomes(outcomeRows, user.userId, Date.now(), 50);
    const reconciliation = reconcileBotJobOutcomeDiagnostics(outcomes.records, summary.jobs);
    return res.json({
      ...summary,
      sampledRecords: summary.total,
      truncated: page.truncated,
      outcomes,
      reconciliation,
      readOnly: true,
      workerRuntimeEnabled: false,
      executionEnabled: false
    });
  } catch (error) {
    console.error('Bot job diagnostics failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Bot job diagnostics are temporarily unavailable.' });
  }
});

app.get('/api/bots', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Bot registry storage is unavailable because DATABASE_URL is not configured.' });
  try {
    // Lazily register strategies created before the bot registry existed.
    await webTerminalDb.begin(async (tx) => {
      const savedStrategies = await tx.unsafe(
        'SELECT payload FROM algonex_strategies WHERE user_id = $1',
        [user.userId]
      );
      for (const row of savedStrategies) {
        const strategy = validateSavedStrategy(row.payload);
        if (strategy) await persistStrategyBotRecord(tx, user.userId, strategy);
      }
    });
    const rows = await webTerminalDb.unsafe(
      'SELECT b.bot_id AS "botId", b.strategy_id AS "strategyId", b.lifecycle_state AS "lifecycleState", b.intended_environment AS "intendedEnvironment", b.backtesting_enabled AS "backtestingEnabled", b.execution_enabled AS "executionEnabled", b.created_at AS "createdAt", b.updated_at AS "updatedAt", s.payload AS strategy, w.worker_enabled AS "workerEnabled", w.pause_requested AS "pauseRequested", w.heartbeat_at AS "heartbeatAt", w.restart_count AS "restartCount", w.last_error AS "lastError" FROM algonex_strategy_bots b JOIN algonex_strategies s ON s.user_id = b.user_id AND s.strategy_id = b.strategy_id LEFT JOIN algonex_bot_worker_control w ON w.user_id = b.user_id AND w.strategy_id = b.strategy_id WHERE b.user_id = $1 ORDER BY b.updated_at DESC',
      [user.userId]
    );
    const bots = rows.map((row: any) => ({
      ...row,
      workerHealth: assessBotWorkerHealth({
        workerEnabled: row.workerEnabled,
        pauseRequested: row.pauseRequested,
        heartbeatAt: row.heartbeatAt
      })
    }));
    return res.json({ bots, count: bots.length, workerRuntimeEnabled: false, backtestingEnabled: false, executionEnabled: false });
  } catch (error) {
    console.error('Bot registry list failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Independent bot records could not be loaded.' });
  }
});



// Owner-only operator lifecycle intent. This route never starts a worker or broker action.
app.post('/api/bots/:strategyId/control', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getWebTerminalOwner(req);
  if (!user) return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.', code: 'OWNER_REQUIRED' });
  const strategyId = req.params.strategyId;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(strategyId)) return res.status(400).json({ error: 'Invalid strategy ID.' });
  const action = req.body?.action;
  if (!['PAUSE', 'STOP', 'RETURN_TO_DRAFT'].includes(action)) return res.status(400).json({ error: 'Unsupported bot lifecycle action.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Bot registry storage is unavailable.' });
  try {
    const outcome = await webTerminalDb.begin(async (tx) => {
      // Lock in the same strategy-then-bot order used by strategy update/delete paths.
      const strategyRows = await tx.unsafe(
        'SELECT payload FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2 FOR UPDATE',
        [user.userId, strategyId]
      );
      if (!strategyRows.length) return { ok: false as const, status: 404, error: 'Strategy was not found in this owner workspace.' };
      const rows = await tx.unsafe(
        'SELECT b.bot_id AS "botId", b.lifecycle_state AS "lifecycleState", b.backtesting_enabled AS "backtestingEnabled", b.execution_enabled AS "executionEnabled", w.worker_enabled AS "workerEnabled", w.pause_requested AS "pauseRequested" FROM algonex_strategy_bots b LEFT JOIN algonex_bot_worker_control w ON w.user_id = b.user_id AND w.strategy_id = b.strategy_id WHERE b.user_id = $1 AND b.strategy_id = $2 FOR UPDATE OF b',
        [user.userId, strategyId]
      );
      if (!rows.length) return { ok: false as const, status: 404, error: 'Bot was not found in this owner workspace.' };
      const row = rows[0];
      const strategy = validateSavedStrategy(strategyRows[0].payload);
      const draftReadiness = strategy ? assessStrategyBotLifecycle({ ...strategy, state: 'Draft' }) : null;
      const checked = validateBotOperatorControl({
        ownerId: user.userId, strategyId, botId: row.botId,
        currentState: row.lifecycleState, action,
        workerEnabled: row.workerEnabled,
        backtestingEnabled: row.backtestingEnabled,
        executionEnabled: row.executionEnabled,
        strategyReady: draftReadiness?.ready === true && draftReadiness.state === 'CONFIGURED_DRAFT'
      });
      if (!checked.valid) return { ok: false as const, status: 409, error: checked.errors.join(' ') };
      const transition = checked.transition;
      if (row.lifecycleState === transition.lifecycleState && row.pauseRequested === transition.pauseRequested) {
        return { ok: true as const, transition, unchanged: true };
      }
      await tx.unsafe(
        'UPDATE algonex_strategy_bots SET lifecycle_state = $3, updated_at = NOW() WHERE user_id = $1 AND strategy_id = $2',
        [user.userId, strategyId, transition.lifecycleState]
      );
      const workerRows = await tx.unsafe(
        'UPDATE algonex_bot_worker_control SET worker_enabled = FALSE, pause_requested = $3, updated_at = NOW() WHERE user_id = $1 AND strategy_id = $2 RETURNING strategy_id',
        [user.userId, strategyId, transition.pauseRequested]
      );
      if (!workerRows.length) throw new Error('Worker control record is missing; lifecycle intent was not committed.');
      await appendBotLifecycleAudit(tx, {
        ownerId: user.userId, strategyId, botId: row.botId,
        eventType: transition.eventType, lifecycleState: transition.lifecycleState,
        metadata: { action: transition.action, previousState: transition.previousState, workerRuntimeEnabled: false, executionEnabled: false }
      });
      return { ok: true as const, transition, unchanged: false };
    });
    if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.error, workerRuntimeEnabled: false, backtestingEnabled: false, executionEnabled: false });
    return res.json({ ...outcome.transition, success: true, unchanged: outcome.unchanged, readOnlyControlPlane: true });
  } catch (error) {
    console.error('Bot operator lifecycle control failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Bot lifecycle control could not be safely saved.' });
  }
});

app.get('/api/strategies', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Strategy storage is unavailable because DATABASE_URL is not configured.' });
  try {
    const rows = await webTerminalDb.unsafe(
      'SELECT payload FROM algonex_strategies WHERE user_id = $1 ORDER BY updated_at DESC',
      [user.userId]
    );
    return res.json({ strategies: rows.map((row: any) => row.payload) });
  } catch (error) {
    console.error('Strategy list failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Saved strategies could not be loaded.' });
  }
});

app.post('/api/strategies', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Strategy storage is unavailable because DATABASE_URL is not configured.' });
  const strategy = validateSavedStrategy(req.body?.strategy);
  if (!strategy || strategy.state !== 'Draft') return res.status(400).json({ error: 'Only a valid strategy draft can be saved. Bot execution states are not accepted.' });
  try {
    await webTerminalDb.begin(async (tx) => {
      await tx.unsafe(
        'INSERT INTO algonex_strategies (user_id, strategy_id, payload) VALUES ($1, $2, $3::jsonb) ON CONFLICT (user_id, strategy_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()',
        [user.userId, strategy.id, JSON.stringify(strategy)]
      );
      await persistStrategyBotRecord(tx, user.userId, strategy);
      const lifecycle = assessStrategyBotLifecycle(strategy);
      await appendBotLifecycleAudit(tx, { ownerId: user.userId, strategyId: strategy.id, botId: lifecycle.botId, eventType: 'STRATEGY_DRAFT_SAVED', lifecycleState: lifecycle.state, metadata: { action: 'create_or_save' } });
    });
    mt5Gateway.audit('INFO', 'STRATEGY_SAVED', 'Strategy draft saved to persistent workspace storage.', { userId: user.userId, meta: { strategyId: strategy.id } });
    return res.status(201).json({ strategy });
  } catch (error) {
    console.error('Strategy save failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Strategy draft could not be saved.' });
  }
});

app.put('/api/strategies/:id', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Strategy storage is unavailable because DATABASE_URL is not configured.' });
  const strategy = validateSavedStrategy(req.body?.strategy);
  if (!strategy || strategy.id !== req.params.id) return res.status(400).json({ error: 'Strategy update is invalid or its ID does not match.' });
  try {
    const rows = await webTerminalDb.begin(async (tx) => {
      const updated = await tx.unsafe(
        'UPDATE algonex_strategies SET payload = $3::jsonb, updated_at = NOW() WHERE user_id = $1 AND strategy_id = $2 RETURNING payload',
        [user.userId, strategy.id, JSON.stringify(strategy)]
      );
      if (updated.length) await persistStrategyBotRecord(tx as typeof webTerminalDb, user.userId, strategy);
      if (updated.length) {
        const lifecycle = assessStrategyBotLifecycle(strategy);
        await appendBotLifecycleAudit(tx, { ownerId: user.userId, strategyId: strategy.id, botId: lifecycle.botId, eventType: 'STRATEGY_DRAFT_UPDATED', lifecycleState: lifecycle.state, metadata: { action: 'update' } });
      }
      return updated;
    });
    if (!rows.length) return res.status(404).json({ error: 'Saved strategy was not found in this workspace.' });
    mt5Gateway.audit('INFO', 'STRATEGY_UPDATED', 'Saved strategy draft updated.', { userId: user.userId, meta: { strategyId: strategy.id } });
    return res.json({ strategy: rows[0].payload });
  } catch (error) {
    console.error('Strategy update failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Strategy update could not be saved.' });
  }
});

app.post('/api/strategies/:id/approve-snapshot', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user || user.role !== 'OWNER') return res.status(403).json({ error: 'Verified ALGONEX Owner approval is required.' });
  if (req.body?.confirmApproval !== true) return res.status(400).json({ error: 'Set confirmApproval to true to explicitly approve this exact strategy version.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Strategy snapshot storage is unavailable because DATABASE_URL is not configured.' });
  try {
    const rows = await webTerminalDb.unsafe(
      'SELECT payload FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2',
      [user.userId, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Saved strategy was not found in this workspace.' });
    const strategy = validateSavedStrategy(rows[0].payload);
    if (!strategy) return res.status(409).json({ error: 'Saved strategy is invalid and cannot be approved.' });
    const readiness = assessStrategyReadiness(strategy);
    const approved = createApprovedStrategySnapshot({
      strategy, ownerUserId: user.userId, approvedByOwner: true,
      approvedAtUtc: new Date().toISOString(), readinessStatus: readiness.status
    });
    if (!approved.ready || !approved.snapshot) return res.status(409).json({ error: 'Strategy has not passed the required review gate.', details: approved.errors });
    const snapshot = approved.snapshot;
    await webTerminalDb.unsafe(
      'INSERT INTO algonex_strategy_snapshots (user_id, strategy_id, snapshot_id, payload) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT (user_id, strategy_id, snapshot_id) DO NOTHING',
      [user.userId, strategy.id, snapshot.snapshotId, JSON.stringify(snapshot)]
    );
    // A content-addressed snapshot may already exist. Return the immutable record
    // actually stored, rather than a newly generated approval timestamp that was
    // discarded by ON CONFLICT DO NOTHING.
    const persistedRows = await webTerminalDb.unsafe(
      'SELECT payload FROM algonex_strategy_snapshots WHERE user_id = $1 AND strategy_id = $2 AND snapshot_id = $3',
      [user.userId, strategy.id, snapshot.snapshotId]
    );
    if (!persistedRows.length) throw new Error('Approved strategy snapshot was not persisted.');
    const persistedSnapshot = persistedRows[0].payload;
    const persistedIntegrity = verifyApprovedStrategySnapshot(persistedSnapshot, user.userId, strategy.id);
    if (!persistedIntegrity.valid) {
      return res.status(409).json({ error: 'Stored approved strategy snapshot failed its integrity check.', details: persistedIntegrity.reason });
    }
    const lifecycle = assessStrategyBotLifecycle(strategy);
    try {
      await webTerminalDb.begin(async (tx: any) => appendBotLifecycleAudit(tx, {
        ownerId: user.userId, strategyId: strategy.id, botId: lifecycle.botId,
        eventType: 'STRATEGY_SNAPSHOT_APPROVED', lifecycleState: lifecycle.state,
        metadata: { snapshotId: persistedSnapshot.snapshotId, readinessStatus: readiness.status }
      }));
    } catch (auditError) {
      // Approval integrity is authoritative; an audit-store outage must not turn
      // a successfully persisted immutable approval into a misleading failure.
      console.warn('Bot lifecycle approval audit could not be recorded:', auditError instanceof Error ? auditError.message : 'unknown');
    }
    mt5Gateway.audit('WARN', 'STRATEGY_SNAPSHOT_OWNER_APPROVED', 'Owner approved an immutable strategy definition snapshot; backtesting and execution remain disabled.', {
      userId: user.userId, meta: { strategyId: strategy.id, snapshotId: persistedSnapshot.snapshotId }
    });
    return res.status(201).json({ snapshot: persistedSnapshot, readiness, backtestingEnabled: false, executionEnabled: false });
  } catch (error) {
    console.error('Strategy snapshot approval failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Strategy approval snapshot could not be stored.' });
  }
});

app.get('/api/strategies/:id/snapshots', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user || user.role !== 'OWNER') return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Strategy snapshot storage is unavailable.' });
  try {
    const [snapshotRows, strategyRows] = await Promise.all([
      webTerminalDb.unsafe(
        'SELECT payload FROM algonex_strategy_snapshots WHERE user_id = $1 AND strategy_id = $2 ORDER BY created_at DESC',
        [user.userId, req.params.id]
      ),
      webTerminalDb.unsafe(
        'SELECT payload FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2',
        [user.userId, req.params.id]
      )
    ]);
    if (!strategyRows.length) return res.status(404).json({ error: 'Saved strategy was not found in this workspace.' });
    const currentStrategy = validateSavedStrategy(strategyRows[0].payload);
    if (!currentStrategy) return res.status(409).json({ error: 'Current saved strategy failed validation.' });
    const snapshots = snapshotRows.map((row: any) => row.payload);
    const invalid = snapshots.find((snapshot: unknown) => !verifyApprovedStrategySnapshot(snapshot, user.userId, req.params.id).valid);
    if (invalid) return res.status(409).json({ error: 'A stored strategy snapshot failed its integrity check.' });
    const currentStrategyHash = hashStrategyDefinition(currentStrategy);
    const latestSnapshot = snapshots[0] || null;
    return res.json({
      snapshots,
      count: snapshots.length,
      currentStrategyHash,
      latestSnapshotMatchesCurrent: Boolean(latestSnapshot && latestSnapshot.contentHash === currentStrategyHash),
      backtestingEnabled: false,
      executionEnabled: false
    });
  } catch (error) {
    console.error('Strategy snapshot list failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Strategy snapshots could not be loaded.' });
  }
});

app.get('/api/strategies/:id/snapshots/:snapshotId', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user || user.role !== 'OWNER') return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.' });
  if (!/^[a-f0-9]{64}$/.test(req.params.snapshotId)) return res.status(400).json({ error: 'Snapshot ID must be a SHA-256 fingerprint.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Strategy snapshot storage is unavailable.' });
  try {
    const rows = await webTerminalDb.unsafe(
      'SELECT payload FROM algonex_strategy_snapshots WHERE user_id = $1 AND strategy_id = $2 AND snapshot_id = $3',
      [user.userId, req.params.id, req.params.snapshotId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Approved strategy snapshot was not found.' });
    const snapshot = rows[0].payload;
    const integrity = verifyApprovedStrategySnapshot(snapshot, user.userId, req.params.id);
    if (!integrity.valid) return res.status(409).json({ error: 'Stored strategy snapshot failed its integrity check.', details: integrity.reason });
    return res.json({ snapshot, integrity, backtestingEnabled: false, executionEnabled: false });
  } catch (error) {
    console.error('Strategy snapshot read failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Approved strategy snapshot could not be loaded.' });
  }
});

app.delete('/api/strategies/:id', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user) return res.status(401).json({ error: 'A valid ALGONEX workspace session is required.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Strategy storage is unavailable because DATABASE_URL is not configured.' });
  try {
    const rows = await webTerminalDb.unsafe(
      'DELETE FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2 RETURNING strategy_id',
      [user.userId, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Saved strategy was not found in this workspace.' });
    mt5Gateway.audit('WARN', 'STRATEGY_DELETED', 'Saved strategy draft deleted.', { userId: user.userId, meta: { strategyId: req.params.id } });
    return res.json({ ok: true });
  } catch (error) {
    console.error('Strategy delete failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Strategy could not be deleted.' });
  }
});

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
    aiEnabled: false,
    aiProviders: { local: false, chatgpt: false, gemini: false },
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
app.use('/api/mt5', enforceGatewayIpAccess, createMT5Router(mt5Gateway, {
  getOwnerPasswordHash: async () => {
    if (!webTerminalDb) throw new Error('Owner credential database is unavailable.');
    const rows = await webTerminalDb.unsafe('SELECT password_hash FROM algonex_owner_credentials WHERE id = 1');
    return rows[0]?.password_hash || '';
  },
  setOwnerPasswordHash: async (hash: string, updatedBy: string) => {
    if (!webTerminalDb) throw new Error('Owner credential database is unavailable.');
    await webTerminalDb.unsafe(
      'INSERT INTO algonex_owner_credentials (id, password_hash, updated_at, updated_by) VALUES (1, $1, NOW(), $2) ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = NOW(), updated_by = EXCLUDED.updated_by',
      [hash, updatedBy]
    );
  }
}, {
  onAuthenticatedStateSync: async (snapshot, terminal) => {
    if (!webTerminalDb) throw new Error('Durable account equity history database is unavailable.');
    const record = buildAccountEquityHistoryRecord(snapshot, terminal);
    if (!record) throw new Error('Authenticated account snapshot failed durable equity-history validation.');
    const persisted = await persistAccountEquityHistorySnapshot(webTerminalDb as any, record);
    if (!persisted.saved && !persisted.duplicate) throw new Error(persisted.reason || 'Equity history append failed.');
  }
}));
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

// AI provider integration is intentionally disabled: no Gemini or paid model API calls.
app.post('/api/ai/chat', (_req, res) => res.status(503).json({
  error: 'AI chat is disabled because no model provider has been approved for ALGONEX. Strategy source extraction remains deterministic and source-only.',
  code: 'AI_PROVIDER_DISABLED'
}));

// Legacy free-text strategy generation is disabled to prevent invented rules.
app.post('/api/ai/generate-strategy', (_req, res) => res.status(410).json({ error: 'Source material is required.', code: 'SOURCE_REQUIRED' }));

// Extract strategy rules only from original source material supplied by the owner.
app.post('/api/ai/extract-source-strategy', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sourceOwner = getStrategyWorkspaceUser(req);
  if (!sourceOwner || !isOwnerSourceExtractionRole(sourceOwner.role)) return res.status(403).json({
    error: 'Verified ALGONEX Owner access is required to extract strategy source material.',
    code: 'OWNER_REQUIRED'
  });
  const body = req.body || {};
  const kind = ['youtube', 'document', 'transcript', 'custom'].includes(body.sourceKind) ? body.sourceKind : null;
  let source = typeof body.sourceText === 'string' ? body.sourceText.trim() : '';
  let title = typeof body.sourceTitle === 'string' ? body.sourceTitle.slice(0, 240) : 'Provided source';
  const url = isValidYouTubeVideoUrl(body.sourceUrl) ? body.sourceUrl.slice(0, 1000) : '';
  if (!kind) return res.status(400).json({ error: 'Select a supported source type.', code: 'SOURCE_KIND_REQUIRED' });
  if (kind === 'youtube' && !url) return res.status(400).json({ error: 'A valid YouTube URL is required.', code: 'YOUTUBE_URL_INVALID' });
  let transcriptMetadata: { videoId:string; languageCode:string; isAutoGenerated:boolean; lineCount:number } | null = null;
  if (kind === 'youtube' && source.length < 80) {
    try {
      const transcript = await fetchYouTubeTranscript(url);
      source = transcript.text;
      transcriptMetadata = { videoId: transcript.videoId, languageCode: transcript.languageCode, isAutoGenerated: transcript.isAutoGenerated, lineCount: transcript.lineCount };
      if (title === 'Provided source' && transcript.title) title = transcript.title;
    } catch (error) {
      return res.status(422).json({
        error: error instanceof Error ? error.message : 'Public YouTube captions could not be retrieved. Paste the transcript text to continue.',
        code: 'YOUTUBE_CAPTIONS_UNAVAILABLE',
        transcriptFetched: false,
        fallback: 'Paste the transcript text with timestamps; no transcript or trading rule is fabricated.'
      });
    }
  }
  if (source.length < (kind === 'custom' ? 30 : 80)) return res.status(400).json({ error: kind === 'custom' ? 'Describe your strategy in at least 30 characters.' : 'At least 80 characters of source text are required.', code: 'SOURCE_TEXT_REQUIRED' });
  if (source.length > 50000) return res.status(413).json({ error: 'Split source into sections under 50,000 characters.', code: 'SOURCE_TOO_LONG' });

  // Deterministic extraction only: retain verbatim source lines and never ask an LLM
  // to infer rules. This deliberately produces no executable signals or backtest results.
  const parsedSource = buildSourceEvidenceLines(source);
  if (parsedSource.truncated) return res.status(413).json({
    error: 'This source contains more than 500 extractable evidence lines. Split it into smaller sections so no source text is silently omitted.',
    code: 'SOURCE_EVIDENCE_LINES_LIMIT',
    maxEvidenceLines: 500
  });
  const lines = parsedSource.lines;
  const groupedSource = groupStrategySourceLines(lines);
  const { buckets, evidence, stopLoss, takeProfit, positionSizing } = groupedSource;
  const structuredSuggestions = suggestStructuredStrategyRules(buckets, evidence);
  const pineScriptResult = buildSourceSignalIndicator(structuredSuggestions.entryConditions, structuredSuggestions.exitConditions);
  if (evidence.length > 100) return res.status(413).json({
    error: 'This source produces more than 100 distinct evidence records. Split it into smaller sections so every extracted rule can retain its source quotation and locator.',
    code: 'SOURCE_EVIDENCE_RECORDS_LIMIT',
    evidenceCount: evidence.length,
    maxEvidenceRecords: 100
  });
  const missingInformation: string[] = [];
  if (!buckets.entryRules.length) missingInformation.push('No explicit entry condition was identified. Add the exact entry rule.');
  if (!buckets.exitRules.length) missingInformation.push('No explicit exit condition was identified. Add the exact exit rule.');
  if (!stopLoss) missingInformation.push('Stop-loss rule was not explicitly identified.');
  if (!takeProfit) missingInformation.push('Take-profit rule was not explicitly identified.');
  if (!positionSizing) missingInformation.push('Position sizing was not explicitly identified.');
  if (!buckets.riskControls.length) missingInformation.push('No explicit risk-control rule was identified.');
  const ambiguities = ['This is a deterministic keyword-assisted grouping of verbatim source lines, not an AI interpretation. Review every classification and move or edit rules manually before approval.'];
  if (kind === 'youtube' && transcriptMetadata) ambiguities.push('Public captions were fetched from the video. Review caption accuracy; auto-generated captions may contain transcription errors.');
  else if (kind === 'youtube') ambiguities.push('The video URL was recorded and the supplied transcript text was used.');
  if (kind === 'document') ambiguities.push('Only the text pasted or uploaded in a supported text format was read; unsupported document formats are not processed.');
  const safeName = typeof body.strategyName === 'string' && body.strategyName.trim() ? body.strategyName.trim().slice(0, 120) : title.replace(/\.[^.]+$/, '').slice(0, 120);
  const strategy = {
    name: safeName || 'Source-derived strategy draft',
    summary: 'Verbatim source lines grouped by trading keywords. Exact supported patterns may be offered as cited structured suggestions; every suggestion requires owner verification and no missing rules are invented.',
    instrument: typeof body.instrument === 'string' && body.instrument.trim() ? body.instrument.trim().slice(0, 32) : null,
    timeframe: typeof body.timeframe === 'string' && body.timeframe.trim() ? body.timeframe.trim().slice(0, 12) : null,
    entryRules: buckets.entryRules,
    exitRules: buckets.exitRules,
    stopLoss,
    takeProfit,
    positionSizing,
    riskControls: buckets.riskControls,
    managementRules: buckets.managementRules,
    ambiguities,
    missingInformation,
    evidence,
    suggestedEntryConditions: structuredSuggestions.entryConditions,
    suggestedExitConditions: structuredSuggestions.exitConditions,
    riskSettingSuggestions: structuredSuggestions.riskSettings,
    structuredRuleAmbiguities: structuredSuggestions.ambiguities,
    pineScriptMode: pineScriptResult.mode,
    pineScriptUnsupportedConditions: pineScriptResult.unsupportedConditions,
    pineScript: pineScriptResult.script
  };
  return res.json({ strategy, source: { kind, title, url, charactersRead: source.length, extractionMethod: 'deterministic-grouping-with-exact-pattern-suggestions', transcriptFetched: Boolean(transcriptMetadata), transcript: transcriptMetadata, transcriptText: transcriptMetadata ? source : null }, status: 'DRAFT_REQUIRES_OWNER_REVIEW' });
});
// Performance analysis must use broker-confirmed records and an approved provider.
app.post('/api/ai/analyze-performance', (_req, res) => res.status(503).json({
  error: 'AI performance analysis is disabled until a model provider is explicitly approved. No sample recommendations or invented metrics are returned.',
  code: 'AI_PROVIDER_DISABLED'
}));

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

// Owner-only combined strategy-to-bot readiness assessment. This is diagnostic only.
app.post('/api/strategies/bot-readiness', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user || user.role !== 'OWNER') return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.' });
  const strategyId = typeof req.body?.strategyId === 'string' ? req.body.strategyId.trim() : '';
  const snapshotId = typeof req.body?.snapshotId === 'string' ? req.body.snapshotId : '';
  const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId.trim() : '';
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(strategyId) || !/^[a-f0-9]{64}$/.test(snapshotId) ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(accountId)) {
    return res.status(400).json({ error: 'Provide a valid strategy ID, exact SHA-256 approved snapshot ID and MT5 account ID.', code: 'INVALID_BOT_READINESS_REQUEST' });
  }
  if (!webTerminalDb) return res.status(503).json({ error: 'Strategy readiness storage is unavailable.' });
  try {
    const rows = await webTerminalDb.unsafe(
      `SELECT s.payload AS strategy_payload, snap.payload AS snapshot_payload,
              w.worker_enabled, w.pause_requested, w.heartbeat_at
       FROM algonex_strategies s
       JOIN algonex_strategy_snapshots snap
         ON snap.user_id = s.user_id AND snap.strategy_id = s.strategy_id AND snap.snapshot_id = $3
       LEFT JOIN algonex_bot_worker_control w
         ON w.user_id = s.user_id AND w.strategy_id = s.strategy_id
       WHERE s.user_id = $1 AND s.strategy_id = $2
       LIMIT 1`,
      [user.userId, strategyId, snapshotId]
    );
    if (!rows.length) return res.status(404).json({
      error: 'The owner-scoped strategy or exact approved snapshot was not found.',
      code: 'STRATEGY_OR_SNAPSHOT_NOT_FOUND',
      workerRuntimeEnabled: false, schedulerEnabled: false, backtestingEnabled: false, executionEnabled: false
    });
    const strategy = validateSavedStrategy(rows[0].strategy_payload);
    if (!strategy) return res.status(422).json({
      error: 'The saved strategy failed schema validation.',
      code: 'SAVED_STRATEGY_INVALID',
      workerRuntimeEnabled: false, schedulerEnabled: false, backtestingEnabled: false, executionEnabled: false
    });
    // Inspect only MT5 records already ingested through the authenticated terminal protocol.
    // This route does not poll a broker, request a terminal snapshot or initiate a sync.
    const account = mt5Gateway.store.getAccounts().find((item) => item.accountId === accountId) ?? null;
    const terminal = account
      ? mt5Gateway.store.getTerminals().find((item) => item.terminalId === account.terminalId) ?? null
      : null;
    const ownerAccount = account?.userId === user.userId && terminal?.userId === user.userId;
    const evidence = assessTrustedMt5ReadinessEvidence({
      ownerUserId: user.userId,
      strategyInstrument: strategy.instrument,
      strategyTimeframe: strategy.timeframe,
      account: ownerAccount ? account as unknown as Record<string, unknown> : null,
      terminal: ownerAccount ? terminal as unknown as Record<string, unknown> : null,
      symbols: ownerAccount ? mt5Gateway.store.getSymbols().filter((item) => item.accountId === accountId) as unknown as Array<Record<string, unknown>> : [],
      candles: ownerAccount ? (mt5Gateway.store.getCandles().find((item) =>
        item.accountId === accountId &&
        normalizeBrokerSymbol(item.symbol) === normalizeBrokerSymbol(strategy.instrument) &&
        item.timeframe.toUpperCase() === String(strategy.timeframe).trim().toUpperCase()
      ) ?? null) as unknown as Record<string, unknown> | null : null,
      positions: ownerAccount ? mt5Gateway.store.getPositions().filter((item) => item.accountId === accountId) as unknown as Array<Record<string, unknown>> : [],
      orders: ownerAccount ? mt5Gateway.store.getOrders().filter((item) => item.accountId === accountId) as unknown as Array<Record<string, unknown>> : []
    });
    let equityHistory = null;
    let capitalCoherence: ReturnType<typeof assessAccountEquityCapitalCoherence> | null = null;
    if (ownerAccount && webTerminalDb && terminal) {
      const historyRows = await webTerminalDb.unsafe(
        `SELECT user_id, account_id, terminal_id, bucket_at, captured_at, currency,
                balance::text AS balance, equity::float8 AS equity, source,
                hash_version, previous_hash, record_hash
         FROM algonex_account_equity_history
         WHERE user_id = $1 AND account_id = $2 AND terminal_id = $3
         ORDER BY captured_at DESC
         LIMIT 100000`,
        [user.userId, accountId, terminal.terminalId]
      );
      // Exclude the current sync row so the comparison is against an independent
      // prior durable observation, not a copy of the same live snapshot.
      const currentCapturedAt = Date.parse(account.updatedAtUtc);
      const priorDurableCapital = historyRows.find((row) =>
        new Date(row.captured_at).getTime() < currentCapturedAt
      ) as Record<string, any> | undefined;
      capitalCoherence = assessAccountEquityCapitalCoherence({
        current: {
          userId: user.userId, accountId, terminalId: terminal.terminalId,
          source: 'MT5_AUTHENTICATED', currency: account.currency,
          balance: Number(account.balance), equity: Number(account.equity),
          capturedAt: currentCapturedAt
        },
        durable: priorDurableCapital ? {
          userId: String(priorDurableCapital.user_id), accountId: String(priorDurableCapital.account_id),
          terminalId: String(priorDurableCapital.terminal_id), source: String(priorDurableCapital.source),
          currency: String(priorDurableCapital.currency), balance: Number(priorDurableCapital.balance),
          equity: Number(priorDurableCapital.equity), capturedAt: new Date(priorDurableCapital.captured_at).toISOString()
        } : null,
        nowMs: Date.now(), minimumCapturedAt: terminal.registeredAtUtc, maxAgeMs: 60_000, maxDriftPercent: 0.25
      });
      equityHistory = assessAccountEquityHistory({
        ownerUserId: user.userId,
        accountId,
        terminalId: terminal.terminalId,
        accountCurrency: account.currency,
        accountUpdatedAtUtc: account.updatedAtUtc,
        terminalRegisteredAtUtc: terminal.registeredAtUtc,
        snapshots: historyRows.map((row) => ({
          userId: row.user_id, accountId: row.account_id, terminalId: row.terminal_id,
          capturedAt: new Date(row.captured_at).toISOString(), currency: row.currency,
          equity: Number(row.equity), source: row.source
        })),
        integrity: verifyAccountEquityHistoryChain(historyRows)
      });
    }
    const portfolioRisk = assessMt5PortfolioRiskPreflight({
      ownerUserId: user.userId,
      account: ownerAccount ? account : null,
      strategyRiskSettings: strategy.botSettings,
      positions: ownerAccount ? mt5Gateway.store.getPositions().filter((item) => item.accountId === accountId) : [],
      orders: ownerAccount ? mt5Gateway.store.getOrders().filter((item) => item.accountId === accountId) : [],
      symbols: ownerAccount ? mt5Gateway.store.getSymbols().filter((item) => item.accountId === accountId) : [],
      equityHistory,
      capitalCoherence
    });
    const brokerChecks = { ...evidence.checks, portfolioRiskReady: portfolioRisk.portfolioRiskReady };
    const report = assessStrategyBotReadiness({
      strategy,
      ownerUserId: user.userId,
      snapshotId,
      approvedSnapshot: rows[0].snapshot_payload,
      broker: brokerChecks,
      worker: {
        workerEnabled: rows[0].worker_enabled === true,
        pauseRequested: rows[0].pause_requested === true,
        heartbeatAt: rows[0].heartbeat_at ?? undefined
      }
    });
    return res.json({
      ...report,
      readOnly: true,
      brokerEvidence: {
        status: evidence.status,
        source: evidence.evidence.source,
        ownerScoped: evidence.evidence.ownerScoped,
        checks: evidence.checks,
        details: evidence.evidence,
        blockers: evidence.blockers,
        portfolioRisk: { ...portfolioRisk, capitalCoherence },
        brokerRequestsMade: false,
        snapshotFetchedDuringAssessment: false,
        ownerSubmittedTelemetryAcceptedAsProof: false
      },
      note: 'Authenticated MT5 state already stored by the server was inspected without broker polling. Portfolio-risk approval requires continuous durable one-minute equity history; cTrader evidence is not included. A ready preflight never authorizes job staging, worker startup, backtesting or execution.',
      workerRuntimeEnabled: false,
      jobStagingEnabled: false,
      schedulerEnabled: false,
      backtestingEnabled: false,
      executionEnabled: false
    });
  } catch (error) {
    console.error('Strategy bot readiness assessment failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Strategy bot readiness could not be assessed safely.' });
  }
});

// Exact approved-snapshot binding preflight only. This route never runs a simulation.
app.post('/api/strategies/backtest', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user || user.role !== 'OWNER') return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.' });
  const strategyId = typeof req.body?.strategyId === 'string' ? req.body.strategyId : '';
  const snapshotId = typeof req.body?.snapshotId === 'string' ? req.body.snapshotId : '';
  if (!strategyId.trim() || !/^[a-f0-9]{64}$/.test(snapshotId)) {
    return res.status(400).json({ error: 'Provide a strategy ID and exact SHA-256 approved snapshot ID.', code: 'INVALID_BACKTEST_BINDING' });
  }
  if (!webTerminalDb) return res.status(503).json({ error: 'Approved strategy storage is unavailable.' });
  try {
    const [snapshotRows, strategyRows] = await Promise.all([
      webTerminalDb.unsafe(
        'SELECT payload FROM algonex_strategy_snapshots WHERE user_id = $1 AND strategy_id = $2 AND snapshot_id = $3',
        [user.userId, strategyId, snapshotId]
      ),
      webTerminalDb.unsafe(
        'SELECT payload FROM algonex_strategies WHERE user_id = $1 AND strategy_id = $2',
        [user.userId, strategyId]
      )
    ]);
    if (!snapshotRows.length) return res.status(404).json({ error: 'Exact owner-approved snapshot was not found.', code: 'APPROVED_SNAPSHOT_NOT_FOUND' });
    if (!strategyRows.length) return res.status(404).json({ error: 'Current saved strategy was not found.', code: 'STRATEGY_NOT_FOUND' });
    const currentStrategy = validateSavedStrategy(strategyRows[0].payload);
    const result = validateApprovedBacktestBinding({
      ownerUserId: user.userId, strategyId, snapshotId,
      snapshot: snapshotRows[0].payload, currentStrategy
    });
    if (!result.ready) return res.status(409).json({
      error: 'Approved snapshot binding failed. No backtest was run.',
      code: 'APPROVED_SNAPSHOT_BINDING_FAILED',
      details: result.errors, backtestingEnabled: false, executionEnabled: false
    });
    return res.json({
      preflightOnly: true, binding: result.binding,
      message: 'Exact current-version owner-approved snapshot verified. Historical data and cost readiness are still separate gates; no simulation was run.',
      backtestingEnabled: false, executionEnabled: false
    });
  } catch (error) {
    console.error('Approved backtest binding failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Approved snapshot binding could not be verified.' });
  }
});



// Owner-scoped, read-only history. Reports are written only by a future trusted server-side simulation workflow.
app.get('/api/strategies/:id/backtest-reports', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user || user.role !== 'OWNER') return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.' });
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid strategy ID.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Backtest report storage is unavailable.' });
  const pagination = parseBacktestReportHistoryPagination(
    req.query.limit, req.query.offset, req.query.cursorCreatedAt, req.query.cursorRunId
  );
  if (!pagination.valid) return res.status(400).json({ error: pagination.error });
  const { limit, offset, cursor } = pagination.value;
  try {
    const historyQuery = buildBacktestReportHistoryQuery(user.userId, req.params.id, { limit, offset, cursor });
    const rows = await webTerminalDb.unsafe(historyQuery.query, historyQuery.parameters);
    const truncated = rows.length > limit;
    const pageRows = rows.slice(0, limit);
    const reports = pageRows.map((row: any) => ({
      runId: String(row.run_id),
      strategyId: row.strategy_id,
      snapshotId: row.snapshot_id,
      strategyContentHash: row.strategy_content_hash,
      symbol: row.symbol,
      timeframe: row.timeframe,
      environment: row.environment,
      accountCurrency: row.account_currency,
      initialCapital: Number(row.initial_capital),
      result: row.result_payload,
      createdAtUtc: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString()
    }));
    const lastReport = reports[reports.length - 1];
    const nextCursor = truncated && lastReport
      ? { createdAtUtc: lastReport.createdAtUtc, runId: lastReport.runId }
      : null;
    const nextOffset = !cursor && truncated && offset + limit <= 5000 ? offset + limit : null;
    return res.json({
      reports, count: reports.length, truncated, nextCursor, nextOffset,
      paginationLimitReached: !cursor && truncated && offset + limit > 5000,
      paginationMode: cursor ? 'cursor' : 'offset',
      readOnly: true, simulationEnabled: false, backtestingEnabled: false, executionEnabled: false
    });
  } catch (error) {
    console.error('Backtest report history read failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Backtest report history could not be loaded.' });
  }
});

/**
 * Owner-only read-only integrity verification. The entire owner chain is checked because
 * predecessor hashes span strategies; no report payload is accepted from the client.
 */
app.get('/api/strategies/:id/backtest-reports/integrity', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user || user.role !== 'OWNER') return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.' });
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid strategy ID.' });
  if (!webTerminalDb) return res.status(503).json({ error: 'Backtest report storage is unavailable.' });
  try {
    const [chainRows, missingRows, strategyRows] = await Promise.all([
      webTerminalDb.unsafe(
        'SELECT i.chain_position, i.run_id, i.user_id AS integrity_user_id, i.strategy_id AS integrity_strategy_id, i.previous_hash, i.report_hash, r.user_id AS report_user_id, r.strategy_id AS report_strategy_id, r.snapshot_id, r.strategy_content_hash, r.result_payload, r.created_at FROM algonex_backtest_report_integrity i INNER JOIN algonex_backtest_reports r ON r.run_id = i.run_id WHERE i.user_id = $1 ORDER BY i.chain_position ASC',
        [user.userId]
      ),
      webTerminalDb.unsafe(
        'SELECT COUNT(*)::int AS missing_count FROM algonex_backtest_reports r LEFT JOIN algonex_backtest_report_integrity i ON i.run_id = r.run_id WHERE r.user_id = $1 AND i.run_id IS NULL',
        [user.userId]
      ),
      webTerminalDb.unsafe(
        'SELECT COUNT(*)::int AS report_count FROM algonex_backtest_reports WHERE user_id = $1 AND strategy_id = $2',
        [user.userId, req.params.id]
      )
    ]);
    const missingCount = Number(missingRows[0]?.missing_count ?? 0);
    const verification = verifyPersistedBacktestReportRows(chainRows, missingCount);
    return res.json({
      strategyId: req.params.id,
      integrityValid: verification.valid,
      checkedOwnerChainRecords: verification.checked,
      ownerChainRecords: chainRows.length,
      latestIntegrityHash: verification.latestHash,
      ownerReportsMissingIntegrity: verification.missingCount,
      strategyReportCount: Number(strategyRows[0]?.report_count ?? 0),
      errors: verification.errors,
      readOnly: true,
      simulationEnabled: false,
      backtestingEnabled: false,
      executionEnabled: false
    });
  } catch (error) {
    console.error('Backtest report integrity verification failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Backtest report integrity could not be verified safely.' });
  }
});
/** Owner-only report detail; refuses to disclose details unless the full owner chain verifies. */
app.get('/api/strategies/:id/backtest-reports/:runId', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = getStrategyWorkspaceUser(req);
  if (!user || user.role !== 'OWNER') return res.status(403).json({ error: 'Verified ALGONEX Owner access is required.' });
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.params.id) || !/^[1-9][0-9]{0,18}$/.test(req.params.runId)) {
    return res.status(400).json({ error: 'Invalid strategy or report identifier.' });
  }
  if (!webTerminalDb) return res.status(503).json({ error: 'Backtest report storage is unavailable.' });
  try {
    const [chainRows, missingRows, reportRows] = await Promise.all([
      webTerminalDb.unsafe(
        'SELECT i.chain_position, i.run_id, i.user_id AS integrity_user_id, i.strategy_id AS integrity_strategy_id, i.previous_hash, i.report_hash, r.user_id AS report_user_id, r.strategy_id AS report_strategy_id, r.snapshot_id, r.strategy_content_hash, r.result_payload, r.created_at FROM algonex_backtest_report_integrity i INNER JOIN algonex_backtest_reports r ON r.run_id = i.run_id WHERE i.user_id = $1 ORDER BY i.chain_position ASC',
        [user.userId]
      ),
      webTerminalDb.unsafe(
        'SELECT COUNT(*)::int AS missing_count FROM algonex_backtest_reports r LEFT JOIN algonex_backtest_report_integrity i ON i.run_id = r.run_id WHERE r.user_id = $1 AND i.run_id IS NULL',
        [user.userId]
      ),
      webTerminalDb.unsafe(
        'SELECT run_id, user_id, strategy_id, snapshot_id, strategy_content_hash, symbol, timeframe, environment, account_currency, initial_capital, result_payload, created_at FROM algonex_backtest_reports WHERE user_id = $1 AND strategy_id = $2 AND run_id = $3 LIMIT 1',
        [user.userId, req.params.id, req.params.runId]
      )
    ]);
    if (!reportRows.length) return res.status(404).json({ error: 'Saved report was not found for this Owner strategy.' });
    const row = reportRows[0];
    const snapshotRows = await webTerminalDb.unsafe(
      'SELECT payload FROM algonex_strategy_snapshots WHERE user_id = $1 AND strategy_id = $2 AND snapshot_id = $3 LIMIT 1',
      [user.userId, req.params.id, String(row.snapshot_id).trim()]
    );
    if (!snapshotRows.length) return res.status(409).json({ error: 'Report details are withheld because the approved strategy snapshot is missing.', integrityValid: false, evidenceValid: false, readOnly: true, simulationEnabled: false, backtestingEnabled: false, executionEnabled: false });
    const evidence = verifyBacktestReportDetailEvidence({
      ownerId: user.userId, strategyId: req.params.id, report: row,
      ownerChainRows: chainRows, missingOwnerReportCount: Number(missingRows[0]?.missing_count ?? 0),
      approvedSnapshot: snapshotRows[0].payload
    });
    if (!evidence.valid) {
      return res.status(409).json({ error: 'Report details are withheld because persisted integrity or approval evidence failed verification.', integrityValid: false, evidenceValid: false, errors: evidence.errors, readOnly: true, simulationEnabled: false, backtestingEnabled: false, executionEnabled: false });
    }
    const createdAtUtc = row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString();
    return res.json({
      report: {
        runId: String(row.run_id), strategyId: row.strategy_id, snapshotId: String(row.snapshot_id).trim(),
        strategyContentHash: String(row.strategy_content_hash).trim(), symbol: row.symbol, timeframe: row.timeframe,
        environment: row.environment, accountCurrency: row.account_currency, initialCapital: Number(row.initial_capital),
        result: row.result_payload, createdAtUtc
      },
      approvedSnapshot: evidence.approvedSnapshot,
      integrityValid: true, evidenceValid: true, integrityCheckedOwnerChainRecords: evidence.integrityCheckedOwnerChainRecords,
      readOnly: true, simulationEnabled: false, backtestingEnabled: false, executionEnabled: false
    });
  } catch (error) {
    console.error('Backtest report detail read failed:', error instanceof Error ? error.message : 'unknown');
    return res.status(503).json({ error: 'Backtest report details could not be loaded safely.' });
  }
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
