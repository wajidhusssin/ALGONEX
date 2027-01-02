import type { StrategyCondition } from '../types/trading.ts';

export type SourcePineScriptMode = 'SIGNAL_INDICATOR' | 'PLACEHOLDER';
export interface SourcePineScriptResult {
  mode: SourcePineScriptMode;
  script: string;
  unsupportedConditions: string[];
}

const PLACEHOLDER = [
  '//@version=6',
  'indicator("ALGONEX source-derived signals - review required", overlay=true)',
  '// No exact supported structured conditions were available.',
  '// No entry, exit or order commands are implemented.'
].join('\n');

const SUPPORTED_KINDS = new Set([
  'EMA_CROSS_ABOVE','EMA_CROSS_BELOW','RSI_ABOVE','RSI_BELOW','RSI_CROSS_ABOVE','RSI_CROSS_BELOW',
  'MACD_CROSS_ABOVE','MACD_CROSS_BELOW','CLOSE_ABOVE_PREVIOUS_HIGH','CLOSE_BELOW_PREVIOUS_LOW',
  'BULLISH_ENGULFING','BEARISH_ENGULFING','BULLISH_FVG','BEARISH_FVG','BOS_UP','BOS_DOWN','CHOCH_UP','CHOCH_DOWN'
]);
const MAX_CONDITIONS = 100;
const MAX_SOURCE_REF_CHARS = 240;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null));
}

function validConditionArray(value: unknown): value is StrategyCondition[] {
  if (!Array.isArray(value) || value.length > MAX_CONDITIONS) return false;
  for (let index = 0; index < value.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
    const row = value[index];
    if (!isRecord(row)) return false;
    const idDescriptor = Object.getOwnPropertyDescriptor(row, 'id');
    const kindDescriptor = Object.getOwnPropertyDescriptor(row, 'kind');
    const sideDescriptor = Object.getOwnPropertyDescriptor(row, 'side');
    if (!idDescriptor || !('value' in idDescriptor) || !kindDescriptor || !('value' in kindDescriptor) ||
        !sideDescriptor || !('value' in sideDescriptor)) return false;
    const id = idDescriptor.value, kind = kindDescriptor.value, side = sideDescriptor.value;
    if (typeof id !== 'string' || !id.trim() || id.length > 120 ||
        typeof kind !== 'string' || !SUPPORTED_KINDS.has(kind) ||
        (side !== 'LONG' && side !== 'SHORT')) return false;
    for (const key of ['fastPeriod','slowPeriod','signalPeriod','indicatorPeriod','swingStrength']) {
      const descriptor = Object.getOwnPropertyDescriptor(row, key);
      if (!descriptor) continue;
      if (!('value' in descriptor) || !Number.isSafeInteger(descriptor.value) ||
          (descriptor.value as number) < 1 || (descriptor.value as number) > 500) return false;
    }
    const threshold = Object.getOwnPropertyDescriptor(row, 'threshold');
    if (threshold && (!('value' in threshold) || typeof threshold.value !== 'number' ||
        !Number.isFinite(threshold.value) || Math.abs(threshold.value) > 100000)) return false;
    const evidence = Object.getOwnPropertyDescriptor(row, 'sourceEvidenceRef');
    if (evidence && (!('value' in evidence) ||
        (evidence.value !== undefined && evidence.value !== null &&
         (typeof evidence.value !== 'string' || evidence.value.length > MAX_SOURCE_REF_CHARS)))) return false;
  }
  return true;
}

function safeSourceComment(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return 'manual condition';
  return value.slice(0, MAX_SOURCE_REF_CHARS).replace(/[^a-zA-Z0-9_.:/ -]/g, '_').replace(/[\\r\\n]+/g, ' ');
}

function safeId(value:string):string {
  return value.replace(/[^a-zA-Z0-9_]/g,'_').replace(/^([^a-zA-Z_])/,'_$1');
}

export function buildSourceSignalIndicator(
  entryConditions:StrategyCondition[],
  exitConditions:StrategyCondition[]
):SourcePineScriptResult {
  if (!validConditionArray(entryConditions) || !validConditionArray(exitConditions)) {
    return { mode: 'PLACEHOLDER', script: PLACEHOLDER, unsupportedConditions: ['Malformed or oversized strategy conditions were rejected.'] };
  }
  const all=[...entryConditions.map((condition,index)=>({condition,group:'entry' as const,index:index+1})),
    ...exitConditions.map((condition,index)=>({condition,group:'exit' as const,index:index+1}))];
  if(all.length===0) return {mode:'PLACEHOLDER',script:PLACEHOLDER,unsupportedConditions:[]};

  const declarations:string[]=[];
  const plots:string[]=[];
  const unsupportedConditions:string[]=[];
  const structureStrengths=new Set<number>();
  for(const {condition} of all){
    if(['BOS_UP','BOS_DOWN','CHOCH_UP','CHOCH_DOWN'].includes(condition.kind) && condition.swingStrength)
      structureStrengths.add(condition.swingStrength);
  }

  for(const strength of [...structureStrengths].sort((a,b)=>a-b)){
    const suffix='s'+strength;
    declarations.push(
      `float pivotHigh_${suffix} = ta.pivothigh(high, ${strength}, ${strength})`,
      `float pivotLow_${suffix} = ta.pivotlow(low, ${strength}, ${strength})`,
      `var float lastConfirmedHigh_${suffix} = na`,
      `var float lastConfirmedLow_${suffix} = na`,
      `var int structureDirection_${suffix} = 0`,
      `if barstate.isconfirmed and not na(pivotHigh_${suffix})`,
      `    lastConfirmedHigh_${suffix} := pivotHigh_${suffix}`,
      `if barstate.isconfirmed and not na(pivotLow_${suffix})`,
      `    lastConfirmedLow_${suffix} := pivotLow_${suffix}`,
      `bool bosUp_${suffix} = barstate.isconfirmed and not na(lastConfirmedHigh_${suffix}) and close > lastConfirmedHigh_${suffix} and close[1] <= lastConfirmedHigh_${suffix}`,
      `bool bosDown_${suffix} = barstate.isconfirmed and not na(lastConfirmedLow_${suffix}) and close < lastConfirmedLow_${suffix} and close[1] >= lastConfirmedLow_${suffix}`,
      `bool chochUp_${suffix} = bosUp_${suffix} and structureDirection_${suffix} == -1`,
      `bool chochDown_${suffix} = bosDown_${suffix} and structureDirection_${suffix} == 1`,
      `if barstate.isconfirmed and bosUp_${suffix}`,
      `    structureDirection_${suffix} := 1`,
      `if barstate.isconfirmed and bosDown_${suffix}`,
      `    structureDirection_${suffix} := -1`
    );
  }

  for(const item of all){
    const {condition,group,index}=item;
    const suffix=safeId(group+'_'+index);
    const marker=group==='entry'?'E'+index:'X'+index;
    const title=(group==='entry'?'Entry':'Exit')+' suggestion '+index+' ('+condition.side+')';
    let expression:string|null=null;
    switch(condition.kind){
      case 'EMA_CROSS_ABOVE':
      case 'EMA_CROSS_BELOW': {
        if(!condition.fastPeriod || !condition.slowPeriod) break;
        declarations.push(`float emaFast_${suffix} = ta.ema(close, ${condition.fastPeriod})`,
          `float emaSlow_${suffix} = ta.ema(close, ${condition.slowPeriod})`);
        expression=condition.kind==='EMA_CROSS_ABOVE'
          ? `ta.crossover(emaFast_${suffix}, emaSlow_${suffix})`
          : `ta.crossunder(emaFast_${suffix}, emaSlow_${suffix})`;
        break;
      }
      case 'RSI_ABOVE':
      case 'RSI_BELOW':
      case 'RSI_CROSS_ABOVE':
      case 'RSI_CROSS_BELOW': {
        if(!condition.indicatorPeriod || condition.threshold===undefined) break;
        declarations.push(`float rsi_${suffix} = ta.rsi(close, ${condition.indicatorPeriod})`);
        expression=condition.kind==='RSI_ABOVE' ? `rsi_${suffix} > ${condition.threshold}`
          : condition.kind==='RSI_BELOW' ? `rsi_${suffix} < ${condition.threshold}`
          : condition.kind==='RSI_CROSS_ABOVE' ? `ta.crossover(rsi_${suffix}, ${condition.threshold})`
          : `ta.crossunder(rsi_${suffix}, ${condition.threshold})`;
        break;
      }
      case 'MACD_CROSS_ABOVE':
      case 'MACD_CROSS_BELOW': {
        if(!condition.fastPeriod || !condition.slowPeriod || !condition.signalPeriod) break;
        declarations.push(`[macdLine_${suffix}, macdSignal_${suffix}, macdHist_${suffix}] = ta.macd(close, ${condition.fastPeriod}, ${condition.slowPeriod}, ${condition.signalPeriod})`);
        expression=condition.kind==='MACD_CROSS_ABOVE'
          ? `ta.crossover(macdLine_${suffix}, macdSignal_${suffix})`
          : `ta.crossunder(macdLine_${suffix}, macdSignal_${suffix})`;
        break;
      }
      case 'CLOSE_ABOVE_PREVIOUS_HIGH': expression='close > high[1]'; break;
      case 'CLOSE_BELOW_PREVIOUS_LOW': expression='close < low[1]'; break;
      case 'BULLISH_ENGULFING': expression='close > open and close[1] < open[1] and open <= close[1] and close >= open[1]'; break;
      case 'BEARISH_ENGULFING': expression='close < open and close[1] > open[1] and open >= close[1] and close <= open[1]'; break;
      case 'BULLISH_FVG': expression='bar_index >= 2 and low > high[2]'; break;
      case 'BEARISH_FVG': expression='bar_index >= 2 and high < low[2]'; break;
      case 'BOS_UP':
      case 'BOS_DOWN':
      case 'CHOCH_UP':
      case 'CHOCH_DOWN': {
        if(!condition.swingStrength) break;
        const structureSuffix='s'+condition.swingStrength;
        expression=condition.kind==='BOS_UP' ? `bosUp_${structureSuffix}`
          : condition.kind==='BOS_DOWN' ? `bosDown_${structureSuffix}`
          : condition.kind==='CHOCH_UP' ? `chochUp_${structureSuffix}`
          : `chochDown_${structureSuffix}`;
        break;
      }
      default: break;
    }
    if(!expression){
      unsupportedConditions.push(condition.id+': '+condition.kind+' is missing required parameters or has no safe indicator mapping.');
      continue;
    }
    declarations.push(`bool ${suffix} = barstate.isconfirmed and (${expression})`);
    const shape=group==='entry'?'shape.triangleup':'shape.triangledown';
    const location=group==='entry'?'location.belowbar':'location.abovebar';
    const color=group==='entry'?'color.lime':'color.red';
    plots.push(
      `// Source: ${safeSourceComment(condition.sourceEvidenceRef)}`,
      `plotshape(${suffix}, title="${title}", style=${shape}, location=${location}, color=${color}, text="${marker}")`,
      `alertcondition(${suffix}, title="${title}", message="${title}; review the original source evidence before use.")`
    );
  }

  if(plots.length===0) return {mode:'PLACEHOLDER',script:PLACEHOLDER,unsupportedConditions};

  const script=[
    '//@version=6',
    'indicator("ALGONEX source-derived signal markers", overlay=true)',
    '// READ-ONLY INDICATOR: plots each source-matched condition separately.',
    '// It does not combine conditions into a trade signal or submit, modify or cancel orders.',
    '// Confirmed swing pivots are used for BOS/CHoCH; no future candles are referenced.',
    ...declarations,
    ...plots
  ].join('\n');
  return {mode:'SIGNAL_INDICATOR',script,unsupportedConditions};
}
