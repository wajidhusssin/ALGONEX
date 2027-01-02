import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesBotJobScope, validateBotBackgroundJob } from './botWorkerJobPolicy.ts';

const now = Date.parse('2027-01-01T12:00:00.000Z');
const validJob = {
  jobId: 'job_1', ownerId: 'owner_1', botId: 'ALG-BOT-1', strategyId: 'strategy_1',
  kind: 'REFRESH_MARKET_DATA', createdAt: '2027-01-01T11:59:00.000Z',
  expiresAt: '2027-01-01T12:05:00.000Z', payload: { symbol: 'EURUSD', timeframe: 'M5' }
};

test('allows only bounded non-trading job metadata and never enables runtime', () => {
  const result = validateBotBackgroundJob(validJob, now);
  assert.equal(result.valid, true);
  assert.equal(result.workerRuntimeEnabled, false);
  assert.equal(result.canExecuteOrders, false);
});

test('rejects broker commands and unknown job kinds', () => {
  assert.equal(validateBotBackgroundJob({ ...validJob, kind: 'PLACE_MARKET_ORDER' }, now).valid, false);
  assert.equal(validateBotBackgroundJob({ ...validJob, kind: 'UNKNOWN' }, now).valid, false);
});

test('rejects missing or malformed owner and bot identity', () => {
  assert.equal(validateBotBackgroundJob({ ...validJob, ownerId: '' }, now).valid, false);
  assert.equal(validateBotBackgroundJob({ ...validJob, botId: '../other' }, now).valid, false);
  assert.equal(validateBotBackgroundJob({ ...validJob, strategyId: undefined }, now).valid, false);
});

test('rejects expired, future-dated and overlong jobs', () => {
  assert.equal(validateBotBackgroundJob({ ...validJob, expiresAt: '2027-01-01T11:59:00.000Z' }, now).valid, false);
  assert.equal(validateBotBackgroundJob({ ...validJob, createdAt: '2027-01-01T12:01:00.000Z' }, now).valid, false);
  assert.equal(validateBotBackgroundJob({ ...validJob, expiresAt: '2027-01-01T12:30:00.000Z' }, now).valid, false);
});

test('rejects invalid clocks and non-canonical or impossible UTC timestamps', () => {
  for (const nowMs of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(validateBotBackgroundJob(validJob, nowMs).valid, false);
  }
  for (const timestamp of [
    '2027-01-01',
    '2027-01-01T11:59:00Z',
    '2027-01-01T06:59:00.000-05:00',
    '2027-02-30T11:59:00.000Z'
  ]) {
    assert.equal(validateBotBackgroundJob({ ...validJob, createdAt: timestamp }, now).valid, false);
  }
  assert.equal(validateBotBackgroundJob(validJob, now).valid, true);
});

test('rejects oversized payloads', () => {
  assert.equal(validateBotBackgroundJob({ ...validJob, payload: { text: 'x'.repeat(17_000) } }, now).valid, false);
});

test('prevents cross-owner, cross-bot and cross-strategy job access', () => {
  const scope = { ownerId: 'owner_1', botId: 'ALG-BOT-1', strategyId: 'strategy_1' };
  assert.equal(matchesBotJobScope(validJob, scope), true);
  assert.equal(matchesBotJobScope({ ...validJob, ownerId: 'owner_2' }, scope), false);
  assert.equal(matchesBotJobScope({ ...validJob, botId: 'ALG-BOT-2' }, scope), false);
  assert.equal(matchesBotJobScope({ ...validJob, strategyId: 'strategy_2' }, scope), false);
});

test('rejects malformed or incomplete expected job scopes', () => {
  assert.equal(matchesBotJobScope(validJob, { ownerId: '', botId: 'ALG-BOT-1', strategyId: 'strategy_1' }), false);
  assert.equal(matchesBotJobScope(validJob, { ownerId: 'owner_1', botId: '../other', strategyId: 'strategy_1' }), false);
  assert.equal(matchesBotJobScope(validJob, { ownerId: 'owner_1', botId: 'ALG-BOT-1', strategyId: undefined as unknown as string }), false);
  assert.equal(matchesBotJobScope({ ownerId: undefined, botId: undefined, strategyId: undefined }, {} as any), false);
  assert.equal(matchesBotJobScope(validJob, null as any), false);
  assert.equal(matchesBotJobScope(null, { ownerId: 'owner_1', botId: 'ALG-BOT-1', strategyId: 'strategy_1' }), false);
});
