// Read-only local warmup preflight. The publishing path is not invoked here.
import {prepareLocalWarmup,localWarmupOffer} from '../services/hybrid/v4-mac-warmup.mjs';
let prepared;
try{
 if(process.argv.length!==3)throw Error('Explicit stage runtime required');
 prepared=await prepareLocalWarmup(process.argv[2]);
 console.log(JSON.stringify({kind:'DARDO_V4_MAC_WARMUP_PLAN',...localWarmupOffer(prepared)},(_,v)=>typeof v==='bigint'?String(v):v));
}catch(e){
 console.error(JSON.stringify({kind:'DARDO_V4_MAC_WARMUP_PLAN_BLOCKED',reason:/^[A-Za-z0-9 :_-]{1,100}$/.test(e?.message??'')?e.message:'stage-or-rpc-unavailable',executionAuthorized:false}));
 process.exitCode=1;
}finally{prepared?.governor.close();}
