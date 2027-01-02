import { createHash } from 'node:crypto';

export interface BacktestReportIntegrityEnvelope {
  ownerId: string;
  strategyId: string;
  runId: string;
  snapshotId: string;
  strategyContentHash: string;
  createdAtUtc: string;
  result: unknown;
}

export interface BacktestReportIntegrityRecord extends BacktestReportIntegrityEnvelope {
  previousHash: string | null;
  reportHash: string;
}

const HASH = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9_-]{1,128}$/;

function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Report contains a non-finite number.');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return '{' + Object.keys(object).sort().map(key => JSON.stringify(key) + ':' + canonical(object[key])).join(',') + '}';
  }
  throw new Error('Report contains a value that cannot be canonically encoded.');
}

function digest(value: unknown) {
  return createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}

export function buildBacktestReportIntegrityRecord(
  envelope: BacktestReportIntegrityEnvelope,
  previousHash: string | null
): BacktestReportIntegrityRecord {
  if (!envelope || typeof envelope !== 'object') throw new Error('Backtest report envelope is required.');
  if (![envelope.ownerId, envelope.strategyId, envelope.runId].every(value => typeof value === 'string' && ID.test(value))) {
    throw new Error('Backtest report owner, strategy and run identifiers are invalid.');
  }
  if (!HASH.test(envelope.snapshotId) || !HASH.test(envelope.strategyContentHash)) throw new Error('Backtest report approval hashes are invalid.');
  if (previousHash !== null && !HASH.test(previousHash)) throw new Error('Previous report-chain hash is invalid.');
  const timestamp = Date.parse(envelope.createdAtUtc);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== envelope.createdAtUtc) {
    throw new Error('Backtest report timestamp must be canonical UTC.');
  }
  const payload = {
    ownerId: envelope.ownerId,
    strategyId: envelope.strategyId,
    runId: envelope.runId,
    snapshotId: envelope.snapshotId,
    strategyContentHash: envelope.strategyContentHash,
    createdAtUtc: envelope.createdAtUtc,
    result: envelope.result,
    previousHash
  };
  return { ...envelope, previousHash, reportHash: digest(payload) };
}

export function verifyBacktestReportIntegrityChain(records: unknown) {
  if (!Array.isArray(records) || records.length > 100_000) {
    return { valid: false as const, checked: 0, errors: ['Backtest report chain must be an array of at most 100,000 records.'] };
  }
  const errors: string[] = [];
  let previousHash: string | null = null;
  const seenRuns = new Set<string>();
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index] as BacktestReportIntegrityRecord;
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      errors.push(`Report record ${index + 1} is malformed.`);
      break;
    }
    if (seenRuns.has(record.runId)) {
      errors.push(`Report record ${index + 1} duplicates a run ID.`);
      break;
    }
    seenRuns.add(record.runId);
    if (record.previousHash !== previousHash) {
      errors.push(`Report record ${index + 1} has a broken predecessor link.`);
      break;
    }
    try {
      const expected = buildBacktestReportIntegrityRecord(record, previousHash);
      if (record.reportHash !== expected.reportHash) {
        errors.push(`Report record ${index + 1} hash does not match its contents.`);
        break;
      }
    } catch {
      errors.push(`Report record ${index + 1} contains invalid integrity fields.`);
      break;
    }
    previousHash = record.reportHash;
  }
  return { valid: errors.length === 0, checked: errors.length ? Math.max(0, seenRuns.size - 1) : records.length, errors, latestHash: previousHash };
}
