// Original locked Codespace custody. No migration, no key export, no implicit approval.
import {readFileSync,openSync,closeSync,fstatSync,constants} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {createInterface} from 'node:readline/promises';
import {prepareLocalWarmup,localWarmupOffer,runLocalWarmup,stageFence} from '../services/hybrid/v4-mac-warmup.mjs';
import {governanceKeys,checkGovernanceFunding,renewClaudiaGovernance} from '../services/hybrid/v4-mac-governance.mjs';
const req=(x,m)=>{if(!x)throw Error(m)};
const emit=(kind,v)=>console.log(JSON.stringify({kind,...v},(_,x)=>typeof x==='bigint'?String(x):x));
const consent='WARMUP_AND_RENEW_CLAUDIA_DEVNET_ONLY';
const abort=new AbortController();
for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>abort.abort());
let p,keys,material={};
function privateKey(role){
 const fd=openSync(join(homedir(),'.dardo-custody','dardo-'+role+'-keypair.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 let raw;
 try{
  const s=fstatSync(fd);req(s.isFile()&&s.uid===process.getuid()&&(s.mode&511)===384&&s.size>0&&s.size<=4096,'Private governance custody required');
  raw=readFileSync(fd);req(raw.length===s.size,'Governance key artifact changed');return JSON.parse(raw.toString('utf8'));
 }finally{raw?.fill(0);closeSync(fd);}
}
try{
 const mode=process.argv[2],root=process.env.DARDO_HYBRID_MULTIVENUE_HEALTH;
 req(process.platform==='linux'&&process.env.CODESPACES==='true'&&process.stdin.isTTY&&process.argv.length===3&&['--plan','--renew'].includes(mode),'Interactive Codespace governance required');
 stageFence(root);
 p=await prepareLocalWarmup(root);
 material.admin=privateKey('admin');material.risk=privateKey('risk');keys=governanceKeys(material);
 const funding=await checkGovernanceFunding(p,keys);
 emit('DARDO_V4_CODESPACE_GOVERNANCE_PLAN',{...localWarmupOffer(p),...funding,tradingEnabled:false,chainWrites:0});
 if(mode==='--renew'){
  const rl=createInterface({input:process.stdin,output:process.stdout});
  try{req(await rl.question('Devnet only: up to 100 oracle attempts / 8 minutes, one policy renewal; type '+consent+': ')===consent,'Governance consent declined');}finally{rl.close();}
  const receipt=await runLocalWarmup(p,{consent,signal:abort.signal,onActive:ctx=>renewClaudiaGovernance(ctx,keys)});
  emit('DARDO_V4_CODESPACE_GOVERNANCE_COMPLETE',{receipt,expiredTradingApprovalsPreserved:true,requiresTradingLeaseTransition:true,executionAuthorized:false});
 }
}catch(e){
 emit('DARDO_V4_CODESPACE_GOVERNANCE_BLOCKED',{reason:/^[A-Za-z0-9 :_-]{1,100}$/.test(e?.message??'')?e.message:'custody-or-rpc-unavailable',executionAuthorized:false});process.exitCode=1;
}finally{for(const value of Object.values(material))if(Array.isArray(value))value.fill(0);p?.governor.close();}
