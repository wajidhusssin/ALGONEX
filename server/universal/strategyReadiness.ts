import { validateStrategyRiskSettings } from './strategyRiskSettings.ts';

export type StrategyReadinessInput = {
  instrument?: unknown;
  timeframe?: unknown;
  description?: unknown;
  rules?: { entry?: unknown[]; exit?: unknown[]; riskPercent?: unknown };
  sourceEvidence?: Array<{ id?: unknown; rule?: unknown; quote?: unknown; locator?: unknown }>;
  botSettings?: unknown;
  executionSpec?: {
    entryConditions?: unknown[];
    exitConditions?: unknown[];
    entryMatchMode?: unknown;
    exitMatchMode?: unknown;
  };
};

function inspectReadinessDataTree(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof value)) {
    return typeof value !== 'number' || Number.isFinite(value);
  }
  if (typeof value !== 'object') return false;
  const object = value as object;
  if (seen.has(object)) return false;
  const prototype = Object.getPrototypeOf(object);
  if (Array.isArray(value)) {
    if (prototype !== Array.prototype) return false;
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => typeof key !== 'string' || (key !== 'length' && !/^(0|[1-9]\\d*)$/.test(key)))) return false;
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !('value' in descriptor) || !inspectReadinessDataTree(descriptor.value, new Set([...seen, object]))) return false;
    }
    return true;
  }
  if (prototype !== Object.prototype && prototype !== null) return false;
  for (const key of Reflect.ownKeys(object)) {
    if (typeof key !== 'string') return false;
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor || !('value' in descriptor) || !isSafeReadinessDataTree(descriptor.value, new Set([...seen, object]))) return false;
  }
  return true;
}

function isSafeReadinessDataTree(value: unknown): boolean {
  try {
    return inspectReadinessDataTree(value);
  } catch {
    return false;
  }
}

const ALLOWED_TIMEFRAMES = new Set(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1']);
const ALLOWED_CONDITIONS = new Set([
  'CLOSE_ABOVE_PREVIOUS_HIGH', 'CLOSE_BELOW_PREVIOUS_LOW',
  'BULLISH_ENGULFING', 'BEARISH_ENGULFING',
  'BULLISH_FVG', 'BEARISH_FVG', 'BOS_UP', 'BOS_DOWN', 'CHOCH_UP', 'CHOCH_DOWN', 'EMA_CROSS_ABOVE', 'EMA_CROSS_BELOW', 'RSI_ABOVE', 'RSI_BELOW', 'RSI_CROSS_ABOVE', 'RSI_CROSS_BELOW', 'MACD_CROSS_ABOVE', 'MACD_CROSS_BELOW',
]);
const PLACEHOLDER = /^(not specified|none|not applicable|unknown|tbd|to be defined|n\/a|na|pending|-)\s*[.! ]*$/i;

function hasDefinedSection(description: string, label: string): boolean {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = description.match(new RegExp('(?:^|\\n)\\s*' + escaped + '\\s*:\\s*([^\\n]*)', 'i'));
  if (!match) return false;
  const value = match[1].trim();
  return Boolean(value) && !PLACEHOLDER.test(value);
}

function hasExplicitRule(rules: unknown[]): boolean {
  return rules.some((rule) => {
    if (!rule || typeof rule !== 'object') return false;
    const indicator = (rule as { indicator?: unknown }).indicator;
    return typeof indicator === 'string' && Boolean(indicator.trim()) && !PLACEHOLDER.test(indicator.trim());
  });
}

export function assessStrategyReadiness(input: StrategyReadinessInput) {
  const missing: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input) || !isSafeReadinessDataTree(input)) {
    return {
      status: 'INCOMPLETE',
      missingRequirements: ['A well-formed strategy readiness request'],
      unsupportedRules: ['Malformed, accessor-backed, sparse, cyclic, or non-plain readiness input is rejected'],
      eligibleForBacktest: false,
      executionEnabled: false,
      note: 'This is a completeness screen only. It does not validate trading semantics, broker costs, candle sufficiency, or authorize backtesting or execution.'
    } as const;
  }
  const unsupported: string[] = [];
  const instrument = typeof input.instrument === 'string' ? input.instrument.trim() : '';
  if (!instrument || PLACEHOLDER.test(instrument)) missing.push('A specific trading instrument');
  const timeframe = typeof input.timeframe === 'string' ? input.timeframe.trim().toUpperCase() : '';
  if (!ALLOWED_TIMEFRAMES.has(timeframe)) missing.push('A supported timeframe (M1–W1)');
  const entries = Array.isArray(input.rules?.entry) ? input.rules!.entry! : [];
  const exits = Array.isArray(input.rules?.exit) ? input.rules!.exit! : [];
  if (!hasExplicitRule(entries)) missing.push('At least one explicit entry rule');
  if (!hasExplicitRule(exits)) missing.push('At least one explicit exit rule');
  const description = typeof input.description === 'string' ? input.description : '';
  if (!hasDefinedSection(description, 'STOP LOSS')) missing.push('A defined stop-loss rule');
  if (!hasDefinedSection(description, 'TAKE PROFIT')) missing.push('A defined take-profit rule');
  if (!hasDefinedSection(description, 'POSITION SIZING')) missing.push('A defined position-sizing method');
  if (!hasDefinedSection(description, 'RISK CONTROLS')) missing.push('Explicit risk controls (for example daily loss and drawdown limits)');
  const risk = input.rules?.riskPercent;
  const riskSettings = validateStrategyRiskSettings(input.botSettings);
  if (!riskSettings.ready) missing.push('Structured bot risk settings including a numeric stop-loss distance and valid take-profit method');
  if (typeof risk !== 'number' || !Number.isFinite(risk) || risk < 0.1 || risk > 2) missing.push('A valid per-trade risk ceiling between 0.1% and 2%');
  else if (riskSettings.ready && risk !== riskSettings.riskPercent) {
    unsupported.push('Strategy per-trade riskPercent must match the effective structured bot risk setting');
  }

  const evidence = Array.isArray(input.sourceEvidence) ? input.sourceEvidence : [];
  const evidenceById = new Map<string, { quote: string; locator: string; rule: string }>();
  const seenEvidenceIds = new Set<string>();
  const duplicateEvidenceIds = new Set<string>();
  for (const item of evidence) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    const evidenceId = item.id.trim();
    if (seenEvidenceIds.has(evidenceId)) {
      duplicateEvidenceIds.add(evidenceId);
      evidenceById.delete(evidenceId);
      continue;
    }
    seenEvidenceIds.add(evidenceId);
    if (typeof item.quote !== 'string' || typeof item.locator !== 'string' ||
        typeof item.rule !== 'string' || !item.quote.trim() ||
        !item.locator.trim() || !item.rule.trim()) continue;
    evidenceById.set(evidenceId, { quote: item.quote, locator: item.locator, rule: item.rule });
  }
  if (duplicateEvidenceIds.size > 0) {
    unsupported.push('Duplicate source evidence identifiers are ambiguous and cannot support SOURCE conditions');
  }
  const spec = input.executionSpec;
  const entryConditions = Array.isArray(spec?.entryConditions) ? spec.entryConditions : [];
  const exitConditions = Array.isArray(spec?.exitConditions) ? spec.exitConditions : [];
  if (entryConditions.length === 0) missing.push('At least one executable structured entry condition');
  if (exitConditions.length === 0) missing.push('At least one executable structured exit condition');
  if (entryConditions.length > 50 || exitConditions.length > 50) unsupported.push('Each structured condition group is limited to 50 conditions');
  if (entryConditions.length && !['ALL', 'ANY'].includes(String(spec?.entryMatchMode))) unsupported.push('Entry conditions must explicitly declare ALL or ANY matching semantics');
  if (exitConditions.length && !['ALL', 'ANY'].includes(String(spec?.exitMatchMode))) unsupported.push('Exit conditions must explicitly declare ALL or ANY matching semantics');
  const conditions = [...entryConditions, ...exitConditions];
  for (const condition of conditions) {
    if (!condition || typeof condition !== 'object') {
      unsupported.push('Malformed structured condition');
      continue;
    }
    const item = condition as { kind?: unknown; provenance?: unknown; sourceEvidenceRef?: unknown; side?: unknown; swingStrength?: unknown; fastPeriod?:unknown; slowPeriod?:unknown; indicatorPeriod?:unknown; threshold?:unknown; signalPeriod?:unknown };
    if (!ALLOWED_CONDITIONS.has(String(item.kind))) unsupported.push('Unsupported structured condition: ' + String(item.kind));
    if (!['LONG', 'SHORT', 'ANY'].includes(String(item.side))) unsupported.push('Invalid direction on structured condition');
    const isBos = item.kind === 'BOS_UP' || item.kind === 'BOS_DOWN' || item.kind === 'CHOCH_UP' || item.kind === 'CHOCH_DOWN';
    if (isBos && (!Number.isInteger(item.swingStrength) || Number(item.swingStrength) < 2 || Number(item.swingStrength) > 8)) unsupported.push('BOS/CHoCH conditions require an explicit confirmed swing strength from 2 to 8 candles');
    if (!isBos && item.swingStrength !== undefined) unsupported.push('Swing strength is valid only for BOS/CHoCH conditions');
    const isEma = item.kind === 'EMA_CROSS_ABOVE' || item.kind === 'EMA_CROSS_BELOW';
    const isRsi = ['RSI_ABOVE','RSI_BELOW','RSI_CROSS_ABOVE','RSI_CROSS_BELOW'].includes(String(item.kind));
    const isMacd = item.kind === 'MACD_CROSS_ABOVE' || item.kind === 'MACD_CROSS_BELOW';
    if (isEma && (!Number.isInteger(item.fastPeriod) || Number(item.fastPeriod)<2 || Number(item.fastPeriod)>50 ||
        !Number.isInteger(item.slowPeriod) || Number(item.slowPeriod)<3 || Number(item.slowPeriod)>200 ||
        Number(item.fastPeriod)>=Number(item.slowPeriod) || item.indicatorPeriod!==undefined || item.threshold!==undefined || item.signalPeriod!==undefined)) unsupported.push('EMA crossover requires valid fast/slow periods (fast 2–50, slow 3–200, fast below slow)');
    if (isEma && ((item.kind === 'EMA_CROSS_ABOVE' && item.side === 'SHORT') || (item.kind === 'EMA_CROSS_BELOW' && item.side === 'LONG'))) unsupported.push('EMA crossover direction conflicts with the selected trade side');
    if (isRsi && (!Number.isInteger(item.indicatorPeriod) || Number(item.indicatorPeriod)<2 || Number(item.indicatorPeriod)>100 ||
        !Number.isFinite(item.threshold) || Number(item.threshold)<=0 || Number(item.threshold)>=100 ||
        item.fastPeriod!==undefined || item.slowPeriod!==undefined || item.signalPeriod!==undefined || item.side==='ANY')) unsupported.push('RSI rules require period 2–100, threshold 1–99 and an explicit LONG or SHORT side');
    if (isMacd && (!Number.isInteger(item.fastPeriod) || Number(item.fastPeriod)<2 || Number(item.fastPeriod)>50 ||
        !Number.isInteger(item.slowPeriod) || Number(item.slowPeriod)<3 || Number(item.slowPeriod)>200 ||
        Number(item.fastPeriod)>=Number(item.slowPeriod) || !Number.isInteger(item.signalPeriod) ||
        Number(item.signalPeriod)<2 || Number(item.signalPeriod)>50 || item.indicatorPeriod!==undefined || item.threshold!==undefined)) unsupported.push('MACD crossover requires fast 2–50, slow 3–200, signal 2–50, fast below slow');
    if (isMacd && ((item.kind === 'MACD_CROSS_ABOVE' && item.side === 'SHORT') || (item.kind === 'MACD_CROSS_BELOW' && item.side === 'LONG'))) unsupported.push('MACD crossover direction conflicts with the selected trade side');
    if (!isMacd && item.signalPeriod!==undefined) unsupported.push('Signal period is valid only for MACD conditions');
    if (!isEma && !isRsi && !isMacd && (item.fastPeriod!==undefined || item.slowPeriod!==undefined || item.indicatorPeriod!==undefined || item.threshold!==undefined)) unsupported.push('Indicator parameters are valid only for EMA/RSI/MACD conditions');

    if (item.provenance !== 'SOURCE' && item.provenance !== 'MANUAL') {
      unsupported.push('Structured condition must declare MANUAL or SOURCE provenance');
      continue;
    }
    if (item.provenance === 'MANUAL') {
      if (item.sourceEvidenceRef !== undefined && item.sourceEvidenceRef !== null && item.sourceEvidenceRef !== '') {
        unsupported.push('MANUAL condition cannot claim a source evidence reference');
      }
      continue;
    }
    const ref = typeof item.sourceEvidenceRef === 'string' ? item.sourceEvidenceRef.trim() : '';
    const matched = ref ? evidenceById.get(ref) : undefined;
    if (!matched) {
      missing.push('A valid source evidence record for every SOURCE condition');
    } else {
      const normalizedRule = matched.rule.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const normalizedQuote = matched.quote.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const normalizedLocator = matched.locator.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const normalizeTokens = (value: string) => [...new Set(
        value.split(/\s+/).filter(token => token.length > 2)
          .map(token => token.endsWith('s') ? token.slice(0, -1) : token)
      )];
      const ruleTokens = normalizeTokens(normalizedRule);
      const quoteTokens = new Set(normalizeTokens(normalizedQuote));
      const overlap = ruleTokens.filter(token => quoteTokens.has(token)).length;
      const requiredOverlap = Math.max(2, Math.ceil(ruleTokens.length * 0.5));
      if (!normalizedRule || !normalizedQuote || !normalizedLocator ||
          ruleTokens.length < 2 || overlap < requiredOverlap) {
        unsupported.push('SOURCE evidence rule and quote must contain at least two matching descriptive terms and cover at least half of the rule terms');
      }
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
