import crypto from 'crypto';
import { REPLAY_WINDOW_MS } from './types.ts';

/** Verify scrypt$<salt-hex>$<key-hex> owner password hashes in constant time. */
export function verifyOwnerPassword(password: string, encodedHash: string): boolean {
  try {
    const parts = encodedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt' || !/^[a-f0-9]{32,64}$/i.test(parts[1]) || !/^[a-f0-9]{128}$/i.test(parts[2])) return false;
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(password, Buffer.from(parts[1], 'hex'), expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch { return false; }
}

/** Verify scrypt$<salt-hex>$<key-hex> owner password hashes in constant time. */
export function verifyOwnerPassword(password: string, encodedHash: string): boolean {
  try {
    const parts = encodedHash.split('

const ID_PREFIX_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomId(prefix: string, bytes = 12): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString('hex')}`;
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generatePairingCode(): string {
  const pick = (len: number) => {
    const buf = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += ID_PREFIX_ALPHABET[buf[i] % ID_PREFIX_ALPHABET.length];
    }
    return out;
  };
  return `CABX-${pick(4)}-${pick(4)}`;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function maskLogin(login: string): string {
  const cleaned = String(login || '').trim();
  if (cleaned.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, cleaned.length - 4))}${cleaned.slice(-4)}`;
}

export function redactString(input: string): string {
  return String(input)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/Authorization\s*:\s*[^\r\n]+/gi, 'Authorization: [REDACTED]')
    .replace(/\bCABX-[A-Z0-9]{4}-[A-Z0-9]{4}\b/gi, 'CABX-[REDACTED]')
    .replace(/("(?:accessToken|refreshToken|sessionToken|pairingCode|password|secret)"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2')
    .replace(/((?:accessToken|refreshToken|sessionToken|pairingCode|password|secret)\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]');
}

function redactValue(v: unknown, blocked: RegExp): unknown {
  if (typeof v === 'string') return redactString(v);
  if (Array.isArray(v)) return v.map((item) => redactValue(item, blocked));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      out[k] = blocked.test(k) ? '[REDACTED]' : redactValue(val, blocked);
    }
    return out;
  }
  return v;
}

export function redactSensitive(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const blocked = /token|password|secret|authorization|pairingcode|cookie|bearer/i;
  return redactValue(obj, blocked) as Record<string, unknown>;
}

/**
 * Bounded sliding messageId replay cache + UTC timestamp skew validation.
 */
export class ReplayGuard {
  private readonly seen = new Map<string, number>();
  private readonly maxEntries: number;
  private readonly windowMs: number;

  constructor(maxEntries = 10_000, windowMs = REPLAY_WINDOW_MS) {
    this.maxEntries = maxEntries;
    this.windowMs = windowMs;
  }

  checkAndRecord(scopeKey: string, messageId: string, timestampUtc: string, nowMs = Date.now()): { ok: true } | { ok: false; reason: string } {
    const parsedTs = Date.parse(timestampUtc);
    if (Number.isNaN(parsedTs)) {
      return { ok: false, reason: 'Invalid UTC timestamp format.' };
    }
    if (Math.abs(nowMs - parsedTs) > this.windowMs) {
      return { ok: false, reason: `Timestamp outside allowed replay skew window (±${Math.round(this.windowMs / 1000)}s).` };
    }

    this.prune(nowMs);
    const cacheKey = `${scopeKey}:${messageId}`;
    if (this.seen.has(cacheKey)) {
      return { ok: false, reason: 'Duplicate messageId detected (replay rejected).' };
    }

    if (this.seen.size >= this.maxEntries) {
      const oldestKey = this.seen.keys().next().value;
      if (oldestKey) this.seen.delete(oldestKey);
    }
    this.seen.set(cacheKey, nowMs + this.windowMs);
    return { ok: true };
  }

  private prune(nowMs: number) {
    for (const [k, expiresAt] of this.seen.entries()) {
      if (expiresAt <= nowMs) {
        this.seen.delete(k);
      } else {
        break;
      }
    }
  }
}

/**
 * Simple sliding-window in-memory rate limiter.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  allow(key: string, limit: number, windowMs: number, nowMs = Date.now()): boolean {
    const cutoff = nowMs - windowMs;
    const list = this.buckets.get(key) || [];
    const fresh = list.filter((ts) => ts > cutoff);
    if (fresh.length >= limit) {
      this.buckets.set(key, fresh);
      return false;
    }
    fresh.push(nowMs);
    this.buckets.set(key, fresh);
    return true;
  }
}
);
    if (parts.length !== 3 || parts[0] !== 'scrypt' || !/^[a-f0-9]{32,64}$/i.test(parts[1]) || !/^[a-f0-9]{128}$/i.test(parts[2])) return false;
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(password, Buffer.from(parts[1], 'hex'), expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch { return false; }
}


const ID_PREFIX_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomId(prefix: string, bytes = 12): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString('hex')}`;
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generatePairingCode(): string {
  const pick = (len: number) => {
    const buf = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += ID_PREFIX_ALPHABET[buf[i] % ID_PREFIX_ALPHABET.length];
    }
    return out;
  };
  return `CABX-${pick(4)}-${pick(4)}`;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function maskLogin(login: string): string {
  const cleaned = String(login || '').trim();
  if (cleaned.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, cleaned.length - 4))}${cleaned.slice(-4)}`;
}

export function redactString(input: string): string {
  return String(input)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/Authorization\s*:\s*[^\r\n]+/gi, 'Authorization: [REDACTED]')
    .replace(/\bCABX-[A-Z0-9]{4}-[A-Z0-9]{4}\b/gi, 'CABX-[REDACTED]')
    .replace(/("(?:accessToken|refreshToken|sessionToken|pairingCode|password|secret)"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2')
    .replace(/((?:accessToken|refreshToken|sessionToken|pairingCode|password|secret)\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]');
}

function redactValue(v: unknown, blocked: RegExp): unknown {
  if (typeof v === 'string') return redactString(v);
  if (Array.isArray(v)) return v.map((item) => redactValue(item, blocked));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      out[k] = blocked.test(k) ? '[REDACTED]' : redactValue(val, blocked);
    }
    return out;
  }
  return v;
}

export function redactSensitive(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const blocked = /token|password|secret|authorization|pairingcode|cookie|bearer/i;
  return redactValue(obj, blocked) as Record<string, unknown>;
}

/**
 * Bounded sliding messageId replay cache + UTC timestamp skew validation.
 */
export class ReplayGuard {
  private readonly seen = new Map<string, number>();
  private readonly maxEntries: number;
  private readonly windowMs: number;

  constructor(maxEntries = 10_000, windowMs = REPLAY_WINDOW_MS) {
    this.maxEntries = maxEntries;
    this.windowMs = windowMs;
  }

  checkAndRecord(scopeKey: string, messageId: string, timestampUtc: string, nowMs = Date.now()): { ok: true } | { ok: false; reason: string } {
    const parsedTs = Date.parse(timestampUtc);
    if (Number.isNaN(parsedTs)) {
      return { ok: false, reason: 'Invalid UTC timestamp format.' };
    }
    if (Math.abs(nowMs - parsedTs) > this.windowMs) {
      return { ok: false, reason: `Timestamp outside allowed replay skew window (±${Math.round(this.windowMs / 1000)}s).` };
    }

    this.prune(nowMs);
    const cacheKey = `${scopeKey}:${messageId}`;
    if (this.seen.has(cacheKey)) {
      return { ok: false, reason: 'Duplicate messageId detected (replay rejected).' };
    }

    if (this.seen.size >= this.maxEntries) {
      const oldestKey = this.seen.keys().next().value;
      if (oldestKey) this.seen.delete(oldestKey);
    }
    this.seen.set(cacheKey, nowMs + this.windowMs);
    return { ok: true };
  }

  private prune(nowMs: number) {
    for (const [k, expiresAt] of this.seen.entries()) {
      if (expiresAt <= nowMs) {
        this.seen.delete(k);
      } else {
        break;
      }
    }
  }
}

/**
 * Simple sliding-window in-memory rate limiter.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  allow(key: string, limit: number, windowMs: number, nowMs = Date.now()): boolean {
    const cutoff = nowMs - windowMs;
    const list = this.buckets.get(key) || [];
    const fresh = list.filter((ts) => ts > cutoff);
    if (fresh.length >= limit) {
      this.buckets.set(key, fresh);
      return false;
    }
    fresh.push(nowMs);
    this.buckets.set(key, fresh);
    return true;
  }
}
