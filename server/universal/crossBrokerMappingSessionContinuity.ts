export interface CrossBrokerMappingSessionContinuityInput {
  verifiedMt5TerminalRegisteredAtUtc: unknown;
  currentMt5TerminalRegisteredAtUtc: unknown;
  verifiedCTraderConnectionCreatedAtUtc: unknown;
  currentCTraderConnectionCreatedAtUtc: unknown;
  nowMs?: number;
}

function timestamp(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Invalidate saved account links when either authenticated broker session is replaced. */
export function assessCrossBrokerMappingSessionContinuity(input: CrossBrokerMappingSessionContinuityInput) {
  const verifiedMt5 = timestamp(input.verifiedMt5TerminalRegisteredAtUtc);
  const currentMt5 = timestamp(input.currentMt5TerminalRegisteredAtUtc);
  const verifiedCTrader = timestamp(input.verifiedCTraderConnectionCreatedAtUtc);
  const currentCTrader = timestamp(input.currentCTraderConnectionCreatedAtUtc);
  const nowMs = input.nowMs ?? Date.now();
  if ([verifiedMt5, currentMt5, verifiedCTrader, currentCTrader].some((value) => value === null) || !Number.isSafeInteger(nowMs) || nowMs <= 0) {
    return { ready: false as const, reason: 'Saved broker-session identity is missing or invalid; re-verify the account mapping.' };
  }
  if ([verifiedMt5, currentMt5, verifiedCTrader, currentCTrader].some((value) => value !== null && value > nowMs)) {
    return { ready: false as const, reason: 'A broker authentication-session timestamp is future-dated; re-verify the account mapping.' };
  }
  if (verifiedMt5 !== currentMt5) {
    return { ready: false as const, reason: 'The authenticated MT5 terminal session changed after mapping verification; re-verify the account mapping.' };
  }
  if (verifiedCTrader !== currentCTrader) {
    return { ready: false as const, reason: 'The cTrader OAuth connection changed after mapping verification; re-verify the account mapping.' };
  }
  return { ready: true as const, reason: 'Both broker authentication sessions match the saved mapping verification.' };
}
