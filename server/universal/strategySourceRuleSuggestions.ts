import type { StrategyCondition, StrategyConditionKind } from '../../src/types/trading.ts';

export interface StrategySourceRuleEvidence {
  rule: string;
  quote: string;
  locator: string;
}
export interface StrategySourceRuleBuckets {
  entryRules: string[];
  exitRules: string[];
}
export interface StrategySourceRuleSuggestions {
  entryConditions: StrategyCondition[];
  exitConditions: StrategyCondition[];
  ambiguities: Array<{ rule: string; locator: string; reason: string }>;
}

type ParsedRule = Omit<StrategyCondition, 'id' | 'provenance' | 'sourceEvidenceRef'>;

function explicitSide(line: string, inferred?: 'LONG'|'SHORT'): 'LONG'|'SHORT'|'ANY'|null {
  const lower=line.toLowerCase();
  const long=/\b(long|buy|bullish)\b/.test(lower);
  const short=/\b(short|sell|bearish)\b/.test(lower);
  if(long && short) return null;
  const side=long?'LONG':short?'SHORT':inferred || 'ANY';
  if(inferred && side!=='ANY' && side!==inferred) return null;
  return side;
}

function parseRule(line: string): { rule: ParsedRule | null; reason: string } {
  const text=line.trim();
  const lower=text.toLowerCase();

  const ema=text.match(/\bema\s*\(?\s*(\d{1,3})\s*\)?\s+cross(?:es|ed|ing)?\s+(above|below)\s+(?:the\s+)?(?:ema\s*)?\(?\s*(\d{1,3})\s*\)?\b/i);
  if(ema){
    const fastPeriod=Number(ema[1]), slowPeriod=Number(ema[3]);
    if(fastPeriod<2 || fastPeriod>50 || slowPeriod<3 || slowPeriod>200 || fastPeriod>=slowPeriod)
      return {rule:null,reason:'EMA periods are outside supported bounds or fast period is not below slow period.'};
    const direction=ema[2].toLowerCase()==='above'?'LONG':'SHORT';
    const side=explicitSide(text,direction);
    if(!side) return {rule:null,reason:'The stated EMA crossover direction conflicts with the stated trade side.'};
    return {rule:{kind:direction==='LONG'?'EMA_CROSS_ABOVE':'EMA_CROSS_BELOW',side,fastPeriod,slowPeriod},reason:''};
  }

  const rsi=text.match(/\brsi\s*\(?\s*(\d{1,3})\s*\)?\s*(?:(cross(?:es|ed|ing)?)\s*)?(above|below)\s*(\d{1,3}(?:\.\d+)?)\b/i);
  if(rsi){
    const indicatorPeriod=Number(rsi[1]), threshold=Number(rsi[4]);
    if(indicatorPeriod<2 || indicatorPeriod>100 || threshold<=0 || threshold>=100)
      return {rule:null,reason:'RSI period or threshold is outside supported bounds.'};
    const side=explicitSide(text);
    if(!side || side==='ANY') return {rule:null,reason:'RSI direction is ambiguous; the source must explicitly say LONG/BUY or SHORT/SELL.'};
    const crossing=Boolean(rsi[2]);
    const above=rsi[3].toLowerCase()==='above';
    const kind: StrategyConditionKind = crossing
      ? (above?'RSI_CROSS_ABOVE':'RSI_CROSS_BELOW')
      : (above?'RSI_ABOVE':'RSI_BELOW');
    return {rule:{kind,side,indicatorPeriod,threshold},reason:''};
  }

  const macdDirection=text.match(/\bmacd\b.*?cross(?:es|ed|ing)?\s+(above|below)\s+(?:its\s+)?signal(?:\s+line)?\b/i);
  if(macdDirection){
    const params=text.match(/\bmacd\b[^\d]*(\d{1,3})\s*[,/]\s*(\d{1,3})\s*[,/]\s*(\d{1,3})/i);
    if(!params) return {rule:null,reason:'MACD crossover is stated but fast, slow and signal periods are not all explicit.'};
    const fastPeriod=Number(params[1]), slowPeriod=Number(params[2]), signalPeriod=Number(params[3]);
    if(fastPeriod<2 || fastPeriod>50 || slowPeriod<3 || slowPeriod>200 || fastPeriod>=slowPeriod || signalPeriod<2 || signalPeriod>50)
      return {rule:null,reason:'MACD periods are outside supported bounds or fast period is not below slow period.'};
    const direction=macdDirection[1].toLowerCase()==='above'?'LONG':'SHORT';
    const side=explicitSide(text,direction);
    if(!side) return {rule:null,reason:'The stated MACD crossover direction conflicts with the stated trade side.'};
    return {rule:{kind:direction==='LONG'?'MACD_CROSS_ABOVE':'MACD_CROSS_BELOW',side,fastPeriod,slowPeriod,signalPeriod},reason:''};
  }

  const structure=text.match(/\b(bullish|bearish)\s+(bos|break of structure|choch|change of character)\b|\b(bos_up|bos_down|choch_up|choch_down)\b/i);
  if(structure){
    const directionToken=(structure[1] || structure[3] || '').toLowerCase();
    const isChoch=/choch|change of character/.test((structure[2] || directionToken).toLowerCase());
    const isUp=directionToken==='bullish' || directionToken==='bos_up' || directionToken==='choch_up';
    const strength=text.match(/\b(?:swing|pivot)(?:\s+confirmation)?\s+strength\s*(?:of|=|:)?\s*(\d{1,2})\b/i);
    if(!strength) return {rule:null,reason:'BOS/CHoCH is stated without an explicit swing confirmation strength.'};
    const swingStrength=Number(strength[1]);
    if(swingStrength<2 || swingStrength>8) return {rule:null,reason:'Swing confirmation strength must be between 2 and 8 candles.'};
    const direction=isUp?'LONG':'SHORT';
    const side=explicitSide(text,direction);
    if(!side) return {rule:null,reason:'The stated BOS/CHoCH direction conflicts with the stated trade side.'};
    const kind: StrategyConditionKind = isChoch
      ? (isUp?'CHOCH_UP':'CHOCH_DOWN')
      : (isUp?'BOS_UP':'BOS_DOWN');
    return {rule:{kind,side,swingStrength},reason:''};
  }

  if(/\bclose(?:s)?\s+(above|below)\s+(?:the\s+)?previous\s+(high|low)\b/i.test(lower)){
    const match=lower.match(/\bclose(?:s)?\s+(above|below)\s+(?:the\s+)?previous\s+(high|low)\b/i)!;
    const isUp=match[1]==='above' && match[2]==='high';
    const isDown=match[1]==='below' && match[2]==='low';
    if(isUp || isDown) return {rule:{kind:isUp?'CLOSE_ABOVE_PREVIOUS_HIGH':'CLOSE_BELOW_PREVIOUS_LOW',side:isUp?'LONG':'SHORT'},reason:''};
    return {rule:null,reason:'The close/previous-level wording does not match a supported breakout condition.'};
  }
  if(/\bbullish engulfing\b/i.test(text)) return {rule:{kind:'BULLISH_ENGULFING',side:'LONG'},reason:''};
  if(/\bbearish engulfing\b/i.test(text)) return {rule:{kind:'BEARISH_ENGULFING',side:'SHORT'},reason:''};
  if(/\bbullish fair value gap\b/i.test(text)) return {rule:{kind:'BULLISH_FVG',side:'LONG'},reason:''};
  if(/\bbearish fair value gap\b/i.test(text)) return {rule:{kind:'BEARISH_FVG',side:'SHORT'},reason:''};

  return {rule:null,reason:'No exact supported structured rule pattern was recognized; keep this source line for manual review.'};
}

export function suggestStructuredStrategyRules(
  buckets: StrategySourceRuleBuckets,
  evidence: StrategySourceRuleEvidence[]
): StrategySourceRuleSuggestions {
  const entryConditions: StrategyCondition[]=[];
  const exitConditions: StrategyCondition[]=[];
  const ambiguities: StrategySourceRuleSuggestions['ambiguities']=[];
  const used=new Set<string>();

  const addBucket=(bucket:'entryRules'|'exitRules', output:StrategyCondition[])=>{
    for(const record of evidence){
      const rule=record.rule.trim();
      if(!buckets[bucket].some(item=>item.trim()===rule)) continue;
      const evidenceIndex=evidence.indexOf(record);
      const sourceEvidenceRef='source-evidence-'+(evidenceIndex+1);
      const identity=sourceEvidenceRef;
      if(used.has(identity)) continue;
      used.add(identity);
      const inOtherBucket=buckets[bucket==='entryRules'?'exitRules':'entryRules'].some(item=>item.trim()===rule);
      if(inOtherBucket){
        ambiguities.push({rule,locator:record.locator,reason:'This line was grouped as both entry and exit; choose its role manually.'});
        continue;
      }
      const parsed=parseRule(record.quote);
      if(!parsed.rule){
        ambiguities.push({rule,locator:record.locator,reason:parsed.reason});
        continue;
      }
      output.push({
        id:'source-'+(bucket==='entryRules'?'entry':'exit')+'-'+(evidenceIndex+1),
        ...parsed.rule,
        provenance:'SOURCE',
        sourceEvidenceRef
      } as StrategyCondition);
    }
  };
  addBucket('entryRules',entryConditions);
  addBucket('exitRules',exitConditions);
  return {entryConditions,exitConditions,ambiguities};
}
