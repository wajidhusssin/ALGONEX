export type BrokerDataProvider = 'MT5' | 'CTRADER';
export type BrokerSyncIssueCode =
  | 'INVALID_INPUT' | 'ACCOUNT_SCOPE_MISMATCH' | 'SNAPSHOT_TIME_INVALID' | 'SNAPSHOT_TIME_SKEW'
  | 'DUPLICATE_IDENTITY' | 'MISSING_ON_MIRROR' | 'EXTRA_ON_MIRROR' | 'FIELD_MISMATCH'
  | 'ROW_TIMESTAMP_INVALID' | 'ROW_STALE' | 'ROW_FROM_FUTURE' | 'ROW_LIMIT_EXCEEDED';
export interface BrokerSyncRecord {
  kind: 'POSITION' | 'ORDER' | 'SYMBOL';
  identity: string;
  values: Record<string, unknown>;
  updatedAtUtc: string;
}
export interface BrokerSyncSnapshot {
  provider: BrokerDataProvider;
  canonicalAccountRef: string;
  capturedAtUtc: string;
  records: BrokerSyncRecord[];
}
export interface BrokerSyncIssue {
  code: BrokerSyncIssueCode;
  severity: 'WARNING' | 'ERROR';
  kind: string;
  identity: string | null;
  field?: string;
  message: string;
}
const timestamp = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(value)) return null;
  const ms=Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString()===value ? ms : null;
};
const stable = (value: unknown): string => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '['+value.map(stable).join(',')+']';
  if (value && typeof value==='object') return '{'+Object.keys(value as object).sort().map(k=>JSON.stringify(k)+':'+stable((value as any)[k])).join(',')+'}';
  return 'undefined';
};
const numericPair = (a: unknown,b: unknown): a is number => typeof a==='number' && Number.isFinite(a) && typeof b==='number' && Number.isFinite(b);

/** Compare normalized, read-only MT5/cTrader views. The caller must map broker account IDs to the same owner-authorized canonical reference. */
export function reconcileBrokerDataSnapshots(input: {
  left: BrokerSyncSnapshot;
  right: BrokerSyncSnapshot;
  nowMs?: number;
  maxRows?: number;
  maxSnapshotSkewMs?: number;
  staleAfterMs?: number;
  numericTolerance?: number;
}) {
  const maxRows=input.maxRows ?? 2000;
  const nowMs=input.nowMs ?? Date.now();
  const skewLimit=input.maxSnapshotSkewMs ?? 120000;
  const staleAfter=input.staleAfterMs ?? 300000;
  const tolerance=input.numericTolerance ?? 1e-8;
  const issues: BrokerSyncIssue[]=[];
  const add=(code:BrokerSyncIssueCode,severity:'WARNING'|'ERROR',kind:string,identity:string|null,message:string,field?:string)=>
    issues.push({code,severity,kind,identity,message,...(field?{field}:{})});
  const invalid=(message:string)=>({
    status:'INVALID_INPUT' as const,issues:[{code:'INVALID_INPUT' as const,severity:'ERROR' as const,kind:'SNAPSHOT',identity:null,message}],
    comparedRecords:0,matchedRecords:0,missingOnMirror:0,extraOnMirror:0,mismatchedFields:0,
    readOnly:true as const,reconciliationApplied:false as const,tradingReady:false as const,executionEnabled:false as const
  });
  const {left,right}=input;
  if (!left || !right || left.provider===right.provider || !['MT5','CTRADER'].includes(left.provider) ||
      !['MT5','CTRADER'].includes(right.provider) || !left.canonicalAccountRef ||
      left.canonicalAccountRef!==right.canonicalAccountRef ||
      !Array.isArray(left.records) || !Array.isArray(right.records) ||
      !Number.isSafeInteger(nowMs) || nowMs<=0 || !Number.isSafeInteger(maxRows) || maxRows<1 || maxRows>10000 ||
      !Number.isFinite(skewLimit) || skewLimit<0 || !Number.isFinite(staleAfter) || staleAfter<0 ||
      !Number.isFinite(tolerance) || tolerance<0) return invalid('Two different broker snapshots, a shared authorized account reference and valid bounds are required.');
  if (left.records.length>maxRows || right.records.length>maxRows) {
    add('ROW_LIMIT_EXCEEDED','ERROR','SNAPSHOT',null,'A broker snapshot exceeds the configured reconciliation row limit.');
    return {status:'INVALID' as const,issues,comparedRecords:0,matchedRecords:0,missingOnMirror:0,extraOnMirror:0,mismatchedFields:0,readOnly:true as const,reconciliationApplied:false as const,tradingReady:false as const,executionEnabled:false as const};
  }
  const leftTime=timestamp(left.capturedAtUtc),rightTime=timestamp(right.capturedAtUtc);
  if(leftTime===null||rightTime===null) add('SNAPSHOT_TIME_INVALID','ERROR','SNAPSHOT',null,'A snapshot capture timestamp is missing or invalid.');
  else if(Math.abs(leftTime-rightTime)>skewLimit) add('SNAPSHOT_TIME_SKEW','WARNING','SNAPSHOT',null,'Broker snapshots were captured too far apart for a reliable point-in-time comparison.');
  const index=(snapshot:BrokerSyncSnapshot)=>{
    const map=new Map<string,BrokerSyncRecord>();
    for(const row of snapshot.records){
      if(!row || !['POSITION','ORDER','SYMBOL'].includes(row.kind) || typeof row.identity!=='string' || !row.identity.trim() || !row.values || typeof row.values!=='object' || Array.isArray(row.values)){
        add('INVALID_INPUT','ERROR','ROW',null,'A broker row has an invalid kind, identity or values object.');
        continue;
      }
      const key=row.kind+':'+row.identity;
      if(map.has(key)){add('DUPLICATE_IDENTITY','ERROR',row.kind,row.identity,'A broker snapshot contains duplicate entity identities.');continue;}
      map.set(key,row);
      const updated=timestamp(row.updatedAtUtc);
      if(updated===null) add('ROW_TIMESTAMP_INVALID','ERROR',row.kind,row.identity,'A broker row timestamp is missing or invalid.');
      else if(updated>nowMs+30000) add('ROW_FROM_FUTURE','ERROR',row.kind,row.identity,'A broker row timestamp is unexpectedly in the future.');
      else if(nowMs-updated>staleAfter) add('ROW_STALE','WARNING',row.kind,row.identity,'A broker row is older than the configured freshness threshold.');
    }
    return map;
  };
  const leftMap=index(left),rightMap=index(right);
  let matched=0,missing=0,extra=0,mismatched=0;
  for(const [key,row] of leftMap){
    const mirror=rightMap.get(key);
    if(!mirror){missing++;add('MISSING_ON_MIRROR','WARNING',row.kind,row.identity,`Entity exists on ${left.provider} but is absent from ${right.provider}.`);continue;}
    matched++;
    const fields=[...new Set([...Object.keys(row.values),...Object.keys(mirror.values)])].sort();
    for(const field of fields){
      const a=row.values[field],b=mirror.values[field];
      if(numericPair(a,b)){
        if(Math.abs(a-b)>tolerance*Math.max(1,Math.abs(a),Math.abs(b))){mismatched++;add('FIELD_MISMATCH','WARNING',row.kind,row.identity,'A normalized numeric field differs between broker snapshots.',field);}
      }else if(stable(a)!==stable(b)){
        mismatched++;add('FIELD_MISMATCH','WARNING',row.kind,row.identity,'A normalized field differs between broker snapshots.',field);
      }
    }
  }
  for(const [key,row] of rightMap) if(!leftMap.has(key)){extra++;add('EXTRA_ON_MIRROR','WARNING',row.kind,row.identity,`Entity exists on ${right.provider} but is absent from ${left.provider}.`);}
  const errors=issues.filter(x=>x.severity==='ERROR').length;
  const warnings=issues.length-errors;
  return {
    status:errors?'INVALID' as const:warnings?'DIVERGENT' as const:'CONSISTENT' as const,
    leftProvider:left.provider,rightProvider:right.provider,canonicalAccountRef:left.canonicalAccountRef,
    comparedRecords:leftMap.size+rightMap.size,matchedRecords:matched,missingOnMirror:missing,extraOnMirror:extra,mismatchedFields:mismatched,
    errorCount:errors,warningCount:warnings,issues:issues.slice(0,500),issuesTruncated:issues.length>500,
    readOnly:true as const,reconciliationApplied:false as const,tradingReady:false as const,executionEnabled:false as const
  };
}
