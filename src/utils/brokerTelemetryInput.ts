export type BrokerTelemetryProvider = 'MT5' | 'CTRADER';
export type BrokerTelemetryStream = 'HEARTBEAT' | 'ACCOUNT' | 'POSITIONS' | 'ORDERS' | 'SYMBOLS';
export interface BrokerTelemetrySnapshotInput {
  provider: BrokerTelemetryProvider;
  canonicalAccountRef: string;
  capturedAtUtc: string;
  streams: Array<{ stream: BrokerTelemetryStream; observedAtUtc: string; recordCount: number | null; latencyMs: number | null }>;
}
const STREAMS = new Set<BrokerTelemetryStream>(['HEARTBEAT', 'ACCOUNT', 'POSITIONS', 'ORDERS', 'SYMBOLS']);
const isCanonicalUtc = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
};
const isMetric = (value: unknown): value is number | null => value === null || (Number.isSafeInteger(value) && (value as number) >= 0);

/** Strictly parse the manually supplied snapshot before making an owner-only request. */
export function parseBrokerTelemetrySnapshotInput(raw: string):
  | { ok: true; snapshot: BrokerTelemetrySnapshotInput }
  | { ok: false; error: string } {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 16000) return { ok: false, error: 'Snapshot JSON must contain between 1 and 16,000 characters.' };
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return { ok: false, error: 'Snapshot must be valid JSON.' }; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'Snapshot must be a JSON object.' };
  const input = value as Record<string, unknown>;
  if (input.provider !== 'MT5' && input.provider !== 'CTRADER') return { ok: false, error: 'Provider must be MT5 or CTRADER.' };
  if (typeof input.canonicalAccountRef !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.canonicalAccountRef)) return { ok: false, error: 'Canonical account reference is invalid.' };
  if (!isCanonicalUtc(input.capturedAtUtc)) return { ok: false, error: 'Snapshot capture time must be canonical UTC with milliseconds.' };
  if (!Array.isArray(input.streams) || input.streams.length > 5) return { ok: false, error: 'Snapshot must contain no more than five stream records.' };
  const seen = new Set<string>();
  const streams: BrokerTelemetrySnapshotInput['streams'] = [];
  for (const item of input.streams) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false, error: 'Each stream record must be a JSON object.' };
    const row = item as Record<string, unknown>;
    if (typeof row.stream !== 'string' || !STREAMS.has(row.stream as BrokerTelemetryStream)) return { ok: false, error: 'A stream name is not supported.' };
    if (seen.has(row.stream)) return { ok: false, error: 'Duplicate stream records are not allowed.' };
    seen.add(row.stream);
    if (!isCanonicalUtc(row.observedAtUtc)) return { ok: false, error: 'Every stream observation time must be canonical UTC with milliseconds.' };
    if (!isMetric(row.recordCount) || !isMetric(row.latencyMs)) return { ok: false, error: 'Record count and latency must be non-negative safe integers or null.' };
    streams.push({ stream: row.stream as BrokerTelemetryStream, observedAtUtc: row.observedAtUtc, recordCount: row.recordCount, latencyMs: row.latencyMs });
  }
  return { ok: true, snapshot: { provider: input.provider, canonicalAccountRef: input.canonicalAccountRef, capturedAtUtc: input.capturedAtUtc, streams } };
}
