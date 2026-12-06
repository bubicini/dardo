// Explicit Devnet pilot scope. Legacy approvals omit pilotMint.
export const CLAUDIA_PILOT_MINT="2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM";
export function oracleMarketScope(manifest,approval){
 const markets=manifest?.markets;
 if(!Array.isArray(markets)||!markets.length||!approval||typeof approval!=="object")throw Error("Invalid pilot scope");
 if(!Object.hasOwn(approval,"pilotMint"))return markets;
 const selected=markets.filter(m=>String(m.mint)===approval.pilotMint);
 if(approval.pilotMint!==CLAUDIA_PILOT_MINT||selected.length!==1)throw Error("Unapproved pilot mint");
 return selected;
}
export function scopeOracleHealth(manifest,approval,rows){
 const active=new Set(oracleMarketScope(manifest,approval).map(m=>String(m.mint)));
 return approval.markets.map(p=>{
  const matches=rows.filter(x=>x.mint===p.mint&&x.evidenceHash===p.evidenceHash);
  return active.has(p.mint)&&matches.length===1?matches[0]:{mint:p.mint,evidenceHash:p.evidenceHash,ready:false};
 });
}
