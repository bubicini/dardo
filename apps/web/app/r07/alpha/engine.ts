// Browser-only illustrative ledger. Uses the protocol SDK, not a Solana sender.
import { quote, PRICE_MAX, type Side } from '../../../../../packages/sdk/quote.ts';
export const SOL = 1_000_000_000n;
export const PRICE_UNIT = 10n ** 18n;
export const TERMS = Object.freeze({cap:0n,openBps:6n,closeBps:6n,koBps:8500n,rewardCap:0n});
export const MIN_MARGIN=10_000_000n, MAX_NOTIONAL=5n*SOL, MAX_RESERVE=400_000_000n;
const MIN_VAULT=5n*SOL, MARKET_GROSS=10n*SOL, MARKET_RESERVE=2n*SOL;
// The sandbox follows the SDK's actual arithmetic bounds, not pilot limits.
export const MAX_DEMO_CAPITAL=1_000_000n*SOL, SDK_MAX_NOTIONAL=1_000_000n*SOL, SANDBOX_MIN_MARGIN=10_000n;
const min=(...v:bigint[])=>v.reduce((a,b)=>a<b?a:b);
const requireOk=(v:unknown,m:string)=>{if(!v)throw Error(m);};
export type Position={id:string;market:string;side:Side;margin:bigint;leverage:number;entry:bigint;reserve:bigint;notional:bigint;openFee:bigint};
export type History={position:Position;mark:bigint;net:bigint;payout:bigint;reason:'KO'|'CAP'|'VOLUNTARY'};
export type Ledger={balance:bigint;vault:bigint;fees:bigint;marks:Record<string,bigint>;positions:Position[];history:History[];nextId:number;revision:number;sandbox?:true;lpShares?:bigint;poolShares?:bigint};
export function initialLedger(marks:Record<string,bigint>,virtualCapital?:bigint):Ledger{
 requireOk(Object.keys(marks).length>0&&Object.values(marks).every(m=>m>0n&&m<=PRICE_MAX),'Invalid market marks');
 if(virtualCapital!==undefined){
  requireOk(typeof virtualCapital==="bigint"&&virtualCapital>=SANDBOX_MIN_MARGIN&&virtualCapital<=MAX_DEMO_CAPITAL,"Virtual balance must be 0.00001–1,000,000 SOL");
  const backing=virtualCapital*100n+MIN_VAULT;
  return {balance:virtualCapital,vault:backing>51n*SOL?backing:51n*SOL,fees:0n,marks:{...marks},positions:[],history:[],nextId:1,revision:0,sandbox:true};
 }
 return {balance:2n*SOL,vault:51n*SOL,fees:0n,marks:{...marks},positions:[],history:[],nextId:1,revision:0};
}
export function reserved(s:Ledger){return s.positions.reduce((sum,p)=>sum+p.reserve,0n);}
export function gross(s:Ledger,market?:string){return s.positions.filter(p=>!market||p.market===market).reduce((sum,p)=>sum+p.notional,0n);}
export function total(s:Ledger){return s.balance+s.vault+s.fees+s.positions.reduce((sum,p)=>sum+p.margin,0n);}
export function parseMargin(v:string){if(!/^\d{1,9}(\.\d{0,9})?$/.test(v))return 0n;const [a,b='']=v.split('.');return BigInt(a)*SOL+BigInt(b.padEnd(9,'0'));}
export function money(v:bigint){const neg=v<0n,a=neg?-v:v;return (neg?'−':'')+String(a/SOL)+(a%SOL?'.'+String(a%SOL).padStart(9,'0').replace(/0+$/,''):'')+' SOL';}
export function price(v:bigint){const digits=String(v%PRICE_UNIT).padStart(18,'0');return String(v/PRICE_UNIT)+'.'+(v>0n&&v<1_000_000n?digits:digits.slice(0,12));}
export function maxMargin(s:Ledger,market:string,leverage:number){if(!Number.isInteger(leverage)||leverage<1||leverage>100)return 0n;const l=BigInt(leverage);const cap=s.sandbox?SDK_MAX_NOTIONAL:MAX_NOTIONAL,remaining=(s.sandbox?SDK_MAX_NOTIONAL:MARKET_GROSS)-gross(s,market);return remaining<=0n?0n:min(s.balance*10000n/(10000n+l*6n),cap/l,remaining/l);}
export function prepare(s:Ledger,market:string,side:Side,margin:bigint,leverage:number){
 requireOk(Object.hasOwn(s.marks,market)&&Number.isInteger(leverage)&&leverage>=1&&leverage<=100&&['long','short'].includes(side),'Select a valid market and leverage');
 const entry=s.marks[market],notional=margin*BigInt(leverage);
 requireOk(margin>=(s.sandbox?SANDBOX_MIN_MARGIN:MIN_MARGIN),s.sandbox?'Minimum margin is 0.00001 SOL':'Minimum margin is 0.01 SOL');requireOk(margin<=maxMargin(s,market,leverage),s.sandbox?'Virtual balance or SDK notional limit':'Position or demo balance limit');
 const marketReserved=s.positions.filter(p=>p.market===market).reduce((sum,p)=>sum+p.reserve,0n);
 const positionReserve=s.sandbox?notional*8n/100n:MAX_RESERVE;
 const reserve=min(positionReserve,s.vault-MIN_VAULT-reserved(s),s.sandbox?SDK_MAX_NOTIONAL-marketReserved:MARKET_RESERVE-marketReserved,side==='short'?notional:positionReserve);
 requireOk(reserve>0n,'No available profit reserve');
 const q=quote({margin,leverage:BigInt(leverage),entry,mark:entry,side,terms:TERMS,permissionless:false,profitReserve:reserve});
 requireOk(s.balance>=margin+q.openFee&&s.positions.length<32,'Insufficient demo balance or position slots');
 const distance=(margin*TERMS.koBps/10000n-q.closeFee)*entry/notional;
 return {revision:s.revision,market,side,margin,leverage,entry,reserve,notional,openFee:q.openFee,closeFee:q.closeFee,liquidation:side==='long'?entry-distance:entry+distance,capPrice:side==='long'?entry+reserve*entry/notional:entry-reserve*entry/notional};
}
export type Prepared=ReturnType<typeof prepare>;
export function open(s:Ledger,p:Prepared):Ledger{
 requireOk(s.revision===p.revision,'Quote changed; review again');const exact=prepare(s,p.market,p.side,p.margin,p.leverage);
 requireOk(Object.keys(exact).every(k=>exact[k as keyof Prepared]===p[k as keyof Prepared]),'Quote terms changed');
 const position:Position={id:'DEMO-'+s.nextId,market:p.market,side:p.side,margin:p.margin,leverage:p.leverage,entry:p.entry,reserve:p.reserve,notional:p.notional,openFee:p.openFee};
 return {...s,balance:s.balance-p.margin-p.openFee,fees:s.fees+p.openFee,positions:[...s.positions,position],nextId:s.nextId+1,revision:s.revision+1};
}
export function value(s:Ledger,p:Position){return quote({margin:p.margin,leverage:BigInt(p.leverage),entry:p.entry,mark:s.marks[p.market],side:p.side,terms:TERMS,permissionless:false,profitReserve:p.reserve});}
export function close(s:Ledger,id:string):Ledger{
 const p=s.positions.find(p=>p.id===id);if(!p)throw Error('Position already settled');const q=value(s,p);
 const reason=q.reason;if(reason!=='KO'&&reason!=='CAP'&&reason!=='VOLUNTARY')throw Error('Unknown settlement reason');
 const h:History={position:p,mark:s.marks[p.market],net:q.payout-p.margin-p.openFee,payout:q.payout,reason};
 return {...s,balance:s.balance+q.payout,vault:s.vault-q.pnl,fees:s.fees+q.closeFee,positions:s.positions.filter(p=>p.id!==id),history:[h,...s.history].slice(0,1000),revision:s.revision+1};
}
export function move(s:Ledger,market:string,bps:number):Ledger{
 requireOk(Object.hasOwn(s.marks,market)&&Number.isInteger(bps)&&Math.abs(bps)<=1000&&bps!==0,'Invalid replay step');
 const mark=s.marks[market]*BigInt(10000+bps)/10000n;requireOk(mark>0n&&mark<=PRICE_MAX,'Invalid replay price');
 let next={...s,marks:{...s.marks,[market]:mark},revision:s.revision+1};
 for(const p of next.positions.filter(p=>p.market===market)){if(value(next,p).reason!=='VOLUNTARY')next=close(next,p.id);}
 return next;
}

// A repeatable, side-independent market tape; it never reads positions to select prices.
// Alternating regimes and pullbacks are illustrative, not market observations.
export function demoMoveBps(tick:number):number{
 const n=((tick%72)+72)%72,dir=n<30?1:n<60?-1:1;
 const magnitude=[30,46,22,65,39,15,55,36,80,28,45,60][n%12];
 return dir*magnitude*(n%9===6?-1:1);
}
export function advanceDemo(s:Ledger,marketTicks:readonly {market:string;tick:number}[]):Ledger{
 let next=s;
 for(const {market,tick} of marketTicks)next=move(next,market,demoMoveBps(tick));
 return next;
}

// Local Alpha LP model. Initial virtual backing belongs to seed shares;
// user deposits acquire proportional shares, rather than minting a fixed SOL claim.
export function liquidity(s:Ledger){
 const supply=s.poolShares??s.vault,shares=s.lpShares??0n;
 const equity=supply>0n?shares*s.vault/supply:0n;
 const available=s.positions.length?0n:min(equity,s.vault>MIN_VAULT?s.vault-MIN_VAULT:0n);
 return {supply,shares,equity,available};
}
export function fundPool(s:Ledger,amount:bigint):Ledger{
 requireOk(s.sandbox&&s.positions.length===0,"Close open positions before adjusting liquidity");
 requireOk(amount>=SANDBOX_MIN_MARGIN&&amount<=s.balance,"Insufficient available virtual SOL");
 const {supply,shares}=liquidity(s),minted=amount*supply/s.vault;
 requireOk(minted>0n,"Deposit too small");
 return {...s,balance:s.balance-amount,vault:s.vault+amount,poolShares:supply+minted,lpShares:shares+minted,revision:s.revision+1};
}
export function withdrawPool(s:Ledger,amount:bigint):Ledger{
 const {supply,shares,equity,available}=liquidity(s);
 requireOk(s.sandbox&&s.positions.length===0,"Close open positions before adjusting liquidity");
 requireOk(amount>0n&&amount<=available,"Amount exceeds withdrawable liquidity");
 const burned=amount===equity?shares:(amount*supply+s.vault-1n)/s.vault;
 requireOk(burned<=shares&&burned<supply,"Invalid share redemption");
 return {...s,balance:s.balance+amount,vault:s.vault-amount,poolShares:supply-burned,lpShares:shares-burned,revision:s.revision+1};
}
