export type CTraderEnvironment = 'DEMO' | 'REAL';

export interface CrossBrokerPortfolioMappingInput {
  ownerUserId: unknown;
  portfolioRef: unknown;
  mt5AccountId: unknown;
  mt5TerminalId: unknown;
  mt5AccountUserId: unknown;
  mt5AccountCurrency: unknown;
  mt5AccountSource: unknown;
  mt5AccountUpdatedAtUtc: unknown;
  ctraderAccountId: unknown;
  ctraderEnvironment: unknown;
  ctraderAccountCurrency: unknown;
  nowMs?: number;
  maxAccountAgeMs?: number;
}

/** Validate an explicit owner-created link between two independently verified broker accounts. */
export function validateCrossBrokerPortfolioMapping(input: CrossBrokerPortfolioMappingInput) {
  const invalid = (reason: string) => ({ ready: false as const, reason });
  const ownerUserId = typeof input.ownerUserId === 'string' ? input.ownerUserId.trim() : '';
  const portfolioRef = typeof input.portfolioRef === 'string' ? input.portfolioRef.trim() : '';
  const mt5AccountId = typeof input.mt5AccountId === 'string' ? input.mt5AccountId.trim() : '';
  const mt5TerminalId = typeof input.mt5TerminalId === 'string' ? input.mt5TerminalId.trim() : '';
  const ctraderAccountId = typeof input.ctraderAccountId === 'string' ? input.ctraderAccountId.trim() : '';
  const environment = input.ctraderEnvironment;
  const currency = typeof input.mt5AccountCurrency === 'string' ? input.mt5AccountCurrency.trim().toUpperCase() : '';
  const ctraderCurrency = typeof input.ctraderAccountCurrency === 'string' ? input.ctraderAccountCurrency.trim().toUpperCase() : '';
  const nowMs = input.nowMs ?? Date.now();
  const maxAgeMs = input.maxAccountAgeMs ?? 15_000;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(ownerUserId) ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(portfolioRef) ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(mt5AccountId) ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(mt5TerminalId) ||
      !/^\d{1,24}$/.test(ctraderAccountId) ||
      (environment !== 'DEMO' && environment !== 'REAL') ||
      !/^[A-Z]{3}$/.test(currency) || currency !== ctraderCurrency ||
      input.mt5AccountUserId !== ownerUserId || input.mt5AccountSource !== 'MT5_AUTHENTICATED' ||
      typeof input.mt5AccountUpdatedAtUtc !== 'string' ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0) {
    return invalid('Owner, portfolio, broker account identities, authenticated MT5 ownership, matching ISO deposit currency and freshness bounds are required.');
  }
  const capturedAt = Date.parse(input.mt5AccountUpdatedAtUtc);
  if (!Number.isFinite(capturedAt) || new Date(capturedAt).toISOString() !== input.mt5AccountUpdatedAtUtc ||
      capturedAt > nowMs || nowMs - capturedAt > maxAgeMs) {
    return invalid('The authenticated MT5 account snapshot is invalid, future-dated or stale.');
  }
  return {
    ready: true as const,
    ownerUserId, portfolioRef, mt5AccountId, mt5TerminalId,
    ctraderAccountId, ctraderEnvironment: environment,
    accountCurrency: currency, mt5AccountUpdatedAtUtc: input.mt5AccountUpdatedAtUtc,
    verifiedAtUtc: new Date(nowMs).toISOString(),
    ownerAuthorized: true as const,
    readOnly: true as const,
    tradingEnabled: false as const,
    executionEnabled: false as const
  };
}
