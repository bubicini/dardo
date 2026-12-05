import test from "node:test";
import assert from "node:assert/strict";
import {PublicKey} from "@solana/web3.js";
import {DLMM,STONK,STONK_POOL,readStonkPair,observeStonk} from "../../services/live/meteora-observation.mjs";
import {TOKEN,WSOL} from "../../services/live/pumpswap.mjs";
const info=(owner,data,lamports=1000000000)=>({owner,data,lamports,executable:false});
const reserve=mint=>PublicKey.findProgramAddressSync([STONK_POOL.toBuffer(),mint.toBuffer()],DLMM)[0];
function fixture(baseIsX=true){
 const x=baseIsX?STONK:WSOL,y=baseIsX?WSOL:STONK;
 const p=Buffer.alloc(904);Buffer.from([33,11,49,98,181,101,177,13]).copy(p);
 p.writeInt32LE(-100,24);p.writeInt32LE(100,28);p.writeInt32LE(-1,76);p.writeUInt16LE(25,80);
 for(const [k,o] of [[x,88],[y,120],[reserve(x),152],[reserve(y),184]])k.toBuffer().copy(p,o);
 const array=Buffer.alloc(56+70*144);Buffer.from([92,142,92,220,5,148,70,181]).copy(array);array.writeBigInt64LE(-1n,8);STONK_POOL.toBuffer().copy(array,24);
 const bin=56+69*144;array.writeBigUInt64LE(100n,bin);array.writeBigUInt64LE(200n,bin+8);array.writeBigUInt64LE(2n,bin+24);array.writeBigUInt64LE(1n,bin+32);
 const mint=k=>{const d=Buffer.alloc(82);d[44]=k.equals(WSOL)?9:6;d[45]=1;return info(TOKEN,d);};
 const vault=k=>{const d=Buffer.alloc(165);k.toBuffer().copy(d);STONK_POOL.toBuffer().copy(d,32);d.writeBigUInt64LE(1000n,64);d[108]=1;if(k.equals(WSOL))d.writeUInt32LE(1,109);return info(TOKEN,d);};
 return [info(DLMM,p),info(DLMM,array),mint(x),mint(y),vault(x),vault(y)];
}
test("negative bin array index, raw Q64 price and decimal orientation",()=>{
 for(const baseIsX of [true,false]){
  const v=fixture(baseIsX),p=readStonkPair(v[0]);assert.equal(p.index,-1n);const q=observeStonk(p,v);
  assert.equal(q.mark,baseIsX?2000000000000000n:500000000000000n);assert.equal(q.depth,null);assert.equal(q.executionAuthorized,false);
 }
});
test("rejects mismatched bin, reserves, mint, status, backing, and layout",()=>{
 for(const mutate of [v=>v[0].data[82]=1,v=>v[0].data[88]^=1,v=>v[0].data[152]^=1,v=>v[1].data[24]^=1,v=>v[4].data.writeBigUInt64LE(0n,64),v=>v[1].data=v[1].data.subarray(0,100)]){
  const v=fixture(),p=readStonkPair(v[0]);mutate(v);assert.throws(()=>observeStonk(p,v));
 }
});

test("local depth counts only directional market-making bins and remains observation-only",()=>{
 const v=fixture(),p=readStonkPair(v[0]),q=observeStonk(p,v);
 assert.equal(q.localOnePercent.buyQuote,200n);assert.equal(q.localOnePercent.sellQuote,200n);assert.equal(q.localOnePercent.minimum,200n);
 const o=56+68*144;v[1].data.writeBigUInt64LE(100n,o+8);v[1].data.writeBigUInt64LE(2n,o+24);v[1].data.writeBigUInt64LE(1n,o+32);
 const next=observeStonk(p,v);assert.equal(next.localOnePercent.sellQuote,300n);assert.equal(next.depth,null);
 v[1].data.writeBigUInt64LE(1001n,o+8);assert.throws(()=>observeStonk(p,v),/dlmm-array-unbacked/);
});
