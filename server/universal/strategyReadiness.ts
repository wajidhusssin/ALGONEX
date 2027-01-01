export type StrategyReadinessInput = {
  instrument?: unknown;
  timeframe?: unknown;
  description?: unknown;
  rules?: { entry?: unknown[]; exit?: unknown[]; riskPercent?: unknown };
  executionSpec?: {
    entryConditions?: Array<{ kind?: unknown; provenance?: unknown; sourceEvidenceRef?: unknown }>;
    exitConditions?: Array<{ kind?: unknown; provenance?: unknown; sourceEvidenceRef?: unknown }>;
  };
};

const ALLOWED_TIMEFRAMES = new Set(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1']);
const ALLOWED_CONDITIONS = new Set([
  'CLOSE_ABOVE_PREVIOUS_HIGH', 'CLOSE_BELOW_PREVIOUS_LOW',
  'BULLISH_ENGULFING', 'BEARISH_ENGULFING',
  'BULLISH_FVG', 'BEARISH_FVG', 'BOS_UP', 'BOS_DOWN'
]);

function hasDefinedSection(description: string, label: string): boolean {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = description.match(new RegExp('(?:^|\\n)\\s*' + escaped + '\\s*:\\s*([^\\n]*)', 'i'));
  if (!match) return false;
  const value = match[1].trim();
  return Boolean(value) && !/^(not specified|none|not applicable|unknown|tbd|to be defined)[.! ]*$/i.test(value);
}

export function assessStrategyReadiness(input: StrategyReadinessInput) {
  const missing: string[] = [];
  const unsupported: string[] = [];
  const instrument = typeof input.instrument === 'string' ? input.instrument.trim() : '';
  if (!instrument || /^(not specified|unknown|not applicable|tbd)$/i.test(instrument)) missing.push('A specific trading instrument');
  const timeframe = typeof input.timeframe === 'string' ? input.timeframe.trim().toUpperCase() : '';
  if (!ALLOWED_TIMEFRAMES.has(timeframe)) missing.push('A supported timeframe (M1–W1)');
  const entries = Array.isArray(input.rules?.entry) ? input.rules!.entry! : [];
  const exits = Array.isArray(input.rules?.exit) ? input.rules!.exit! : [];
  if (!entries.some(rule => rule && typeof (rule as any).indicator === 'string' && (rule as any).indicator.trim())) missing.push('At least one explicit entry rule');
  if (!exits.some(rule => rule && typeof (rule as any).indicator === 'string' && (rule as any).indicator.trim())) missing.push('At least one explicit exit rule');
  const description = typeof input.description === 'string' ? input.description : '';
  if (!hasDefinedSection(description, 'STOP LOSS')) missing.push('A defined stop-loss rule');
  if (!hasDefinedSection(description, 'TAKE PROFIT')) missing.push('A defined take-profit rule');
  if (!hasDefinedSection(description, 'POSITION SIZING')) missing.push('A defined position-sizing method');
  if (!hasDefinedSection(description, 'RISK CONTROLS')) missing.push('Explicit risk controls (for example daily loss and drawdown limits)');
  const risk = input.rules?.riskPercent;
  if (typeof risk !== 'number' || !Number.isFinite(risk) || risk < 0.1 || risk > 2) missing.push('A valid per-trade risk ceiling between 0.1% and 2%');

  const spec = input.executionSpec;
  const conditions = [...(Array.isArray(spec?.entryConditions) ? spec!.entryConditions! : []), ...(Array.isArray(spec?.exitConditions) ? spec!.exitConditions! : [])];
  for (const condition of conditions) {
    if (!ALLOWED_CONDITIONS.has(String(condition.kind))) unsupported.push('Unsupported structured condition: ' + String(condition.kind));
    if (condition.provenance === 'SOURCE' && (typeof condition.sourceEvidenceRef !== 'string' || !condition.sourceEvidenceRef.trim())) {
      missing.push('Source evidence reference for every SOURCE condition');
      break;
    }
  }
  const uniqueMissing = [...new Set(missing)];
  const uniqueUnsupported = [...new Set(unsupported)];
  return {
    status: uniqueMissing.length === 0 && uniqueUnsupported.length === 0 ? 'RULES_REVIEW_REQUIRED' : 'INCOMPLETE',
    missingRequirements: uniqueMissing,
    unsupportedRules: uniqueUnsupported,
    eligibleForBacktest: false,
    executionEnabled: false,
    note: 'This is a completeness screen only. It does not validate trading semantics, broker costs, candle sufficiency, or authorize backtesting or execution.'
  } as const;
}
