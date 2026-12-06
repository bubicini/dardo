// H4.2b1 terminal-side review controller: explicit user consent, sign only,
// validate exact bytes on the server. No broadcast or wallet signAndSend API.
const isHex=(v,n)=>typeof v==="string"&&v.length===n&&/^[0-9a-f]+$/.test(v);
const wire=v=>typeof v==="string"&&v.length>0&&v.length<=1644&&/^[A-Za-z0-9+/]+={0,2}$/.test(v);
const key=v=>typeof v==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
const integer=v=>typeof v==="string"&&/^(0|[1-9][0-9]{0,38})$/.test(v);
const signed=v=>typeof v==="string"&&/^-?(0|[1-9][0-9]{0,38})$/.test(v);
const numeric=(o,fields)=>fields.every(k=>integer(o?.[k]));
const side=v=>["long","short"].includes(v);
const lev=v=>Number.isInteger(v)&&v>=1&&v<=100;
function pairTerms(t){
 return t&&side(t.makerSide)&&lev(t.makerLeverage)&&lev(t.takerLeverage)&&t.atomicCloseConsent===true&&numeric(t,["nonce","makerMargin","takerMargin","makerCap","takerCap","limitPrice","expiresAtSlot"]);
}
function lifecycleMatches(r,b){
 if(!r||r.action!==b.action||r.executionAuthorized!==false||!key(r.address)||!numeric(r,["networkFeeBudget","maxWalletDebit"]))return false;
 if(b.action==="place-order"){
  const t=r.terms;
  return r.coClose===true&&b.acceptCoClose===true&&pairTerms(t)&&t.makerSide===b.side&&["makerMargin","makerLeverage","takerMargin","takerLeverage","makerCap","takerCap","limitPrice"].every(k=>t[k]===b[k])&&numeric(r,["notional","openingFee","escrow","rent","traderRent"])&&BigInt(r.openingFee)<=BigInt(b.maxOpenFee);
 }
 if(r.address!==b.address)return false;
 if(b.action==="cancel-order")return r.coClose===false&&r.maker===b.owner&&pairTerms(r.terms)&&numeric(r,["notional","escrow","fee","rent","minimumReviewedRefund"]);
 if(!numeric(r,["payout","minPayout","mark","entry","notional","sequence","expiresAtSlot"])||r.minPayout!==b.minPayout||BigInt(r.payout)<BigInt(b.minPayout))return false;
 if(b.action==="close-position")return r.coClose===false&&side(r.side)&&lev(r.leverage)&&numeric(r,["nonce","margin","profitCap","closeFee"])&&signed(r.pnl)&&["VOLUNTARY","KO","CAP"].includes(r.reason);
 if(b.action==="close-pair")return r.coClose===true&&b.acceptCoClose===true&&pairTerms(r.terms)&&key(r.maker)&&key(r.taker)&&r.maker!==r.taker&&[r.maker,r.taker].includes(b.owner)&&numeric(r,["makerPayout","takerPayout","makerFee","takerFee"])&&signed(r.makerPnl)&&signed(r.takerPnl)&&r.payout===(r.maker===b.owner?r.makerPayout:r.takerPayout);
 return false;
}
function validInventory(r,b){
 if(r?.market?.absoluteReserve!==undefined&&(r.market.absoluteReserve!==true||!r.market.reserveByTier||Object.keys(r.market.reserveByTier).length!==5||![5,10,25,50,100].every(t=>integer(r.market.reserveByTier[t])&&r.market.reserveByTier[t].length<=20&&BigInt(r.market.reserveByTier[t])<=BigInt(r.market.maxReserve))))return false;
 return (r?.market===undefined||(numeric(r.market,["mark","volatility","maxReserve","maxNotional","openInterest"])&&Number.isInteger(r.market.riskCap)&&r.market.riskCap>=0&&r.market.riskCap<=100))&&r?.owner===b.owner&&r.mint===b.mint&&r.complete===false&&r.executionAuthorized===false&&Number.isSafeInteger(r.context)&&r.context>=0&&integer(r.slot)&&typeof r.active==="boolean"&&["Active","Reduce only","Warmup","Stale","Halted"].includes(r.oracleStatus)&&Array.isArray(r.rows)&&r.rows.length<=72&&new Set(r.rows.map(x=>x?.address)).size===r.rows.length&&r.rows.every(x=>x&&key(x.address)&&side(x.side)&&lev(x.leverage)&&numeric(x,["margin","notional","profitCap"])&&(["position","pair"].includes(x.kind)?integer(x.entry):x.kind==="order"&&numeric(x,["escrow","limitPrice","expiresAtSlot"])));
}
function freeze(value){
 if(value&&typeof value==="object"&&!Object.isFrozen(value)){Object.values(value).forEach(freeze);Object.freeze(value);}
 return value;
}
export function createHybridReviewClient({fetcher=globalThis.fetch,now=Date.now,connectedOwner,allowExecution=false}){
 if(typeof fetcher!=="function"||typeof connectedOwner!=="function")throw Error("Missing wallet review dependencies");
 let current=null,busy=false,generation=0,unresolved=null;
 const receiptStates=["PENDING","PENDING_UNKNOWN","EXPIRED_UNRESOLVED","FINALIZED_OK","FINALIZED_ERR"];
 function validReceipt(r,owner,id){return r&&r.owner===owner&&key(r.mint)&&isHex(r.reviewId,48)&&(!id||r.reviewId===id)&&typeof r.signature==="string"&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(r.signature)&&receiptStates.includes(r.state)&&(!r.state.startsWith("FINALIZED_")||(Number.isSafeInteger(r.slot)&&r.slot>=0));}
 async function call(action,body){
  const response=await fetcher("/api/hybrid/review/"+action,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(action==="submit"?45000:20000)});
  if(!response.ok){if(action==="submit"&&response.status===409){const failure=await response.json();if(failure?.ok===false&&failure.code==="PRE_SEND_REJECTED"){const e=Error("Market or review changed. No transaction sent.");e.code="PRE_SEND_REJECTED";throw e;}}throw Error("Review unavailable; request a new review");}
  const data=await response.json();
  if(data?.ok!==true||data.result?.executionAuthorized!==false)throw Error("Unexpected execution mode");
  return data.result;
 }
 function clear(){current=null;generation++;}
 async function prepare(body,execute=false){
  if(execute&&(!allowExecution||unresolved))throw Error("Resolve the previous submission before reviewing again");
  if(busy)throw Error("Review in progress");
  clear();const epoch=generation,owner=connectedOwner();
  if(!owner||body?.owner!==owner)throw Error("Wallet changed");
  busy=true;
  try{
   if(execute){
    const pending=await call("receipt",{owner,reviewId:null});
    if(epoch!==generation||connectedOwner()!==owner)throw Error("Wallet changed");
    if(pending.receipt!==null){if(!validReceipt(pending.receipt,owner,null))throw Error("Invalid pending receipt");unresolved={owner,id:pending.receipt.reviewId};throw Error("Resolve the previous submission before reviewing again");}
   }
   const r=await call(execute?"prepare-execution":"prepare",body);
   if((r.submissionRequested===true)!==execute)throw Error("Review purpose mismatch");
   const opening=!Object.hasOwn(body,"action");
   const matches=opening?r.review?.side===body.side&&r.review?.margin===body.margin&&r.review?.leverage===body.leverage&&Array.isArray(r.review.legs)&&r.review.legs.length>0&&r.review.legs.every(l=>["pair","vault"].includes(l.kind)&&l.coClose===(l.kind==="pair")):lifecycleMatches(r.review,body)&&integer(r.networkFee);
   if(opening&&Object.hasOwn(body,"vaultProfitReserve")&&(!numeric(r.review,["limitPrice","openingFees","rent","networkFeeBudget","maxWalletDebit"])||!integer(r.networkFee)||r.review.limitPrice!==body.limitPrice||BigInt(r.review.openingFees)>BigInt(body.maxTotalOpenFee)||BigInt(r.networkFee)>BigInt(r.review.networkFeeBudget)||BigInt(r.review.maxWalletDebit)!==BigInt(body.margin)+BigInt(r.review.openingFees)+BigInt(r.review.rent)+BigInt(r.review.networkFeeBudget)||!integer(body.vaultProfitReserve)||r.review?.profitCap!==body.vaultProfitReserve||r.review?.legs?.length!==1||r.review.legs[0].kind!=="vault"||r.review.legs[0].profitCap!==body.vaultProfitReserve||r.review.legs[0].notional!==String(BigInt(body.margin)*BigInt(body.leverage))||r.review.legs[0].margin!==body.margin||r.review.legs[0].leverage!==body.leverage||r.review.legs[0].side!==body.side))throw Error("Absolute reserve review changed");
   if(epoch!==generation||connectedOwner()!==owner||r.review?.owner!==owner||r.review?.mint!==body.mint||!matches||!isHex(r.id,48)||!isHex(r.digest,64)||!wire(r.unsignedWire)||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=now())throw Error("Invalid or expired review");
   current=freeze(r);return current;
  }finally{busy=false;}
 }
 async function inventory(body){
  if(busy)throw Error("Review in progress");
  clear();const epoch=generation,owner=connectedOwner();
  if(!owner||body?.owner!==owner)throw Error("Wallet changed");
  busy=true;
  try{
   const r=await call("inventory",body);
   if(epoch!==generation||connectedOwner()!==owner||!validInventory(r,body))throw Error("Invalid inventory");
   return freeze(r);
  }finally{busy=false;}
 }
 // Read-only polling does not clear a review, acquire the signing mutex,
 // or modify the pending submission reference.
 async function readInventory(body){
  const epoch=generation,owner=connectedOwner();
  if(!owner||body?.owner!==owner)throw Error("Wallet changed");
  const r=await call("inventory",body);
  if(epoch!==generation||connectedOwner()!==owner||!validInventory(r,body))throw Error("Invalid inventory");
  return freeze(r);
 }
 async function signAndValidate({review,acceptedDigest,acceptCoClose,signWire}){
  if(busy||!current||current.submissionRequested===true||review!==current||acceptedDigest!==current.digest||typeof signWire!=="function")throw Error("Explicit current review required");
  if((current.review.coClose===true||current.review.legs?.some(l=>l.coClose))&&acceptCoClose!==true)throw Error("Paired legs close together; explicit consent required");
  const r=current;clear();const epoch=generation;busy=true;
  try{
   const check=()=>{if(generation!==epoch||connectedOwner()!==r.review.owner||now()>=r.expiresAt)throw Error("Wallet or review changed");};
   check();const signedWire=await signWire(r.unsignedWire);check();
   if(!wire(signedWire))throw Error("Invalid signed wire");
   const result=await call("validate",{id:r.id,digest:r.digest,signedWire});
   check();if(result.validated!==true||result.reviewId!==r.id)throw Error("Simulation not validated");
   return freeze(result);
  }finally{busy=false;}
 }
 async function signAndSubmit({review,acceptedDigest,acceptCoClose,acceptExecution,signWire}){
  if(!allowExecution||unresolved||busy||!current||current.submissionRequested!==true||review!==current||acceptedDigest!==current.digest||acceptExecution!==true||typeof signWire!=="function")throw Error("Explicit current execution review required");
  if((current.review.coClose===true||current.review.legs?.some(l=>l.coClose))&&acceptCoClose!==true)throw Error("Paired legs close together; explicit consent required");
  const r=current;clear();const epoch=generation;busy=true;
  try{
   const check=()=>{if(generation!==epoch||connectedOwner()!==r.review.owner||now()>=r.expiresAt)throw Error("Wallet or review changed");};
   check();const signedWire=await signWire(r.unsignedWire);check();
   if(!wire(signedWire))throw Error("Invalid signed wire");
   // Once HTTP submission starts, expiry, disconnect or response failure
   // cannot establish that no transaction was sent. Lock until receipt.
   unresolved={owner:r.review.owner,id:r.id};
   let result;
   try{result=await call("submit",{id:r.id,digest:r.digest,signedWire,acceptExecution:true,acceptCoClose:acceptCoClose===true});}
   catch(e){if(e?.code==="PRE_SEND_REJECTED"){unresolved=null;throw e;}throw Error("Submission outcome unknown; reconcile the reviewed transaction before continuing");}
   if(generation!==epoch||connectedOwner()!==r.review.owner)throw Error("Wallet changed; reconcile submission with original wallet");
   if(result.validated!==true||result.reviewId!==r.id||!validReceipt(result.receipt,r.review.owner,r.id)||result.receipt.mint!==r.review.mint)throw Error("Submission outcome unknown; reconcile the reviewed transaction before continuing");
   return freeze(result);
  }finally{busy=false;}
 }
 async function receipt(reviewId=null){
  if(!allowExecution||busy)throw Error("Receipt unavailable");
  const owner=connectedOwner(),epoch=generation;
  if(!owner||unresolved&&unresolved.owner!==owner)throw Error("Wallet changed");
  const id=reviewId??unresolved?.id??null;
  if(id!==null&&!isHex(id,48))throw Error("Invalid receipt reference");
  busy=true;
  try{
   const result=await call("receipt",{owner,reviewId:id});
   if(epoch!==generation||connectedOwner()!==owner)throw Error("Wallet changed");
   if(result.receipt===null){if(id!==null||unresolved){if(result.notSubmitted!==true||result.reviewId!==id)throw Error("Unresolved submission; contact operator");if(unresolved?.id===id)unresolved=null;}return null;}
   if(!validReceipt(result.receipt,owner,id))throw Error("Invalid receipt");
   const row=result.receipt;
   if(row.state.startsWith("FINALIZED_")){if(unresolved?.id===row.reviewId)unresolved=null;}
   else if(!unresolved||unresolved.id===row.reviewId)unresolved={owner,id:row.reviewId};
   return freeze(row);
  }finally{busy=false;}
 }
 return Object.freeze({prepare:body=>prepare(body),inventory,readInventory,signAndValidate,clear,...(allowExecution?{prepareExecution:body=>prepare(body,true),signAndSubmit,receipt,pendingReview:()=>unresolved?{...unresolved}:null}:{})});
}
