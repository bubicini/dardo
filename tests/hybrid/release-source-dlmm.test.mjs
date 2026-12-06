import test from "node:test";
import assert from "node:assert/strict";
import {PublicKey} from "@solana/web3.js";
import {DLMM,STONK,STONK_POOL,readSolDlmmPair,readStonkPair,observeStonk} from "../../services/live/meteora-observation.mjs";
import {TOKEN,WSOL} from "../../services/live/pumpswap.mjs";
const info=(owner,data,lamports=1000000000)=>({owner,data,lamports,executable:false});
const base=new PublicKey(Uint8Array.from({length:32},()=>17)),pool=new PublicKey(Uint8Array.from({length:32},()=>31));
const reserve=mint=>PublicKey.findProgramAddressSync([pool.toBuffer(),mint.toBuffer()],DLMM)[0];
function fixture(baseIsX=true){
 const x=baseIsX?base:WSOL,y=baseIsX?WSOL:base;
 const p=Buffer.alloc(904);Buffer.from([33,11,49,98,181,101,177,13]).copy(p);
 p.writeInt32LE(-100,24);p.writeInt32LE(100,28);p.writeInt32LE(-1,76);p.writeUInt16LE(25,80);
 for(const [k,o] of [[x,88],[y,120],[reserve(x),152],[reserve(y),184]])k.toBuffer().copy(p,o);
 const array=Buffer.alloc(56+70*144);Buffer.from([92,142,92,220,5,148,70,181]).copy(array);array.writeBigInt64LE(-1n,8);pool.toBuffer().copy(array,24);
 const bin=56+69*144;array.writeBigUInt64LE(100n,bin);array.writeBigUInt64LE(200n,bin+8);array.writeBigUInt64LE(2n,bin+24);array.writeBigUInt64LE(1n,bin+32);
 const mint=k=>{const d=Buffer.alloc(82);d[44]=k.equals(WSOL)?9:6;d[45]=1;return info(TOKEN,d);};
 const vault=k=>{const d=Buffer.alloc(165);k.toBuffer().copy(d);pool.toBuffer().copy(d,32);d.writeBigUInt64LE(1000n,64);d[108]=1;if(k.equals(WSOL))d.writeUInt32LE(1,109);return info(TOKEN,d);};
 return [info(DLMM,p),info(DLMM,array),mint(x),mint(y),vault(x),vault(y)];
}
import {decodeReleaseDlmmCandidate} from "../../services/live/release-source-candidate.mjs";
function input(baseIsX=true){
 const v=fixture(baseIsX),p=readSolDlmmPair(v[0],{pool,mint:base});
 const keys=[pool,p.binArray,p.x,p.y,p.reserveX,p.reserveY].map(String);
 return {mint:String(base),pool:String(pool),keys,snapshot:{context:{slot:100},value:v.map(a=>({...a,owner:String(a.owner),data:[a.data.toString("base64"),"base64"]}))}};
}
test("generic SOL DLMM adapter works with either mint orientation, never authorizes execution",()=>{
 for(const orientation of [true,false]){
  const i=input(orientation),q=decodeReleaseDlmmCandidate(i);
  assert.equal(q.markLower,orientation?2000000000000000n:500000000000000n);
  assert.equal(q.candidateDepth,100n*(orientation?2n:1n));assert.equal(q.executionAuthorized,false);assert.equal(q.revisionVerified,false);
 }
});
test("rejects swapped keys, wrong mint and mutable supply",()=>{
 const i=input(),wrong={...i,keys:[...i.keys]};[wrong.keys[4],wrong.keys[5]]=[wrong.keys[5],wrong.keys[4]];
 assert.throws(()=>decodeReleaseDlmmCandidate(wrong),/candidate-snapshot-identity/);
 assert.throws(()=>decodeReleaseDlmmCandidate({...i,mint:String(STONK)}),/dlmm-pair-mints/);
 const mutable=input(),a=mutable.snapshot.value[2],bytes=Buffer.from(a.data[0],"base64");bytes.writeUInt32LE(1,0);a.data[0]=bytes.toString("base64");
 assert.throws(()=>decodeReleaseDlmmCandidate(mutable),/candidate-dlmm-mint-authority/);
 const v=fixture();assert.throws(()=>readStonkPair(v[0]),/dlmm-pair-mints/);
});
