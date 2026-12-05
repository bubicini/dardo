// H4.2b1 terminal-side review controller: explicit user consent, sign only,
// validate exact bytes on the server. No broadcast or wallet signAndSend API.
const isHex=(v,n)=>typeof v==="string"&&v.length===n&&/^[0-9a-f]+$/.test(v);
const wire=v=>typeof v==="string"&&v.length>0&&v.length<=1644&&/^[A-Za-z0-9+/]+={0,2}$/.test(v);
function freeze(value){
 if(value&&typeof value==="object"&&!Object.isFrozen(value)){Object.values(value).forEach(freeze);Object.freeze(value);}
 return value;
}
export function createHybridReviewClient({fetcher=globalThis.fetch,now=Date.now,connectedOwner}){
 if(typeof fetcher!=="function"||typeof connectedOwner!=="function")throw Error("Missing wallet review dependencies");
 let current=null,busy=false,generation=0;
 async function call(action,body){
  const response=await fetcher("/api/hybrid/review/"+action,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  if(!response.ok)throw Error("Review unavailable; request a new review");
  const data=await response.json();
  if(data?.ok!==true||data.result?.executionAuthorized!==false)throw Error("Unexpected execution mode");
  return data.result;
 }
 function clear(){current=null;generation++;}
 async function prepare(body){
  if(busy)throw Error("Review in progress");
  clear();const epoch=generation,owner=connectedOwner();
  if(!owner||body?.owner!==owner)throw Error("Wallet changed");
  busy=true;
  try{
   const r=await call("prepare",body);
   if(epoch!==generation||connectedOwner()!==owner||r.review?.owner!==owner||r.review?.mint!==body.mint||r.review?.side!==body.side||r.review?.margin!==body.margin||r.review?.leverage!==body.leverage||!isHex(r.id,48)||!isHex(r.digest,64)||!wire(r.unsignedWire)||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=now()||!Array.isArray(r.review.legs)||r.review.legs.length===0||r.review.legs.some(l=>!["pair","vault"].includes(l.kind)||l.coClose!==(l.kind==="pair")))throw Error("Invalid or expired review");
   current=freeze(r);return current;
  }finally{busy=false;}
 }
 async function signAndValidate({review,acceptedDigest,acceptCoClose,signWire}){
  if(busy||!current||review!==current||acceptedDigest!==current.digest||typeof signWire!=="function")throw Error("Explicit current review required");
  if(current.review.legs.some(l=>l.coClose)&&acceptCoClose!==true)throw Error("Paired legs close together; explicit consent required");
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
 return Object.freeze({prepare,signAndValidate,clear});
}
