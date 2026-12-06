// Observation-only Meteora DLMM. Wire layout reviewed against upstream
// MeteoraAg/dlmm-sdk 1532e540db41ac405dbf4c5bb2ddfceaa1f98ff1,
// idls/dlmm.json blob 6715f5cf19dffa8651a185ac0dd823218c6a2a75.
// No execution-depth inference from total reserves. Never feed a relay.
import {PublicKey} from "@solana/web3.js";
import {WSOL,TOKEN} from "./pumpswap.mjs";
export const DLMM=new PublicKey("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo");
export const STONK=new PublicKey("6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx");
export const STONK_POOL=new PublicKey("zxTpi4BtaWX3mgdAPoezkMD1hxx8CdeCfrqXMWvSCLX");
const check=(ok,why)=>{if(!ok)throw Error(why);};
const pairTag=Buffer.from([33,11,49,98,181,101,177,13]),arrayTag=Buffer.from([92,142,92,220,5,148,70,181]);
const Q=1n<<64n, SCALE=10n**18n;
const key=(data,offset)=>new PublicKey(data.subarray(offset,offset+32));
const u128=(d,o)=>d.readBigUInt64LE(o)+(d.readBigUInt64LE(o+8)<<64n);
export function readStonkPair(info){return readSolDlmmPair(info,{pool:STONK_POOL,mint:STONK});}
// Generic SOL-quoted pair identity. The caller must pin the pool and mint;
// the account bytes alone do not establish graduation or reviewed ELF.
export function readSolDlmmPair(info,{pool,mint:baseMint}){
 check(pool instanceof PublicKey&&baseMint instanceof PublicKey&&!baseMint.equals(WSOL),"dlmm-source-identity");
 check(info&&!info.executable&&info.owner.equals(DLMM)&&Buffer.isBuffer(info.data)&&info.data.length===904,"dlmm-pair-layout");
 const d=info.data;check(d.subarray(0,8).equals(pairTag),"dlmm-pair-discriminator");
 const x=key(d,88),y=key(d,120),reserveX=key(d,152),reserveY=key(d,184);
 const baseIsX=x.equals(baseMint)&&y.equals(WSOL);
 check(baseIsX||(y.equals(baseMint)&&x.equals(WSOL)),"dlmm-pair-mints");
 const reserve=mint=>PublicKey.findProgramAddressSync([pool.toBuffer(),mint.toBuffer()],DLMM)[0];
 check(reserveX.equals(reserve(x))&&reserveY.equals(reserve(y)),"dlmm-reserve-identity");
 const activeId=d.readInt32LE(76),binStep=d.readUInt16LE(80);
 check(d[82]===0&&binStep>0&&binStep<=10000&&activeId>=d.readInt32LE(24)&&activeId<=d.readInt32LE(28),"dlmm-disabled-or-bin-range");
 check(d[880]===0&&d[881]===0,"dlmm-token-program");
 const index=BigInt(Math.floor(activeId/70)),seed=Buffer.alloc(8);seed.writeBigInt64LE(index);
 const binArray=PublicKey.findProgramAddressSync([Buffer.from("bin_array"),pool.toBuffer(),seed],DLMM)[0];
 return {pool,baseMint,x,y,reserveX,reserveY,baseIsX,activeId,binStep,index,binArray,version:d[882]};
}
function mint(info){
 check(info&&!info.executable&&info.owner.equals(TOKEN)&&info.data.length===82&&info.data[45]===1&&info.data[44]<=9,"dlmm-mint-layout");
 return info.data[44];
}
function vault(info,mintKey,pool){
 check(info&&!info.executable&&info.owner.equals(TOKEN)&&info.data.length===165,"dlmm-vault-layout");
 const d=info.data;
 check(key(d,0).equals(mintKey)&&key(d,32).equals(pool)&&d[108]===1&&d.readUInt32LE(72)===0&&d.readUInt32LE(129)===0,"dlmm-vault-identity");
 const amount=d.readBigUInt64LE(64);
 if(mintKey.equals(WSOL))check(d.readUInt32LE(109)===1&&Number.isSafeInteger(info.lamports)&&BigInt(info.lamports)>=amount+d.readBigUInt64LE(113),"dlmm-unbacked-sol");
 else check(d.readUInt32LE(109)===0,"dlmm-vault-native");
 return amount;
}
export function observeStonk(expected,values){
 check(expected.pool?.equals(STONK_POOL)&&expected.baseMint?.equals(STONK),"dlmm-stonk-scope");
 return observeSolDlmm(expected,values);
}
export function observeSolDlmm(expected,values){
 const [pair,array,mx,my,vx,vy]=values,p=readSolDlmmPair(pair,{pool:expected.pool,mint:expected.baseMint});
 check(p.activeId===expected.activeId&&p.binArray.equals(expected.binArray)&&p.x.equals(expected.x)&&p.y.equals(expected.y)&&p.reserveX.equals(expected.reserveX)&&p.reserveY.equals(expected.reserveY),"dlmm-pair-advanced");
 check(array&&!array.executable&&array.owner.equals(DLMM)&&array.data.length===56+70*144,"dlmm-bin-layout");
 const d=array.data;check(d.subarray(0,8).equals(arrayTag)&&d.readBigInt64LE(8)===p.index&&key(d,24).equals(p.pool),"dlmm-bin-array-identity");
 const offset=56+(p.activeId-Number(p.index)*70)*144;
 const amountX=d.readBigUInt64LE(offset),amountY=d.readBigUInt64LE(offset+8),price=u128(d,offset+16),liquidity=u128(d,offset+32);
 const dx=mint(mx),dy=mint(my),reserveX=vault(vx,p.x,p.pool),reserveY=vault(vy,p.y,p.pool);
 check((p.baseIsX?dy:dx)===9&&price>0n&&liquidity>0n&&amountX<=reserveX&&amountY<=reserveY,"dlmm-bin-backing");
 // Q64.64 raw Y/X; normalize decimals and invert if WSOL is X.
 const mark=p.baseIsX ? price*SCALE*10n**BigInt(dx)/(Q*10n**BigInt(dy)) : Q*SCALE*10n**BigInt(dy)/(price*10n**BigInt(dx));
 check(mark>0n&&mark<1n<<128n,"dlmm-price-range");
 // Count only MM inventory in the authenticated active array, on the
 // correct side of the active bin. No unobserved arrays or limit orders.
 // This is a local, pre-fee liquidity estimate, NOT executable depth.
 const active=p.activeId-Number(p.index)*70;
 let buyQuote=0n,sellQuote=0n,sumX=0n,sumY=0n,previous=0n,coveredBins=0;
 for(let i=0;i<70;i++){
  const o=56+i*144,x=d.readBigUInt64LE(o),y=d.readBigUInt64LE(o+8),q=u128(d,o+16),l=u128(d,o+32);
  if(!x&&!y)continue;
  check(q>0n&&l>0n&&q>=previous,"dlmm-bin-inventory");
  previous=q;sumX+=x;sumY+=y;
  // In raw Y/X space, compare ratios without floating-point rounding.
  const within=p.baseIsX?q*100n>=price*99n&&q*100n<=price*101n
    : price*100n>=q*99n&&price*100n<=q*101n;
  if(!within)continue;
  coveredBins++;
  if(p.baseIsX){
   if(i>=active)buyQuote+=x*q/Q;
   if(i<=active)sellQuote+=y;
  }else{
   if(i<=active)buyQuote+=y*Q/q;
   if(i>=active)sellQuote+=x;
  }
 }
 check(sumX<=reserveX&&sumY<=reserveY,"dlmm-array-unbacked");
 const localDepth=buyQuote<sellQuote?buyQuote:sellQuote;
 return {mint:String(p.baseMint),pool:String(p.pool),activeId:p.activeId,binStep:p.binStep,mark,activeBinBase:p.baseIsX?amountX:amountY,activeBinQuote:p.baseIsX?amountY:amountX,physicalQuote:p.baseIsX?reserveY:reserveX,localOnePercent:{buyQuote,sellQuote,minimum:localDepth,coveredBins,scope:"active-array-mm-only-pre-fee"},depth:null,executionAuthorized:false};
}
