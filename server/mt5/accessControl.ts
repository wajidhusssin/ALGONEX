import fs from 'fs';
import path from 'path';
import { isIP } from 'net';

export interface AccessSessionRecord {
  sessionId: string;
  tokenHash: string;
  userId: string;
  displayName: string;
  role: 'OWNER' | 'TRADER';
  ipAddress: string;
  userAgent: string;
  createdAtUtc: string;
  lastSeenAtUtc: string;
  expiresAtUtc: string;
  revokedAtUtc: string | null;
  revokedReason: string | null;
}

export interface IpRule {
  ipAddress: string;
  reason: string;
  createdAtUtc: string;
  createdBy: string;
}

interface AccessControlData {
  blockedIps: IpRule[];
  trustedIps: IpRule[];
  trustedIpEnforcement: boolean;
  sessions: AccessSessionRecord[];
}

export class AccessControlError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const EMPTY: AccessControlData = {
  blockedIps: [],
  trustedIps: [],
  trustedIpEnforcement: false,
  sessions: []
};

export function normalizeClientIp(value: string | null | undefined): string {
  let ip = String(value || '').trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  if (ip.includes('%')) ip = ip.split('%')[0];
  return isIP(ip) ? ip : 'unknown';
}

const MAX_ACTIVE_SESSION_RECORDS = 10_000;

export class AccessControlStore {
  private readonly filePath: string;
  private data: AccessControlData;
  private readonly maxActiveSessions: number;

  constructor(baseDir?: string, maxActiveSessions = MAX_ACTIVE_SESSION_RECORDS) {
    if (!Number.isInteger(maxActiveSessions) || maxActiveSessions < 1) {
      throw new Error('Access session capacity must be a positive integer.');
    }
    this.maxActiveSessions = maxActiveSessions;
    const dir = path.resolve(baseDir || process.env.MT5_GATEWAY_DATA_DIR || path.join(process.cwd(), 'data', 'mt5-gateway'));
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'access-control.json');
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<AccessControlData>;
      this.data = {
        blockedIps: Array.isArray(parsed.blockedIps) ? parsed.blockedIps : [],
        trustedIps: Array.isArray(parsed.trustedIps) ? parsed.trustedIps : [],
        trustedIpEnforcement: parsed.trustedIpEnforcement === true,
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : []
      };
    } catch {
      this.data = { ...EMPTY, blockedIps: [], trustedIps: [], sessions: [] };
    }
    // Workspace bearer tokens are intentionally memory-only. Mark their metadata inactive on restart.
    const restartedAt = new Date().toISOString();
    let invalidated = false;
    for (const session of this.data.sessions) {
      if (!session.revokedAtUtc && Date.parse(session.expiresAtUtc) > Date.now()) {
        session.revokedAtUtc = restartedAt;
        session.revokedReason = 'Server restart invalidated memory-only session';
        invalidated = true;
      }
    }
    if (invalidated) this.save();
  }

  private save() {
    const tmp = this.filePath + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  assertIpAllowed(rawIp: string | null | undefined) {
    const ip = normalizeClientIp(rawIp);
    if (ip === 'unknown') throw new AccessControlError(403, 'IP_UNVERIFIED', 'Client IP could not be verified.');
    if (this.data.blockedIps.some((rule) => rule.ipAddress === ip)) {
      throw new AccessControlError(403, 'IP_BLOCKED', 'Access from this IP address has been blocked.');
    }
    const recoveryTrustedIps = (process.env.MT5_RECOVERY_TRUSTED_IPS || '').split(',').map((value) => normalizeClientIp(value)).filter((value) => value !== 'unknown');
    const isTrusted = this.data.trustedIps.some((rule) => rule.ipAddress === ip) || recoveryTrustedIps.includes(ip);
    if (this.data.trustedIpEnforcement && !isTrusted) {
      throw new AccessControlError(403, 'IP_NOT_TRUSTED', 'This IP address is not on the trusted access list.');
    }
    return ip;
  }

  registerSession(record: AccessSessionRecord) {
    const nowMs = Date.now();
    // Revoked and expired session metadata is not needed to validate tokens:
    // a missing record is also rejected by verifyWorkspaceToken.
    this.data.sessions = this.data.sessions.filter((item) =>
      !item.revokedAtUtc && Date.parse(item.expiresAtUtc) > nowMs
    );
    this.data.sessions = this.data.sessions.filter((item) => item.sessionId !== record.sessionId);
    if (this.data.sessions.length >= this.maxActiveSessions) {
      throw new AccessControlError(429, 'SESSION_CAPACITY_REACHED', 'The workspace has reached its active session limit. Try again after an existing session expires.');
    }
    this.data.sessions.push(record);
    this.save();
  }

  getSessionByTokenHash(tokenHash: string) {
    return this.data.sessions.find((item) => item.tokenHash === tokenHash) || null;
  }

  touchSession(sessionId: string, atUtc: string) {
    const session = this.data.sessions.find((item) => item.sessionId === sessionId);
    if (session && !session.revokedAtUtc && Date.parse(atUtc) - Date.parse(session.lastSeenAtUtc) >= 60_000) {
      session.lastSeenAtUtc = atUtc;
      this.save();
    }
  }

  listSessions() {
    return this.data.sessions
      .filter((item) => !item.revokedAtUtc && Date.parse(item.expiresAtUtc) > Date.now())
      .sort((a, b) => Date.parse(b.lastSeenAtUtc) - Date.parse(a.lastSeenAtUtc))
      .map(({ tokenHash, ...safe }) => safe);
  }

  listBlockedIps() { return this.data.blockedIps; }
  listTrustedIps() { return this.data.trustedIps; }
  isTrustedIpEnforcementEnabled() { return this.data.trustedIpEnforcement; }

  blockIp(ipValue: string, reason: string, actor: string) {
    const ipAddress = normalizeClientIp(ipValue);
    if (ipAddress === 'unknown') throw new AccessControlError(400, 'INVALID_IP', 'Enter a valid IPv4 or IPv6 address.');
    if (!this.data.blockedIps.some((rule) => rule.ipAddress === ipAddress)) {
      this.data.blockedIps.push({ ipAddress, reason: reason.slice(0, 240), createdAtUtc: new Date().toISOString(), createdBy: actor });
      this.save();
    }
    return ipAddress;
  }

  unblockIp(ipValue: string) {
    const ipAddress = normalizeClientIp(ipValue);
    if (ipAddress === 'unknown') throw new AccessControlError(400, 'INVALID_IP', 'Enter a valid IPv4 or IPv6 address.');
    this.data.blockedIps = this.data.blockedIps.filter((rule) => rule.ipAddress !== ipAddress);
    this.save();
    return ipAddress;
  }

  addTrustedIp(ipValue: string, reason: string, actor: string) {
    const ipAddress = normalizeClientIp(ipValue);
    if (ipAddress === 'unknown') throw new AccessControlError(400, 'INVALID_IP', 'Enter a valid IPv4 or IPv6 address.');
    if (!this.data.trustedIps.some((rule) => rule.ipAddress === ipAddress)) {
      this.data.trustedIps.push({ ipAddress, reason: reason.slice(0, 240), createdAtUtc: new Date().toISOString(), createdBy: actor });
      this.save();
    }
    return ipAddress;
  }

  removeTrustedIp(ipValue: string) {
    const ipAddress = normalizeClientIp(ipValue);
    if (ipAddress === 'unknown') throw new AccessControlError(400, 'INVALID_IP', 'Enter a valid IPv4 or IPv6 address.');
    this.data.trustedIps = this.data.trustedIps.filter((rule) => rule.ipAddress !== ipAddress);
    this.save();
    return ipAddress;
  }

  setTrustedIpEnforcement(enabled: boolean) {
    this.data.trustedIpEnforcement = enabled;
    this.save();
  }

  revokeSession(sessionId: string, reason: string) {
    const session = this.data.sessions.find((item) => item.sessionId === sessionId);
    if (!session || session.revokedAtUtc) return null;
    session.revokedAtUtc = new Date().toISOString();
    session.revokedReason = reason.slice(0, 240);
    this.save();
    return session;
  }

  revokeByIp(ipValue: string, reason: string, exceptSessionId?: string) {
    const ipAddress = normalizeClientIp(ipValue);
    if (ipAddress === 'unknown') throw new AccessControlError(400, 'INVALID_IP', 'Enter a valid IPv4 or IPv6 address.');
    const now = new Date().toISOString();
    let count = 0;
    for (const session of this.data.sessions) {
      if (session.ipAddress === ipAddress && session.sessionId !== exceptSessionId && !session.revokedAtUtc) {
        session.revokedAtUtc = now;
        session.revokedReason = reason.slice(0, 240);
        count++;
      }
    }
    this.save();
    return { ipAddress, count };
  }

  revokeAll(reason: string, exceptSessionId?: string) {
    const now = new Date().toISOString();
    let count = 0;
    for (const session of this.data.sessions) {
      if (session.sessionId !== exceptSessionId && !session.revokedAtUtc) {
        session.revokedAtUtc = now;
        session.revokedReason = reason.slice(0, 240);
        count++;
      }
    }
    this.save();
    return count;
  }

  revokeUser(userId: string, reason: string, exceptSessionId?: string) {
    const now = new Date().toISOString();
    let count = 0;
    for (const session of this.data.sessions) {
      if (session.userId === userId && session.sessionId !== exceptSessionId && !session.revokedAtUtc) {
        session.revokedAtUtc = now;
        session.revokedReason = reason.slice(0, 240);
        count++;
      }
    }
    this.save();
    return count;
  }
}
