// Browser-only pooled directional margin model. NOT the deployed V4 settlement model.
import {TERMS,PRICE_UNIT,SANDBOX_MIN_MARGIN,type Ledger,type Position,type History} from "./engine.ts";
const BPS=10000n;
const min=(a:bigint,b:bigint)=>a<b?a:b;
const ceil=(a:bigint,b:bigint)=>(a+b-1n)/b;
export function groupKey(market:string,side:Position["side"]){return JSON.stringify([market,side]);}
export function leverageLabel(notional:bigint,margin:bigint){
 if(margin<=0n)return "—";
 const hundredths=(notional*100n+margin/2n)/margin;
 return String(hundredths/100n)+(hundredths%100n?"."+String(hundredths%100n).padStart(2,"0").replace(/0+$/,""):"")+"×";
}
export function groupValue(lots:readonly Position[],mark:bigint){
 if(!lots.length)throw Error("Empty position");
 const margin=lots.reduce((n,p)=>n+p.margin,0n),notional=lots.reduce((n,p)=>n+p.notional,0n);
 const reserve=lots.reduce((n,p)=>n+p.reserve,0n),openFee=lots.reduce((n,p)=>n+p.openFee,0n);
 const scale=10n**36n,quantity=lots.reduce((n,p)=>n+p.notional*scale/p.entry,0n);
 const entry=lots.length===1?lots[0].entry:(notional*scale+quantity/2n)/quantity;
 // Net directional PnL before the shared margin and reserve clamps.
 const raw=lots.reduce((n,p)=>{const d=(mark-p.entry)*(p.side==="long"?1n:-1n);return n+(d<0n?-ceil(p.notional*-d,p.entry):p.notional*d/p.entry);},0n);
 const pnl=raw<0n?-min(-raw,margin):min(raw,reserve);
 const quotedCloseFee=lots.reduce((n,p)=>n+ceil(p.notional*TERMS.closeBps,BPS),0n),gross=margin+pnl,closeFee=min(gross,quotedCloseFee),payout=gross-closeFee;
 const reason:History["reason"]=(pnl<0n?-pnl:0n)+closeFee>=margin*TERMS.koBps/BPS?"KO":pnl===reserve?"CAP":"VOLUNTARY";
 const distance=(margin*TERMS.koBps/BPS-quotedCloseFee)*entry/notional;
 const liquidation=lots[0].side==="long"?entry-distance:entry+distance;
 const capDistance=reserve*entry/notional,capPrice=lots[0].side==="long"?entry+capDistance:entry>capDistance?entry-capDistance:0n;
 return {margin,notional,reserve,openFee,entry,pnl,closeFee,payout,net:payout-margin-openFee,reason,liquidation,capPrice,leverage:leverageLabel(notional,margin)};
}
export function groupPositions(s:Ledger){
 const groups=new Map<string,Position[]>();
 for(const p of s.positions){const id=groupKey(p.market,p.side),lots=groups.get(id)??[];lots.push(p);groups.set(id,lots);}
 return [...groups].map(([id,lots])=>({id,market:lots[0].market,side:lots[0].side,ids:lots.map(p=>p.id),...groupValue(lots,s.marks[lots[0].market])}));
}
function checked(s:Ledger,id:string,ids:readonly string[],revision:number){
 if(s.revision!==revision)throw Error("Price or account changed; review again");
 const current=s.positions.filter(p=>groupKey(p.market,p.side)===id);
 if(!current.length||current.length!==ids.length||current.some((p,i)=>p.id!==ids[i]))throw Error("Position changed; review again");
 return current;
}
function settle(s:Ledger,lots:readonly Position[],remaining:Position[],nextId:number,forced?:History["reason"]){
 const mark=s.marks[lots[0].market],q=groupValue(lots,mark),reason=forced??q.reason;
 // Payout allocated for history only; all balance, fee and vault changes use group totals.
 let paid=0n;
 const history=lots.map((p,i)=>{const payout=i===lots.length-1?q.payout-paid:q.payout*p.margin/q.margin;paid+=payout;return {position:p,mark,payout,net:payout-p.margin-p.openFee,reason};});
 if(s.vault-q.pnl<0n)throw Error("Insufficient funded backing");
 return {...s,balance:s.balance+q.payout,vault:s.vault-q.pnl,fees:s.fees+q.closeFee,positions:remaining,history:[...history,...s.history].slice(0,1000),nextId,revision:s.revision+1};
}
export function closeGroup(s:Ledger,id:string,ids:readonly string[],revision:number){
 const lots=checked(s,id,ids,revision);return settle(s,lots,s.positions.filter(p=>!ids.includes(p.id)),s.nextId);
}
export function reductionQuote(s:Ledger,id:string,ids:readonly string[],revision:number,pct:number){
 if(![25,50,75].includes(pct))throw Error("Choose 25%, 50% or 75%");
 const lots=checked(s,id,ids,revision);
 if(groupValue(lots,s.marks[lots[0].market]).reason!=="VOLUNTARY")throw Error("Position requires settlement");
 let nextId=s.nextId;
 const slices:Position[]=[],remainders:Position[]=[];
 for(const p of lots){
  const margin=p.margin*BigInt(pct)/100n,left=p.margin-margin;
  const reserve=p.reserve*margin/p.margin,fee=p.openFee*margin/p.margin;
  if(margin<SANDBOX_MIN_MARGIN||left<SANDBOX_MIN_MARGIN||reserve<=0n||p.reserve-reserve<=0n)throw Error("Position too small for this reduction");
  slices.push({...p,id:"DEMO-"+nextId++,margin,notional:margin*BigInt(p.leverage),reserve,openFee:fee});
  remainders.push({...p,margin:left,notional:left*BigInt(p.leverage),reserve:p.reserve-reserve,openFee:p.openFee-fee});
 }
 const remaining=groupValue(remainders,s.marks[lots[0].market]);
 if(remaining.reason!=="VOLUNTARY")throw Error("Reduction would leave a position requiring settlement");
 return {slices,remainders,nextId,quote:groupValue(slices,s.marks[lots[0].market]),remaining};
}
export function reduceGroup(s:Ledger,id:string,ids:readonly string[],revision:number,pct:number){
 const plan=reductionQuote(s,id,ids,revision,pct);
 const remaining=s.positions.map(p=>plan.remainders.find(x=>x.id===p.id)??p);
 return settle(s,plan.slices,remaining,plan.nextId,"VOLUNTARY");
}
export function moveGrouped(s:Ledger,market:string,bps:number):Ledger{
 if(!Object.hasOwn(s.marks,market)||!Number.isInteger(bps)||Math.abs(bps)>1000||bps===0)throw Error("Invalid replay step");
 const mark=s.marks[market]*BigInt(10000+bps)/10000n;
 if(mark<=0n||mark>100000n*PRICE_UNIT)throw Error("Invalid replay price");
 let next={...s,marks:{...s.marks,[market]:mark},revision:s.revision+1};
 for(const g of groupPositions(next).filter(p=>p.market===market&&p.reason!=="VOLUNTARY"))next=closeGroup(next,g.id,g.ids,next.revision);
 return next;
}
