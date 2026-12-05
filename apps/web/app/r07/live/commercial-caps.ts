// Native SOL price formatting. No external pricing or market-cap API.
export function tokenPriceText(n:number|null|undefined){
 if(n==null||!Number.isFinite(n)||n<=0)return "—";
 return n>=1?n.toLocaleString("en-US",{maximumFractionDigits:6}):n.toPrecision(6).replace(/(?:\.0+|(\.\d*?[1-9])0+)$/,"$1");
}
export function nativePriceText(mark:bigint|string|null|undefined){
 return mark==null?"—":tokenPriceText(Number(mark)/1e18);
}
