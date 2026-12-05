import test from "node:test";
import assert from "node:assert/strict";
import {PublicKey} from "@solana/web3.js";
import {createHash} from "node:crypto";
import {selectIndependentHints,verifyIndependentHint,CLMM} from "../../services/market-data/independent-candidates.mjs";
import {AMM,WSOL,canonicalPool} from "../../services/live/pumpswap.mjs";
const mint=new PublicKey("2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM"),primary=canonicalPool(mint).pool;
const config=new PublicKey(Buffer.alloc(32,5)),[pool,bump]=PublicKey.findProgramAddressSync([Buffer.from("pool"),config.toBuffer(),mint.toBuffer(),WSOL.toBuffer()],CLMM);
const row={chainId:"solana",pairAddress:String(pool),baseToken:{address:String(WSOL)},quoteToken:{address:String(mint)},liquidity:{usd:10000}};
const h=selectIndependentHints([row,row,{...row,pairAddress:String(primary)},{...row,chainId:"wrong"}],[{mint:String(mint),symbol:"CLAUDIA"}]);
test("direct SOL pairs both orientations, no duplicate or primary hint",()=>{assert.equal(h.length,1);assert.equal(h[0].pool,String(pool));});
test("distinct program and canonical CLMM identity required; no approval",()=>{
 const d=Buffer.alloc(273);createHash("sha256").update("account:PoolState").digest().subarray(0,8).copy(d);d[8]=bump;
 for(const [k,o] of [[config,9],[mint,73],[WSOL,105],[new PublicKey(Buffer.alloc(32,6)),137],[new PublicKey(Buffer.alloc(32,7)),169]])k.toBuffer().copy(d,o);
 const raw={owner:String(CLMM),executable:false,data:[d.toString("base64"),"base64"]};
 const q=verifyIndependentHint(h[0],raw);assert.equal(q.identityVerified,true);assert.equal(q.executionAuthorized,false);assert.equal(q.sourceIndependenceVerified,false);
 assert.throws(()=>verifyIndependentHint(h[0],{...raw,owner:String(AMM)}),/same-source/);
 d[73]^=1;assert.throws(()=>verifyIndependentHint(h[0],{...raw,data:[d.toString("base64"),"base64"]}));
});
