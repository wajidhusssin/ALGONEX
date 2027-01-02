export type BrokerSyncStream = 'HEARTBEAT' | 'ACCOUNT' | 'POSITIONS' | 'ORDERS' | 'SYMBOLS';
export interface BrokerSyncHealthSample {
  provider: 'MT5' | 'CTRADER';
  canonicalAccountRef: string;
  stream: BrokerSyncStream;
  observedAtUtc: string;
  latencyMs: number | null;
  recordCount: number | null;
}
export type BrokerSyncHealthAnomalyCode =
  | 'INVALID_SAMPLE' | 'DUPLICATE_SAMPLE' | 'FUTURE_SAMPLE' | 'STALE_STREAM'
  | 'SYNC_GAP' | 'LATENCY_SPIKE' | 'RECORD_COUNT_DROP' | 'RECORD_COUNT_SURGE';
export interface BrokerSyncHealthOptions {
  nowMs?: number;
  expectedIntervalMs?: number;
  staleAfterMs?: number;
  gapMultiplier?: number;
  maxLatencyMs?: number;
  countChangePercent?: number;
  maxSamples?: number;
}
const parseUtc=(value:unknown):number|null=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return null;
  const ms=Date.parse(value);
  return Number.isFinite(ms)&&new Date(ms).toISOString()===value?ms:null;
};
const percentile=(values:number[],fraction:number):number|null=>{
  if(!values.length)return null;
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.ceil(fraction*sorted.length)-1]??null;
};
/** Analyze caller-supplied broker sync telemetry. This function is deterministic and never persists or repairs data. */
export function analyzeBrokerSyncHealth(samples:BrokerSyncHealthSample[],options:BrokerSyncHealthOptions={}){
  const nowMs=options.nowMs??Date.now(),expected=options.expectedIntervalMs??60000,staleAfter=options.staleAfterMs??300000;
  const gapMultiplier=options.gapMultiplier??3,maxLatency=options.maxLatencyMs??5000,countChange=options.countChangePercent??50,maxSamples=options.maxSamples??5000;
  const invalidOptions=!Number.isSafeInteger(nowMs)||nowMs<=0||!Number.isFinite(expected)||expected<=0||
    !Number.isFinite(staleAfter)||staleAfter<expected||!Number.isFinite(gapMultiplier)||gapMultiplier<2||
    !Number.isFinite(maxLatency)||maxLatency<=0||!Number.isFinite(countChange)||countChange<=0||countChange>10000||
    !Number.isSafeInteger(maxSamples)||maxSamples<1||maxSamples>10000;
  const invalid=(message:string)=>({status:'INVALID_INPUT' as const,message,streams:[],anomalies:[],sampleCount:0,readOnly:true as const,persistenceEnabled:false as const,executionEnabled:false as const,tradingReady:false as const});
  if(invalidOptions||!Array.isArray(samples)||samples.length>maxSamples)return invalid('Valid bounded broker telemetry samples and analysis thresholds are required.');
  const anomalies:Array<{code:BrokerSyncHealthAnomalyCode;severity:'WARNING'|'ERROR';provider:string|null;accountRef:string|null;stream:string|null;observedAtUtc:string|null;message:string}>=[];
  const add=(code:BrokerSyncHealthAnomalyCode,severity:'WARNING'|'ERROR',sample:BrokerSyncHealthSample|null,message:string)=>
    anomalies.push({code,severity,provider:sample?.provider??null,accountRef:sample?.canonicalAccountRef??null,stream:sample?.stream??null,observedAtUtc:sample?.observedAtUtc??null,message});
  const valid:Array<{sample:BrokerSyncHealthSample;time:number}>=[];
  for(const sample of samples){
    if(!sample||!['MT5','CTRADER'].includes(sample.provider)||typeof sample.canonicalAccountRef!=='string'||
      !/^[A-Za-z0-9_-]{1,128}$/.test(sample.canonicalAccountRef)||!['HEARTBEAT','ACCOUNT','POSITIONS','ORDERS','SYMBOLS'].includes(sample.stream)||
      !Number.isSafeInteger(sample.latencyMs)&&sample.latencyMs!==null||sample.latencyMs!==null&&sample.latencyMs<0||
      !Number.isSafeInteger(sample.recordCount)&&sample.recordCount!==null||sample.recordCount!==null&&sample.recordCount<0){
      add('INVALID_SAMPLE','ERROR',sample??null,'A broker telemetry sample has invalid identity or metric values.');continue;
    }
    const time=parseUtc(sample.observedAtUtc);
    if(time===null){add('INVALID_SAMPLE','ERROR',sample,'A sample timestamp is missing or not canonical UTC.');continue;}
    if(time>nowMs+30000){add('FUTURE_SAMPLE','ERROR',sample,'A sample timestamp is unexpectedly in the future.');continue;}
    valid.push({sample,time});
  }
  const groups=new Map<string,typeof valid>();
  for(const item of valid){
    const key=[item.sample.provider,item.sample.canonicalAccountRef,item.sample.stream].join(':');
    const group=groups.get(key)??[];group.push(item);groups.set(key,group);
  }
  const streams=[];
  for(const [key,group] of groups){
    group.sort((a,b)=>a.time-b.time);
    const unique=group.filter((item,index)=>{
      if(index>0&&item.time===group[index-1].time){add('DUPLICATE_SAMPLE','WARNING',item.sample,'Multiple samples share the same stream timestamp.');return false;}
      return true;
    });
    if(!unique.length)continue;
    const latest=unique[unique.length-1]!;
    const age=latest?Math.max(0,nowMs-latest.time):null;
    if(age!==null&&age>staleAfter)add('STALE_STREAM','WARNING',latest.sample,'The latest stream sample exceeds the stale-data threshold.');
    const gaps:number[]=[];
    for(let i=1;i<unique.length;i++){
      const gap=unique[i].time-unique[i-1].time;
      gaps.push(gap);
      if(gap>expected*gapMultiplier)add('SYNC_GAP','WARNING',unique[i].sample,'A synchronization interval exceeds the configured gap threshold.');
    }
    const latencies=unique.map(x=>x.sample.latencyMs).filter((x):x is number=>x!==null);
    for(const item of unique)if(item.sample.latencyMs!==null&&item.sample.latencyMs>maxLatency)
      add('LATENCY_SPIKE','WARNING',item.sample,'Observed synchronization latency exceeds the configured threshold.');
    const counts=unique.map(x=>x.sample.recordCount).filter((x):x is number=>x!==null);
    for(let i=1;i<unique.length;i++){
      const before=unique[i-1].sample.recordCount,after=unique[i].sample.recordCount;
      if(before===null||after===null||before===0)continue;
      const change=(after-before)/before*100;
      if(change<=-countChange)add('RECORD_COUNT_DROP','WARNING',unique[i].sample,'The synchronized record count dropped beyond the configured percentage.');
      if(change>=countChange)add('RECORD_COUNT_SURGE','WARNING',unique[i].sample,'The synchronized record count increased beyond the configured percentage.');
    }
    streams.push({
      provider:latest.sample.provider,canonicalAccountRef:latest.sample.canonicalAccountRef,stream:latest.sample.stream,
      sampleCount:unique.length,firstObservedAtUtc:new Date(unique[0]!.time).toISOString(),latestObservedAtUtc:new Date(latest.time).toISOString(),
      ageMs:age,stale:age!==null&&age>staleAfter,averageLatencyMs:latencies.length?latencies.reduce((a,b)=>a+b,0)/latencies.length:null,
      p95LatencyMs:percentile(latencies,0.95),maxLatencyMs:latencies.length?Math.max(...latencies):null,
      averageIntervalMs:gaps.length?gaps.reduce((a,b)=>a+b,0)/gaps.length:null,maxGapMs:gaps.length?Math.max(...gaps):null,
      latestRecordCount:latest.sample.recordCount
    });
  }
  streams.sort((a,b)=>a.provider.localeCompare(b.provider)||a.canonicalAccountRef.localeCompare(b.canonicalAccountRef)||a.stream.localeCompare(b.stream));
  const errors=anomalies.filter(x=>x.severity==='ERROR').length,warnings=anomalies.length-errors;
  return {status:errors?'INVALID' as const:warnings?'DEGRADED' as const:'HEALTHY' as const,sampleCount:samples.length,validSampleCount:valid.length,
    streams,anomalies:anomalies.slice(0,500),anomaliesTruncated:anomalies.length>500,errorCount:errors,warningCount:warnings,
    thresholds:{expectedIntervalMs:expected,staleAfterMs:staleAfter,gapThresholdMs:expected*gapMultiplier,maxLatencyMs:maxLatency,countChangePercent:countChange},
    readOnly:true as const,persistenceEnabled:false as const,executionEnabled:false as const,tradingReady:false as const};
}
