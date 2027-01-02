import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCrossBrokerPortfolioMapping } from './crossBrokerPortfolioMapping.ts';

const base = {
  ownerUserId: 'owner-1', portfolioRef: 'primary',
  mt5AccountId: 'mt5-1', mt5TerminalId: 'terminal-1',
  mt5AccountUserId: 'owner-1', mt5AccountCurrency: 'USD',
  mt5AccountSource: 'MT5_AUTHENTICATED',
  mt5AccountUpdatedAtUtc: '2027-01-03T11:59:58.000Z',
  ctraderAccountId: '123456', ctraderEnvironment: 'DEMO',
  ctraderAccountCurrency: 'USD', nowMs: Date.parse('2027-01-03T12:00:00.000Z')
};

test('accepts an explicit owner-scoped mapping for fresh authenticated accounts in matching currency', () => {
  const result = validateCrossBrokerPortfolioMapping(base);
  assert.equal(result.ready, true);
  if (result.ready) {
    assert.equal(result.ownerAuthorized, true);
    assert.equal(result.accountCurrency, 'USD');
    assert.equal(result.executionEnabled, false);
  }
});

test('rejects mismatched owner, missing identities and unsupported environments', () => {
  assert.equal(validateCrossBrokerPortfolioMapping({ ...base, mt5AccountUserId: 'other' }).ready, false);
  assert.equal(validateCrossBrokerPortfolioMapping({ ...base, ownerUserId: '' }).ready, false);
  assert.equal(validateCrossBrokerPortfolioMapping({ ...base, ctraderEnvironment: 'PAPER' }).ready, false);
  assert.equal(validateCrossBrokerPortfolioMapping({ ...base, ctraderAccountId: 'abc' }).ready, false);
});

test('rejects differing deposit currencies and non-authenticated MT5 evidence', () => {
  assert.equal(validateCrossBrokerPortfolioMapping({ ...base, ctraderAccountCurrency: 'EUR' }).ready, false);
  assert.equal(validateCrossBrokerPortfolioMapping({ ...base, mt5AccountSource: 'USER_SUBMITTED' }).ready, false);
});

test('rejects stale, future and invalid MT5 account observations', () => {
  assert.equal(validateCrossBrokerPortfolioMapping({ ...base, mt5AccountUpdatedAtUtc: '2027-01-03T11:59:00.000Z' }).ready, false);
  assert.equal(validateCrossBrokerPortfolioMapping({ ...base, mt5AccountUpdatedAtUtc: '2027-01-03T12:00:01.000Z' }).ready, false);
  assert.equal(validateCrossBrokerPortfolioMapping({ ...base, mt5AccountUpdatedAtUtc: 'not-a-date' }).ready, false);
});
