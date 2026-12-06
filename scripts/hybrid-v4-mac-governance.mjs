// Explicit local governance entry point. No owner trading or lease renewal.
import {readFileSync} from 'node:fs';
import {prepareLocalWarmup,localWarmupOffer,runLocalWarmup} from '../services/hybrid/v4-mac-warmup.mjs';
import {governanceKeys,checkGovernanceFunding,renewClaudiaGovernance,reconcileMacGovernance} from '../services/hybrid/v4-mac-governance.mjs';
const req=(x,m)=>{if(!x)throw Error(m)};
const emit=(kind,v)=>console.log(JSON.stringify({kind,...v},(_,x)=>typeof x==='bigint'?String(x):x));
let prepared,material,raw;
const abort=new AbortController();
for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>abort.abort());
try{
 const [root,mode,consent]=process.argv.slice(2);
 req(root&&((mode==='--plan'||mode==='--reconcile')&&process.argv.length===4||mode==='--renew'&&process.argv.length===5&&consent==='WARMUP_AND_RENEW_CLAUDIA_DEVNET_ONLY'),'Explicit local governance mode required');
 if(mode==='--reconcile'){
  const r=await reconcileMacGovernance(root);req(r.state==='finalized','Governance receipt unresolved; reconcile only');
 }else{
  req(!process.stdin.isTTY,'Governance material must arrive via private pipe');
  raw=readFileSync(0);
  req(raw.length>0&&raw.length<=8192,'Invalid governance material length');
  material=JSON.parse(raw.toString('utf8'));raw.fill(0);
  const keys=governanceKeys(material);material=null;
  prepared=await prepareLocalWarmup(root);
  const funding=await checkGovernanceFunding(prepared,keys);
  emit('DARDO_V4_MAC_GOVERNANCE_PLAN',{...localWarmupOffer(prepared),...funding,governanceKeysVerified:true,tradingEnabled:false,chainWrites:0});
  if(mode==='--renew'){
   const receipt=await runLocalWarmup(prepared,{consent,signal:abort.signal,onActive:ctx=>renewClaudiaGovernance(ctx,keys)});
   emit('DARDO_V4_MAC_GOVERNANCE_COMPLETE',{receipt,expiredTradingApprovalsPreserved:true,requiresTradingLeaseTransition:true,executionAuthorized:false});
  }
 }
}catch(e){
 // No stack, key material, wire, or arbitrary provider response.
 emit('DARDO_V4_MAC_GOVERNANCE_BLOCKED',{reason:/^[A-Za-z0-9 :_-]{1,100}$/.test(e?.message??'')?e.message:'stage-key-or-rpc-unavailable',executionAuthorized:false});
 process.exitCode=1;
}finally{
 raw?.fill(0);if(material&&typeof material==='object')for(const x of Object.values(material))if(Array.isArray(x))x.fill(0);
 prepared?.governor.close();
}
