// Replay existing public receipts locally. No network, credentials or writes.
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {decodeSwaps} from "./wire.mjs";
const dir=process.argv[2]??".dardo-data/gate6g-evidence-LX5evi";
const summary=JSON.parse(readFileSync(join(dir,"summary.json"),"utf8"));
const revision=summary.revisions[1];
if(revision.slot!==477469907||revision.payloadSha!=="f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e")throw Error("revision");
for(const file of readdirSync(dir).filter(x=>/^[1-9A-HJ-NP-Za-km-z]{64,88}\.json$/.test(x))){
 const tx=JSON.parse(readFileSync(join(dir,file),"utf8"));
 const keys=[...tx.transaction.message.accountKeys,...(tx.meta.loadedAddresses?.writable??[]),...(tx.meta.loadedAddresses?.readonly??[])];
 for(const item of summary.rows.filter(row=>keys.includes(row.pool))){
  const decimals=[...(tx.meta.preTokenBalances??[]),...(tx.meta.postTokenBalances??[])].filter(x=>x.mint===item.mint).map(x=>x.uiTokenAmount.decimals);
  if(!decimals.length||!decimals.every(n=>n===decimals[0]))continue;
  try{const events=decodeSwaps(tx,file.slice(0,-5),{...item,decimals:decimals[0]},0,revision);
   if(events.length)console.log(JSON.stringify({kind:"LOCAL_RECEIPT_MATCH",mint:item.mint,signature:file.slice(0,-5),count:events.length}));
  }catch(e){console.log(JSON.stringify({kind:"LOCAL_RECEIPT_EXCLUDED",mint:item.mint,signature:file.slice(0,-5),reason:/^[a-z0-9-]{1,100}$/.test(e.message)?e.message:"decode-failed",feeMode:e.feeMode,amountProof:e.amountProof}));}
 }
}
