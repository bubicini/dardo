// UI defaults only; the gateway and program remain the final admission authority.
export function hybridAutoTerms(margin,leverage,side,market){
 if(typeof margin!=="bigint"||margin<0n||!Number.isInteger(leverage)||leverage<1||leverage>100||!["long","short"].includes(side)||!market||!/^\d{1,39}$/.test(market.mark)||!/^\d{1,20}$/.test(market.maxReserve))throw Error("Invalid quote inputs");
 const n=margin*BigInt(leverage),mark=BigInt(market.mark),maxReserve=BigInt(market.maxReserve);
 const cap=n/5n<maxReserve?n/5n:maxReserve,bps=n>0n?cap*10000n/n:0n;
 const limit=side==="long"?(mark*10050n+9999n)/10000n:mark*9950n/10000n;
 return {limit,bps,cap:n*bps/10000n};
}
