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
export async function refreshNativeMarkets({source,store,mints,budget}){
 req(Array.isArray(mints)&&mints.length===3&&new Set(mints).size===3&&mints.every(m=>typeof m==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(m)),"Invalid native refresh scope");
 const rows=[];
 for(const mint of mints){
  const before=store.snapshot(mint,"5m");
  const row={mint,beforeCandles:before?.candles.length??0,afterCandles:before?.candles.length??0,sync:null,backfill:null,reason:null};
  rows.push(row);
  if(!budget.open()||budget.remaining()<45){row.reason="maintenance-budget";continue;}
  // No discovery, no arbitrary address, no historical decoder expansion.
  if(!store.market(mint)){row.reason="market-not-indexed";continue;}
  try{
   row.sync=await source.sync(mint);
   if(row.sync?.caughtUp&&budget.open()&&budget.remaining()>=45)row.backfill=await source.backfill(mint)??null;
  }catch(error){const reason=String(error?.message??"");row.reason=/^[a-z0-9_-]{1,100}$/.test(reason)?reason:"native-refresh-unavailable";}
  const after=store.snapshot(mint,"5m");
  row.afterCandles=after?.candles.length??0;
  row.coverage=after?.coverage??null;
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
