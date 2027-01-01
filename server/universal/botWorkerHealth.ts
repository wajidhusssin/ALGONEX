export type BotWorkerHealthState = 'DORMANT' | 'HEALTHY' | 'STALE' | 'PAUSED';

export interface BotWorkerHealthInput {
  workerEnabled?: unknown;
  pauseRequested?: unknown;
  heartbeatAt?: unknown;
  nowMs?: number;
  staleAfterMs?: number;
}

/** Reports metadata health only; it never starts, stops, or contacts a worker. */
export function assessBotWorkerHealth(input: BotWorkerHealthInput) {
  const nowMs = Number.isFinite(input.nowMs) ? Number(input.nowMs) : Date.now();
  const staleAfterMs = Number.isFinite(input.staleAfterMs) && Number(input.staleAfterMs) > 0
    ? Number(input.staleAfterMs)
    : 60_000;
  const heartbeatMs = typeof input.heartbeatAt === 'string' || input.heartbeatAt instanceof Date
    ? new Date(input.heartbeatAt).getTime()
    : Number.NaN;

  let state: BotWorkerHealthState = 'DORMANT';
  let ageMs: number | null = null;
  if (input.workerEnabled !== true) {
    state = 'DORMANT';
  } else if (input.pauseRequested === true) {
    state = 'PAUSED';
  } else if (!Number.isFinite(heartbeatMs) || heartbeatMs > nowMs) {
    state = 'STALE';
  } else {
    ageMs = Math.max(0, nowMs - heartbeatMs);
    state = ageMs <= staleAfterMs ? 'HEALTHY' : 'STALE';
  }

  return {
    state,
    heartbeatAgeMs: ageMs,
    workerRuntimeEnabled: false as const,
    canRestart: false as const,
    canExecuteOrders: false as const,
    note: 'Health assessment only. Worker processes and broker execution are not enabled.'
  };
}
