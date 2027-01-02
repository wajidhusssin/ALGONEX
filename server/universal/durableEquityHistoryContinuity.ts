export interface DurableEquityHistoryHead {
  rowCount: number;
  latestCapturedAt: string | null;
  latestRecordHash: string | null;
}
export interface CombinedDurableEquityHistoryHeads {
  mt5: DurableEquityHistoryHead;
  ctrader: DurableEquityHistoryHead;
}
export function assessDurableEquityHistoryContinuity(input: { initial: CombinedDurableEquityHistoryHeads; current: CombinedDurableEquityHistoryHeads }) {
  const valid = (head: DurableEquityHistoryHead) =>
    Number.isSafeInteger(head.rowCount) && head.rowCount >= 0 &&
    (head.latestCapturedAt === null || (typeof head.latestCapturedAt === 'string' && Number.isFinite(Date.parse(head.latestCapturedAt)))) &&
    (head.latestRecordHash === null || (typeof head.latestRecordHash === 'string' && /^[a-f0-9]{64}$/.test(head.latestRecordHash)));
  for (const broker of ['mt5', 'ctrader'] as const) {
    const before = input.initial[broker];
    const after = input.current[broker];
    if (!valid(before) || !valid(after)) {
      return { ready: false as const, reason: 'Durable equity-history head is malformed; the combined assessment cannot be trusted.' };
    }
    if (before.rowCount !== after.rowCount || before.latestCapturedAt !== after.latestCapturedAt || before.latestRecordHash !== after.latestRecordHash) {
      return { ready: false as const, reason: 'A durable broker equity-history chain changed during assessment; refresh and verify both accounts again.' };
    }
  }
  return { ready: true as const, reason: 'Both durable equity-history heads remained unchanged during assessment.' };
}
