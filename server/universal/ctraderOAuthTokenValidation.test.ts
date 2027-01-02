import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCTraderOAuthTokenResponse } from './ctraderOAuthTokenValidation.ts';

test('accepts a complete opaque cTrader token response and preserves tokens', () => {
  assert.deepEqual(validateCTraderOAuthTokenResponse({
    accessToken: 'access.token/+==',
    refreshToken: 'refresh-token_123',
    expiresIn: 3600
  }), {
    valid: true,
    accessToken: 'access.token/+==',
    refreshToken: 'refresh-token_123',
    expiresInSeconds: 3600
  });
});

test('accepts a numeric expiry string within the documented lifetime bounds', () => {
  assert.equal(validateCTraderOAuthTokenResponse({
    accessToken: 'a', refreshToken: 'r', expiresIn: '5184000'
  }).valid, true);
});

test('rejects missing, empty, oversized, whitespace-padded and control-character tokens', () => {
  for (const payload of [
    {}, { accessToken: '', refreshToken: 'r', expiresIn: 3600 },
    { accessToken: 'a', refreshToken: '', expiresIn: 3600 },
    { accessToken: ' a', refreshToken: 'r', expiresIn: 3600 },
    { accessToken: 'a', refreshToken: 'r\\n', expiresIn: 3600 },
    { accessToken: 'a'.repeat(8193), refreshToken: 'r', expiresIn: 3600 }
  ]) assert.deepEqual(validateCTraderOAuthTokenResponse(payload), { valid: false });
});

test('rejects provider errors and invalid expiry values', () => {
  for (const expiresIn of [undefined, null, '', 'abc', 59, 5184001, 60.5, Infinity, NaN]) {
    assert.deepEqual(validateCTraderOAuthTokenResponse({
      accessToken: 'a', refreshToken: 'r', expiresIn
    }), { valid: false });
  }
  assert.deepEqual(validateCTraderOAuthTokenResponse({
    errorCode: 'ACCESS_DENIED', accessToken: 'a', refreshToken: 'r', expiresIn: 3600
  }), { valid: false });
});

test('rejects accessor-backed token fields without invoking getters', () => {
  let called = false;
  const payload = { refreshToken: 'r', expiresIn: 3600 } as Record<string, unknown>;
  Object.defineProperty(payload, 'accessToken', {
    enumerable: true,
    get() { called = true; return 'a'; }
  });
  assert.deepEqual(validateCTraderOAuthTokenResponse(payload), { valid: false });
  assert.equal(called, false);
});

test('rejects malformed containers without throwing', () => {
  for (const value of [null, undefined, [], 'token', 1, Object.create({ accessToken: 'a' })]) {
    assert.deepEqual(validateCTraderOAuthTokenResponse(value), { valid: false });
  }
});
