import test from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter } from '../crypto.ts';

test('sliding-window limits remain scoped to each key', () => {
  const limiter = new RateLimiter(10);
  assert.equal(limiter.allow('user-a', 2, 1000, 100), true);
  assert.equal(limiter.allow('user-a', 2, 1000, 200), true);
  assert.equal(limiter.allow('user-a', 2, 1000, 300), false);
  assert.equal(limiter.allow('user-b', 1, 1000, 300), true);
  assert.equal(limiter.allow('user-a', 2, 1000, 1201), true);
});

test('rate limiter fails closed rather than evicting active keys at capacity', () => {
  const limiter = new RateLimiter(2);
  assert.equal(limiter.allow('terminal-a', 10, 1000, 100), true);
  assert.equal(limiter.allow('terminal-b', 10, 1000, 100), true);
  assert.equal(limiter.allow('terminal-c', 10, 1000, 200), false);
  // Existing keys retain their own rate-limit history while capacity is full.
  assert.equal(limiter.allow('terminal-a', 1, 1000, 200), false);
});

test('expired buckets are reclaimed before accepting a new key', () => {
  const limiter = new RateLimiter(2);
  assert.equal(limiter.allow('terminal-a', 10, 1000, 100), true);
  assert.equal(limiter.allow('terminal-b', 10, 1000, 100), true);
  assert.equal(limiter.allow('terminal-c', 10, 1000, 1200), true);
  assert.equal(limiter.allow('terminal-a', 10, 1000, 1200), true);
});

test('invalid bucket capacity is rejected', () => {
  assert.throws(() => new RateLimiter(0), /positive integer/);
  assert.throws(() => new RateLimiter(1.5), /positive integer/);
});

test('invalid runtime rate-limit arguments fail closed without consuming a bucket', () => {
  const limiter = new RateLimiter(3);
  const invalidCalls: Array<[string, number, number, number]> = [
    ['', 1, 1000, 100],
    ['x'.repeat(257), 1, 1000, 100],
    ['key', 0, 1000, 100],
    ['key', 1.5, 1000, 100],
    ['key', Number.MAX_SAFE_INTEGER + 1, 1000, 100],
    ['key', 1, 0, 100],
    ['key', 1, 1.5, 100],
    ['key', 1, Number.MAX_SAFE_INTEGER + 1, 100],
    ['key', 1, 1000, -1],
    ['key', 1, 1000, 1.5],
    ['key', 1, 1000, Number.POSITIVE_INFINITY]
  ];
  for (const args of invalidCalls) {
    assert.equal(limiter.allow(...args), false);
  }
  assert.equal(limiter.allow('valid-key', 1, 1000, 100), true);
  assert.equal(limiter.allow('valid-key', 1, 1000, 101), false);
});

test('rate limiter rejects unsafe bucket capacities', () => {
  assert.throws(() => new RateLimiter(Number.MAX_SAFE_INTEGER + 1), /positive integer/);
});
