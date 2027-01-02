export type BotWorkerHealthState = 'DORMANT' | 'HEALTHY' | 'STALE' | 'PAUSED';

export interface BotWorkerHealthInput {
  workerEnabled?: unknown;
  pauseRequested?: unknown;
  heartbeatAt?: unknown;
  nowMs?: number;
  staleAfterMs?: number;
}

/** Reports metadata health only; it never starts, stops, or contacts a worker. */
export function assessBotWorkerHealth(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      state: 'DORMANT' as const,
      heartbeatAgeMs: null,
      workerRuntimeEnabled: false as const,
      canRestart: false as const,
      canExecuteOrders: false as const,
      note: 'Malformed worker health input; worker runtime and broker execution remain disabled.'
    };
  }
  const data = input as BotWorkerHealthInput;
  const nowMsValid = data.nowMs === undefined ||
    (Number.isSafeInteger(data.nowMs) && Number(data.nowMs) > 0);
  const nowMs = data.nowMs === undefined ? Date.now() : Number(data.nowMs);
  const staleAfterMsValid = data.staleAfterMs === undefined ||
    (Number.isSafeInteger(data.staleAfterMs) && Number(data.staleAfterMs) > 0);
  const staleAfterMs = data.staleAfterMs === undefined ? 60_000 : Number(data.staleAfterMs);
  const heartbeatMs = data.heartbeatAt instanceof Date
    ? data.heartbeatAt.getTime()
    : typeof data.heartbeatAt === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(data.heartbeatAt) &&
      new Date(data.heartbeatAt).toISOString() === data.heartbeatAt
      ? Date.parse(data.heartbeatAt)
      : Number.NaN;

  let state: BotWorkerHealthState = 'DORMANT';
  let ageMs: number | null = null;
  if (data.workerEnabled !== true) {
    state = 'DORMANT';
  } else if (data.pauseRequested === true) {
    state = 'PAUSED';
  } else if (!nowMsValid || !staleAfterMsValid || !Number.isFinite(heartbeatMs) || heartbeatMs > nowMs) {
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
