import { HEARTBEAT_STALE_MS } from './types.ts';

export type MonitoredTerminalStatus = 'CONNECTED' | 'DEGRADED' | 'DISCONNECTED';

/**
 * Derives the safe connection state from the server-recorded heartbeat.
 * Invalid, non-canonical, or future timestamps fail closed to DISCONNECTED.
 * A degraded terminal continues aging until it is explicitly disconnected.
 */
export function assessTerminalHeartbeatState(
  status: MonitoredTerminalStatus,
  heartbeatAtUtc: unknown,
  nowMs: number,
  staleAfterMs = HEARTBEAT_STALE_MS
): MonitoredTerminalStatus {
  if (status === 'DISCONNECTED') return status;
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(staleAfterMs) || staleAfterMs <= 0 ||
      typeof heartbeatAtUtc !== 'string') {
    return 'DISCONNECTED';
  }

  const heartbeatMs = Date.parse(heartbeatAtUtc);
  if (!Number.isFinite(heartbeatMs) ||
      new Date(heartbeatMs).toISOString() !== heartbeatAtUtc ||
      heartbeatMs > nowMs) {
    return 'DISCONNECTED';
  }

  const ageMs = nowMs - heartbeatMs;
  if (ageMs > staleAfterMs * 2) return 'DISCONNECTED';
  if (ageMs > staleAfterMs) return 'DEGRADED';
  return status;
}
