import type { StrategyEvidence } from '../types/trading';

export const MAX_STRATEGY_SOURCE_EVIDENCE_RECORDS = 100;

/**
 * Preserve every extracted evidence record. Never truncate source quotes or
 * silently discard records; reject oversized or malformed evidence instead.
 */
export function buildStrategySourceEvidence(
  evidence: Array<{ rule?: unknown; quote?: unknown; locator?: unknown }> | undefined
): StrategyEvidence[] {
  if (evidence === undefined) return [];
  if (!Array.isArray(evidence)) throw new Error('Source evidence is malformed; no evidence was saved.');
  if (evidence.length > MAX_STRATEGY_SOURCE_EVIDENCE_RECORDS) {
    throw new Error(`This strategy contains ${evidence.length} source evidence records; the safe limit is ${MAX_STRATEGY_SOURCE_EVIDENCE_RECORDS}. Split the source and extract it in smaller sections. No evidence was discarded.`);
  }
  return evidence.map((item, index) => {
    if (!item || typeof item.rule !== 'string' || !item.rule.trim()
      || typeof item.quote !== 'string' || !item.quote.trim()
      || typeof item.locator !== 'string' || !item.locator.trim()) {
      throw new Error(`Source evidence record ${index + 1} is incomplete. Add its rule, exact quote and page/section/timestamp locator before saving.`);
    }
    return {
      id: 'source-evidence-' + (index + 1),
      rule: item.rule,
      quote: item.quote,
      locator: item.locator
    };
  });
}
