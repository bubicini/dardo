// Bounded, read-only release evidence. Reuses the three native candidates
// identified in Gate6E, no census or CLMM scan. Never authorizes execution.
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {PublicKey} from "@solana/web3.js";
import {configuredGovernor} from "./governor.mjs";
import {compatibility,mainnetRead,sourceEngine} from "./source.mjs";
import {storeAt} from "./store.mjs";
import {assert,TROLL,decodeSwaps} from "./wire.mjs";
import {canonicalPool,observe,TOKEN,TOKEN_2022} from "../live/pumpswap.mjs";
import {helius,requireCluster} from "../live/runtime.mjs";
import {APPROVED} from "../deploy/manifest.mjs";
import {marketIdentity} from "../../packages/sdk/market.ts";
import {marketAccounts,dardoInstructions,lpAddress,profitPolicyAddress} from "../../packages/sdk/instructions.ts";
import {program,programData,verifyDeployment,sha256} from "../deploy/gate5e-rehearsal.mjs";
const candidates=[TROLL,"DLGRpmkMGr7J4KD1xR5x2XjaGeQH64PLFQkyxNNSpump","F5tfztTnE4sYsMhZT5KrFpWvHmYSfJZoRjCuxKPbpump","8oosbx7jJrZxm5m4ThKhBpvwwG4QpoAe6i4GiG19pump"];
const emit=(kind,x)=>console.log(JSON.stringify({kind,...x},(_,v)=>typeof v==="bigint"?String(v):v));
const safe=e=>/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"review-check-failed";
let governor,store,calls=0,credits=0;
try{
 governor=configuredGovernor();assert(governor&&process.env.HELIUS_API_KEY,"developer-mainnet-unconfigured");
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){
  const cost=method==="getTransactionsForAddress"?100:1;
  if(calls>=180||credits+cost>900)return "credit_budget";
  const denied=governor.take(method,params,priority);if(!denied){calls++;credits+=cost;}return denied;
 }});
 await rpc("getGenesisHash",[],1);
 const pins=JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8"));
 const guard=compatibility(rpc,pins),before=await guard.check();
 store=storeAt(":memory:");
 const engine=sourceEngine(rpc,store,guard,()=>{},{oldestLookup:true});
 mkdirSync(".dardo-data",{recursive:true});
 const dir=mkdtempSync(".dardo-data/gate6g-evidence-");
 const rows=[];
 for(const mint of candidates){
  try{
   const item=await engine.resolve(mint);
   const proof=store.proof(mint);assert(item&&proof,"migration-proof-unavailable");
   const base=new PublicKey(mint),owner=new PublicKey(item.tokenProgram);
   assert(owner.equals(TOKEN)||owner.equals(TOKEN_2022),"mint-program");
   const expected=canonicalPool(base,owner);
   assert(String(expected.pool)===proof.pool,"migration-pool");
   const reader={snapshot:async(keys,minSlot)=>{
    const floor=Math.max(before.context,minSlot??0,proof.slot);
    const r=await rpc("getMultipleAccounts",[keys.map(String),{commitment:"finalized",encoding:"base64",minContextSlot:floor}],2);
    assert(r.context.slot>=floor&&r.value.length===keys.length,"invalid-snapshot-context");
    return {context:r.context,value:r.value.map(a=>a&&a.data?.[1]==="base64"?{...a,owner:new PublicKey(a.owner),data:Buffer.from(a.data[0],"base64")}:null)};
   },blockTime:slot=>rpc("getBlockTime",[slot],2)};
   const sample=await observe(reader,expected,before.context,{standardOnly:true});
   const age=sample.timestamp-BigInt(proof.time);
   const signatures=await rpc("getSignaturesForAddress",[proof.pool,{commitment:"finalized",limit:12}],2);
   let checked=0,matched=0,errors={};
   for(const s of signatures){
    if(s.err||s.slot<before.revisions[1].slot)continue;
    const tx=await rpc("getTransaction",[s.signature,{commitment:"finalized",encoding:"json",maxSupportedTransactionVersion:1}],2);
    if(!tx||tx.slot!==s.slot||tx.meta?.err!==null)continue;
    assert(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s.signature),"invalid-receipt-signature");
    writeFileSync(join(dir,s.signature+".json"),JSON.stringify(tx));
    checked++;
    try{
     const events=decodeSwaps(tx,s.signature,item,0,before.revisions[1]);
     if(events.length&&events.every(e=>e.amountProof==="spl-cpi"&&e.candidateRevision)){matched+=events.length;emit("CPI_CANDIDATE_MATCH",{mint,signature:s.signature,slot:s.slot,events});}
    }catch(e){const reason=safe(e);errors[reason]=(errors[reason]??0)+1;}
    if(matched>=3)break;
   }
   const result={mint,pool:proof.pool,symbol:item.symbol,tokenProgram:item.tokenProgram,migration:proof.signature,createdAt:proof.time,
    depth:String(sample.depth),mark:String(sample.mark),sourceSlot:String(sample.sourceSlot),age:String(age),candidateMatches:matched,checked,errors,
    proposedCap:age>=21600n?10:age>=3600n?5:0,executionAuthorized:false};
   rows.push(result);emit("SOURCE_REVIEW",result);
  }catch(e){emit("SOURCE_BLOCKED",{mint,reason:safe(e)});}
 }
 const end=await guard.check();
 assert(JSON.stringify(before.revisions)===JSON.stringify(end.revisions),"source-revision-changed");
 // Quote registration for the best non-TROLL candidate, without loading keys.
 // Exact rent of deployed ABI accounts, capital is separate and not a fee.
 const target=rows.filter(r=>r.mint!==TROLL&&r.proposedCap>=5&&BigInt(r.depth)>=1000000000n&&r.candidateMatches>=2)
  .sort((a,b)=>BigInt(a.depth)>BigInt(b.depth)?-1:1)[0];
 const summary={directory:dir,revisions:end.revisions,rows,target:target??null,pricingApproved:false,executionAuthorized:false};
 writeFileSync(join(dir,"summary.json"),JSON.stringify(summary,null,2));
 if(target){
  const dev=helius("devnet");await requireCluster(dev);const c=dev.connection;
  const elf=readFileSync(".dardo-data/gate6f-devnet-pilot/adaptive_perps.so");
  assert(sha256(elf)==="c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b","wrong-pilot-elf");
  const [exec,data]=await c.getMultipleAccountsInfo([program,programData],"finalized");
  assert(verifyDeployment(exec,data,elf,new PublicKey(APPROVED.upgrade)).slot===529520419,"wrong-deployment");
  const {market,source}=marketIdentity(new PublicKey(target.mint)),a=marketAccounts(market,"live");
  const payer=new PublicKey(APPROVED.deployer),admin=new PublicKey(APPROVED.admin);
  const keys=[market,source,...Object.values(a),lpAddress(market,payer),profitPolicyAddress(market)];
  const accounts=await c.getMultipleAccountsInfo(keys,"finalized");assert(accounts.every(x=>!x),"candidate-account-already-exists");
  const coder=dardoInstructions(dev).program.coder.accounts;
  const adminRent=await Promise.all(["sourceConfig","marketBook","nativeVault","nativeVault","nativeVault","priceFeed"].map(n=>c.getMinimumBalanceForRentExemption(coder.size(n))));
  const policyRent=await c.getMinimumBalanceForRentExemption(101);
  const payerRent=await Promise.all(["market","lpPosition"].map(n=>c.getMinimumBalanceForRentExemption(coder.size(n))));
  const [payerBalance,adminBalance]=await Promise.all([c.getBalance(payer,"finalized"),c.getBalance(admin,"finalized")]);
  const adminNeed=adminRent.reduce((a,b)=>a+b,policyRent),topup=Math.max(0,adminNeed+5000000-adminBalance);
  const lpCapital=100000000,required=payerRent.reduce((a,b)=>a+b,topup+lpCapital+1000000);
  emit("SECOND_MARKET_QUOTE",{mint:target.mint,market:String(market),lpCapital,adminRent:adminNeed,payerRent:payerRent.reduce((a,b)=>a+b,0),
   topup,required,payerBalance,adminBalance,remainingAfter:payerBalance-required,withinBudget:payerBalance-required>=100000000,
   proposedLimits:{cap:target.proposedCap,maxPositionNotional:"250000000",maxGrossOi:"500000000",maxSkew:"250000000",maxTotalReserved:target.proposedCap===10?"40000000":"30000000",minDepth:"1000000000"},
   executionAuthorized:false});
 }
 emit("GATE6G_EVIDENCE_COMPLETE",summary);
}catch(e){emit("EVIDENCE_BLOCKED",{reason:safe(e)});process.exitCode=1;}
finally{emit("USAGE_ESTIMATE",{calls,credits,remaining:governor?.status().remaining});store?.close();governor?.close();}
