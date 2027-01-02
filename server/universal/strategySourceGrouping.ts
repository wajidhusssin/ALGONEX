export interface StrategySourceGroupingLine {
  text: string;
  locator: string;
}

export interface StrategySourceGroupingResult {
  buckets: {
    entryRules: string[];
    exitRules: string[];
    riskControls: string[];
    managementRules: string[];
  };
  evidence: Array<{ rule: string; quote: string; locator: string }>;
  stopLoss: string | null;
  takeProfit: string | null;
  positionSizing: string | null;
}

/**
 * Deterministic keyword grouping only. This preserves verbatim source text and
 * locators; it does not infer structured conditions or turn prose into signals.
 */
const MAX_SOURCE_LINES = 5000;
const MAX_LINE_CHARS = 20000;
const MAX_LOCATOR_CHARS = 500;
const MAX_TOTAL_SOURCE_CHARS = 1_000_000;

function validSourceLines(value: unknown): value is StrategySourceGroupingLine[] {
  if (!Array.isArray(value) || value.length > MAX_SOURCE_LINES) return false;
  let totalChars = 0;
  for (let index = 0; index < value.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
    const row = value[index];
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    const textDescriptor = Object.getOwnPropertyDescriptor(row, 'text');
    const locatorDescriptor = Object.getOwnPropertyDescriptor(row, 'locator');
    if (!textDescriptor || !('value' in textDescriptor) ||
        !locatorDescriptor || !('value' in locatorDescriptor)) return false;
    const line = textDescriptor.value;
    const locator = locatorDescriptor.value;
    if (typeof line !== 'string' || !line.trim() || line.length > MAX_LINE_CHARS ||
        typeof locator !== 'string' || !locator.trim() || locator.length > MAX_LOCATOR_CHARS) return false;
    totalChars += line.length + locator.length;
    if (totalChars > MAX_TOTAL_SOURCE_CHARS) return false;
  }
  return true;
}

function emptyGroupingResult(): StrategySourceGroupingResult {
  return {
    buckets: { entryRules: [], exitRules: [], riskControls: [], managementRules: [] },
    evidence: [],
    stopLoss: null,
    takeProfit: null,
    positionSizing: null
  };
}

export function groupStrategySourceLines(lines: unknown): StrategySourceGroupingResult {\n  if (!validSourceLines(lines)) return emptyGroupingResult();
  const buckets = { entryRules: [] as string[], exitRules: [] as string[], riskControls: [] as string[], managementRules: [] as string[] };
  const evidence: Array<{ rule: string; quote: string; locator: string }> = [];
  let stopLoss: string | null = null;
  let takeProfit: string | null = null;
  let positionSizing: string | null = null;
  const add = (bucket: keyof typeof buckets, line: string, locator: string) => {
    if (!buckets[bucket].includes(line)) buckets[bucket].push(line);
    if (!evidence.some(item => item.quote === line && item.locator === locator)) evidence.push({ rule: line, quote: line, locator });
  };

  for (const { text: line, locator } of lines) {
    const lower = line.toLowerCase();
    const directEntry = /\b(entry|enter|buy|sell|breakout|break down|breakdown|trigger)\b/.test(lower);
    const directExit = /\b(exit|target hit|opposite signal|reverse signal|stop out)\b|\bclose\s+(?:when|if|on|the\s+position|the\s+trade|position|trade)\b/.test(lower);
    const indicatorCondition =
      /\b(ema|sma|macd|rsi|stochastic|bollinger|atr|adx|cci|vwap|bos|choch|break of structure|change of character)\b/.test(lower) &&
      /\b(above|below|cross(?:es|ed|over)?|break(?:s|ing|en)?|broken|reversal|overbought|oversold|divergen(?:ce|t)|confirmation|signal|up|down|bullish|bearish)\b/.test(lower);
    const priceActionCondition = /\bclose(?:s)?\s+(?:above\s+(?:the\s+)?previous\s+high|below\s+(?:the\s+)?previous\s+low)\b/.test(lower);
    const candlePatternCondition = /\b(bullish|bearish)\s+(engulfing|fair value gap)\b/.test(lower);
    if (directEntry || (!directExit && (indicatorCondition || priceActionCondition || candlePatternCondition))) add('entryRules', line, locator);
    if (directExit) add('exitRules', line, locator);
    if (/\b(stop ?loss|\bsl\b|risk per trade|risk\s+\d+(?:\.\d+)?\s*%\s*(?:per|of)\s+(?:trade|account)|daily loss|drawdown|maximum risk|risk limit|max(?:imum)?\s+(?:open\s+)?positions?)\b/.test(lower)) {
      add('riskControls', line, locator);
      if (/\b(stop ?loss|\bsl\b)/.test(lower) && !stopLoss) stopLoss = line;
    }
    if (/\b(take ?profit|\btp\b|trailing stop|move stop|break even|scale out|partial close|manage|management|risk\s*[:/-]?\s*reward|risk.reward|rr ratio)\b/.test(lower)) {
      add('managementRules', line, locator);
      if (/\b(take ?profit|\btp\b)/.test(lower) && !takeProfit) takeProfit = line;
    }
    if (/\b(position size|lot size|fixed lot|risk-based sizing|position sizing|contracts per trade)\b/.test(lower)) {
      positionSizing = positionSizing || line;
      add('riskControls', line, locator);
    }
  }

  return { buckets, evidence, stopLoss, takeProfit, positionSizing };
}
