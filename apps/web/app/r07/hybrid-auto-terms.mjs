// UI defaults only; the gateway and program remain the final admission authority.
export function hybridAutoTerms(margin,leverage,side,market){
 if(typeof margin!=="bigint"||margin<0n||!Number.isInteger(leverage)||leverage<1||leverage>100||!["long","short"].includes(side)||!market||!/^\d{1,39}$/.test(market.mark)||!/^\d{1,20}$/.test(market.maxReserve))throw Error("Invalid quote inputs");
 const n=margin*BigInt(leverage),mark=BigInt(market.mark),maxReserve=BigInt(market.maxReserve);
 if(market.absoluteReserve===true){
  const tier=[5,10,25,50,100].find(t=>leverage<=t);
  const value=market.reserveByTier?.[tier];
  if(!/^\d{1,20}$/.test(value??""))throw Error("Invalid absolute reserve");
  const available=BigInt(value),u64=(1n<<64n)-1n,room=margin<=u64?u64-margin:0n;
  let cap=[available,maxReserve,room].reduce((a,b)=>a<b?a:b);
  if(side==="short"&&cap>n)cap=n;
  if(n===0n)cap=0n;
  const limit=side==="long"?(mark*10050n+9999n)/10000n:mark*9950n/10000n;
  return {limit,bps:0n,cap,absolute:true};
 }
 const cap=n/5n<maxReserve?n/5n:maxReserve,bps=n>0n?cap*10000n/n:0n;
 const limit=side==="long"?(mark*10050n+9999n)/10000n:mark*9950n/10000n;
 return {limit,bps,cap:n*bps/10000n,absolute:false};
}
