import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { MAX_COMBINED_RISK_PCT, PROTOCOL_VERSION } from './types.ts';
import { GatewayError, MT5GatewayService, type WorkspaceUserSession } from './gateway.ts';
import {
  AuthenticateTerminalSchema,
  CreateCommandRequestSchema,
  EmergencyStopRequestSchema,
  PairingRequestSchema,
  RealLockRequestSchema,
  RefreshTokenSchema,
  RegisterTerminalSchema,
  SessionIssueRequestSchema,
  OwnerLoginRequestSchema
} from './schemas.ts';
import { RateLimiter, verifyOwnerPassword } from './crypto.ts';

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function handleError(res: Response, err: unknown) {
  if (err instanceof GatewayError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  const typed = err as { status?: number; code?: string };
  if (typeof typed?.status === 'number' && typeof typed?.code === 'string') {
    return res.status(typed.status).json({ error: err instanceof Error ? err.message : 'Access denied.', code: typed.code });
  }
  const message = err instanceof Error ? err.message : 'Internal gateway error';
  return res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
}

export function createMT5Router(gateway: MT5GatewayService, ownerCredentials: {
  getOwnerPasswordHash: () => Promise<string>;
  setOwnerPasswordHash: (hash: string, updatedBy: string) => Promise<void>;
}) {
  const router = express.Router();
  const ownerLoginLimiter = new RateLimiter();
  const workspaceSessionLimiter = new RateLimiter();

  const requireUser = (req: Request, res: Response, next: NextFunction) => {
    try {
      (req as Request & { user?: WorkspaceUserSession }).user = gateway.verifyWorkspaceToken(extractBearer(req), req.ip || req.socket.remoteAddress);
      next();
    } catch (err) {
      handleError(res, err);
    }
  };

  const getUser = (req: Request): WorkspaceUserSession => {
    return (req as Request & { user: WorkspaceUserSession }).user;
  };

  const requireTerminal = (req: Request, res: Response, next: NextFunction) => {
    try {
      (req as Request & { terminalAuth?: ReturnType<MT5GatewayService['verifyTerminalAccessToken']> }).terminalAuth =
        gateway.verifyTerminalAccessToken(extractBearer(req));
      next();
    } catch (err) {
      handleError(res, err);
    }
  };

  const getTerminalAuth = (req: Request) => {
    return (req as Request & { terminalAuth: ReturnType<MT5GatewayService['verifyTerminalAccessToken']> }).terminalAuth;
  };

  // -------------------------------------------------------------------------
  // Public Protocol Spec & Health
  // -------------------------------------------------------------------------
  router.get('/protocol', (_req, res) => {
    res.json({
      protocolVersion: PROTOCOL_VERSION,
      maxCombinedRiskPct: MAX_COMBINED_RISK_PCT,
      transports: ['WEBSOCKET:/ws/mt5', 'HTTPS_WEBREQUEST:/api/mt5/connector/*'],
      uiStream: 'WEBSOCKET:/ws/ui',
      connectorVersion: '1.0.0',
      brokerIndependent: true,
      passwordlessPairing: true
    });
  });

  // Authenticated, path-confined download of CABNEXA_Connector.mq5
  router.get('/connector/download', requireUser, (req, res) => {
    const filename = 'CABNEXA_Connector.mq5';
    const routesDir = path.dirname(fileURLToPath(import.meta.url));
    const baseDir = path.resolve(routesDir, '..', '..', 'mql5');
    const filePath = path.resolve(baseDir, filename);

    if (!filePath.startsWith(baseDir + path.sep) || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Connector source file not found.', code: 'CONNECTOR_NOT_FOUND' });
    }
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      return res.status(404).json({ error: 'Connector source file not found.', code: 'CONNECTOR_NOT_FOUND' });
    }

    const content = fs.readFileSync(filePath);
    const user = getUser(req);
    gateway.audit('INFO', 'CONNECTOR_DOWNLOADED', `Downloaded ${filename} (${content.length} bytes).`, {
      userId: user.userId,
      meta: { filename, bytes: content.length, role: user.role }
    });

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(content.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Authorization');
    res.status(200).send(content);
  });

  // -------------------------------------------------------------------------
  // Workspace Session Issuance (server-side Bearer token held in memory)
  // -------------------------------------------------------------------------
  router.post('/auth/session', (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!workspaceSessionLimiter.allow('workspace-session:' + clientIp, 20, 60_000)) return res.status(429).json({ error: 'Too many workspace sessions requested. Try again shortly.', code: 'SESSION_RATE_LIMITED' });
    const parsed = SessionIssueRequestSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid session request.' });
    // Public issuance is restricted to the low-privilege TRADER role.
    res.json(gateway.issueWorkspaceSession({ displayName: parsed.data.displayName, role: 'TRADER', ipAddress: req.ip || req.socket.remoteAddress, userAgent: req.get('user-agent') || 'Unknown browser' }));
  });

  router.post('/auth/owner-login', async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!ownerLoginLimiter.allow(`owner-login:${ip}`, 5, 15 * 60_000)) return res.status(429).json({ error: 'Too many owner login attempts. Try again later.', code: 'RATE_LIMITED' });
    const parsed = OwnerLoginRequestSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid login request.' });
    try {
      const configuredHash = await ownerCredentials.getOwnerPasswordHash();
      if (!configuredHash || !verifyOwnerPassword(parsed.data.password, configuredHash)) {
        gateway.audit('WARN', 'OWNER_LOGIN_FAILED', 'Owner authentication failed.', { meta: { ipAddress: ip } });
        return res.status(401).json({ error: 'Invalid owner credentials.', code: 'INVALID_CREDENTIALS' });
      }
      const issued = gateway.issueWorkspaceSession({ userId: 'usr_owner_primary', displayName: 'Platform Owner', role: 'OWNER', ipAddress: req.ip || req.socket.remoteAddress, userAgent: req.get('user-agent') || 'Unknown browser' });
      gateway.audit('WARN', 'OWNER_LOGIN_SUCCESS', 'Owner authenticated successfully.', { userId: issued.userId });
      res.setHeader('Cache-Control', 'no-store');
      return res.json(issued);
    } catch {
      return res.status(503).json({ error: 'Owner credential database is unavailable. Login is temporarily disabled.', code: 'CREDENTIAL_STORE_UNAVAILABLE' });
    }
  });

  router.post('/auth/owner-change-password', requireUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const owner = getUser(req);
    if (owner.role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required.', code: 'OWNER_REQUIRED' });
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword || newPassword.length < 12 || newPassword.length > 256) {
      return res.status(400).json({ error: 'Enter your current password and a new password of 12–256 characters.' });
    }
    try {
      const currentHash = await ownerCredentials.getOwnerPasswordHash();
      if (!currentHash || !verifyOwnerPassword(currentPassword, currentHash)) {
        return res.status(401).json({ error: 'Current Owner password is incorrect. Password was not changed.' });
      }
      const salt = crypto.randomBytes(16);
      const hash = crypto.scryptSync(newPassword, salt, 64);
      const encoded = 'scrypt$' + salt.toString('hex') + '$' + hash.toString('hex');
      await ownerCredentials.setOwnerPasswordHash(encoded, owner.userId);
      gateway.audit('WARN', 'OWNER_PASSWORD_CHANGED', 'Owner password changed and saved to PostgreSQL.', { userId: owner.userId });
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ error: 'Owner password could not be saved. Please try again.' });
    }
  });

  // Owner-only IP & Session Access Control
  // -------------------------------------------------------------------------
  const requireOwner = (req: Request, res: Response, next: NextFunction) => {
    requireUser(req, res, () => {
      if (getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required.', code: 'OWNER_REQUIRED' });
      next();
    });
  };

  router.get('/security/access', requireOwner, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      currentIp: gateway.assertAccessIp(req.ip || req.socket.remoteAddress),
      sessions: gateway.listAccessSessions(),
      blockedIps: gateway.listBlockedIps(),
      trustedIps: gateway.listTrustedIps(),
      trustedIpEnforcement: gateway.accessControl.isTrustedIpEnforcementEnabled()
    });
  });

  router.post('/security/ip/block', requireOwner, (req, res) => {
    try {
      const ip = String(req.body?.ipAddress || '');
      const reason = String(req.body?.reason || 'Blocked by Owner');
      res.json(gateway.blockAccessIp(ip, reason, getUser(req)));
    } catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/unblock', requireOwner, (req, res) => {
    try { res.json(gateway.unblockAccessIp(String(req.body?.ipAddress || ''), getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/trusted/add', requireOwner, (req, res) => {
    try {
      res.json(gateway.addTrustedAccessIp(String(req.body?.ipAddress || ''), String(req.body?.reason || 'Trusted by Owner'), getUser(req)));
    } catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/trusted/remove', requireOwner, (req, res) => {
    try { res.json(gateway.removeTrustedAccessIp(String(req.body?.ipAddress || ''), getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/trusted-policy', requireOwner, (req, res) => {
    try {
      if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be a boolean.' });
      res.json(gateway.setTrustedIpPolicy(req.body.enabled, getUser(req)));
    } catch (err) { handleError(res, err); }
  });

  router.post('/security/sessions/:id/revoke', requireOwner, (req, res) => {
    try { res.json(gateway.revokeAccessSession(req.params.id, getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/sessions/revoke-ip', requireOwner, (req, res) => {
    try { res.json(gateway.revokeSessionsByIp(String(req.body?.ipAddress || ''), getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/sessions/revoke-all', requireOwner, (req, res) => {
    try { res.json(gateway.revokeAllAccessSessions(getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------------
  // Pairing & Terminal Lifecycle Endpoints
  // -------------------------------------------------------------------------
  router.post('/connect/pairing-code', requireUser, (req, res) => {
    try {
      const parsed = PairingRequestSchema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid pairing request.' });
      res.status(201).json(gateway.createPairingCode(getUser(req), parsed.data.label));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/register', (req, res) => {
    try {
      const parsed = RegisterTerminalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      }
      res.status(201).json(gateway.registerTerminal(parsed.data));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/authenticate', (req, res) => {
    try {
      const parsed = AuthenticateTerminalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid authentication payload.' });
      }
      res.json(gateway.refreshTerminalSession(parsed.data));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/refresh', (req, res) => {
    try {
      const parsed = RefreshTokenSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid refresh payload.' });
      }
      res.json(gateway.refreshTerminalSession(parsed.data));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/logout', requireTerminal, (req, res) => {
    try {
      res.json(gateway.logoutTerminal(getTerminalAuth(req)));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/disconnect', requireUser, (req, res) => {
    try {
      const terminalId = String(req.body?.terminalId || '');
      if (!terminalId) return res.status(400).json({ error: 'terminalId is required.' });
      res.json(gateway.disconnectTerminal(getUser(req), terminalId));
    } catch (err) {
      handleError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Connector HTTPS WebRequest Transport Endpoints (Protocol v1.0.0)
  // -------------------------------------------------------------------------
  router.post('/connector/heartbeat', requireTerminal, (req, res) => {
    try {
      res.json(gateway.handleHeartbeat(getTerminalAuth(req), req.body, 'HTTPS_WEBREQUEST'));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connector/sync', requireTerminal, (req, res) => {
    try {
      res.json(gateway.handleStateSync(getTerminalAuth(req), req.body, 'HTTPS_WEBREQUEST'));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connector/commands/poll', requireTerminal, (req, res) => {
    try {
      res.json(gateway.pollAuthorizedCommands(getTerminalAuth(req), req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connector/ack', requireTerminal, (req, res) => {
    try {
      res.json(gateway.handleCommandAck(getTerminalAuth(req), req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Workspace Read & Control Endpoints (Tenant-Isolated)
  // -------------------------------------------------------------------------
  router.get('/snapshot', requireUser, (req, res) => {
    try {
      res.json(gateway.buildUiSnapshot(getUser(req)));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/connections', requireUser, (req, res) => {
    res.json({ connections: gateway.listConnections(getUser(req)) });
  });

  router.get('/connections/:id', requireUser, (req, res) => {
    try {
      res.json(gateway.getConnection(getUser(req), req.params.id));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts', requireUser, (req, res) => {
    res.json({ accounts: gateway.listAccounts(getUser(req)) });
  });

  router.get('/accounts/:id/status', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const terminal = gateway.getConnection(getUser(req), account.terminalId);
      res.json({ account, terminal, state: gateway.store.getState() });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts/:id/positions', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const positions = gateway.store.getPositions().filter((p) => p.accountId === account.accountId);
      res.json({ accountId: account.accountId, source: 'MT5_AUTHENTICATED', positions });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts/:id/orders', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const orders = gateway.store.getOrders().filter((o) => o.accountId === account.accountId);
      res.json({ accountId: account.accountId, source: 'MT5_AUTHENTICATED', orders });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts/:id/history', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const deals = gateway.store.getDeals().filter((d) => d.accountId === account.accountId);
      res.json({ accountId: account.accountId, source: 'MT5_AUTHENTICATED', deals });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/market-data/:accountId/:symbol', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.accountId);
      const symbol = req.params.symbol.toUpperCase();
      const timeframe = String(req.query.timeframe || 'M15').toUpperCase();
      const spec = gateway.store.getSymbols().find(
        (s) => s.accountId === account.accountId && s.symbol.toUpperCase() === symbol
      ) || null;
      const series = gateway.store.getCandles().find(
        (c) => c.key === `${account.accountId}:${symbol}:${timeframe}`
      ) || null;
      res.json({
        accountId: account.accountId,
        symbol,
        timeframe,
        source: spec || series ? 'MT5_AUTHENTICATED' : 'UNAVAILABLE',
        spec,
        candles: series?.candles || [],
        updatedAtUtc: series?.updatedAtUtc || spec?.updatedAtUtc || null
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/commands', requireUser, (req, res) => {
    try {
      const parsed = CreateCommandRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      }
      const cmd = gateway.createCommand(getUser(req), parsed.data);
      const status = cmd.state === 'REJECTED' ? 422 : 201;
      res.status(status).json(cmd);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/commands', requireUser, (req, res) => {
    res.json({ commands: gateway.listCommands(getUser(req)) });
  });

  router.get('/commands/:id/status', requireUser, (req, res) => {
    try {
      res.json(gateway.getCommand(getUser(req), req.params.id));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/reconcile/:terminalId', requireUser, (req, res) => {
    try {
      res.json(gateway.reconcileTerminal(getUser(req), req.params.terminalId));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/emergency-stop', requireUser, (req, res) => {
    try {
      const parsed = EmergencyStopRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid emergency stop payload.' });
      if (!parsed.data.enabled && getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required to clear Emergency Stop.', code: 'OWNER_REQUIRED' });
      res.json(gateway.setEmergencyStop(getUser(req), parsed.data.enabled, parsed.data.reason));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/real-lock', requireUser, (req, res) => {
    try {
      const parsed = RealLockRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid real lock payload.' });
      if (parsed.data.unlocked && getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required to unlock REAL trading.', code: 'OWNER_REQUIRED' });
      res.json(gateway.setRealLock(getUser(req), parsed.data.unlocked, parsed.data.confirmationPhrase));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/audit', requireUser, (req, res) => {
    const limit = Math.min(300, Math.max(10, Number(req.query.limit) || 100));
    res.json({ logs: gateway.listAudit(getUser(req), limit) });
  });

  return router;
}
 + salt.toString('hex') + '

  // -------------------------------------------------------------------------
  // Owner-only IP & Session Access Control
  // -------------------------------------------------------------------------
  const requireOwner = (req: Request, res: Response, next: NextFunction) => {
    requireUser(req, res, () => {
      if (getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required.', code: 'OWNER_REQUIRED' });
      next();
    });
  };

  router.get('/security/access', requireOwner, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      currentIp: gateway.assertAccessIp(req.ip || req.socket.remoteAddress),
      sessions: gateway.listAccessSessions(),
      blockedIps: gateway.listBlockedIps(),
      trustedIps: gateway.listTrustedIps(),
      trustedIpEnforcement: gateway.accessControl.isTrustedIpEnforcementEnabled()
    });
  });

  router.post('/security/ip/block', requireOwner, (req, res) => {
    try {
      const ip = String(req.body?.ipAddress || '');
      const reason = String(req.body?.reason || 'Blocked by Owner');
      res.json(gateway.blockAccessIp(ip, reason, getUser(req)));
    } catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/unblock', requireOwner, (req, res) => {
    try { res.json(gateway.unblockAccessIp(String(req.body?.ipAddress || ''), getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/trusted/add', requireOwner, (req, res) => {
    try {
      res.json(gateway.addTrustedAccessIp(String(req.body?.ipAddress || ''), String(req.body?.reason || 'Trusted by Owner'), getUser(req)));
    } catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/trusted/remove', requireOwner, (req, res) => {
    try { res.json(gateway.removeTrustedAccessIp(String(req.body?.ipAddress || ''), getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/trusted-policy', requireOwner, (req, res) => {
    try {
      if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be a boolean.' });
      res.json(gateway.setTrustedIpPolicy(req.body.enabled, getUser(req)));
    } catch (err) { handleError(res, err); }
  });

  router.post('/security/sessions/:id/revoke', requireOwner, (req, res) => {
    try { res.json(gateway.revokeAccessSession(req.params.id, getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/sessions/revoke-ip', requireOwner, (req, res) => {
    try { res.json(gateway.revokeSessionsByIp(String(req.body?.ipAddress || ''), getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/sessions/revoke-all', requireOwner, (req, res) => {
    try { res.json(gateway.revokeAllAccessSessions(getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------------
  // Pairing & Terminal Lifecycle Endpoints
  // -------------------------------------------------------------------------
  router.post('/connect/pairing-code', requireUser, (req, res) => {
    try {
      const parsed = PairingRequestSchema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid pairing request.' });
      res.status(201).json(gateway.createPairingCode(getUser(req), parsed.data.label));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/register', (req, res) => {
    try {
      const parsed = RegisterTerminalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      }
      res.status(201).json(gateway.registerTerminal(parsed.data));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/authenticate', (req, res) => {
    try {
      const parsed = AuthenticateTerminalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid authentication payload.' });
      }
      res.json(gateway.refreshTerminalSession(parsed.data));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/refresh', (req, res) => {
    try {
      const parsed = RefreshTokenSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid refresh payload.' });
      }
      res.json(gateway.refreshTerminalSession(parsed.data));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/logout', requireTerminal, (req, res) => {
    try {
      res.json(gateway.logoutTerminal(getTerminalAuth(req)));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/disconnect', requireUser, (req, res) => {
    try {
      const terminalId = String(req.body?.terminalId || '');
      if (!terminalId) return res.status(400).json({ error: 'terminalId is required.' });
      res.json(gateway.disconnectTerminal(getUser(req), terminalId));
    } catch (err) {
      handleError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Connector HTTPS WebRequest Transport Endpoints (Protocol v1.0.0)
  // -------------------------------------------------------------------------
  router.post('/connector/heartbeat', requireTerminal, (req, res) => {
    try {
      res.json(gateway.handleHeartbeat(getTerminalAuth(req), req.body, 'HTTPS_WEBREQUEST'));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connector/sync', requireTerminal, (req, res) => {
    try {
      res.json(gateway.handleStateSync(getTerminalAuth(req), req.body, 'HTTPS_WEBREQUEST'));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connector/commands/poll', requireTerminal, (req, res) => {
    try {
      res.json(gateway.pollAuthorizedCommands(getTerminalAuth(req), req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connector/ack', requireTerminal, (req, res) => {
    try {
      res.json(gateway.handleCommandAck(getTerminalAuth(req), req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Workspace Read & Control Endpoints (Tenant-Isolated)
  // -------------------------------------------------------------------------
  router.get('/snapshot', requireUser, (req, res) => {
    try {
      res.json(gateway.buildUiSnapshot(getUser(req)));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/connections', requireUser, (req, res) => {
    res.json({ connections: gateway.listConnections(getUser(req)) });
  });

  router.get('/connections/:id', requireUser, (req, res) => {
    try {
      res.json(gateway.getConnection(getUser(req), req.params.id));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts', requireUser, (req, res) => {
    res.json({ accounts: gateway.listAccounts(getUser(req)) });
  });

  router.get('/accounts/:id/status', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const terminal = gateway.getConnection(getUser(req), account.terminalId);
      res.json({ account, terminal, state: gateway.store.getState() });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts/:id/positions', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const positions = gateway.store.getPositions().filter((p) => p.accountId === account.accountId);
      res.json({ accountId: account.accountId, source: 'MT5_AUTHENTICATED', positions });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts/:id/orders', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const orders = gateway.store.getOrders().filter((o) => o.accountId === account.accountId);
      res.json({ accountId: account.accountId, source: 'MT5_AUTHENTICATED', orders });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts/:id/history', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const deals = gateway.store.getDeals().filter((d) => d.accountId === account.accountId);
      res.json({ accountId: account.accountId, source: 'MT5_AUTHENTICATED', deals });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/market-data/:accountId/:symbol', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.accountId);
      const symbol = req.params.symbol.toUpperCase();
      const timeframe = String(req.query.timeframe || 'M15').toUpperCase();
      const spec = gateway.store.getSymbols().find(
        (s) => s.accountId === account.accountId && s.symbol.toUpperCase() === symbol
      ) || null;
      const series = gateway.store.getCandles().find(
        (c) => c.key === `${account.accountId}:${symbol}:${timeframe}`
      ) || null;
      res.json({
        accountId: account.accountId,
        symbol,
        timeframe,
        source: spec || series ? 'MT5_AUTHENTICATED' : 'UNAVAILABLE',
        spec,
        candles: series?.candles || [],
        updatedAtUtc: series?.updatedAtUtc || spec?.updatedAtUtc || null
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/commands', requireUser, (req, res) => {
    try {
      const parsed = CreateCommandRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      }
      const cmd = gateway.createCommand(getUser(req), parsed.data);
      const status = cmd.state === 'REJECTED' ? 422 : 201;
      res.status(status).json(cmd);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/commands', requireUser, (req, res) => {
    res.json({ commands: gateway.listCommands(getUser(req)) });
  });

  router.get('/commands/:id/status', requireUser, (req, res) => {
    try {
      res.json(gateway.getCommand(getUser(req), req.params.id));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/reconcile/:terminalId', requireUser, (req, res) => {
    try {
      res.json(gateway.reconcileTerminal(getUser(req), req.params.terminalId));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/emergency-stop', requireUser, (req, res) => {
    try {
      const parsed = EmergencyStopRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid emergency stop payload.' });
      if (!parsed.data.enabled && getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required to clear Emergency Stop.', code: 'OWNER_REQUIRED' });
      res.json(gateway.setEmergencyStop(getUser(req), parsed.data.enabled, parsed.data.reason));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/real-lock', requireUser, (req, res) => {
    try {
      const parsed = RealLockRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid real lock payload.' });
      if (parsed.data.unlocked && getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required to unlock REAL trading.', code: 'OWNER_REQUIRED' });
      res.json(gateway.setRealLock(getUser(req), parsed.data.unlocked, parsed.data.confirmationPhrase));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/audit', requireUser, (req, res) => {
    const limit = Math.min(300, Math.max(10, Number(req.query.limit) || 100));
    res.json({ logs: gateway.listAudit(getUser(req), limit) });
  });

  return router;
}
 + hash.toString('hex');
      await ownerCredentials.setOwnerPasswordHash(encoded, owner.userId);
      gateway.audit('WARN', 'OWNER_PASSWORD_CHANGED', 'Owner password changed and saved to PostgreSQL.', { userId: owner.userId });
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ error: 'Owner password could not be saved. Please try again.' });
    }
  });

  // -------------------------------------------------------------------------
  // Owner-only IP & Session Access Control
  // -------------------------------------------------------------------------
  const requireOwner = (req: Request, res: Response, next: NextFunction) => {
    requireUser(req, res, () => {
      if (getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required.', code: 'OWNER_REQUIRED' });
      next();
    });
  };

  router.get('/security/access', requireOwner, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      currentIp: gateway.assertAccessIp(req.ip || req.socket.remoteAddress),
      sessions: gateway.listAccessSessions(),
      blockedIps: gateway.listBlockedIps(),
      trustedIps: gateway.listTrustedIps(),
      trustedIpEnforcement: gateway.accessControl.isTrustedIpEnforcementEnabled()
    });
  });

  router.post('/security/ip/block', requireOwner, (req, res) => {
    try {
      const ip = String(req.body?.ipAddress || '');
      const reason = String(req.body?.reason || 'Blocked by Owner');
      res.json(gateway.blockAccessIp(ip, reason, getUser(req)));
    } catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/unblock', requireOwner, (req, res) => {
    try { res.json(gateway.unblockAccessIp(String(req.body?.ipAddress || ''), getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/trusted/add', requireOwner, (req, res) => {
    try {
      res.json(gateway.addTrustedAccessIp(String(req.body?.ipAddress || ''), String(req.body?.reason || 'Trusted by Owner'), getUser(req)));
    } catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/trusted/remove', requireOwner, (req, res) => {
    try { res.json(gateway.removeTrustedAccessIp(String(req.body?.ipAddress || ''), getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/ip/trusted-policy', requireOwner, (req, res) => {
    try {
      if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be a boolean.' });
      res.json(gateway.setTrustedIpPolicy(req.body.enabled, getUser(req)));
    } catch (err) { handleError(res, err); }
  });

  router.post('/security/sessions/:id/revoke', requireOwner, (req, res) => {
    try { res.json(gateway.revokeAccessSession(req.params.id, getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/sessions/revoke-ip', requireOwner, (req, res) => {
    try { res.json(gateway.revokeSessionsByIp(String(req.body?.ipAddress || ''), getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  router.post('/security/sessions/revoke-all', requireOwner, (req, res) => {
    try { res.json(gateway.revokeAllAccessSessions(getUser(req))); }
    catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------------
  // Pairing & Terminal Lifecycle Endpoints
  // -------------------------------------------------------------------------
  router.post('/connect/pairing-code', requireUser, (req, res) => {
    try {
      const parsed = PairingRequestSchema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid pairing request.' });
      res.status(201).json(gateway.createPairingCode(getUser(req), parsed.data.label));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/register', (req, res) => {
    try {
      const parsed = RegisterTerminalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      }
      res.status(201).json(gateway.registerTerminal(parsed.data));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/authenticate', (req, res) => {
    try {
      const parsed = AuthenticateTerminalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid authentication payload.' });
      }
      res.json(gateway.refreshTerminalSession(parsed.data));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/refresh', (req, res) => {
    try {
      const parsed = RefreshTokenSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid refresh payload.' });
      }
      res.json(gateway.refreshTerminalSession(parsed.data));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/logout', requireTerminal, (req, res) => {
    try {
      res.json(gateway.logoutTerminal(getTerminalAuth(req)));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connect/disconnect', requireUser, (req, res) => {
    try {
      const terminalId = String(req.body?.terminalId || '');
      if (!terminalId) return res.status(400).json({ error: 'terminalId is required.' });
      res.json(gateway.disconnectTerminal(getUser(req), terminalId));
    } catch (err) {
      handleError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Connector HTTPS WebRequest Transport Endpoints (Protocol v1.0.0)
  // -------------------------------------------------------------------------
  router.post('/connector/heartbeat', requireTerminal, (req, res) => {
    try {
      res.json(gateway.handleHeartbeat(getTerminalAuth(req), req.body, 'HTTPS_WEBREQUEST'));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connector/sync', requireTerminal, (req, res) => {
    try {
      res.json(gateway.handleStateSync(getTerminalAuth(req), req.body, 'HTTPS_WEBREQUEST'));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connector/commands/poll', requireTerminal, (req, res) => {
    try {
      res.json(gateway.pollAuthorizedCommands(getTerminalAuth(req), req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/connector/ack', requireTerminal, (req, res) => {
    try {
      res.json(gateway.handleCommandAck(getTerminalAuth(req), req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Workspace Read & Control Endpoints (Tenant-Isolated)
  // -------------------------------------------------------------------------
  router.get('/snapshot', requireUser, (req, res) => {
    try {
      res.json(gateway.buildUiSnapshot(getUser(req)));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/connections', requireUser, (req, res) => {
    res.json({ connections: gateway.listConnections(getUser(req)) });
  });

  router.get('/connections/:id', requireUser, (req, res) => {
    try {
      res.json(gateway.getConnection(getUser(req), req.params.id));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts', requireUser, (req, res) => {
    res.json({ accounts: gateway.listAccounts(getUser(req)) });
  });

  router.get('/accounts/:id/status', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const terminal = gateway.getConnection(getUser(req), account.terminalId);
      res.json({ account, terminal, state: gateway.store.getState() });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts/:id/positions', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const positions = gateway.store.getPositions().filter((p) => p.accountId === account.accountId);
      res.json({ accountId: account.accountId, source: 'MT5_AUTHENTICATED', positions });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts/:id/orders', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const orders = gateway.store.getOrders().filter((o) => o.accountId === account.accountId);
      res.json({ accountId: account.accountId, source: 'MT5_AUTHENTICATED', orders });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/accounts/:id/history', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.id);
      const deals = gateway.store.getDeals().filter((d) => d.accountId === account.accountId);
      res.json({ accountId: account.accountId, source: 'MT5_AUTHENTICATED', deals });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/market-data/:accountId/:symbol', requireUser, (req, res) => {
    try {
      const account = gateway.getAccountOwned(getUser(req), req.params.accountId);
      const symbol = req.params.symbol.toUpperCase();
      const timeframe = String(req.query.timeframe || 'M15').toUpperCase();
      const spec = gateway.store.getSymbols().find(
        (s) => s.accountId === account.accountId && s.symbol.toUpperCase() === symbol
      ) || null;
      const series = gateway.store.getCandles().find(
        (c) => c.key === `${account.accountId}:${symbol}:${timeframe}`
      ) || null;
      res.json({
        accountId: account.accountId,
        symbol,
        timeframe,
        source: spec || series ? 'MT5_AUTHENTICATED' : 'UNAVAILABLE',
        spec,
        candles: series?.candles || [],
        updatedAtUtc: series?.updatedAtUtc || spec?.updatedAtUtc || null
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/commands', requireUser, (req, res) => {
    try {
      const parsed = CreateCommandRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      }
      const cmd = gateway.createCommand(getUser(req), parsed.data);
      const status = cmd.state === 'REJECTED' ? 422 : 201;
      res.status(status).json(cmd);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/commands', requireUser, (req, res) => {
    res.json({ commands: gateway.listCommands(getUser(req)) });
  });

  router.get('/commands/:id/status', requireUser, (req, res) => {
    try {
      res.json(gateway.getCommand(getUser(req), req.params.id));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/reconcile/:terminalId', requireUser, (req, res) => {
    try {
      res.json(gateway.reconcileTerminal(getUser(req), req.params.terminalId));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/emergency-stop', requireUser, (req, res) => {
    try {
      const parsed = EmergencyStopRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid emergency stop payload.' });
      if (!parsed.data.enabled && getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required to clear Emergency Stop.', code: 'OWNER_REQUIRED' });
      res.json(gateway.setEmergencyStop(getUser(req), parsed.data.enabled, parsed.data.reason));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/real-lock', requireUser, (req, res) => {
    try {
      const parsed = RealLockRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid real lock payload.' });
      if (parsed.data.unlocked && getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required to unlock REAL trading.', code: 'OWNER_REQUIRED' });
      res.json(gateway.setRealLock(getUser(req), parsed.data.unlocked, parsed.data.confirmationPhrase));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/audit', requireUser, (req, res) => {
    const limit = Math.min(300, Math.max(10, Number(req.query.limit) || 100));
    res.json({ logs: gateway.listAudit(getUser(req), limit) });
  });

  return router;
}
