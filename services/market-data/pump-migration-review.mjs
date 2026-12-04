// Bounded, read-only migration investigation for the commercially selected Pump markets.
// Pool creation time from commercial metadata is only an archival search hint.
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import anchor from "@coral-xyz/anchor";
import {PublicKey} from "@solana/web3.js";
import {canonicalPool,PUMP,AMM,TOKEN,TOKEN_2022,observe} from "../live/pumpswap.mjs";
import {compatibility,mainnetRead} from "./source.mjs";
import {configuredGovernor} from "./governor.mjs";
import {assert,migrationProof} from "./wire.mjs";
import {MARKET_SEEDS} from "./commercial-rank.mjs";
import {storeAt} from "./store.mjs";
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
const safe=e=>/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"migration-review-failed";
const sigPattern=/^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
let governor,store,calls=0,credits=0;
try{
 const raw=JSON.parse(readFileSync(process.argv[2],"utf8"));
 assert(Array.isArray(raw)&&raw.length<=3000,"invalid-commercial-pairs");
 governor=configuredGovernor();assert(governor&&process.env.HELIUS_API_KEY,"developer-mainnet-unconfigured");
 const rpc=mainnetRead(process.env.HELIUS_API_KEY,{take(method,params,priority){
   const cost=method==="getTransactionsForAddress"?100:1;
   if(calls>=150||credits+cost>1300)return "credit_budget";
   const denied=governor.take(method,params,priority);if(!denied){calls++;credits+=cost;}return denied;
 }});
 await rpc("getGenesisHash",[],1);
 const guard=compatibility(rpc,JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8")));
 const before=await guard.check();
 mkdirSync(".dardo-data",{recursive:true});
 const dir=mkdtempSync(".dardo-data/pump-migration-review-");
 const results=[],proofs=[];
 for(const seed of MARKET_SEEDS.filter(x=>x.launchpad==="pump.fun")){
   try{
     const mint=new PublicKey(seed.mint),expected=canonicalPool(mint),pool=String(expected.pool);
     const pair=raw.find(p=>p.chainId==="solana"&&p.baseToken?.address===seed.mint&&p.pairAddress===pool&&p.dexId==="pumpswap");
     assert(pair&&Number.isSafeInteger(pair.pairCreatedAt)&&pair.pairCreatedAt>0&&pair.pairCreatedAt<Date.now(),"canonical-pool-time-hint-unavailable");
     const hint=Math.floor(pair.pairCreatedAt/1000),seen=new Set(),diagnostics=[];
     let proof;
     const addresses=[pool,String(expected.creator)];
     for(const address of addresses){
       const history=await rpc("getTransactionsForAddress",[address,{
         commitment:"finalized",transactionDetails:"signatures",sortOrder:"asc",limit:24,
         filters:{status:"succeeded",tokenAccounts:"none",blockTime:{gte:hint-86400,lte:hint+3600},slot:{lte:before.context}}
       }],3);
       assert(Array.isArray(history?.data)&&history.data.length<=24,"invalid-archival-history");
       emit("MIGRATION_ARCHIVE_PAGE",{symbol:seed.symbol,address,hint,rows:history.data.length,hasMore:Boolean(history.paginationToken)});
       for(const row of history.data){
         if(seen.has(row.signature)||row.err)continue;
         assert(sigPattern.test(row.signature)&&Number.isSafeInteger(row.slot)&&row.slot<=before.context,"invalid-archival-row");
         seen.add(row.signature);
         const tx=await rpc("getTransaction",[row.signature,{commitment:"finalized",encoding:"json",maxSupportedTransactionVersion:1}],3);
         assert(tx?.slot===row.slot&&tx.transaction?.signatures?.[0]===row.signature&&tx.meta?.err===null,"invalid-migration-receipt");
         writeFileSync(join(dir,row.signature+".json"),JSON.stringify(tx));
         const keys=[...tx.transaction.message.accountKeys,...(tx.meta.loadedAddresses?.writable??[]),...(tx.meta.loadedAddresses?.readonly??[])];
         const instructions=[...tx.transaction.message.instructions,...(tx.meta.innerInstructions??[]).flatMap(g=>g.instructions)];
         const poolIndex=keys.indexOf(pool);
         const pumpIx=instructions.filter(ix=>keys[ix.programIdIndex]===String(PUMP)).map(ix=>({tag:Buffer.from(anchor.utils.bytes.bs58.decode(ix.data)).subarray(0,8).toString("hex"),accounts:ix.accounts.map(i=>keys[i])}));
         const createsPool=poolIndex>=0&&tx.meta.preBalances[poolIndex]===0&&tx.meta.postBalances[poolIndex]>0;
         let reason=null;
         try{proof=migrationProof(tx,row.signature).find(p=>p.mint===seed.mint&&p.pool===pool);}catch(e){reason=safe(e);}
         if(createsPool||pumpIx.length||proof){
           const details={signature:row.signature,slot:row.slot,time:tx.blockTime,createsPool,pumpIx,reason};
           diagnostics.push(details);emit("MIGRATION_RECEIPT_EVIDENCE",{symbol:seed.symbol,...details});
         }
         if(proof)break;
       }
       if(proof)break;
     }
     // Verify current source independently even if historical receipt is missing.
     const base=await rpc("getAccountInfo",[seed.mint,{commitment:"finalized",encoding:"base64"}],2);
     const owner=new PublicKey(base.value.owner);assert(owner.equals(TOKEN)||owner.equals(TOKEN_2022),"mint-program");
     const expectedWithToken=canonicalPool(mint,owner);
     const reader={snapshot:async(keys,minSlot)=>{
       const floor=Math.max(before.context,minSlot??0);
       const r=await rpc("getMultipleAccounts",[keys.map(String),{commitment:"finalized",encoding:"base64",minContextSlot:floor}],2);
       assert(r.context.slot>=floor&&r.value.length===keys.length,"invalid-snapshot-context");
       return {context:r.context,value:r.value.map(a=>a&&a.data?.[1]==="base64"?{...a,owner:new PublicKey(a.owner),data:Buffer.from(a.data[0],"base64")}:null)};
     },blockTime:slot=>rpc("getBlockTime",[slot],2)};
     let observation=null,observationBlocker=null;
     try{observation=await observe(reader,expectedWithToken,before.context,{standardOnly:true});}catch(e){observationBlocker=safe(e);}
     if(proof)proofs.push(proof);
     const row={symbol:seed.symbol,mint:seed.mint,pool,proof:proof??null,checked:seen.size,diagnostics:diagnostics.length,observation,observationBlocker,executionAuthorized:false};
     results.push(row);emit("PUMP_MIGRATION_REVIEW",row);
   }catch(e){emit("PUMP_MIGRATION_REVIEW_BLOCKED",{symbol:seed.symbol,mint:seed.mint,reason:safe(e),rpcCode:e?.rpcCode});}
 }
 const after=await guard.check();
 assert(JSON.stringify(before.revisions)===JSON.stringify(after.revisions),"source-revision-changed");
 // Only exact verified receipts seed the existing revision-scoped proof cache.
 const revisionKey=before.revisions.map(r=>r.payloadSha).join("-");
 assert(/^[a-f0-9]{64}-[a-f0-9]{64}$/.test(revisionKey),"invalid-cache-revision");
 store=storeAt(join(".dardo-data","product-shortlist-"+revisionKey+".sqlite"));
 for(const proof of proofs)store.saveProof(proof);
 writeFileSync(join(dir,"summary.json"),JSON.stringify({results,proofs,executionAuthorized:false},(_,v)=>typeof v==="bigint"?String(v):v,2));
 emit("PUMP_MIGRATION_REVIEW_COMPLETE",{directory:dir,proofs:proofs.length,requested:3,executionAuthorized:false});
}catch(e){emit("PUMP_MIGRATION_REVIEW_FAILED",{reason:safe(e),rpcCode:e?.rpcCode});process.exitCode=1;}
finally{emit("USAGE_ESTIMATE",{calls,credits,remaining:governor?.status().remaining});store?.close();governor?.close();}
