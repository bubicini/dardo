// H1 deterministic reference only. Not a signer, oracle, or live executor.
// Simulated identities and wallets; no external LP ownership.
function buildEngine(){
 const BPS=10000n,U64=(1n<<64n)-1n,MAX_NOTIONAL=1000000000000000n,MAX_PRICE=100000000000000000000000n,MIN_MARGIN=10000000n,FEE=6n,KO=8500n;
 const min=(...a)=>a.reduce((x,y)=>x<y?x:y),max=(a,b)=>a>b?a:b,abs=a=>a<0n?-a:a,ceil=(a,b)=>(a+b-1n)/b;
 const req=(x,m)=>{if(!x)throw Error(m);},u=x=>typeof x==="bigint"&&x>=0n&&x<=U64,name=x=>typeof x==="string"&&x.length>0&&x.length<=128,price=x=>typeof x==="bigint"&&x>0n&&x<=MAX_PRICE,sum=a=>a.reduce((x,y)=>x+y,0n);
 const clone=s=>({...s,wallets:new Map(s.wallets),markets:new Map(s.markets),positions:new Map(s.positions)});
 const assets=s=>s.vault+s.treasury+sum([...s.wallets.values()])+sum([...s.positions.values()].flatMap(p=>p.legs.map(l=>l.margin)));
 function exposure(s,market){
  const rows=[...s.positions.values()].filter(p=>market===undefined||p.market===market);
  let long=0n,short=0n,reserved=0n,paired=0n,vaultLong=0n,vaultShort=0n;
  for(const p of rows){reserved+=p.reserve;if(p.kind==="pair")paired+=p.legs[0].notional;
   for(const l of p.legs){if(l.side==="long"){long+=l.notional;if(p.kind==="vault")vaultLong+=l.notional;}else{short+=l.notional;if(p.kind==="vault")vaultShort+=l.notional;}}
  }
  return {long,short,gross:long+short,reserved,paired,vaultLong,vaultShort,vaultGross:vaultLong+vaultShort,unmatchedSkew:vaultLong-vaultShort};
 }
 function invariant(s){
  req([s.vault,s.floor,s.treasury,s.totalAssets,s.nextId,...s.wallets.values()].every(u),"invalid-ledger");
  req(assets(s)===s.totalAssets,"asset-conservation");
  req(exposure(s).reserved<=s.vault,"unbacked-reserve");
  for(const [id,p] of s.positions){
   req(id===p.id&&s.markets.has(p.market)&&p.legs.every(l=>s.wallets.has(l.owner)),"position-identity");
   req(p.kind==="vault"?p.legs.length===1&&p.reserve===p.legs[0].profitCap:p.kind==="pair"&&p.reserve===0n&&p.legs.length===2&&p.legs[0].owner!==p.legs[1].owner&&p.legs[0].side==="long"&&p.legs[1].side==="short"&&p.legs[0].notional===p.legs[1].notional&&p.legs[0].entry===p.legs[1].entry&&p.legs[0].profitCap<=p.legs[1].margin&&p.legs[1].profitCap<=p.legs[0].margin,"position-backing");
  }
  return true;
 }
 function createLedger({vault,floor,protocolOwner,wallets,markets}){
  req(u(vault)&&u(floor)&&floor<=vault&&name(protocolOwner)&&Array.isArray(wallets)&&Array.isArray(markets),"invalid-ledger-input");
  const w=new Map(),m=new Map();
  for(const [id,balance] of wallets){req(name(id)&&u(balance)&&!w.has(id),"invalid-wallet");w.set(id,balance);}
  req(w.has(protocolOwner),"unknown-protocol-owner");
  for(const p of markets){req(name(p.id)&&!m.has(p.id)&&[p.maxGross,p.maxReserve,p.maxSkew].every(u)&&p.maxGross>0n&&p.maxSkew<=p.maxGross&&Number.isInteger(p.maxLeverage)&&p.maxLeverage>=1&&p.maxLeverage<=100,"invalid-market");m.set(p.id,Object.freeze({...p}));}
  const s={vault,floor,protocolOwner,treasury:0n,wallets:w,markets:m,positions:new Map(),nextId:1n,totalAssets:vault+sum([...w.values()])};
  invariant(s);return s;
 }
 function debit(s,owner,amount){const b=s.wallets.get(owner);req(u(amount)&&b!==undefined&&b>=amount,"wallet-capacity");s.wallets.set(owner,b-amount);}
 function credit(s,owner,amount){const b=s.wallets.get(owner);req(b!==undefined&&u(amount)&&u(b+amount),"wallet-credit");s.wallets.set(owner,b+amount);}
 function fees(s,amount){req(u(amount),"invalid-fee");const lp=amount/2n;s.vault+=lp;s.treasury+=amount-lp;}
 function leg(input,p){
  const {owner,side,margin,leverage,entry,profitCap}=input;
  req(name(owner)&&["long","short"].includes(side)&&u(margin)&&margin>=MIN_MARGIN&&Number.isInteger(leverage)&&leverage>=1&&leverage<=p.maxLeverage&&price(entry)&&u(profitCap)&&profitCap>0n,"invalid-order");
  const notional=margin*BigInt(leverage),fee=ceil(notional*FEE,BPS);
  req(notional<=MAX_NOTIONAL&&u(margin+profitCap)&&fee<margin*KO/BPS&&(side!=="short"||profitCap<=notional),"invalid-economics");
  return Object.freeze({owner,side,margin,leverage,entry,profitCap,notional,fee});
 }
 function market(s,id){const p=s.markets.get(id);req(p,"unknown-market");return p;}
 function admit(s,id){
  const p=market(s,id),e=exposure(s,id),g=exposure(s);
  req(e.gross<=p.maxGross&&e.reserved<=p.maxReserve&&abs(e.unmatchedSkew)<=p.maxSkew,"market-capacity");
  req(s.vault>=s.floor&&g.reserved<=s.vault-s.floor,"protected-vault-capacity");
  // This is an intermediate state: fees have been debited but not allocated.
  // Full invariant must run only after the fee distribution is committed.
 }
 function append(s,id,kind,legs,reserve){
  const pos=Object.freeze({id:String(s.nextId),market:id,kind,legs:Object.freeze(legs),reserve});
  s.nextId++;s.positions.set(pos.id,pos);return pos;
 }
 function openVault(state,id,input){
  invariant(state);const s=clone(state),l=leg(input,market(s,id));
  req(state.vault>=state.floor&&exposure(state).reserved+l.profitCap<=state.vault-state.floor,"protected-vault-capacity");
  debit(s,l.owner,l.margin+l.fee);
  const pos=append(s,id,"vault",[l],l.profitCap);
  admit(s,id);fees(s,l.fee);invariant(s);
  return {state:s,position:pos,executionAuthorized:false};
 }
 function openPair(state,id,long,short){
  invariant(state);const s=clone(state),p=market(s,id),a=leg(long,p),b=leg(short,p);
  req(long.atomicCloseConsent===true&&short.atomicCloseConsent===true&&a.owner!==b.owner&&a.side==="long"&&b.side==="short"&&a.entry===b.entry&&a.notional===b.notional,"invalid-pair");
  req(a.profitCap<=b.margin&&b.profitCap<=a.margin,"unfunded-pair");
  debit(s,a.owner,a.margin+a.fee);debit(s,b.owner,b.margin+b.fee);
  const pos=append(s,id,"pair",[a,b],0n);admit(s,id);fees(s,a.fee+b.fee);invariant(s);
  return {state:s,position:pos,executionAuthorized:false};
 }
 function rawPnl(l,mark){const d=(mark-l.entry)*(l.side==="long"?1n:-1n),num=l.notional*abs(d);return d<0n?-min(ceil(num,l.entry),l.margin):min(num/l.entry,l.profitCap);}
 function settlement(l,pnl){
  const gross=l.margin+pnl,fee=min(gross,l.fee),ko=max(0n,-pnl)+fee>=l.margin*KO/BPS;
  req(gross>=0n&&pnl<=l.profitCap,"invalid-settlement");
  return {owner:l.owner,side:l.side,pnl,fee,payout:gross-fee,ko,cap:pnl===l.profitCap};
 }
 function quoteClose(state,id,mark){
  const p=state.positions.get(id);req(p&&price(mark),"invalid-close");
  if(p.kind==="vault")return [settlement(p.legs[0],rawPnl(p.legs[0],mark))];
  const [a,b]=p.legs,d=mark-a.entry,amount=a.notional*abs(d)/a.entry;
  const pnl=d>=0n?min(amount,a.profitCap,b.margin):-min(amount,b.profitCap,a.margin);
  return [settlement(a,pnl),settlement(b,-pnl)];
 }
 function close(state,id,mark,{actor,permissionless=false}={}){
  invariant(state);const p=state.positions.get(id),rows=quoteClose(state,id,mark);
  req(permissionless?rows.some(r=>r.ko||r.cap):p.legs.some(l=>l.owner===actor),"close-not-authorized");
  const s=clone(state);s.positions.delete(id);
  if(p.kind==="vault")s.vault-=rows[0].pnl;
  for(const r of rows){credit(s,r.owner,r.payout);fees(s,r.fee);}
  invariant(s);return {state:s,settlements:rows,executionAuthorized:false};
 }
 function fund(state,owner,amount){
  invariant(state);req(owner===state.protocolOwner&&u(amount)&&amount>0n,"invalid-funding");const s=clone(state);debit(s,owner,amount);s.vault+=amount;invariant(s);return s;
 }
 function withdraw(state,owner,amount){
  invariant(state);req(owner===state.protocolOwner,"withdrawal-authority");
  req(u(amount)&&amount>0n&&state.vault>=state.floor&&amount<=state.vault-state.floor-exposure(state).reserved,"withdrawal-capacity");
  const s=clone(state);s.vault-=amount;credit(s,owner,amount);invariant(s);return s;
 }
 function capacity(state,id,{owner,side,leverage,entry}){
  const p=market(state,id),balance=state.wallets.get(owner);
  req(balance!==undefined&&["long","short"].includes(side)&&Number.isInteger(leverage)&&leverage>=1&&leverage<=p.maxLeverage&&price(entry),"invalid-capacity");
  const l=BigInt(leverage),fits=m=>{
   if(m<MIN_MARGIN)return false;
   const n=m*l,target=max(ceil(n,5n),m*10n),profitCap=side==="short"?min(n,target):target;
   try{openVault(state,id,{owner,side,margin:m,leverage,entry,profitCap});return true;}catch{return false;}
  };
  if(!fits(MIN_MARGIN))return {maxMargin:0n,maxNotional:0n,executionAuthorized:false};
  let lo=MIN_MARGIN,hi=min(balance,MAX_NOTIONAL/l);
  while(lo<hi){const mid=(lo+hi+1n)/2n;if(fits(mid))lo=mid;else hi=mid-1n;}
  return {maxMargin:lo,maxNotional:lo*l,executionAuthorized:false};
 }
 return {createLedger,assets,exposure,invariant,openVault,openPair,quoteClose,close,fund,withdraw,capacity};
}
const engine=buildEngine();
export const {createLedger,assets,exposure,invariant,openVault,openPair,quoteClose,close,fund,withdraw,capacity}=engine;
