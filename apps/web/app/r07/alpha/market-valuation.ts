import type {ReferenceMarket} from "./reference-data";
export function referenceCapFactor(reference:Pick<ReferenceMarket,"mark"|"marketCapUsd">|undefined):number|null{
 if(!reference||typeof reference.marketCapUsd!=="number"||!Number.isFinite(reference.marketCapUsd)||reference.marketCapUsd<=0||!/^\d{1,24}$/.test(reference.mark))return null;
 const price=Number(reference.mark)/1e18,factor=reference.marketCapUsd/price;
 return price>0&&Number.isFinite(factor)&&factor>0?factor:null;
}
export function estimatedCap(price:number,factor:number|null):number|null{
 if(factor===null||!Number.isFinite(price)||price<=0)return null;
 const value=price*factor;return Number.isFinite(value)&&value>0?value:null;
}
// Keep cap and quote in the same provider snapshot; only image metadata may merge.
export function mergeReference(primary:ReferenceMarket,other:ReferenceMarket|undefined):ReferenceMarket{
 if(!other||primary.mint!==other.mint)return primary;
 const basis=referenceCapFactor(primary)!==null?primary:referenceCapFactor(other)!==null?other:primary;
 return {...basis,imageUrl:primary.imageUrl??other.imageUrl};
}
