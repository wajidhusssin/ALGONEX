import type { Server as HttpServer, IncomingMessage } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ACCESS_TOKEN_TTL_SEC,
  COMMAND_TIMEOUT_MS,
  HEARTBEAT_STALE_MS,
  PAIRING_TTL_MS,
  PROTOCOL_VERSION,
  REFRESH_TOKEN_TTL_MS,
  type AccountMode,
  type AccountSnapshotRecord,
  type AuditLogEntry,
  type CommandAction,
  type CommandRecord,
  type CommandState,
  type GatewayGlobalState,
  type OrderSide,
  type ProtocolEnvelope,
  type ReconciliationReport,
  type TerminalRecord,
  type TerminalSessionRecord,
  type UserRole
} from './types.ts';
import {
  generateOpaqueToken,
  generatePairingCode,
  maskLogin,
  randomId,
  RateLimiter,
  redactSensitive,
  redactString,
  ReplayGuard,
  sha256Hex,
  timingSafeEqualHex
} from './crypto.ts';
import {
  AccountSnapshotPayloadSchema,
  CommandAckPayloadSchema,
  HeartbeatPayloadSchema,
  ProtocolEnvelopeSchema,
  SyncPayloadSchema
} from './schemas.ts';
import { FileGatewayStore, type GatewayStore } from './store.ts';
import { evaluateCommandRisk } from './riskEngine.ts';
import { AccessControlStore, normalizeClientIp } from './accessControl.ts';
import { z } from 'zod';

export interface WorkspaceUserSession {
  tokenHash: string;
  userId: string;
  displayName: string;
  role: UserRole;
  createdAtMs: number;
  expiresAtMs: number;
  sessionId: string;
  ipAddress: string;
  userAgent: string;
}

export interface AuthenticatedTerminalContext {
  session: TerminalSessionRecord;
  terminal: TerminalRecord;
}

export class GatewayError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface CreateCommandInput {
  accountId: string;
  idempotencyKey: string;
  requestedEnvironment: AccountMode;
  action: CommandAction;
  symbol: string;
  side?: OrderSide;
  volume?: number;
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  ticket?: string;
  comment?: string;
}

export interface GatewayOptions {
  store?: GatewayStore;
  dataDir?: string;
  now?: () => number;
  commandTimeoutMs?: number;
  accessTokenTtlSec?: number;
  enableSweepTimer?: boolean;
  /** Test-only opt-in for exercising the legacy command lifecycle; production remains fail-closed. */
  testOnlyEnableBrokerCommandExecution?: boolean;
}

const WS_MAX_PAYLOAD = 256 * 1024;
const WORKSPACE_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export class MT5GatewayService {
  readonly store: GatewayStore;
  readonly accessControl: AccessControlStore;
  private readonly brokerCommandExecutionEnabled: boolean;
  private readonly now: () => number;
  private readonly commandTimeoutMs: number;
  private readonly accessTokenTtlSec: number;
  private readonly replayGuard = new ReplayGuard();
  private readonly rateLimiter = new RateLimiter();
  private readonly userSessions = new Map<string, WorkspaceUserSession>(); // keyed by tokenHash
  private readonly terminalSockets = new Map<string, WebSocket>(); // terminalId -> ws
  private readonly uiSockets = new Map<string, Set<WebSocket>>(); // userId -> ws set
  private wssMt5: WebSocketServer | null = null;
  private wssUi: WebSocketServer | null = null;
  private sweepInterval: NodeJS.Timeout | null = null;

  constructor(options: GatewayOptions = {}) {
    this.store = options.store || new FileGatewayStore(options.dataDir);
    this.accessControl = new AccessControlStore(options.dataDir);
    this.brokerCommandExecutionEnabled = options.testOnlyEnableBrokerCommandExecution === true;
    this.now = options.now || (() => Date.now());
    this.commandTimeoutMs = options.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
    this.accessTokenTtlSec = options.accessTokenTtlSec ?? ACCESS_TOKEN_TTL_SEC;

    // On boot, mark previously connected terminals as disconnected until they re-heartbeat
    const terminals = this.store.getTerminals();
    let changed = false;
    for (const t of terminals) {
      if (t.status === 'CONNECTED' || t.status === 'DEGRADED') {
        t.status = 'DISCONNECTED';
        t.transport = 'NONE';
        changed = true;
      }
    }
    if (changed) this.store.saveTerminals(terminals);

    if (options.enableSweepTimer !== false) {
      this.sweepInterval = setInterval(() => this.sweepStaleAndTimeouts(), 5000);
      this.sweepInterval.unref();
    }
  }

  destroy() {
    if (this.sweepInterval) {
      clearInterval(this.sweepInterval);
      this.sweepInterval = null;
    }
    this.wssMt5?.close();
    this.wssUi?.close();
  }

  private nowIso(): string {
    return new Date(this.now()).toISOString();
  }

  audit(
    severity: AuditLogEntry['severity'],
    event: string,
    message: string,
    ctx: { userId?: string | null; terminalId?: string | null; accountId?: string | null; meta?: Record<string, unknown> } = {}
  ) {
    const entry: AuditLogEntry = {
      id: randomId('aud', 8),
      timestampUtc: this.nowIso(),
      severity,
      event,
      userId: ctx.userId ?? null,
      terminalId: ctx.terminalId ?? null,
      accountId: ctx.accountId ?? null,
      message: redactString(message),
      meta: redactSensitive(ctx.meta)
    };
    this.store.appendAudit(entry);
    this.broadcastUiEvent(ctx.userId ?? null, 'audit.entry', entry);
  }

  // =========================================================================
  // Workspace User Sessions (server-verified Bearer tokens held in JS memory)
  // =========================================================================
  issueWorkspaceSession(options: { userId?: string; displayName?: string; role?: UserRole; ipAddress?: string; userAgent?: string } = {}) {
    const ipAddress = this.accessControl.assertIpAllowed(options.ipAddress);
    const token = generateOpaqueToken(32);
    const tokenHash = sha256Hex(token);
    const nowMs = this.now();
    const role: UserRole = options.role === 'OWNER' ? 'OWNER' : 'TRADER';
    const userId = options.userId || (role === 'OWNER' ? 'usr_owner_primary' : 'usr_trader_primary');
    const session: WorkspaceUserSession = {
      tokenHash, userId,
      displayName: options.displayName || (role === 'OWNER' ? 'Platform Owner' : 'Trader Workspace'),
      role, createdAtMs: nowMs, expiresAtMs: nowMs + WORKSPACE_SESSION_TTL_MS,
      sessionId: randomId('wss', 12), ipAddress,
      userAgent: String(options.userAgent || 'Unknown browser').slice(0, 300)
    };
    this.accessControl.registerSession({
      sessionId: session.sessionId, tokenHash, userId, displayName: session.displayName, role,
      ipAddress, userAgent: session.userAgent,
      createdAtUtc: new Date(nowMs).toISOString(), lastSeenAtUtc: new Date(nowMs).toISOString(),
      expiresAtUtc: new Date(session.expiresAtMs).toISOString(), revokedAtUtc: null, revokedReason: null
    });
    // Publish the in-memory bearer session only after persistent metadata is accepted.
    this.userSessions.set(tokenHash, session);
    return {
      sessionToken: token, sessionId: session.sessionId, userId, displayName: session.displayName, role,
      expiresAtUtc: new Date(session.expiresAtMs).toISOString()
    };
  }

  verifyWorkspaceToken(rawToken: string | undefined | null, clientIp?: string | null): WorkspaceUserSession {
    if (!rawToken) throw new GatewayError(401, 'AUTH_REQUIRED', 'Workspace Bearer session token is required.');
    const ipAddress = this.accessControl.assertIpAllowed(clientIp);
    const tokenHash = sha256Hex(rawToken);
    for (const [storedHash, sess] of this.userSessions.entries()) {
      if (timingSafeEqualHex(storedHash, tokenHash)) {
        if (sess.expiresAtMs <= this.now()) {
          this.userSessions.delete(storedHash);
          throw new GatewayError(401, 'SESSION_EXPIRED', 'Workspace session expired. Please re-authenticate.');
        }
        const record = this.accessControl.getSessionByTokenHash(storedHash);
        if (!record || record.revokedAtUtc) {
          this.userSessions.delete(storedHash);
          throw new GatewayError(401, 'SESSION_REVOKED', 'This workspace session has been revoked.');
        }
        // A workspace bearer session is not pinned to one public IP by default.
        // Mobile/ISP address changes and reverse-proxy routing can legitimately
        // change the observed client IP between requests. Current-IP block and
        // trusted-IP policies are still enforced above on every request.
        // Operators may explicitly opt into strict IP pinning when their network
        // is stable by setting WORKSPACE_SESSION_IP_BINDING=true.
        if (process.env.WORKSPACE_SESSION_IP_BINDING === 'true' && record.ipAddress !== ipAddress) {
          throw new GatewayError(403, 'SESSION_IP_CHANGED', 'This session is bound to a different IP address. Sign in again from the current network.');
        }
        this.accessControl.touchSession(sess.sessionId, this.nowIso());
        return sess;
      }
    }
    throw new GatewayError(401, 'INVALID_SESSION', 'Invalid workspace session token.');
  }

  private closeUiSession(sessionId: string) {
    for (const sockets of this.uiSockets.values()) for (const socket of sockets) {
      if ((socket as WebSocket & { __sessionId?: string }).__sessionId === sessionId) socket.close(4001, 'Session revoked by Owner');
    }
  }

  private socketClientIp(req: IncomingMessage) {
    const forwarded = req.headers['x-forwarded-for'];
    const isRenderProxy = Boolean(process.env.RENDER || process.env.RENDER_SERVICE_ID);
    if (isRenderProxy && typeof forwarded === 'string' && forwarded.trim()) {
      // Render documents the first X-Forwarded-For entry as the original client IP.
      // The right-most entry is a proxy hop and can vary between requests, which
      // incorrectly invalidates otherwise-current workspace sessions.
      return normalizeClientIp(forwarded.split(',')[0]?.trim());
    }
    return normalizeClientIp(req.socket.remoteAddress);
  }

  assertAccessIp(ip: string | null | undefined) { return this.accessControl.assertIpAllowed(ip); }
  listAccessSessions() { return this.accessControl.listSessions(); }
  listBlockedIps() { return this.accessControl.listBlockedIps(); }
  listTrustedIps() { return this.accessControl.listTrustedIps(); }
  setTrustedIpEnforcement(enabled: boolean) { this.accessControl.setTrustedIpEnforcement(enabled); }

  blockAccessIp(ip: string, reason: string, actor: WorkspaceUserSession) {
    const normalized = normalizeClientIp(ip);
    if (Array.from(this.userSessions.values()).some((s) => s.role === 'OWNER' && s.ipAddress === normalized && !this.accessControl.getSessionByTokenHash(s.tokenHash)?.revokedAtUtc)) {
      throw new GatewayError(409, 'OWNER_SELF_LOCKOUT', 'This IP currently has an active Owner session. Sign in from a different trusted network before blocking it.');
    }
    this.accessControl.blockIp(normalized, reason, actor.userId);
    let revoked = 0;
    for (const [hash, session] of this.userSessions.entries()) {
      if (session.ipAddress === normalized) {
        this.accessControl.revokeSession(session.sessionId, 'IP blocked by Owner');
        this.userSessions.delete(hash);
        revoked++;
      }
    }
    for (const sockets of this.uiSockets.values()) for (const socket of sockets) {
      if ((socket as WebSocket & { __ipAddress?: string }).__ipAddress === normalized) socket.close(4003, 'IP blocked');
    }
    for (const socket of this.terminalSockets.values()) {
      if ((socket as WebSocket & { __ipAddress?: string }).__ipAddress === normalized) socket.close(4003, 'IP blocked');
    }
    this.audit('CRITICAL', 'IP_BLOCKED', 'Owner blocked an IP address and revoked its active sessions.', { userId: actor.userId, meta: { ipAddress: normalized, revokedSessions: revoked, reason } });
    return { ipAddress: normalized, revokedSessions: revoked };
  }

  unblockAccessIp(ip: string, actor: WorkspaceUserSession) {
    const normalized = this.accessControl.unblockIp(ip);
    this.audit('WARN', 'IP_UNBLOCKED', 'Owner removed an IP address block.', { userId: actor.userId, meta: { ipAddress: normalized } });
    return { ipAddress: normalized };
  }

  addTrustedAccessIp(ip: string, reason: string, actor: WorkspaceUserSession) {
    const normalized = this.accessControl.addTrustedIp(ip, reason, actor.userId);
    this.audit('INFO', 'TRUSTED_IP_ADDED', 'Owner added a trusted IP address.', { userId: actor.userId, meta: { ipAddress: normalized, reason } });
    return { ipAddress: normalized };
  }

  removeTrustedAccessIp(ip: string, actor: WorkspaceUserSession) {
    const normalized = normalizeClientIp(ip);
    if (this.accessControl.isTrustedIpEnforcementEnabled() && normalized === actor.ipAddress) {
      throw new GatewayError(409, 'OWNER_TRUSTED_IP_LOCKOUT', 'Your current Owner IP cannot be removed while trusted-IP-only enforcement is enabled.');
    }
    const removed = this.accessControl.removeTrustedIp(normalized);
    this.audit('WARN', 'TRUSTED_IP_REMOVED', 'Owner removed a trusted IP address.', { userId: actor.userId, meta: { ipAddress: normalized } });
    return { ipAddress: normalized, removed };
  }

  revokeAccessSession(sessionId: string, actor: WorkspaceUserSession) {
    const target = this.accessControl.listSessions().find((s) => s.sessionId === sessionId);
    if (!target) throw new GatewayError(404, 'SESSION_NOT_FOUND', 'Active session not found.');
    if (target.sessionId === actor.sessionId) throw new GatewayError(409, 'SELF_REVOKE_BLOCKED', 'You cannot revoke your current Owner session.');
    this.accessControl.revokeSession(sessionId, 'Revoked by Owner');
    this.closeUiSession(sessionId);
    for (const [hash, session] of this.userSessions.entries()) if (session.sessionId === sessionId) this.userSessions.delete(hash);
    this.audit('WARN', 'SESSION_REVOKED', 'Owner revoked a workspace session.', { userId: actor.userId, meta: { sessionId, targetUserId: target.userId, ipAddress: target.ipAddress } });
    return { sessionId, revoked: true };
  }

  revokeSessionsByIp(ip: string, actor: WorkspaceUserSession) {
    const normalized = normalizeClientIp(ip);
    if (Array.from(this.userSessions.values()).some((s) => s.role === 'OWNER' && s.ipAddress === normalized && s.sessionId !== actor.sessionId)) {
      throw new GatewayError(409, 'OWNER_SESSION_PRESENT', 'Another active Owner session uses this IP. Revoke it individually after verifying recovery access.');
    }
    const result = this.accessControl.revokeByIp(normalized, 'All sessions revoked by Owner', actor.sessionId);
    for (const [hash, session] of this.userSessions.entries()) if (session.ipAddress === normalized && session.sessionId !== actor.sessionId) { this.userSessions.delete(hash); this.closeUiSession(session.sessionId); }
    this.audit('CRITICAL', 'IP_SESSIONS_REVOKED', 'Owner revoked all workspace sessions from an IP address.', { userId: actor.userId, meta: result });
    return result;
  }

  revokeAllAccessSessions(actor: WorkspaceUserSession) {
    const count = this.accessControl.revokeAll('All sessions revoked by Owner', actor.sessionId);
    for (const [hash, session] of this.userSessions.entries()) if (session.sessionId !== actor.sessionId) { this.userSessions.delete(hash); this.closeUiSession(session.sessionId); }
    this.audit('CRITICAL', 'ALL_SESSIONS_REVOKED', 'Owner revoked all other workspace sessions.', { userId: actor.userId, meta: { revokedSessions: count } });
    return { revokedSessions: count };
  }

  setTrustedIpPolicy(enabled: boolean, actor: WorkspaceUserSession) {
    if (enabled && !this.accessControl.listTrustedIps().some((r) => r.ipAddress === actor.ipAddress)) {
      throw new GatewayError(409, 'OWNER_IP_NOT_TRUSTED', 'Add the current Owner IP to the trusted list before enabling trusted-IP-only access.');
    }
    this.setTrustedIpEnforcement(enabled);
    this.audit('WARN', 'TRUSTED_IP_POLICY_CHANGED', 'Owner changed trusted-IP enforcement.', { userId: actor.userId, meta: { enabled } });
    return { enabled };
  }

  // =========================================================================
  // Terminal Pairing, Registration, Auth & Token Rotation
  // =========================================================================
  createPairingCode(user: WorkspaceUserSession, label = 'MT5 Terminal') {
    if (!this.rateLimiter.allow(`pair:${user.userId}`, 15, 60_000, this.now())) {
      throw new GatewayError(429, 'RATE_LIMITED', 'Too many pairing codes generated. Please wait a minute.');
    }
    const code = generatePairingCode();
    const nowMs = this.now();
    const expiresAtUtc = new Date(nowMs + PAIRING_TTL_MS).toISOString();
    const record = {
      id: randomId('pair', 8),
      userId: user.userId,
      label: label.trim().slice(0, 64) || 'MT5 Terminal',
      codeHash: sha256Hex(code.toUpperCase()),
      createdAtUtc: new Date(nowMs).toISOString(),
      expiresAtUtc,
      usedAtUtc: null,
      terminalId: null
    };
    // Keep expired pairing records for one hour for operational diagnostics, then prune
    // them whether used or unused. Unused expired codes can never become valid again.
    const pairings = this.store.getPairings().filter((p) => {
      const expiresAtMs = Date.parse(p.expiresAtUtc);
      return Number.isFinite(expiresAtMs) && expiresAtMs > nowMs - 3600_000;
    });
    pairings.push(record);
    this.store.savePairings(pairings);

    this.audit('INFO', 'PAIRING_CREATED', `Generated one-time MT5 pairing code for "${record.label}".`, {
      userId: user.userId,
      meta: { pairingId: record.id, expiresAtUtc }
    });

    return {
      pairingId: record.id,
      pairingCode: code, // Shown once to the user, never persisted in plaintext
      label: record.label,
      expiresAtUtc,
      protocolVersion: PROTOCOL_VERSION
    };
  }

  registerTerminal(input: {
    pairingCode: string;
    broker: string;
    server: string;
    login: string;
    accountMode: AccountMode;
    currency: string;
    leverage: number;
    terminalCompany: string;
    terminalBuild: number;
    connectorVersion: string;
    protocolVersion: string;
  }) {
    // DEMO and REAL broker accounts are supported. CONTEST accounts remain unsupported.
    if (input.accountMode === 'CONTEST') {
      this.audit('WARN', 'UNSUPPORTED_ACCOUNT_MODE_REJECTED', 'MT5 terminal registration rejected: CONTEST accounts are unsupported.', {
        meta: { broker: input.broker, server: input.server, accountMode: input.accountMode }
      });
      throw new GatewayError(403, 'ACCOUNT_MODE_UNSUPPORTED', 'CONTEST accounts are not supported. Connect a DEMO or REAL broker account.');
    }
    const normalizedCode = input.pairingCode.trim().toUpperCase();
    if (!this.rateLimiter.allow('register:global', 30, 60_000, this.now())) {
      throw new GatewayError(429, 'RATE_LIMITED', 'Too many registration attempts. Please try again shortly.');
    }
    const codeHash = sha256Hex(normalizedCode);
    const pairings = this.store.getPairings();
    const match = pairings.find((p) => timingSafeEqualHex(p.codeHash, codeHash));

    if (!match) {
      this.audit('WARN', 'PAIRING_FAILED', 'Terminal registration failed: invalid pairing code.');
      throw new GatewayError(401, 'INVALID_PAIRING_CODE', 'Invalid or unknown pairing code.');
    }
    if (match.usedAtUtc) {
      this.audit('WARN', 'PAIRING_REUSED', 'Terminal registration rejected: pairing code already used.', { userId: match.userId });
      throw new GatewayError(401, 'PAIRING_USED', 'Pairing code has already been used. Generate a new code.');
    }
    if (Date.parse(match.expiresAtUtc) <= this.now()) {
      this.audit('WARN', 'PAIRING_EXPIRED', 'Terminal registration rejected: pairing code expired.', { userId: match.userId });
      throw new GatewayError(401, 'PAIRING_EXPIRED', 'Pairing code expired. Generate a new code.');
    }

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const terminalId = randomId('trm', 10);
    const accountId = randomId('acc', 10);
    const sessionId = randomId('ses', 10);
    const accessToken = generateOpaqueToken(32);
    const refreshToken = generateOpaqueToken(40);
    const accessExpiresAtUtc = new Date(nowMs + this.accessTokenTtlSec * 1000).toISOString();
    const refreshExpiresAtUtc = new Date(nowMs + REFRESH_TOKEN_TTL_MS).toISOString();

    match.usedAtUtc = nowIso;
    match.terminalId = terminalId;
    this.store.savePairings(pairings);

    const terminal: TerminalRecord = {
      terminalId,
      userId: match.userId,
      accountId,
      label: match.label,
      broker: input.broker,
      server: input.server,
      maskedLogin: maskLogin(input.login),
      accountMode: input.accountMode,
      terminalCompany: input.terminalCompany,
      terminalBuild: input.terminalBuild,
      connectorVersion: input.connectorVersion,
      protocolVersion: PROTOCOL_VERSION,
      status: 'CONNECTED',
      transport: 'HTTPS_WEBREQUEST',
      terminalConnected: true,
      tradeAllowed: false,
      pingMs: 0,
      brokerOffsetSec: 0,
      lastHeartbeatUtc: nowIso,
      lastSyncUtc: null,
      registeredAtUtc: nowIso,
      disconnectedAtUtc: null
    };
    const terminals = this.store.getTerminals();
    terminals.push(terminal);
    this.store.saveTerminals(terminals);

    const session: TerminalSessionRecord = {
      sessionId,
      terminalId,
      accountId,
      userId: match.userId,
      accessTokenHash: sha256Hex(accessToken),
      refreshTokenHash: sha256Hex(refreshToken),
      accessExpiresAtUtc,
      refreshExpiresAtUtc,
      revokedAtUtc: null,
      createdAtUtc: nowIso,
      lastSeenUtc: nowIso
    };
    const sessions = this.store.getSessions();
    sessions.push(session);
    this.store.saveSessions(sessions);

    this.audit('INFO', 'TERMINAL_REGISTERED', `Registered MT5 terminal ${terminalId} (${input.broker} / ${input.server} / ${input.accountMode}).`, {
      userId: match.userId,
      terminalId,
      accountId,
      meta: { maskedLogin: terminal.maskedLogin, connectorVersion: input.connectorVersion }
    });

    this.broadcastUiState(match.userId);

    return {
      protocolVersion: PROTOCOL_VERSION,
      terminalId,
      accountId,
      sessionId,
      accessToken,
      refreshToken,
      expiresInSec: this.accessTokenTtlSec,
      accessExpiresAtUtc,
      emergencyStop: this.store.getState().emergencyStop
    };
  }

  refreshTerminalSession(input: { terminalId: string; refreshToken: string; accountMode?: AccountMode }) {
    const terminals = this.store.getTerminals();
    const terminal = terminals.find((t) => t.terminalId === input.terminalId);
    if (!terminal || terminal.status === 'REVOKED') {
      throw new GatewayError(401, 'TERMINAL_INVALID', 'Terminal not found or revoked.');
    }
    if (terminal.accountMode === 'CONTEST' || input.accountMode === 'CONTEST') {
      throw new GatewayError(403, 'ACCOUNT_MODE_UNSUPPORTED', 'CONTEST accounts are not supported.');
    }

    const tokenHash = sha256Hex(input.refreshToken);
    const sessions = this.store.getSessions();
    const active = sessions.find(
      (s) => s.terminalId === input.terminalId && !s.revokedAtUtc && timingSafeEqualHex(s.refreshTokenHash, tokenHash)
    );
    if (!active) {
      const nowIso = this.nowIso();
      // Detect reuse of a previously rotated (revoked) refresh token -> revoke entire session family & disconnect!
      const reusedRevoked = sessions.find(
        (s) => s.terminalId === input.terminalId && Boolean(s.revokedAtUtc) && timingSafeEqualHex(s.refreshTokenHash, tokenHash)
      );
      if (reusedRevoked) {
        let familyRevoked = 0;
        for (const s of sessions) {
          if (s.terminalId === input.terminalId && !s.revokedAtUtc) {
            s.revokedAtUtc = nowIso;
            familyRevoked++;
          }
        }
        this.store.saveSessions(sessions);
        terminal.status = 'DISCONNECTED';
        terminal.transport = 'NONE';
        terminal.terminalConnected = false;
        terminal.disconnectedAtUtc = nowIso;
        this.store.saveTerminals(terminals);
        const sock = this.terminalSockets.get(terminal.terminalId);
        if (sock) {
          sock.close(4001, 'Session revoked due to refresh token reuse');
          this.terminalSockets.delete(terminal.terminalId);
        }
        this.audit(
          'CRITICAL',
          'REFRESH_TOKEN_REUSE_DETECTED',
          `Revoked refresh token reused for terminal ${terminal.terminalId}; invalidated ${familyRevoked} active session(s) and disconnected terminal.`,
          { userId: terminal.userId, terminalId: terminal.terminalId, accountId: terminal.accountId }
        );
        this.broadcastUiState(terminal.userId);
        throw new GatewayError(401, 'REFRESH_TOKEN_REUSED', 'Refresh token was already rotated or revoked. All terminal sessions have been invalidated; please re-pair.');
      }

      // Any invalid refresh must not silently leave the terminal marked CONNECTED
      terminal.status = 'DISCONNECTED';
      terminal.transport = 'NONE';
      terminal.terminalConnected = false;
      terminal.disconnectedAtUtc = nowIso;
      this.store.saveTerminals(terminals);
      this.audit('WARN', 'REFRESH_REJECTED', `Refresh token rejected for terminal ${input.terminalId}.`, {
        userId: terminal.userId,
        terminalId: terminal.terminalId
      });
      this.broadcastUiState(terminal.userId);
      throw new GatewayError(401, 'INVALID_REFRESH_TOKEN', 'Invalid or rotated refresh token.');
    }
    if (Date.parse(active.refreshExpiresAtUtc) <= this.now()) {
      const nowIso = this.nowIso();
      active.revokedAtUtc = nowIso;
      this.store.saveSessions(sessions);
      terminal.status = 'DISCONNECTED';
      terminal.transport = 'NONE';
      terminal.terminalConnected = false;
      terminal.disconnectedAtUtc = nowIso;
      this.store.saveTerminals(terminals);
      this.broadcastUiState(terminal.userId);
      throw new GatewayError(401, 'REFRESH_EXPIRED', 'Refresh token expired. Please re-pair terminal.');
    }

    // Rotate session & tokens
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    active.revokedAtUtc = nowIso;

    const newSessionId = randomId('ses', 10);
    const newAccessToken = generateOpaqueToken(32);
    const newRefreshToken = generateOpaqueToken(40);
    const accessExpiresAtUtc = new Date(nowMs + this.accessTokenTtlSec * 1000).toISOString();
    const refreshExpiresAtUtc = new Date(nowMs + REFRESH_TOKEN_TTL_MS).toISOString();

    const newSession: TerminalSessionRecord = {
      sessionId: newSessionId,
      terminalId: terminal.terminalId,
      accountId: active.accountId,
      userId: terminal.userId,
      accessTokenHash: sha256Hex(newAccessToken),
      refreshTokenHash: sha256Hex(newRefreshToken),
      accessExpiresAtUtc,
      refreshExpiresAtUtc,
      revokedAtUtc: null,
      createdAtUtc: nowIso,
      lastSeenUtc: nowIso
    };
    sessions.push(newSession);
    this.store.saveSessions(sessions);

    if (input.accountMode) {
      terminal.accountMode = input.accountMode;
    }
    terminal.status = 'CONNECTED';
    terminal.disconnectedAtUtc = null;
    terminal.lastHeartbeatUtc = nowIso;
    this.store.saveTerminals(terminals);

    // Reconcile any UNKNOWN commands upon reconnect/re-auth
    this.reconcileTerminalInternal(terminal.terminalId, terminal.userId, 'RECONNECT');

    this.audit('INFO', 'SESSION_ROTATED', `Rotated session tokens for terminal ${terminal.terminalId}.`, {
      userId: terminal.userId,
      terminalId: terminal.terminalId,
      accountId: active.accountId
    });
    this.broadcastUiState(terminal.userId);

    return {
      protocolVersion: PROTOCOL_VERSION,
      terminalId: terminal.terminalId,
      accountId: active.accountId,
      sessionId: newSessionId,
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      expiresInSec: this.accessTokenTtlSec,
      accessExpiresAtUtc,
      emergencyStop: this.store.getState().emergencyStop
    };
  }

  verifyTerminalAccessToken(rawToken: string | undefined | null): AuthenticatedTerminalContext {
    if (!rawToken) {
      throw new GatewayError(401, 'CONNECTOR_AUTH_REQUIRED', 'Connector Bearer access token is required.');
    }
    const tokenHash = sha256Hex(rawToken);
    const sessions = this.store.getSessions();
    const session = sessions.find((s) => !s.revokedAtUtc && timingSafeEqualHex(s.accessTokenHash, tokenHash));
    if (!session) {
      throw new GatewayError(401, 'INVALID_ACCESS_TOKEN', 'Invalid or revoked connector access token.');
    }
    if (Date.parse(session.accessExpiresAtUtc) <= this.now()) {
      throw new GatewayError(401, 'ACCESS_TOKEN_EXPIRED', 'Connector access token expired. Rotate via /connect/refresh.');
    }
    const terminal = this.store.getTerminals().find((t) => t.terminalId === session.terminalId);
    if (!terminal || terminal.status === 'REVOKED') {
      throw new GatewayError(401, 'TERMINAL_REVOKED', 'Terminal has been revoked or disconnected.');
    }
    return { session, terminal };
  }

  private assertEnvelopeReplay(scopeKey: string, messageId: string, timestampUtc: string) {
    const res = this.replayGuard.checkAndRecord(scopeKey, messageId, timestampUtc, this.now());
    if (!res.ok) {
      throw new GatewayError(409, 'REPLAY_REJECTED', res.reason);
    }
  }

  private assertRate(key: string, limit: number, windowMs = 10_000) {
    if (!this.rateLimiter.allow(key, limit, windowMs, this.now())) {
      throw new GatewayError(429, 'RATE_LIMITED', 'Rate limit exceeded.');
    }
  }

  disconnectTerminal(user: WorkspaceUserSession, terminalId: string) {
    const terminals = this.store.getTerminals();
    const terminal = terminals.find((t) => t.terminalId === terminalId);
    if (!terminal) {
      throw new GatewayError(404, 'TERMINAL_NOT_FOUND', 'Terminal not found.');
    }
    if (terminal.userId !== user.userId && user.role !== 'OWNER') {
      throw new GatewayError(403, 'FORBIDDEN', 'You do not have permission to disconnect this terminal.');
    }

    const nowIso = this.nowIso();
    terminal.status = 'REVOKED';
    terminal.transport = 'NONE';
    terminal.terminalConnected = false;
    terminal.disconnectedAtUtc = nowIso;
    this.store.saveTerminals(terminals);

    const sessions = this.store.getSessions();
    for (const s of sessions) {
      if (s.terminalId === terminalId && !s.revokedAtUtc) {
        s.revokedAtUtc = nowIso;
      }
    }
    this.store.saveSessions(sessions);

    const sock = this.terminalSockets.get(terminalId);
    if (sock) {
      sock.close(4000, 'Terminal revoked by user');
      this.terminalSockets.delete(terminalId);
    }

    this.audit('INFO', 'TERMINAL_DISCONNECTED', `Terminal ${terminalId} disconnected and sessions revoked.`, {
      userId: terminal.userId,
      terminalId,
      accountId: terminal.accountId
    });
    this.broadcastUiState(terminal.userId);
    return { success: true, terminalId, status: terminal.status };
  }

  /**
   * Explicit connector logout (e.g. EA removed, chart closed, account switched).
   * Revokes active terminal sessions immediately and marks terminal DISCONNECTED.
   */
  logoutTerminal(auth: AuthenticatedTerminalContext) {
    const nowIso = this.nowIso();
    const terminalId = auth.terminal.terminalId;
    const sessions = this.store.getSessions();
    let revokedCount = 0;
    for (const s of sessions) {
      if (s.terminalId === terminalId && !s.revokedAtUtc) {
        s.revokedAtUtc = nowIso;
        revokedCount++;
      }
    }
    this.store.saveSessions(sessions);

    const terminals = this.store.getTerminals();
    const terminal = terminals.find((t) => t.terminalId === terminalId);
    if (terminal && terminal.status !== 'REVOKED') {
      terminal.status = 'DISCONNECTED';
      terminal.transport = 'NONE';
      terminal.terminalConnected = false;
      terminal.disconnectedAtUtc = nowIso;
      this.store.saveTerminals(terminals);
    }

    const sock = this.terminalSockets.get(terminalId);
    if (sock) {
      sock.close(4000, 'Connector logged out');
      this.terminalSockets.delete(terminalId);
    }

    this.audit('INFO', 'TERMINAL_LOGGED_OUT', `Connector logged out terminal ${terminalId}; revoked ${revokedCount} active session(s).`, {
      userId: auth.terminal.userId,
      terminalId,
      accountId: auth.session.accountId
    });
    this.broadcastUiState(auth.terminal.userId);
    return { ok: true, terminalId, status: terminal?.status ?? 'DISCONNECTED', revokedSessions: revokedCount };
  }

  // =========================================================================
  // Connector Telemetry & State Synchronization
  // =========================================================================
  handleHeartbeat(
    auth: AuthenticatedTerminalContext,
    rawEnvelope: unknown,
    transport: 'HTTPS_WEBREQUEST' | 'WEBSOCKET' = 'HTTPS_WEBREQUEST'
  ) {
    this.assertRate(`hb:${auth.terminal.terminalId}`, 30, 10_000);
    const parsed = ProtocolEnvelopeSchema(HeartbeatPayloadSchema).safeParse(rawEnvelope);
    if (!parsed.success) {
      throw new GatewayError(400, 'INVALID_ENVELOPE', parsed.error.issues.map((i) => i.message).join('; '));
    }
    const env = parsed.data;
    if (env.payload.accountMode === 'CONTEST' || auth.terminal.accountMode === 'CONTEST') {
      throw new GatewayError(403, 'ACCOUNT_MODE_UNSUPPORTED', 'CONTEST accounts are not supported.');
    }
    this.assertEnvelopeReplay(auth.terminal.terminalId, env.messageId, env.timestampUtc);

    const nowIso = this.nowIso();
    const terminals = this.store.getTerminals();
    const t = terminals.find((x) => x.terminalId === auth.terminal.terminalId);
    if (t) {
      t.broker = env.payload.broker;
      t.server = env.payload.server;
      t.accountMode = env.payload.accountMode;
      t.terminalConnected = env.payload.terminalConnected;
      t.tradeAllowed = env.payload.tradeAllowed;
      t.pingMs = env.payload.pingMs;
      t.brokerOffsetSec = env.payload.brokerOffsetSec;
      t.connectorVersion = env.payload.connectorVersion;
      t.status = env.payload.terminalConnected ? 'CONNECTED' : 'DEGRADED';
      t.transport = transport;
      t.lastHeartbeatUtc = nowIso;
      t.disconnectedAtUtc = null;
      this.store.saveTerminals(terminals);
    }

    const sessions = this.store.getSessions();
    const s = sessions.find((x) => x.sessionId === auth.session.sessionId);
    if (s) {
      s.lastSeenUtc = nowIso;
      this.store.saveSessions(sessions);
    }

    this.broadcastUiState(auth.terminal.userId);
    return {
      ok: true,
      serverTimeUtc: nowIso,
      emergencyStop: this.store.getState().emergencyStop,
      realAuthorized: this.store.getState().realAuthorized
    };
  }

  handleStateSync(
    auth: AuthenticatedTerminalContext,
    rawEnvelope: unknown,
    transport: 'HTTPS_WEBREQUEST' | 'WEBSOCKET' = 'HTTPS_WEBREQUEST'
  ) {
    this.assertRate(`sync:${auth.terminal.terminalId}`, 25, 10_000);
    const parsed = ProtocolEnvelopeSchema(SyncPayloadSchema).safeParse(rawEnvelope);
    if (!parsed.success) {
      throw new GatewayError(400, 'INVALID_SYNC_PAYLOAD', parsed.error.issues.map((i) => i.message).join('; '));
    }
    const env = parsed.data;
    this.assertEnvelopeReplay(auth.terminal.terminalId, env.messageId, env.timestampUtc);

    const nowIso = this.nowIso();
    const { account, symbols, positions, orders, deals, candleSeries } = env.payload;
    if (account.accountMode === 'CONTEST' || auth.terminal.accountMode === 'CONTEST') {
      throw new GatewayError(403, 'ACCOUNT_MODE_UNSUPPORTED', 'CONTEST accounts are not supported.');
    }
    const { terminalId, userId } = auth.terminal;
    const accountId = auth.session.accountId;

    // 1. Account snapshot (always genuine MT5_AUTHENTICATED source)
    const accounts = this.store.getAccounts().filter((a) => a.accountId !== accountId);
    const snap: AccountSnapshotRecord = {
      accountId,
      terminalId,
      userId,
      maskedLogin: maskLogin(account.login),
      broker: account.broker,
      server: account.server,
      accountMode: account.accountMode,
      currency: account.currency,
      leverage: account.leverage,
      balance: account.balance,
      equity: account.equity,
      margin: account.margin,
      freeMargin: account.freeMargin,
      marginLevel: account.marginLevel,
      profit: account.profit,
      tradeAllowed: account.tradeAllowed,
      brokerOffsetSec: account.brokerOffsetSec,
      source: 'MT5_AUTHENTICATED',
      updatedAtUtc: nowIso
    };
    accounts.push(snap);
    this.store.saveAccounts(accounts);

    // 2. Symbols & ticks
    if (symbols.length > 0) {
      const existing = this.store.getSymbols().filter((s) => s.accountId !== accountId);
      for (const s of symbols) {
        existing.push({
          ...s,
          accountId,
          terminalId,
          userId,
          source: 'MT5_AUTHENTICATED',
          updatedAtUtc: nowIso
        });
      }
      this.store.saveSymbols(existing);
    }

    // 3. Positions (full authoritative replace per account)
    const otherPositions = this.store.getPositions().filter((p) => p.accountId !== accountId);
    for (const p of positions) {
      otherPositions.push({ ...p, accountId, terminalId, userId, updatedAtUtc: nowIso });
    }
    this.store.savePositions(otherPositions);

    // 4. Orders (full authoritative replace per account)
    const otherOrders = this.store.getOrders().filter((o) => o.accountId !== accountId);
    for (const o of orders) {
      otherOrders.push({ ...o, accountId, terminalId, userId, updatedAtUtc: nowIso });
    }
    this.store.saveOrders(otherOrders);

    // 5. Deals (merge deduplicated by accountId+ticket, capped at 500 per account)
    if (deals.length > 0) {
      const otherDeals = this.store.getDeals().filter((d) => d.accountId !== accountId);
      const myDealsMap = new Map(
        this.store.getDeals().filter((d) => d.accountId === accountId).map((d) => [d.ticket, d])
      );
      for (const d of deals) {
        myDealsMap.set(d.ticket, { ...d, accountId, terminalId, userId });
      }
      const merged = Array.from(myDealsMap.values()).slice(-500);
      this.store.saveDeals([...otherDeals, ...merged]);
    }

    // 6. Historical candles (optional per sync)
    if (candleSeries.length > 0) {
      const existingCandles = this.store.getCandles();
      const map = new Map(existingCandles.map((c) => [c.key, c]));
      for (const cs of candleSeries) {
        const key = `${accountId}:${cs.symbol.toUpperCase()}:${cs.timeframe}`;
        map.set(key, {
          key,
          accountId,
          terminalId,
          userId,
          symbol: cs.symbol.toUpperCase(),
          timeframe: cs.timeframe,
          brokerOffsetSec: cs.brokerOffsetSec,
          candles: cs.candles,
          source: 'MT5_AUTHENTICATED',
          updatedAtUtc: nowIso
        });
      }
      this.store.saveCandles(Array.from(map.values()));
    }

    // 7. Update terminal metadata
    const terminals = this.store.getTerminals();
    const t = terminals.find((x) => x.terminalId === terminalId);
    if (t) {
      t.broker = account.broker;
      t.server = account.server;
      t.maskedLogin = maskLogin(account.login);
      t.accountMode = account.accountMode;
      t.tradeAllowed = account.tradeAllowed;
      t.brokerOffsetSec = account.brokerOffsetSec;
      t.status = 'CONNECTED';
      t.transport = transport;
      t.terminalConnected = true;
      t.lastSyncUtc = nowIso;
      t.lastHeartbeatUtc = nowIso;
      this.store.saveTerminals(terminals);
    }

    this.broadcastUiState(userId);
    return {
      ok: true,
      syncedAtUtc: nowIso,
      emergencyStop: this.store.getState().emergencyStop
    };
  }

  // =========================================================================
  // Commands, Idempotency, Timeout -> UNKNOWN & Reconciliation
  // =========================================================================
  createCommand(user: WorkspaceUserSession, input: CreateCommandInput): CommandRecord {
    this.assertRate(`cmd:${user.userId}`, 20, 10_000);

    // 1. Idempotency check (scoped to userId)
    const commands = this.store.getCommands();
    const existing = commands.find(
      (c) => c.userId === user.userId && c.idempotencyKey === input.idempotencyKey
    );
    if (existing) {
      this.audit('INFO', 'COMMAND_IDEMPOTENT_HIT', `Returned existing command ${existing.commandId} for duplicate idempotencyKey.`, {
        userId: user.userId,
        terminalId: existing.terminalId,
        accountId: existing.accountId
      });
      return existing;
    }

    // 2. Ownership & terminal lookup
    const account = this.store.getAccounts().find((a) => a.accountId === input.accountId);
    if (!account) {
      throw new GatewayError(404, 'ACCOUNT_NOT_FOUND', 'No synchronized MT5 account found for the given accountId.');
    }
    if (account.userId !== user.userId && user.role !== 'OWNER') {
      throw new GatewayError(403, 'FORBIDDEN', 'You do not have permission to trade on this account.');
    }

    const terminal = this.store.getTerminals().find((t) => t.terminalId === account.terminalId);
    if (!terminal || terminal.status === 'REVOKED') {
      throw new GatewayError(409, 'TERMINAL_DISCONNECTED', 'MT5 terminal is not active.');
    }

    // 3. Authoritative server-side Risk Engine evaluation
    const positions = this.store.getPositions().filter((p) => p.accountId === account.accountId);
    const orders = this.store.getOrders().filter((o) => o.accountId === account.accountId);
    const symbols = this.store.getSymbols().filter((s) => s.accountId === account.accountId);
    const globalState = this.store.getState();

    const riskEval = evaluateCommandRisk({
      account,
      requestedEnvironment: input.requestedEnvironment,
      action: input.action,
      symbol: input.symbol,
      side: input.side,
      volume: input.volume,
      price: input.price,
      stopLoss: input.stopLoss,
      positions,
      orders,
      symbols,
      globalState
    });
    if (!this.brokerCommandExecutionEnabled && riskEval.allowed) {
      riskEval.allowed = false;
      riskEval.reason = 'Broker command execution is disabled by the owner safety policy.';
      riskEval.details.push('No DEMO or REAL broker commands may be dispatched in this deployment.');
    }

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const initialState: CommandState = riskEval.allowed ? 'AUTHORIZED' : 'REJECTED';

    const cmd: CommandRecord = {
      commandId: randomId('cmd', 10),
      idempotencyKey: input.idempotencyKey,
      userId: account.userId,
      terminalId: terminal.terminalId,
      accountId: account.accountId,
      expectedAccountMode: account.accountMode,
      action: input.action,
      symbol: input.symbol.toUpperCase(),
      side: input.side,
      volume: input.volume,
      price: input.price,
      stopLoss: input.stopLoss,
      takeProfit: input.takeProfit,
      ticket: input.ticket,
      comment: input.comment,
      state: initialState,
      riskEvaluation: riskEval,
      brokerRetcode: null,
      brokerMessage: riskEval.allowed ? null : riskEval.reason,
      orderTicket: null,
      dealTicket: null,
      fillPrice: null,
      fillVolume: null,
      createdAtUtc: nowIso,
      dispatchedAtUtc: null,
      updatedAtUtc: nowIso,
      expiresAtUtc: new Date(nowMs + this.commandTimeoutMs).toISOString(),
      history: [
        { state: 'CREATED', atUtc: nowIso, note: `Command created via API (${input.action} ${input.symbol}).` },
        {
          state: initialState,
          atUtc: nowIso,
          note: riskEval.allowed ? 'Authorized by immutable server Risk Engine.' : `Blocked by Risk Engine: ${riskEval.reason}`
        }
      ]
    };

    commands.push(cmd);
    this.store.saveCommands(commands);

    this.audit(
      riskEval.allowed ? 'INFO' : 'WARN',
      riskEval.allowed ? 'COMMAND_AUTHORIZED' : 'COMMAND_RISK_REJECTED',
      `${cmd.commandId} (${cmd.action} ${cmd.symbol}): ${riskEval.reason}`,
      {
        userId: cmd.userId,
        terminalId: cmd.terminalId,
        accountId: cmd.accountId,
        meta: {
          state: cmd.state,
          projectedCombinedRiskPct: riskEval.projectedCombinedRiskPct,
          maxCombinedRiskPct: riskEval.maxCombinedRiskPct
        }
      }
    );

    // Push immediately over live terminal WebSocket if connected
    if (cmd.state === 'AUTHORIZED') {
      const ws = this.terminalSockets.get(terminal.terminalId);
      if (ws && ws.readyState === WebSocket.OPEN) {
        this.markDispatched(cmd.commandId);
        const envelope: ProtocolEnvelope<CommandRecord> = {
          protocolVersion: PROTOCOL_VERSION,
          messageId: randomId('msg', 10),
          type: 'command.dispatch',
          sessionId: '',
          terminalId: terminal.terminalId,
          accountId: account.accountId,
          timestampUtc: nowIso,
          correlationId: cmd.commandId,
          payload: cmd
        };
        ws.send(JSON.stringify(envelope));
      }
    }

    this.broadcastUiState(cmd.userId);
    return cmd;
  }

  private markDispatched(commandId: string) {
    const commands = this.store.getCommands();
    const cmd = commands.find((c) => c.commandId === commandId);
    if (!this.brokerCommandExecutionEnabled || !cmd || cmd.state !== 'AUTHORIZED') return;
    const nowIso = this.nowIso();
    cmd.state = 'DISPATCHED';
    cmd.dispatchedAtUtc = nowIso;
    cmd.updatedAtUtc = nowIso;
    cmd.expiresAtUtc = new Date(this.now() + this.commandTimeoutMs).toISOString();
    cmd.history.push({ state: 'DISPATCHED', atUtc: nowIso, note: 'Dispatched to authenticated MT5 connector.' });
    this.store.saveCommands(commands);
  }

  pollAuthorizedCommands(auth: AuthenticatedTerminalContext, rawEnvelope: unknown) {
    this.assertRate(`poll:${auth.terminal.terminalId}`, 60, 10_000);
    const parsed = ProtocolEnvelopeSchema(z.record(z.string(), z.unknown()).optional().default({})).safeParse(rawEnvelope);
    if (!parsed.success) {
      throw new GatewayError(400, 'INVALID_ENVELOPE', 'Invalid poll envelope.');
    }
    this.assertEnvelopeReplay(auth.terminal.terminalId, parsed.data.messageId, parsed.data.timestampUtc);

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const commands = this.store.getCommands();
    const globalState = this.store.getState();
    const ready: Array<Record<string, unknown>> = [];

    for (const cmd of commands) {
      if (cmd.terminalId !== auth.terminal.terminalId) continue;
      if (cmd.state !== 'AUTHORIZED') continue;
      if (!this.brokerCommandExecutionEnabled) {
        cmd.state = 'CANCELLED';
        cmd.brokerMessage = 'Cancelled before dispatch: broker command execution is disabled by the owner safety policy.';
        cmd.updatedAtUtc = nowIso;
        cmd.history.push({ state: 'CANCELLED', atUtc: nowIso, note: cmd.brokerMessage });
        continue;
      }

      // Re-check Emergency Stop at dispatch moment (highest priority)
      const isSafe = cmd.action === 'CLOSE_POSITION' || cmd.action === 'CANCEL_ORDER';
      if (globalState.emergencyStop && !isSafe) {
        cmd.state = 'CANCELLED';
        cmd.brokerMessage = 'Cancelled prior to dispatch: Emergency Stop is active.';
        cmd.updatedAtUtc = nowIso;
        cmd.history.push({ state: 'CANCELLED', atUtc: nowIso, note: cmd.brokerMessage });
        continue;
      }

      cmd.state = 'DISPATCHED';
      cmd.dispatchedAtUtc = nowIso;
      cmd.updatedAtUtc = nowIso;
      cmd.expiresAtUtc = new Date(nowMs + this.commandTimeoutMs).toISOString();
      cmd.history.push({ state: 'DISPATCHED', atUtc: nowIso, note: 'Picked up by MT5 connector via HTTPS poll.' });

      ready.push({
        commandId: cmd.commandId,
        action: cmd.action,
        symbol: cmd.symbol,
        side: cmd.side || '',
        expectedAccountMode: cmd.expectedAccountMode,
        volume: cmd.volume || 0,
        price: cmd.price || 0,
        stopLoss: cmd.stopLoss || 0,
        takeProfit: cmd.takeProfit || 0,
        ticket: cmd.ticket ? String(cmd.ticket) : '0',
        comment: cmd.comment || `CABX:${cmd.commandId.slice(0, 12)}`
      });
    }

    this.store.saveCommands(commands);
    if (ready.length > 0) {
      this.broadcastUiState(auth.terminal.userId);
    }

    return {
      ok: true,
      serverTimeUtc: nowIso,
      emergencyStop: globalState.emergencyStop,
      commands: ready
    };
  }

  handleCommandAck(auth: AuthenticatedTerminalContext, rawEnvelope: unknown) {
    this.assertRate(`ack:${auth.terminal.terminalId}`, 60, 10_000);
    const parsed = ProtocolEnvelopeSchema(CommandAckPayloadSchema).safeParse(rawEnvelope);
    if (!parsed.success) {
      throw new GatewayError(400, 'INVALID_ACK', parsed.error.issues.map((i) => i.message).join('; '));
    }
    this.assertEnvelopeReplay(auth.terminal.terminalId, parsed.data.messageId, parsed.data.timestampUtc);

    const ack = parsed.data.payload;
    const commands = this.store.getCommands();
    const cmd = commands.find((c) => c.commandId === ack.commandId && c.terminalId === auth.terminal.terminalId);
    if (!cmd) {
      throw new GatewayError(404, 'COMMAND_NOT_FOUND', 'Command not found for this terminal.');
    }

    const terminalStates = new Set<CommandState>(['FILLED', 'CANCELLED', 'EXPIRED', 'REJECTED']);
    if (terminalStates.has(cmd.state) && ack.state !== cmd.state) {
      this.audit('WARN', 'COMMAND_ACK_IGNORED', `Ignored stale/duplicate ACK (${ack.state}) for finalized command ${cmd.commandId} (state=${cmd.state}).`, {
        userId: cmd.userId,
        terminalId: cmd.terminalId,
        accountId: cmd.accountId
      });
      return { ok: true, commandId: cmd.commandId, state: cmd.state, ignored: true };
    }

    const nowIso = this.nowIso();
    cmd.state = ack.state;
    cmd.brokerRetcode = ack.brokerRetcode;
    cmd.brokerMessage = ack.brokerMessage;
    if (ack.orderTicket && ack.orderTicket !== '0') cmd.orderTicket = ack.orderTicket;
    if (ack.dealTicket && ack.dealTicket !== '0') cmd.dealTicket = ack.dealTicket;
    if (ack.fillPrice > 0) cmd.fillPrice = ack.fillPrice;
    if (ack.fillVolume > 0) cmd.fillVolume = ack.fillVolume;
    cmd.updatedAtUtc = nowIso;
    cmd.history.push({
      state: ack.state,
      atUtc: nowIso,
      note: `Connector ACK (retcode=${ack.brokerRetcode}): ${ack.brokerMessage || 'ok'}`
    });
    this.store.saveCommands(commands);

    this.audit(
      ack.state === 'REJECTED' || ack.state === 'VALIDATION_FAILED' || ack.state === 'UNKNOWN' ? 'WARN' : 'INFO',
      'COMMAND_ACK',
      `Command ${cmd.commandId} -> ${ack.state} (retcode=${ack.brokerRetcode}).`,
      {
        userId: cmd.userId,
        terminalId: cmd.terminalId,
        accountId: cmd.accountId,
        meta: { brokerMessage: ack.brokerMessage, orderTicket: cmd.orderTicket, dealTicket: cmd.dealTicket }
      }
    );
    this.broadcastUiState(cmd.userId);
    return { ok: true, commandId: cmd.commandId, state: cmd.state };
  }

  /**
   * Sweep stale heartbeats & transition timed-out dispatched commands to UNKNOWN (never blind retry).
   */
  sweepStaleAndTimeouts() {
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();

    const terminals = this.store.getTerminals();
    let tChanged = false;
    for (const t of terminals) {
      if (t.status === 'CONNECTED' && t.lastHeartbeatUtc) {
        const age = nowMs - Date.parse(t.lastHeartbeatUtc);
        if (age > HEARTBEAT_STALE_MS * 2) {
          t.status = 'DISCONNECTED';
          t.transport = 'NONE';
          t.terminalConnected = false;
          tChanged = true;
        } else if (age > HEARTBEAT_STALE_MS) {
          t.status = 'DEGRADED';
          tChanged = true;
        }
      }
    }
    if (tChanged) this.store.saveTerminals(terminals);

    const commands = this.store.getCommands();
    let cChanged = false;
    const affectedUsers = new Set<string>();
    for (const cmd of commands) {
      if (cmd.state === 'DISPATCHED' || cmd.state === 'RECEIVED' || cmd.state === 'SUBMITTED') {
        if (Date.parse(cmd.expiresAtUtc) <= nowMs) {
          cmd.state = 'UNKNOWN';
          cmd.brokerMessage = 'Command timed out awaiting broker confirmation. Marked UNKNOWN — reconcile before retrying.';
          cmd.updatedAtUtc = nowIso;
          cmd.history.push({ state: 'UNKNOWN', atUtc: nowIso, note: cmd.brokerMessage });
          cChanged = true;
          affectedUsers.add(cmd.userId);
          this.audit('CRITICAL', 'COMMAND_TIMEOUT_UNKNOWN', `Command ${cmd.commandId} timed out -> UNKNOWN.`, {
            userId: cmd.userId,
            terminalId: cmd.terminalId,
            accountId: cmd.accountId
          });
        }
      }
    }
    if (cChanged) {
      this.store.saveCommands(commands);
      for (const uid of affectedUsers) this.broadcastUiState(uid);
    }
  }

  reconcileTerminal(user: WorkspaceUserSession, terminalId: string): ReconciliationReport {
    const terminal = this.store.getTerminals().find((t) => t.terminalId === terminalId);
    if (!terminal) throw new GatewayError(404, 'TERMINAL_NOT_FOUND', 'Terminal not found.');
    if (terminal.userId !== user.userId && user.role !== 'OWNER') {
      throw new GatewayError(403, 'FORBIDDEN', 'You do not have permission to reconcile this terminal.');
    }
    return this.reconcileTerminalInternal(terminalId, terminal.userId, 'MANUAL');
  }

  private reconcileTerminalInternal(
    terminalId: string,
    userId: string,
    triggeredBy: ReconciliationReport['triggeredBy']
  ): ReconciliationReport {
    const nowIso = this.nowIso();
    const terminal = this.store.getTerminals().find((t) => t.terminalId === terminalId);
    const accountId = terminal?.accountId || '';
    const positions = this.store.getPositions().filter((p) => p.terminalId === terminalId);
    const orders = this.store.getOrders().filter((o) => o.terminalId === terminalId);
    const deals = this.store.getDeals().filter((d) => d.terminalId === terminalId);
    const commands = this.store.getCommands();

    const resolved: string[] = [];
    const unresolved: string[] = [];

    for (const cmd of commands) {
      if (cmd.terminalId !== terminalId || cmd.state !== 'UNKNOWN') continue;
      const tag = `CABX:${cmd.commandId.slice(0, 12)}`;
      const matchedDeal = deals.find((d) => (cmd.dealTicket && d.ticket === cmd.dealTicket) || d.comment.includes(tag));
      const matchedPos = positions.find((p) => p.comment.includes(tag));
      const matchedOrder = orders.find((o) => (cmd.orderTicket && o.ticket === cmd.orderTicket) || o.comment.includes(tag));

      if (matchedDeal) {
        cmd.state = 'FILLED';
        cmd.dealTicket = matchedDeal.ticket;
        cmd.fillPrice = matchedDeal.price;
        cmd.fillVolume = matchedDeal.volume;
        cmd.brokerMessage = `Reconciled against MT5 deal #${matchedDeal.ticket}.`;
        cmd.updatedAtUtc = nowIso;
        cmd.history.push({ state: 'FILLED', atUtc: nowIso, note: cmd.brokerMessage });
        resolved.push(cmd.commandId);
      } else if (matchedPos) {
        cmd.state = 'FILLED';
        cmd.orderTicket = matchedPos.ticket;
        cmd.fillPrice = matchedPos.openPrice;
        cmd.fillVolume = matchedPos.volume;
        cmd.brokerMessage = `Reconciled against open MT5 position #${matchedPos.ticket}.`;
        cmd.updatedAtUtc = nowIso;
        cmd.history.push({ state: 'FILLED', atUtc: nowIso, note: cmd.brokerMessage });
        resolved.push(cmd.commandId);
      } else if (matchedOrder) {
        cmd.state = 'ACCEPTED';
        cmd.orderTicket = matchedOrder.ticket;
        cmd.brokerMessage = `Reconciled against pending MT5 order #${matchedOrder.ticket}.`;
        cmd.updatedAtUtc = nowIso;
        cmd.history.push({ state: 'ACCEPTED', atUtc: nowIso, note: cmd.brokerMessage });
        resolved.push(cmd.commandId);
      } else {
        unresolved.push(cmd.commandId);
      }
    }

    if (resolved.length > 0) this.store.saveCommands(commands);

    const report: ReconciliationReport = {
      id: randomId('rec', 8),
      userId,
      terminalId,
      accountId,
      triggeredBy,
      timestampUtc: nowIso,
      resolvedUnknownCommands: resolved,
      unresolvedCommands: unresolved,
      positionCount: positions.length,
      orderCount: orders.length,
      dealCount: deals.length,
      summary: `Reconciled terminal ${terminalId}: ${resolved.length} UNKNOWN resolved, ${unresolved.length} unresolved (${positions.length} positions, ${orders.length} orders, ${deals.length} deals).`
    };
    const reports = this.store.getReconciliations();
    reports.push(report);
    this.store.saveReconciliations(reports.slice(-100));

    this.audit('INFO', 'RECONCILIATION_COMPLETED', report.summary, {
      userId,
      terminalId,
      accountId,
      meta: { triggeredBy, resolved, unresolved }
    });
    this.broadcastUiState(userId);
    return report;
  }

  // =========================================================================
  // Server-Side Safety Controls (Emergency Stop & REAL Lock)
  // =========================================================================
  setEmergencyStop(user: WorkspaceUserSession, enabled: boolean, reason?: string): GatewayGlobalState {
    if (!enabled && user.role !== 'OWNER') throw new GatewayError(403, 'OWNER_REQUIRED', 'Only an authenticated owner can clear Emergency Stop.');
    const nowIso = this.nowIso();
    const state = this.store.getState();
    state.emergencyStop = enabled;
    state.emergencyStopReason = enabled ? (reason?.trim() || 'Manual Emergency Stop activated') : null;
    state.emergencyStopUpdatedAtUtc = nowIso;
    state.emergencyStopUpdatedBy = user.userId;
    this.store.saveState(state);

    // Cancel any not-yet-dispatched entry commands immediately
    if (enabled) {
      const commands = this.store.getCommands();
      let changed = false;
      for (const cmd of commands) {
        const isSafe = cmd.action === 'CLOSE_POSITION' || cmd.action === 'CANCEL_ORDER';
        if (!isSafe && (cmd.state === 'CREATED' || cmd.state === 'AUTHORIZED')) {
          cmd.state = 'CANCELLED';
          cmd.brokerMessage = 'Cancelled by server-side Emergency Stop.';
          cmd.updatedAtUtc = nowIso;
          cmd.history.push({ state: 'CANCELLED', atUtc: nowIso, note: cmd.brokerMessage });
          changed = true;
        }
      }
      if (changed) this.store.saveCommands(commands);

      // Push immediate stop notice to all live WebSocket connectors
      const notice = JSON.stringify({
        protocolVersion: PROTOCOL_VERSION,
        messageId: randomId('msg', 8),
        type: 'emergency.stop',
        sessionId: '',
        terminalId: '',
        accountId: '',
        timestampUtc: nowIso,
        payload: { emergencyStop: true, reason: state.emergencyStopReason }
      });
      for (const sock of this.terminalSockets.values()) {
        if (sock.readyState === WebSocket.OPEN) sock.send(notice);
      }
    }

    this.audit(enabled ? 'CRITICAL' : 'INFO', 'EMERGENCY_STOP_CHANGED', `Emergency Stop set to ${enabled ? 'ACTIVE' : 'CLEARED'}.`, {
      userId: user.userId,
      meta: { reason: state.emergencyStopReason }
    });
    this.broadcastUiState(null);
    return state;
  }

  setRealLock(user: WorkspaceUserSession, unlocked: boolean, confirmationPhrase?: string): GatewayGlobalState {
    if (unlocked && user.role !== 'OWNER') throw new GatewayError(403, 'OWNER_REQUIRED', 'Only an authenticated owner can unlock REAL trading.');
    if (unlocked && confirmationPhrase !== 'ENABLE REAL TRADING') {
      throw new GatewayError(
        400,
        'CONFIRMATION_REQUIRED',
        'Unlocking REAL trading requires exact confirmationPhrase: "ENABLE REAL TRADING".'
      );
    }
    const nowIso = this.nowIso();
    const state = this.store.getState();
    state.realAuthorized = unlocked;
    state.realAuthorizedAtUtc = nowIso;
    state.realAuthorizedBy = user.userId;
    this.store.saveState(state);

    this.audit(unlocked ? 'CRITICAL' : 'INFO', 'REAL_LOCK_CHANGED', `REAL trading lock set to ${unlocked ? 'UNLOCKED' : 'LOCKED'}.`, {
      userId: user.userId
    });
    this.broadcastUiState(null);
    return state;
  }

  // =========================================================================
  // Tenant-Isolated Read Helpers
  // =========================================================================
  listConnections(user: WorkspaceUserSession) {
    const terminals = this.store.getTerminals();
    return user.role === 'OWNER' ? terminals : terminals.filter((t) => t.userId === user.userId);
  }

  getConnection(user: WorkspaceUserSession, terminalId: string) {
    const t = this.store.getTerminals().find((x) => x.terminalId === terminalId);
    if (!t) throw new GatewayError(404, 'TERMINAL_NOT_FOUND', 'Terminal not found.');
    if (t.userId !== user.userId && user.role !== 'OWNER') {
      throw new GatewayError(403, 'FORBIDDEN', 'Forbidden.');
    }
    return t;
  }

  listAccounts(user: WorkspaceUserSession) {
    const accounts = this.store.getAccounts();
    return user.role === 'OWNER' ? accounts : accounts.filter((a) => a.userId === user.userId);
  }

  getAccountOwned(user: WorkspaceUserSession, accountId: string) {
    const a = this.store.getAccounts().find((x) => x.accountId === accountId);
    if (!a) throw new GatewayError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
    if (a.userId !== user.userId && user.role !== 'OWNER') {
      throw new GatewayError(403, 'FORBIDDEN', 'Forbidden.');
    }
    return a;
  }

  listCommands(user: WorkspaceUserSession) {
    const commands = this.store.getCommands();
    const filtered = user.role === 'OWNER' ? commands : commands.filter((c) => c.userId === user.userId);
    return filtered.slice(-200).reverse();
  }

  getCommand(user: WorkspaceUserSession, commandId: string) {
    const cmd = this.store.getCommands().find((c) => c.commandId === commandId);
    if (!cmd) throw new GatewayError(404, 'COMMAND_NOT_FOUND', 'Command not found.');
    if (cmd.userId !== user.userId && user.role !== 'OWNER') {
      throw new GatewayError(403, 'FORBIDDEN', 'Forbidden.');
    }
    return cmd;
  }

  listAudit(user: WorkspaceUserSession, limit = 150) {
    const logs = this.store.readAuditLogs(limit);
    return user.role === 'OWNER' ? logs : logs.filter((l) => !l.userId || l.userId === user.userId);
  }

  buildUiSnapshot(user: WorkspaceUserSession) {
    return {
      protocolVersion: PROTOCOL_VERSION,
      serverTimeUtc: this.nowIso(),
      state: this.store.getState(),
      connections: this.listConnections(user),
      accounts: this.listAccounts(user),
      positions: this.store.getPositions().filter((p) => user.role === 'OWNER' || p.userId === user.userId),
      orders: this.store.getOrders().filter((o) => user.role === 'OWNER' || o.userId === user.userId),
      symbols: this.store.getSymbols().filter((s) => user.role === 'OWNER' || s.userId === user.userId),
      commands: this.listCommands(user).slice(0, 50),
      audit: this.listAudit(user, 60)
    };
  }

  // =========================================================================
  // WebSocket Server Attachment (/ws/mt5 and /ws/ui on port 3000)
  // =========================================================================
  attachWebSockets(server: HttpServer) {
    this.wssMt5 = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD });
    this.wssUi = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD });

    server.on('upgrade', (req: IncomingMessage, socket, head) => {
      try {
        const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
        if (url.pathname === '/ws/mt5') {
          this.wssMt5!.handleUpgrade(req, socket, head, (ws) => this.handleMt5Socket(ws, req));
        } else if (url.pathname === '/ws/ui') {
          // Reject cross-origin browser requests before allocating a WebSocket.
          // Non-browser clients may omit Origin; if present it must be a valid
          // HTTP(S) origin matching the request Host.
          const origin = req.headers.origin;
          if (origin) {
            let originAllowed = false;
            try {
              const parsedOrigin = new URL(origin);
              const requestHost = req.headers.host;
              originAllowed = Boolean(
                requestHost &&
                (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') &&
                !parsedOrigin.username &&
                !parsedOrigin.password &&
                // Origin is a serialized origin, not an arbitrary URL. Reject
                // path, query, fragment, and non-canonical suffixes.
                parsedOrigin.origin === origin &&
                parsedOrigin.host.toLowerCase() === requestHost.toLowerCase()
              );
            } catch {
              originAllowed = false;
            }
            if (!originAllowed) {
              socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
              return;
            }
          }
          this.wssUi!.handleUpgrade(req, socket, head, (ws) => this.handleUiSocket(ws, req, url));
        } else {
          // Leave other upgrade paths (e.g. unrelated middleware) closed safely
          socket.destroy();
        }
      } catch {
        socket.destroy();
      }
    });
  }

  private handleMt5Socket(ws: WebSocket, req: IncomingMessage) {
    const clientIp = this.socketClientIp(req);
    try { this.assertAccessIp(clientIp); } catch { ws.close(4003, 'IP access denied'); return; }
    (ws as WebSocket & { __ipAddress?: string }).__ipAddress = clientIp;
    let auth: AuthenticatedTerminalContext | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        auth = this.verifyTerminalAccessToken(authHeader.slice(7).trim());
      } catch {
        ws.close(4001, 'Unauthorized');
        return;
      }
    }

    if (auth) {
      this.terminalSockets.set(auth.terminal.terminalId, ws);
    }

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
        // Allow initial in-band auth frame if Authorization header was absent
        if (!auth) {
          if (msg.type === 'auth' && typeof msg.accessToken === 'string') {
            auth = this.verifyTerminalAccessToken(msg.accessToken);
            this.terminalSockets.set(auth.terminal.terminalId, ws);
            ws.send(JSON.stringify({
              protocolVersion: PROTOCOL_VERSION,
              type: 'auth.ok',
              terminalId: auth.terminal.terminalId,
              accountId: auth.session.accountId,
              emergencyStop: this.store.getState().emergencyStop,
              timestampUtc: this.nowIso()
            }));
            return;
          }
          ws.close(4001, 'Authentication required');
          return;
        }

        const type = String(msg.type || '');
        if (type === 'terminal.heartbeat') {
          const result = this.handleHeartbeat(auth, msg, 'WEBSOCKET');
          ws.send(JSON.stringify({ type: 'heartbeat.ack', ...result }));
        } else if (type === 'account.snapshot') {
          const result = this.handleStateSync(auth, msg, 'WEBSOCKET');
          ws.send(JSON.stringify({ type: 'sync.ack', ...result }));
        } else if (type === 'command.ack') {
          const result = this.handleCommandAck(auth, msg);
          ws.send(JSON.stringify({ type: 'command.ack.confirmed', ...result }));
        } else {
          ws.send(JSON.stringify({ type: 'error', code: 'UNKNOWN_TYPE', message: `Unsupported message type: ${type}` }));
        }
      } catch (err) {
        const message = redactString(err instanceof Error ? err.message : 'Invalid frame');
        ws.send(JSON.stringify({ type: 'error', code: 'FRAME_ERROR', message }));
      }
    });

    ws.on('close', () => {
      if (auth && this.terminalSockets.get(auth.terminal.terminalId) === ws) {
        this.terminalSockets.delete(auth.terminal.terminalId);
      }
    });
  }

  private handleUiSocket(ws: WebSocket, req: IncomingMessage, url: URL) {
    // Allow same-origin / missing-origin (non-browser) check
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          ws.close(4003, 'Origin mismatch');
          return;
        }
      } catch {
        ws.close(4003, 'Invalid origin');
        return;
      }
    }

    const token = url.searchParams.get('token');
    let user: WorkspaceUserSession;
    try {
      user = this.verifyWorkspaceToken(token, this.socketClientIp(req));
    } catch {
      ws.close(4001, 'Unauthorized');
      return;
    }

    (ws as WebSocket & { __sessionId?: string; __ipAddress?: string }).__sessionId = user.sessionId;
    (ws as WebSocket & { __ipAddress?: string }).__ipAddress = user.ipAddress;
    if (!this.uiSockets.has(user.userId)) this.uiSockets.set(user.userId, new Set());
    this.uiSockets.get(user.userId)!.add(ws);

    ws.send(JSON.stringify({ type: 'gateway.snapshot', data: this.buildUiSnapshot(user) }));

    ws.on('close', () => {
      const set = this.uiSockets.get(user.userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) this.uiSockets.delete(user.userId);
      }
    });
  }

  private broadcastUiState(targetUserId: string | null) {
    for (const [uid, sockets] of this.uiSockets.entries()) {
      if (targetUserId && uid !== targetUserId && uid !== 'usr_owner_primary') continue;
      // Construct minimal role-scoped snapshot for connected user
      const isOwner = uid === 'usr_owner_primary';
      const fakeSession: WorkspaceUserSession = {
        tokenHash: '',
        userId: uid,
        displayName: '',
        role: isOwner ? 'OWNER' : 'TRADER',
        createdAtMs: 0,
        expiresAtMs: Number.MAX_SAFE_INTEGER,
        sessionId: '', ipAddress: '', userAgent: ''
      };
      const payload = JSON.stringify({ type: 'gateway.snapshot', data: this.buildUiSnapshot(fakeSession) });
      for (const sock of sockets) {
        if (sock.readyState === WebSocket.OPEN) sock.send(payload);
      }
    }
  }

  private broadcastUiEvent(targetUserId: string | null, type: string, data: unknown) {
    const payload = JSON.stringify({ type, data });
    for (const [uid, sockets] of this.uiSockets.entries()) {
      if (targetUserId && uid !== targetUserId && uid !== 'usr_owner_primary') continue;
      for (const sock of sockets) {
        if (sock.readyState === WebSocket.OPEN) sock.send(payload);
      }
    }
  }

  // Expose helper for tests to verify AccountSnapshot schema quickly
  static validateAccountSnapshot(data: unknown) {
    return AccountSnapshotPayloadSchema.parse(data);
  }
}
