// Native SOL price formatting. No external pricing or market-cap API.
export function tokenPriceText(n:number|null|undefined){
 if(n==null||!Number.isFinite(n)||n<=0)return "—";
 return n>=1?n.toLocaleString("en-US",{maximumFractionDigits:6}):n.toPrecision(6).replace(/(?:\.0+|(\.\d*?[1-9])0+)$/,"$1");
}
export function nativePriceText(mark:bigint|string|null|undefined){
 return mark==null?"—":tokenPriceText(Number(mark)/1e18);
}

import type {NativeUsdCap} from "./market-data";
export function validUsdCap(c:NativeUsdCap|null|undefined):c is NativeUsdCap{
 return !!c&&c.executionAuthorized===false&&c.basis==="current-total-supply-and-sol-usd"&&Number.isFinite(c.marketCapUsd)&&c.marketCapUsd>0&&Number.isFinite(c.usdPerSolPrice)&&c.usdPerSolPrice>0&&Number.isSafeInteger(c.publishTime)&&Math.abs(Date.now()/1000-c.publishTime)<=125;
}
export function usdCapText(n:number|null|undefined){
 if(n==null||!Number.isFinite(n)||n<=0)return "—";
 return "$"+new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(n);
}
export function marketLevelText(price:bigint|string,cap:NativeUsdCap|null|undefined){
 return validUsdCap(cap)?usdCapText(Number(price)/1e18*cap.usdPerSolPrice):nativePriceText(price)+" SOL";
}
