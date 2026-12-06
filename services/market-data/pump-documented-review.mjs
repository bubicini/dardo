// Interpret accepted R3F raw evidence under documented reserve accounting.
import {readFileSync,existsSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {PublicKey} from "@solana/web3.js";
import {MARKET_SEEDS} from "./commercial-rank.mjs";
import {AMM,WSOL,canonicalPool,decodeObservationSnapshot} from "../live/pumpswap.mjs";
import {documentedPumpReserves} from "../live/pump-documented-reserves.mjs";
const roots=[process.cwd(),"/workspaces/dardo-gate5e","/workspaces/dardo"];
const expected={
 CLAUDIA:"4d17885e40de4dcc63d8a6513f02dec1be96b4717beee99ef13d979c0fbbf6bf",
 mihao:"3e9bd2af7f1be777f1ef7197c0fbd01da3d0cc0045c2f531e013c173a6d2c0a5",
 NIO:"28e61cfa613158753f2fba191ed7c0a2dd9e329caffac3ead3e4d1d7f1899590"
};
const req=(ok,m)=>{if(!ok)throw Error(m);};
const rows=[];
for(const seed of MARKET_SEEDS.filter(x=>Object.hasOwn(expected,x.symbol))){
 const p=roots.map(r=>join(r,".dardo-data/pump-mode-review-T4zIhg",seed.mint+".json")).find(existsSync);
 req(p,"documented-snapshot-missing");
 const bytes=readFileSync(p),hash=createHash("sha256").update(bytes).digest("hex");
 req(hash===expected[seed.symbol],"documented-snapshot-hash");
 const {keys,snapshot,proof}=JSON.parse(bytes);
 const raw=v=>v&&v.data?.[1]==="base64"?{...v,owner:new PublicKey(v.owner),data:Buffer.from(v.data[0],"base64")}:null;
 const values=snapshot.value.map(raw),base=new PublicKey(seed.mint),e=canonicalPool(base,values[1].owner);
 req(proof?.mint===seed.mint&&proof.pool===String(e.pool)&&keys.length===6&&keys.every((k,i)=>k===String([e.pool,base,WSOL,e.baseVault,e.quoteVault,e.global][i])),"documented-source-identity");
 const observed=decodeObservationSnapshot(e,values),d=Buffer.alloc(287);values[0].data.copy(d,0,0,287);
 const result=documentedPumpReserves({base:observed.base,quote:observed.sol,virtualQuote:(d.readBigInt64LE(253)<<64n)|d.readBigUInt64LE(245),protocolFees:d.readBigUInt64LE(271),creatorFees:d.readBigUInt64LE(279),decimals:observed.decimals});
 req(result.mark===observed.mark&&result.candidateDepth===observed.depth,"documented-decoder-mismatch");
 rows.push({symbol:seed.symbol,mint:seed.mint,program:String(AMM),pool:String(e.pool),slot:snapshot.context.slot,snapshotSha256:hash,...result,historical:true});
}
req(rows.length===3,"documented-target-count");
console.log(JSON.stringify({kind:"DARDO_PUMP_DOCUMENTED_RESERVES",rows,rpcRequests:0,executionAuthorized:false},(_,v)=>typeof v==="bigint"?String(v):v));
