import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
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
const MAX_IP_RULE_RECORDS = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function validateIpRules(value: unknown, field: string): IpRule[] {
  if (!Array.isArray(value)) throw new Error(`Invalid access-control state: ${field} must be an array.`);
  if (value.length > MAX_IP_RULE_RECORDS) throw new Error(`Invalid access-control state: ${field} exceeds its capacity.`);
  for (const rule of value) {
    if (!isRecord(rule) ||
      typeof rule.ipAddress !== 'string' ||
      normalizeClientIp(rule.ipAddress) !== rule.ipAddress ||
      typeof rule.reason !== 'string' ||
      typeof rule.createdBy !== 'string' ||
      !isValidTimestamp(rule.createdAtUtc)) {
      throw new Error(`Invalid access-control state: malformed ${field} entry.`);
    }
  }
  return value as IpRule[];
}

function validateSessions(value: unknown): AccessSessionRecord[] {
  if (!Array.isArray(value)) throw new Error('Invalid access-control state: sessions must be an array.');
  if (value.length > MAX_ACTIVE_SESSION_RECORDS) throw new Error('Invalid access-control state: sessions exceed their capacity.');
  for (const session of value) {
    if (!isRecord(session) ||
      typeof session.sessionId !== 'string' || !session.sessionId ||
      typeof session.tokenHash !== 'string' || !/^[a-f0-9]{64}$/i.test(session.tokenHash) ||
      typeof session.userId !== 'string' || !session.userId ||
      typeof session.displayName !== 'string' ||
      (session.role !== 'OWNER' && session.role !== 'TRADER') ||
      typeof session.ipAddress !== 'string' || normalizeClientIp(session.ipAddress) !== session.ipAddress ||
      typeof session.userAgent !== 'string' ||
      !isValidTimestamp(session.createdAtUtc) ||
      !isValidTimestamp(session.lastSeenAtUtc) ||
      !isValidTimestamp(session.expiresAtUtc) ||
      !(session.revokedAtUtc === null || isValidTimestamp(session.revokedAtUtc)) ||
      !(session.revokedReason === null || typeof session.revokedReason === 'string')) {
      throw new Error('Invalid access-control state: malformed session entry.');
    }
  }
  return value as AccessSessionRecord[];
}

function parseAccessControlData(raw: string): AccessControlData {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || typeof parsed.trustedIpEnforcement !== 'boolean') {
    throw new Error('Invalid access-control state: expected an object with a boolean trustedIpEnforcement value.');
  }
  return {
    blockedIps: validateIpRules(parsed.blockedIps, 'blockedIps'),
    trustedIps: validateIpRules(parsed.trustedIps, 'trustedIps'),
    trustedIpEnforcement: parsed.trustedIpEnforcement,
    sessions: validateSessions(parsed.sessions)
  };
}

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
      this.data = parseAccessControlData(fs.readFileSync(this.filePath, 'utf8'));
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') {
        this.data = { ...EMPTY, blockedIps: [], trustedIps: [], sessions: [] };
      } else {
        // Never silently reset security policy: a corrupt file could otherwise
        // erase IP blocks or disable trusted-IP enforcement on restart.
        throw new Error('Unable to load access-control state safely; refusing to start.', { cause: error });
      }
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
    // Use an exclusive, unpredictable temp file so concurrent store instances
    // cannot overwrite one another's in-progress write. Rename only after the
    // complete file has been flushed and closed.
    const tmp = this.filePath + '.' + randomUUID() + '.tmp';
    let fd: number | undefined;
    try {
      fd = fs.openSync(tmp, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify(this.data, null, 2), 'utf8');
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
      fs.renameSync(tmp, this.filePath);
    } catch (error) {
      if (fd !== undefined) {
        try { fs.closeSync(fd); } catch { /* preserve original persistence error */ }
      }
      try { fs.unlinkSync(tmp); } catch { /* temp file may not have been created or already renamed */ }
      throw error;
    }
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
      if (this.data.blockedIps.length >= MAX_IP_RULE_RECORDS) {
        throw new AccessControlError(429, 'IP_RULE_CAPACITY_REACHED', 'The blocked IP list has reached its capacity.');
      }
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
      if (this.data.trustedIps.length >= MAX_IP_RULE_RECORDS) {
        throw new AccessControlError(429, 'IP_RULE_CAPACITY_REACHED', 'The trusted IP list has reached its capacity.');
      }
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
