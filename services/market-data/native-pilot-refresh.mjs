// Offline, observation-only repair of existing native chart history.
// Uses the existing shared credit governor, never a new RPC provider.
const req=(x,m)=>{if(!x)throw Error(m)};
export function boundedNativeRefreshGovernor(governor,{allowed,clock=Date.now,maxCalls=300,maxMillis=120000}={}){
 req(typeof governor?.take==="function"&&typeof allowed==="function"&&Number.isSafeInteger(maxCalls)&&maxCalls>0&&maxCalls<=300&&Number.isSafeInteger(maxMillis)&&maxMillis>0&&maxMillis<=120000,"Invalid refresh budget");
 const start=clock();let calls=0;
 const open=()=>calls<maxCalls&&clock()-start<maxMillis;
 return Object.freeze({open,remaining:()=>maxCalls-calls,take(method,params){
  if(!open()||!allowed(method))return "credit_budget";
  const deny=governor.take(method,params,4,8);
  if(!deny)calls++;
  return deny;
 },report:()=>({calls,maxCalls,elapsedMillis:Math.max(0,clock()-start),maxMillis})});
}
// Fair, bounded rounds. A successful source call commits its cursor atomically.
// A failed or non-advancing page is never retried in the same invocation.
export async function refreshNativeMarkets({source,store,mints,budget,maxRounds=12}){
 req(Array.isArray(mints)&&mints.length===3&&new Set(mints).size===3&&mints.every(m=>typeof m==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(m)),"Invalid native refresh scope");
 req(Number.isSafeInteger(maxRounds)&&maxRounds>=1&&maxRounds<=12,"Invalid maintenance rounds");
 const rows=mints.map(mint=>{const before=store.snapshot(mint,"5m");return {mint,beforeCandles:before?.candles.length??0,afterCandles:before?.candles.length??0,sync:null,backfill:null,syncPages:0,historyPages:0,events:0,phase:store.market(mint)?"sync":"done",reason:store.market(mint)?null:"market-not-indexed"};});
 const cursor=(mint,phase)=>JSON.stringify(store.get(`${phase==="sync"?"sync":"backfill"}:${mint}`)??null);
 for(let round=0;round<maxRounds;round++){
  if(!rows.some(r=>r.phase!=="done"))break;
  for(const row of rows){
   if(row.phase==="done")continue;
   if(!budget.open()||budget.remaining()<45){row.reason="maintenance-budget";row.phase="done";continue;}
   const phase=row.phase,before=cursor(row.mint,phase);
   try{
    const result=phase==="sync"?await source.sync(row.mint):await source.backfill(row.mint);
    if(!result){row.reason=phase==="sync"?"sync-unavailable":"history-not-available";row.phase="done";continue;}
    row[phase==="sync"?"sync":"backfill"]=result;
    row[phase==="sync"?"syncPages":"historyPages"]++;
    row.events+=result.events??0;
    if(phase==="sync"&&result.caughtUp===true){row.phase="backfill";continue;}
    if(phase==="backfill"&&result.finished===true){row.phase="done";row.reason="reviewed-history-end";continue;}
    if(cursor(row.mint,phase)===before){row.phase="done";row.reason="cursor-not-advanced";}
   }catch(error){const reason=String(error?.message??"");row.reason=/^[a-z0-9_-]{1,100}$/.test(reason)?reason:"native-refresh-unavailable";row.phase="done";}
  }
 }
 for(const row of rows){
  if(row.phase!=="done")row.reason="maintenance-round-limit";
  const after=store.snapshot(row.mint,"5m");
  row.afterCandles=after?.candles.length??0;
  row.coverage=after?.coverage??null;
  const state=store.get(`sync:${row.mint}`),history=store.get(`backfill:${row.mint}`);
  row.progress={headPending:Boolean(state?.flight),historyDone:history?.done===true};
 }
 return {rows,budget:budget.report(),executionAuthorized:false};
}

// The SDK supplies DEFAULT_MINT even for an empty operator list. Maintenance
// has no execution consumers and must not inherit that implicit default.
export function nativeWorkerExecutionMints(mode,value,resolve){
 if(mode!=="native-refresh")return resolve(value);
 req(!value,"native-refresh-execution-configured");
 return [];
}
export function assertNativeRefreshScope({env,partialCandidate,browseSeeds,configured,governor}){
 req(partialCandidate&&env.DARDO_V4_READONLY_DATA==="1"&&!env.DARDO_HYBRID_EXECUTION&&!env.DARDO_V4_FINITE_PILOT&&!env.DARDO_V4_PILOT_CACHE_ONLY,"invalid-native-refresh-scope");
 req(env.DARDO_NATIVE_REFRESH_LOCKED==="1","native-refresh-lock-required");
 req(!env.DARDO_EXECUTION_MINTS&&configured.size===0,"native-refresh-execution-configured");
 req(Array.isArray(browseSeeds)&&browseSeeds.length===3&&new Set(browseSeeds).size===3,"native-refresh-mint-scope");
 req(governor&&typeof governor.take==="function","native-refresh-budget-unconfigured");
}
