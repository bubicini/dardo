import {reserved,value,liquidity,type Ledger,type Position} from "./engine.ts";
import {addressPattern,referenceImageUrl,type ReferenceMarket} from "./reference-data.ts";

export const SESSION_KEY="dardo.alpha.session.v1";
export type DemoSession={ledger:Ledger;external:Record<string,ReferenceMarket>;ticks:Record<string,number>;symbol:string};
const integer=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
const amount=(n:unknown):n is bigint=>typeof n==="bigint"&&n>=0n;
const keyOk=(k:string)=>/^(CLAUDIA|STONK|mihao|NIO|TROLL)$/.test(k)||k.startsWith("mint:")&&addressPattern.test(k.slice(5));
export function encodeSession(s:DemoSession){return JSON.stringify({version:1,...s},(_,v)=>typeof v==="bigint"?{"$sol":String(v)}:v);}
export function decodeSession(raw:string):DemoSession{
 if(raw.length>2000000)throw Error("Saved account too large");
 const s=JSON.parse(raw,(_,v)=>v&&typeof v==="object"&&Object.keys(v).length===1&&typeof v.$sol==="string"&&/^-?\d{1,40}$/.test(v.$sol)?BigInt(v.$sol):v);
 if(s?.version!==1||!s.ledger||!s.external||!s.ticks)throw Error("Unsupported saved account");
 const l:Ledger=s.ledger;
 if(!amount(l.balance)||!amount(l.vault)||!amount(l.fees)||l.sandbox!==true||!integer(l.revision)||!integer(l.nextId)||l.nextId<1||!l.marks||!Object.hasOwn(l.marks,s.symbol)||!Array.isArray(l.positions)||!Array.isArray(l.history)||l.positions.length>32||l.history.length>1000)throw Error("Invalid saved account");
 const keys=Object.keys(l.marks);
 if(!["CLAUDIA","STONK","mihao","NIO","TROLL"].every(k=>Object.hasOwn(l.marks,k))||keys.length>105||keys.some(k=>!keyOk(k)||!amount(l.marks[k])||l.marks[k]<=0n||l.marks[k]>100000000000000000000000n))throw Error("Invalid saved markets");
 const ids=new Set<string>();
 function position(p:Position){
  if(!p||!/^DEMO-\d+$/.test(p.id)||ids.has(p.id)||!Object.hasOwn(l.marks,p.market)||!["long","short"].includes(p.side)||!integer(p.leverage)||p.leverage<1||p.leverage>100||![p.margin,p.entry,p.reserve,p.notional,p.openFee].every(amount)||p.margin<=0n||p.entry<=0n||p.reserve<=0n||p.notional!==p.margin*BigInt(p.leverage)||Number(p.id.slice(5))>=l.nextId)throw Error("Invalid saved position");
  ids.add(p.id);
 }
 for(const p of l.positions){position(p);value(l,p);}
 for(const h of l.history){position(h.position);if(!amount(h.mark)||h.mark<=0n||!amount(h.payout)||typeof h.net!=="bigint"||!["KO","CAP","VOLUNTARY"].includes(h.reason))throw Error("Invalid saved settlement");}
 if(reserved(l)>l.vault||!amount(l.lpShares??0n)||!amount(l.poolShares??l.vault)||liquidity(l).shares>liquidity(l).supply||liquidity(l).supply<=0n)throw Error("Invalid saved reserves");
 const external:Record<string,ReferenceMarket>={};
 for(const [k,v] of Object.entries(s.external)){
  const r=v as ReferenceMarket;
  if(!Object.hasOwn(l.marks,k)||!r||!addressPattern.test(r.mint)||!addressPattern.test(r.pool)||typeof r.symbol!=="string"||typeof r.name!=="string"||typeof r.mark!=="string"||!/^\d{1,24}$/.test(r.mark)||k.startsWith("mint:")&&k.slice(5)!==r.mint)throw Error("Invalid saved reference");
  external[k]={...r,imageUrl:referenceImageUrl(r.imageUrl)};
 }
 if(keys.some(k=>k.startsWith("mint:")&&!external[k]))throw Error("Missing saved reference");
 const ticks:Record<string,number>={};
 for(const [k,v] of Object.entries(s.ticks)){if(Object.hasOwn(l.marks,k)&&integer(v))ticks[k]=v;}
 return {ledger:l,external,ticks,symbol:s.symbol};
}
