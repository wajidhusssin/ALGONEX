import type { BrokerSyncHealthSample, BrokerSyncStream } from './brokerSyncHealthTrends.ts';

export interface BrokerSnapshotStreamState {
  stream: BrokerSyncStream;
  observedAtUtc: string;
  recordCount: number | null;
  latencyMs: number | null;
}
export interface BrokerSnapshotTelemetryState {
  provider: 'MT5' | 'CTRADER';
  canonicalAccountRef: string;
  capturedAtUtc: string;
  streams: BrokerSnapshotStreamState[];
}
export type BrokerTelemetrySnapshotIssueCode =
  | 'INVALID_INPUT' | 'ACCOUNT_SCOPE_MISMATCH' | 'SNAPSHOT_TIME_INVALID'
  | 'STREAM_MISSING' | 'TELEMETRY_FROM_FUTURE' | 'TELEMETRY_STALE'
  | 'OBSERVATION_TIME_MISMATCH' | 'RECORD_COUNT_MISMATCH' | 'LATENCY_MISMATCH'
  | 'DUPLICATE_STREAM';
export interface BrokerTelemetrySnapshotIssue {
  code: BrokerTelemetrySnapshotIssueCode;
  severity: 'WARNING' | 'ERROR';
  stream: BrokerSyncStream | null;
  telemetryObservedAtUtc: string | null;
  snapshotObservedAtUtc: string | null;
  message: string;
}
const parseUtc = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value ? ms : null;
};
const STREAMS = new Set<BrokerSyncStream>(['HEARTBEAT','ACCOUNT','POSITIONS','ORDERS','SYMBOLS']);

/**
 * Compares caller-supplied retained telemetry with an independently captured broker snapshot.
 * It never fetches broker data, writes records, repairs state or grants execution readiness.
 */
export function validateBrokerTelemetryAgainstSnapshot(input: {
  samples: BrokerSyncHealthSample[];
  snapshot: BrokerSnapshotTelemetryState;
  nowMs?: number;
  maxSamples?: number;
  maxObservationAgeMs?: number;
  timestampToleranceMs?: number;
  latencyToleranceMs?: number;
}) {
  const invalid = (message: string) => ({
    status: 'INVALID_INPUT' as const,
    issues: [{ code: 'INVALID_INPUT' as const, severity: 'ERROR' as const, stream: null, telemetryObservedAtUtc: null, snapshotObservedAtUtc: null, message }],
    comparedStreams: 0, matchedStreams: 0, readOnly: true as const,
    snapshotRequested: false as const, brokerRequestsMade: false as const,
    executionEnabled: false as const, tradingReady: false as const
  });
  if (!input || typeof input !== 'object') return invalid('A comparison request is required.');
  const nowMs = input.nowMs ?? Date.now();
  const maxSamples = input.maxSamples ?? 500;
  const maxAge = input.maxObservationAgeMs ?? 300000;
  const timestampTolerance = input.timestampToleranceMs ?? 30000;
  const latencyTolerance = input.latencyToleranceMs ?? 250;
  if (!Array.isArray(input.samples) || !input.snapshot ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(maxSamples) || maxSamples < 1 || maxSamples > 5000 ||
      input.samples.length > maxSamples ||
      !Number.isFinite(maxAge) || maxAge < 0 ||
      !Number.isFinite(timestampTolerance) || timestampTolerance < 0 ||
      !Number.isFinite(latencyTolerance) || latencyTolerance < 0) {
    return invalid('A bounded telemetry history, broker snapshot and valid comparison thresholds are required.');
  }
  const { snapshot } = input;
  if (!['MT5','CTRADER'].includes(snapshot.provider) ||
      typeof snapshot.canonicalAccountRef !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(snapshot.canonicalAccountRef) ||
      !Array.isArray(snapshot.streams) || snapshot.streams.length > 5) {
    return invalid('Broker snapshot provider, account reference or stream collection is invalid.');
  }
  const snapshotTime = parseUtc(snapshot.capturedAtUtc);
  if (snapshotTime === null || snapshotTime > nowMs + 30000) return invalid('Broker snapshot capture time must be canonical UTC and not in the future.');
  if (input.samples.some(sample => !sample || sample.provider !== snapshot.provider || sample.canonicalAccountRef !== snapshot.canonicalAccountRef)) {
    return {
      status: 'INVALID' as const,
      issues: [{ code: 'ACCOUNT_SCOPE_MISMATCH' as const, severity: 'ERROR' as const, stream: null, telemetryObservedAtUtc: null, snapshotObservedAtUtc: snapshot.capturedAtUtc, message: 'Telemetry history contains a different provider or canonical account reference from the broker snapshot.' }],
      comparedStreams: 0, matchedStreams: 0, readOnly: true as const,
      snapshotRequested: false as const, brokerRequestsMade: false as const,
      executionEnabled: false as const, tradingReady: false as const
    };
  }
  const issues: BrokerTelemetrySnapshotIssue[] = [];
  let issuesTruncated = false;
  const add = (code: BrokerTelemetrySnapshotIssueCode, severity: 'WARNING'|'ERROR', stream: BrokerSyncStream|null, telemetryAt: string|null, snapshotAt: string|null, message: string) => {
    if (issues.length < 200) issues.push({ code, severity, stream, telemetryObservedAtUtc: telemetryAt, snapshotObservedAtUtc: snapshotAt, message });
    else issuesTruncated = true;
  };
  const latestTelemetry = new Map<BrokerSyncStream, BrokerSyncHealthSample>();
  for (const sample of input.samples) {
    if (!STREAMS.has(sample.stream) || parseUtc(sample.observedAtUtc) === null ||
        (sample.latencyMs !== null && (!Number.isSafeInteger(sample.latencyMs) || sample.latencyMs < 0)) ||
        (sample.recordCount !== null && (!Number.isSafeInteger(sample.recordCount) || sample.recordCount < 0))) {
      add('INVALID_INPUT','ERROR',null,sample?.observedAtUtc ?? null,null,'A telemetry sample contains an invalid stream, timestamp or metric.');
      continue;
    }
    const prior = latestTelemetry.get(sample.stream);
    if (!prior || (parseUtc(sample.observedAtUtc) ?? 0) > (parseUtc(prior.observedAtUtc) ?? 0)) latestTelemetry.set(sample.stream,sample);
  }
  const snapshotStreams = new Map<BrokerSyncStream, BrokerSnapshotStreamState>();
  for (const state of snapshot.streams) {
    if (!state || !STREAMS.has(state.stream) || parseUtc(state.observedAtUtc) === null ||
        (state.recordCount !== null && (!Number.isSafeInteger(state.recordCount) || state.recordCount < 0)) ||
        (state.latencyMs !== null && (!Number.isSafeInteger(state.latencyMs) || state.latencyMs < 0))) {
      add('INVALID_INPUT','ERROR',null,null,null,'A broker snapshot stream contains an invalid timestamp or metric.');
      continue;
    }
    if (snapshotStreams.has(state.stream)) add('DUPLICATE_STREAM','ERROR',state.stream,null,state.observedAtUtc,'The broker snapshot contains duplicate stream entries.');
    else snapshotStreams.set(state.stream,state);
  }
  let matchedStreams = 0;
  for (const [stream, telemetry] of latestTelemetry) {
    const state = snapshotStreams.get(stream);
    if (!state) {
      add('STREAM_MISSING','WARNING',stream,telemetry.observedAtUtc,null,'No corresponding stream was supplied by the broker snapshot.');
      continue;
    }
    matchedStreams++;
    const telemetryTime = parseUtc(telemetry.observedAtUtc)!;
    const stateTime = parseUtc(state.observedAtUtc)!;
    if (telemetryTime > snapshotTime + timestampTolerance) add('TELEMETRY_FROM_FUTURE','ERROR',stream,telemetry.observedAtUtc,state.observedAtUtc,'Persisted telemetry is newer than the broker snapshot capture time.');
    if (Math.abs(telemetryTime-stateTime) > maxAge) add('TELEMETRY_STALE','WARNING',stream,telemetry.observedAtUtc,state.observedAtUtc,'Persisted telemetry and broker snapshot observations are too far apart.');
    if (Math.abs(telemetryTime-stateTime) > timestampTolerance) add('OBSERVATION_TIME_MISMATCH','WARNING',stream,telemetry.observedAtUtc,state.observedAtUtc,'Telemetry and broker snapshot observation timestamps differ beyond tolerance.');
    if (telemetry.recordCount !== null && state.recordCount !== null && telemetry.recordCount !== state.recordCount) add('RECORD_COUNT_MISMATCH','ERROR',stream,telemetry.observedAtUtc,state.observedAtUtc,'Persisted record count differs from the broker snapshot.');
    if (telemetry.latencyMs !== null && state.latencyMs !== null && Math.abs(telemetry.latencyMs-state.latencyMs) > latencyTolerance) add('LATENCY_MISMATCH','WARNING',stream,telemetry.observedAtUtc,state.observedAtUtc,'Persisted latency differs from the broker snapshot beyond tolerance.');
  }
  const errors = issues.filter(issue=>issue.severity==='ERROR').length;
  const warnings = issues.length-errors;
  return {
    status: errors ? 'INVALID' as const : warnings ? 'DIVERGENT' as const : 'CONSISTENT' as const,
    provider: snapshot.provider, canonicalAccountRef: snapshot.canonicalAccountRef,
    comparedStreams: latestTelemetry.size, matchedStreams, errorCount: errors, warningCount: warnings,
    issues, issuesTruncated,
    readOnly: true as const, snapshotRequested: false as const, brokerRequestsMade: false as const,
    executionEnabled: false as const, tradingReady: false as const
  };
}
