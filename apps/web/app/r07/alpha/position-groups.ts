// Alpha presentation and atomic local batch close. Individual SDK lots remain
// independently collateralized and retain their own KO/CAP settlement rules.
import {close,value,type Ledger,type Position} from "./engine.ts";
export function groupKey(market:string,side:Position["side"]){return JSON.stringify([market,side]);}
export function groupPositions(s:Ledger){
 const groups=new Map<string,Position[]>();
 for(const p of s.positions){const id=groupKey(p.market,p.side),lots=groups.get(id)??[];lots.push(p);groups.set(id,lots);}
 return [...groups].map(([id,lots])=>{
  const margin=lots.reduce((n,p)=>n+p.margin,0n),notional=lots.reduce((n,p)=>n+p.notional,0n);
  const reserve=lots.reduce((n,p)=>n+p.reserve,0n),openFee=lots.reduce((n,p)=>n+p.openFee,0n);
  // Quantity-weighted entry for fixed SOL notional: N / sum(N_i / E_i).
  // High precision integer division; presentation only, never settlement input.
  const scale=10n**36n,quantity=lots.reduce((n,p)=>n+p.notional*scale/p.entry,0n);
  const entry=lots.length===1?lots[0].entry:(notional*scale+quantity/2n)/quantity;
  const payout=lots.reduce((n,p)=>n+value(s,p).payout,0n);
  const closeFee=lots.reduce((n,p)=>n+value(s,p).closeFee,0n);
  return {id,market:lots[0].market,side:lots[0].side,ids:lots.map(p=>p.id),margin,notional,reserve,entry,openFee,payout,closeFee,net:payout-margin-openFee,leverage:leverageLabel(notional,margin)};
 });
}
export function leverageLabel(notional:bigint,margin:bigint){
 if(margin<=0n)return "—";
 const hundredths=(notional*100n+margin/2n)/margin;
 return String(hundredths/100n)+(hundredths%100n?"."+String(hundredths%100n).padStart(2,"0").replace(/0+$/,""):"")+"×";
}
export function closeGroup(s:Ledger,id:string,ids:readonly string[],revision:number){
 if(s.revision!==revision)throw Error("Price or account changed; review again");
 const current=s.positions.filter(p=>groupKey(p.market,p.side)===id).map(p=>p.id);
 if(!current.length||current.length!==ids.length||current.some((p,i)=>p!==ids[i]))throw Error("Position changed; review again");
 return current.reduce((next,lot)=>close(next,lot),s);
}
