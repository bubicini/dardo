// Display-only return on isolated margin. PnL comes from the existing SDK quote,
// including estimated closing fee and paid opening fee; never feed this into risk.
export function pnlDisplay(net:bigint,margin:bigint):{tone:"positive"|"negative"|"flat";percentage:string}{
 const tone=net>0n?"positive":net<0n?"negative":"flat";
 if(margin<=0n)return {tone,percentage:"—"};
 const abs=net<0n?-net:net;
 const hundredths=(abs*10000n+margin/2n)/margin;
 const sign=net<0n?"−":net>0n?"+":"";
 return {tone,percentage:sign+String(hundredths/100n)+"."+String(hundredths%100n).padStart(2,"0")+"%"};
}
