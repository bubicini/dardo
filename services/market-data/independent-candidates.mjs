// Discover distinct direct SOL venues from public metadata, then verify on-chain
// pool identity. No claim of independent pricing, usable depth or approval.
import {PublicKey} from "@solana/web3.js";
import {createHash} from "node:crypto";
import {AMM,WSOL,canonicalPool} from "../live/pumpswap.mjs";
import {DLMM,STONK,STONK_POOL} from "../live/meteora-observation.mjs";
export const CLMM=new PublicKey("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
export const CPMM=new PublicKey("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");
const check=(x,s)=>{if(!x)throw Error(s);};
const key=(d,o)=>new PublicKey(d.subarray(o,o+32));
const tag=createHash("sha256").update("account:PoolState").digest().subarray(0,8);
const dlmmTag=Buffer.from([33,11,49,98,181,101,177,13]);
const publicKey=s=>{try{return new PublicKey(s).toBase58()===s;}catch{return false;}};
export function selectIndependentHints(pairs,seeds){
 check(Array.isArray(pairs)&&pairs.length<=3000&&Array.isArray(seeds)&&seeds.length<=8,"candidate-input");
 return seeds.flatMap(s=>{
  const mint=new PublicKey(s.mint),isStonk=mint.equals(STONK);
  const primary=isStonk?STONK_POOL:canonicalPool(mint).pool,primaryProgram=isStonk?DLMM:AMM;
  const seen=new Set();
  return pairs.filter(p=>p?.chainId==="solana"&&publicKey(p.pairAddress)&&p.pairAddress!==String(primary)&&
    ((p.baseToken?.address===s.mint&&p.quoteToken?.address===String(WSOL))||
    (p.quoteToken?.address===s.mint&&p.baseToken?.address===String(WSOL))))
   .sort((a,b)=>(Number(b.liquidity?.usd)||0)-(Number(a.liquidity?.usd)||0))
   .filter(p=>{if(seen.has(p.pairAddress))return false;seen.add(p.pairAddress);return true;}).slice(0,4)
   .map(p=>({mint:s.mint,symbol:s.symbol,pool:p.pairAddress,primary:String(primary),primaryProgram:String(primaryProgram),
     dexHint:p.dexId??null,reportedLiquidityUsd:Number.isFinite(p.liquidity?.usd)?p.liquidity.usd:null}));
 });
}
export function verifyIndependentHint(h,raw){
 check(raw&&!raw.executable&&raw.data?.[1]==="base64","pool-account");
 const program=new PublicKey(raw.owner),pool=new PublicKey(h.pool),mint=new PublicKey(h.mint),d=Buffer.from(raw.data[0],"base64");
 check(!program.equals(new PublicKey(h.primaryProgram))&&!pool.equals(new PublicKey(h.primary)),"same-source-program");
 let a,b,v0,v1,venue;
 if(program.equals(CLMM)){
  check(d.length>=273&&d.subarray(0,8).equals(tag),"clmm-layout");
  a=key(d,73);b=key(d,105);v0=key(d,137);v1=key(d,169);
  const [derived,bump]=PublicKey.findProgramAddressSync([Buffer.from("pool"),key(d,9).toBuffer(),a.toBuffer(),b.toBuffer()],program);
  check(derived.equals(pool)&&d[8]===bump,"clmm-pool-pda");venue="Raydium CLMM";
 }else if(program.equals(CPMM)){
  // PoolState prefix from raydium-cp-swap 3d69122790e97cd6aff24e8ba95940793773f58c.
  check(d.length===637&&d.subarray(0,8).equals(tag)&&(d[329]&4)===0,"cpmm-layout-or-disabled");
  a=key(d,168);b=key(d,200);v0=key(d,72);v1=key(d,104);
  const vault=m=>PublicKey.findProgramAddressSync([Buffer.from("pool_vault"),pool.toBuffer(),m.toBuffer()],program)[0];
  check(v0.equals(vault(a))&&v1.equals(vault(b)),"cpmm-vault-pda");venue="Raydium CPMM";
 }else if(program.equals(DLMM)){
  check(d.length===904&&d.subarray(0,8).equals(dlmmTag)&&d[82]===0,"dlmm-layout-or-disabled");
  a=key(d,88);b=key(d,120);v0=key(d,152);v1=key(d,184);
  const vault=m=>PublicKey.findProgramAddressSync([pool.toBuffer(),m.toBuffer()],program)[0];
  check(v0.equals(vault(a))&&v1.equals(vault(b)),"dlmm-vault-pda");venue="Meteora DLMM";
 }else if(program.equals(AMM)){
  const p=canonicalPool(mint);
  check(d.length>=243&&pool.equals(p.pool)&&d.subarray(0,8).equals(Buffer.from([241,154,109,4,17,177,109,188])),"pumpswap-pool");
  a=key(d,43);b=key(d,75);v0=key(d,139);v1=key(d,171);venue="PumpSwap";
 }else throw Error("unreviewed-venue");
 const baseFirst=a.equals(mint)&&b.equals(WSOL);
 check(baseFirst||(b.equals(mint)&&a.equals(WSOL)),"pool-mints");
 check(!v0.equals(v1)&&!v0.equals(PublicKey.default)&&!v1.equals(PublicKey.default),"pool-vaults");
 return {...h,program:String(program),venue,baseVault:String(baseFirst?v0:v1),quoteVault:String(baseFirst?v1:v0),
  identityVerified:true,sourceIndependenceVerified:false,revisionVerified:false,depthVerified:false,executionAuthorized:false};
}
