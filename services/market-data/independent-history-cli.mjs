// Native, read-only historical evidence. Public pool addresses are hints only.
// No generated observations, pricing approval or execution authority.
import {mkdirSync,mkdtempSync,writeFileSync,appendFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {PublicKey} from "@solana/web3.js";
import {configuredGovernor} from "./governor.mjs";
import {mainnetRead,compatibility} from "./source.mjs";
import {AMM,WSOL,TOKEN,TOKEN_2022,canonicalPool} from "../live/pumpswap.mjs";
import {assert} from "./wire.mjs";
const CLMM=new PublicKey("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
const loader=new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const tag=createHash("sha256").update("account:PoolState").digest().subarray(0,8);
const targets=[
  {mint:"5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",secondary:"DeNFmyYsMPyAcZx4NChYaU68zcqBQZuntQHwEyBrFE7f"},
  {mint:"2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",secondary:"Cn3A8CjrTqbAZ9drYkE2KBkCdnorSNdCg4rrmjtWqF4j"}
];
const env=process.env,finalized={commitment:"finalized"},emit=(kind,x)=>console.log(JSON.stringify({kind,...x}));
let governor,calls=0,phase="configuration";
const limit=Number(env.DARDO_HISTORY_PER_POOL??"32");
const ceiling=180;
function data(raw,owner){assert(raw&&!raw.executable&&raw.owner===String(owner)&&raw.data?.[1]==="base64","wrong-account-owner");return Buffer.from(raw.data[0],"base64");}
function key(d,o){return new PublicKey(d.subarray(o,o+32));}
async function clmmRevision(rpc){
  const pd=PublicKey.findProgramAddressSync([CLMM.toBuffer()],loader)[0];
  const header=await rpc("getMultipleAccounts",[[String(CLMM),String(pd)],{...finalized,encoding:"base64",dataSlice:{offset:0,length:45}}],1);
  const [exec,raw]=header.value,d=data(raw,loader);
  assert(exec?.executable&&exec.owner===String(loader)&&exec.data?.[1]==="base64","invalid-clmm-program");
  const e=Buffer.from(exec.data[0],"base64");
  assert(e.length===36&&e.readUInt32LE(0)===2&&key(e,4).equals(pd)&&d.length===45&&d.readUInt32LE(0)===3,"invalid-clmm-programdata");
  const slot=Number(d.readBigUInt64LE(4));assert(Number.isSafeInteger(slot)&&slot<=header.context.slot&&d[12]<=1,"invalid-clmm-deployment");
  return {program:String(CLMM),programData:String(pd),slot,authority:d[12]===1?String(key(d,13)):null,header:d.toString("hex"),context:header.context.slot};
}
async function inspectTarget(rpc,t){
  const mint=new PublicKey(t.mint),secondary=new PublicKey(t.secondary);
  const m=await rpc("getAccountInfo",[t.mint,{...finalized,encoding:"base64"}],1);
  const program=new PublicKey(m.value.owner);assert(program.equals(TOKEN)||program.equals(TOKEN_2022),"wrong-mint-program");
  const md=data(m.value,program);assert(md.length>=82&&md[45]===1&&md[44]<=9,"invalid-mint");
  const primary=canonicalPool(mint,program);
  const a=await rpc("getMultipleAccounts",[[String(primary.pool),String(secondary)],{...finalized,encoding:"base64",minContextSlot:m.context.slot}],1);
  const p=data(a.value[0],AMM),q=data(a.value[1],CLMM);
  assert(p.length>=203&&key(p,43).equals(mint)&&key(p,75).equals(WSOL)&&key(p,139).equals(primary.baseVault)&&key(p,171).equals(primary.quoteVault),"pump-pool-identity");
  assert(q.length>=273&&q.subarray(0,8).equals(tag),"clmm-prefix");
  const mint0=key(q,73),mint1=key(q,105),vault0=key(q,137),vault1=key(q,169);
  const reverse=mint0.equals(WSOL);
  assert(reverse?mint1.equals(mint):mint0.equals(mint)&&mint1.equals(WSOL),"clmm-pair-mismatch");
  assert(q[233]===(reverse?9:md[44])&&q[234]===(reverse?md[44]:9),"clmm-decimals");
  const [derived,bump]=PublicKey.findProgramAddressSync([Buffer.from("pool"),key(q,9).toBuffer(),mint0.toBuffer(),mint1.toBuffer()],CLMM);
  assert(derived.equals(secondary)&&q[8]===bump,"unsupported-clmm-pda");
  const vs=[primary.baseVault,primary.quoteVault,reverse?vault1:vault0,reverse?vault0:vault1];
  assert(new Set(vs.map(String)).size===4,"shared-vault");
  const vaults=await rpc("getMultipleAccounts",[vs.map(String),{...finalized,encoding:"base64",minContextSlot:a.context.slot}],1);
  const amounts=vaults.value.map((raw,i)=>{
    const base=i%2===0,d=data(raw,base?program:TOKEN);
    const owner=i<2?primary.pool:secondary;
    assert(d.length>=165&&key(d,0).equals(base?mint:WSOL)&&key(d,32).equals(owner)&&d[108]===1,"vault-identity");
    return d.readBigUInt64LE(64).toString();
  });
  return {mint:t.mint,decimals:md[44],tokenProgram:String(program),context:vaults.context.slot,
    pools:[{program:String(AMM),pool:String(primary.pool),baseVault:String(vs[0]),quoteVault:String(vs[1]),grossBase:amounts[0],grossQuote:amounts[1]},
      {program:String(CLMM),pool:String(secondary),baseVault:String(vs[2]),quoteVault:String(vs[3]),grossBase:amounts[2],grossQuote:amounts[3]}],
    poolHeaders:[p.toString("base64"),q.toString("base64")]};
}
try{
  assert(Number.isInteger(limit)&&limit>=4&&limit<=32&&env.HELIUS_API_KEY&&env.DARDO_HELIUS_BUDGET_DB,"history-configuration");
  governor=configuredGovernor();assert(governor,"developer-mainnet-unconfigured");
  const read=mainnetRead(env.HELIUS_API_KEY,{take(method,params,priority){
    if(calls>=ceiling)return "credit_budget";
    const denied=governor.take(method,params,priority);if(!denied)calls++;return denied;
  }});
  const rpc=async(method,params=[],priority=2)=>{
    try{return await read(method,params,priority);}
    catch(e){
      // Only public addresses/signatures and numeric RPC codes; never print
      // provider URL, raw error object, credentials or request headers.
      emit("RPC_READ_BLOCKED",{phase,method,rpcCode:Number.isSafeInteger(e.rpcCode)?e.rpcCode:null,
        address:typeof params[0]==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,88}$/.test(params[0])?params[0]:null,
        minContextSlot:params[1]?.minContextSlot??null,dataSlice:params[1]?.dataSlice??null,
        reason:String(e.message).slice(0,80)});
      throw e;
    }
  };
  phase="genesis";await rpc("getGenesisHash",[],1);
  phase="pump-fingerprint-before";const before=await compatibility(rpc).fingerprint();
  phase="clmm-header-before";const clmm=await clmmRevision(rpc);
  emit("HISTORY_REVISIONS",{pump:before.revisions,clmm,executionAuthorized:false});
  mkdirSync(".dardo-data",{recursive:true});
  const dir=mkdtempSync(".dardo-data/independent-history-");
  const rows=[];
  for(const target of targets){
    let identity;
    phase="pair-identity:"+target.mint;
    try{identity=await inspectTarget(rpc,target);}catch(e){emit("PAIR_BLOCKED",{mint:target.mint,reason:String(e.message).slice(0,80)});continue;}
    writeFileSync(join(dir,target.mint+".json"),JSON.stringify(identity));
    for(const pool of identity.pools){
      phase="signature-page:"+pool.pool;
      const list=await rpc("getSignaturesForAddress",[pool.pool,{...finalized,limit}],2);
      assert(Array.isArray(list)&&list.length<=limit,"invalid-signature-page");
      let kept=0,missing=0,minTime=null,maxTime=null;
      for(const row of list){
        if(row.err)continue;
        phase="receipt:"+pool.pool;
        const tx=await rpc("getTransaction",[row.signature,{...finalized,encoding:"json",maxSupportedTransactionVersion:1}],2);
        if(!tx||tx.meta?.err!==null||tx.transaction?.signatures?.[0]!==row.signature||
            tx.slot!==row.slot||!Number.isSafeInteger(tx.blockTime)){missing++;continue;}
        const keys=[...tx.transaction.message.accountKeys,...(tx.meta.loadedAddresses?.writable??[]),...(tx.meta.loadedAddresses?.readonly??[])];
        if(!keys.includes(pool.pool)||!keys.includes(pool.program)||!keys.includes(pool.baseVault)||!keys.includes(pool.quoteVault)){missing++;continue;}
        appendFileSync(join(dir,pool.pool+".ndjson"),JSON.stringify({signature:row.signature,tx})+"\n");
        kept++;minTime=minTime===null?tx.blockTime:Math.min(minTime,tx.blockTime);maxTime=maxTime===null?tx.blockTime:Math.max(maxTime,tx.blockTime);
      }
      rows.push({mint:target.mint,program:pool.program,pool:pool.pool,listed:list.length,kept,missing,minTime,maxTime,grossQuote:pool.grossQuote});
    }
  }
  phase="pump-fingerprint-after";const after=await compatibility(rpc).fingerprint();
  phase="clmm-header-after";const endClmm=await clmmRevision(rpc);
  assert(JSON.stringify(before.revisions)===JSON.stringify(after.revisions)&&clmm.header===endClmm.header,"source-revision-changed");
  const summary={directory:dir,rows,pumpRevisions:before.revisions,clmmHeader:clmm,completeHistory:false,
    synchronizedMarks:false,pricingApproved:false,executionAuthorized:false};
  writeFileSync(join(dir,"summary.json"),JSON.stringify(summary,null,2));
  emit("NATIVE_INDEPENDENT_HISTORY",summary);
}catch(e){emit("HISTORY_BLOCKED",{phase,reason:String(e.message).slice(0,80),rpcCode:Number.isSafeInteger(e.rpcCode)?e.rpcCode:null,executionAuthorized:false});process.exitCode=1;}
finally{if(governor){emit("USAGE_ESTIMATE",{calls,remaining:governor.status().remaining});governor.close();}}
