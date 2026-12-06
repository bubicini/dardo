// H4.2b1: private HTTP transport for the simulation-only opening gateway.
// Mount only behind a trusted, wallet-bound server session. No public route,
// no fallback authentication, no RPC or transaction submission in this adapter.
const MAX_BODY=4096,MAX_PENDING=64,MAX_INFLIGHT=8;
const ID=/^[0-9a-f]{48}$/, KEY=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const fail=(status,code)=>new Response(JSON.stringify({ok:false,code}),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const ok=result=>new Response(JSON.stringify({ok:true,result}),{headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
export async function readBody(request){
 const length=request.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BODY))throw Error("body");
 if(!request.body)throw Error("body");
 const reader=request.body.getReader(),chunks=[];let size=0,timer;
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),3000);});
  for(;;){
   const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;
   size+=value.byteLength;if(size>MAX_BODY)throw Error("body");
   chunks.push(value);
  }
  const bytes=new Uint8Array(size);let at=0;
  for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
  const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  if(!body||typeof body!=="object"||Array.isArray(body))throw Error("body");
  return body;
 }catch(e){void reader.cancel().catch(()=>{});throw e;}
 finally{clearTimeout(timer);reader.releaseLock();}
}
export function createPrivateHybridHttp({gateway,authenticate,origin,now=Date.now}){
 if(!gateway||typeof gateway.prepare!=="function"||typeof gateway.validate!=="function"||typeof authenticate!=="function")throw Error("Private hybrid dependencies required");
 const url=new URL(origin);
 if(url.origin!==origin||!(url.protocol==="https:"||(url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname))))throw Error("Private origin required");
 const pending=new Map();let inflight=0;
 const clean=()=>{for(const [id,x] of pending)if(x.expiresAt<=now())pending.delete(id);};
 return async function handle(request){
  const path=new URL(request.url).pathname;
  if(!["/api/hybrid/review/prepare","/api/hybrid/review/validate","/api/hybrid/review/inventory","/api/hybrid/review/prepare-execution","/api/hybrid/review/submit","/api/hybrid/review/receipt"].includes(path))return fail(404,"NOT_FOUND");
  if((path.endsWith("/prepare-execution")&&typeof gateway.prepareExecution!=="function")||(path.endsWith("/submit")&&typeof gateway.submit!=="function")||(path.endsWith("/receipt")&&typeof gateway.receipt!=="function"))return fail(404,"NOT_FOUND");
  if(request.method!=="POST")return fail(405,"METHOD_NOT_ALLOWED");
  if(request.headers.get("origin")!==origin||new URL(request.url).origin!==origin)return fail(403,"ORIGIN_REJECTED");
  if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return fail(415,"JSON_REQUIRED");
  if(inflight>=MAX_INFLIGHT)return fail(429,"BUSY");
  inflight++;
  try{
   let session;
   try{session=await authenticate(request);}catch{return fail(401,"SESSION_REQUIRED");}
   if(!session||typeof session.id!=="string"||session.id.length<16||session.id.length>256||typeof session.owner!=="string"||!KEY.test(session.owner))return fail(401,"SESSION_REQUIRED");
   const identity={id:session.id,owner:session.owner};
   let body;
   try{body=await readBody(request);}catch{return fail(400,"INVALID_BODY");}
   clean();
   if(path.endsWith("/inventory")){
    if(body.owner!==identity.owner)return fail(403,"OWNER_MISMATCH");
    if(typeof gateway.inventory!=="function")return fail(404,"NOT_FOUND");
    const result=await gateway.inventory(body);
    if(result?.owner!==identity.owner||result.mint!==body.mint||result.executionAuthorized!==false||result.complete!==false||!Array.isArray(result.rows)||result.rows.length>72)return fail(409,"REVIEW_UNAVAILABLE");
    return ok(result);
   }
   if(path.endsWith("/receipt")){
    if(typeof gateway.receipt!=="function")return fail(404,"NOT_FOUND");
    if(Object.keys(body).length!==2||body.owner!==identity.owner||!Object.hasOwn(body,"reviewId")||!(body.reviewId===null||ID.test(body.reviewId)))return fail(400,"INVALID_BODY");
    const receipt=await gateway.receipt(identity.owner,body.reviewId);
    if(receipt!==null&&receipt.owner!==identity.owner)return fail(409,"REVIEW_UNAVAILABLE");
    return ok({receipt,executionAuthorized:false});
   }
   if(path.endsWith("/prepare")||path.endsWith("/prepare-execution")){
    const execute=path.endsWith("/prepare-execution");
    if(execute&&typeof gateway.prepareExecution!=="function")return fail(404,"NOT_FOUND");
    if(body.owner!==identity.owner)return fail(403,"OWNER_MISMATCH");
    if(pending.size>=MAX_PENDING)return fail(429,"BUSY");
    const result=await (execute?gateway.prepareExecution(body):gateway.prepare(body));
    clean();
    if(result?.executionAuthorized!==false||result.review?.owner!==identity.owner||!ID.test(result.id)||!Number.isSafeInteger(result.expiresAt)||result.expiresAt<=now()||pending.has(result.id)||pending.size>=MAX_PENDING)return fail(409,"REVIEW_UNAVAILABLE");
    if(execute!==(result.submissionRequested===true))return fail(409,"REVIEW_UNAVAILABLE");
    pending.set(result.id,{...identity,expiresAt:result.expiresAt,execute,coClose:result.review?.coClose===true||result.review?.legs?.some(l=>l.coClose===true)===true});
    return ok(result);
   }
   const execute=path.endsWith("/submit");
   if(execute&&typeof gateway.submit!=="function")return fail(404,"NOT_FOUND");
   if(execute&&(body.acceptExecution!==true||typeof body.acceptCoClose!=="boolean"||Object.keys(body).length!==5))return fail(400,"EXECUTION_CONSENT_REQUIRED");
   if(typeof body.id!=="string"||!ID.test(body.id))return fail(400,"INVALID_BODY");
   const entry=pending.get(body.id);
   if(!entry||entry.id!==identity.id||entry.owner!==identity.owner||entry.execute!==execute)return fail(404,"REVIEW_NOT_FOUND");
   if(execute&&entry.coClose&&body.acceptCoClose!==true)return fail(400,"CO_CLOSE_CONSENT_REQUIRED");
   // Consume the HTTP capability before the asynchronous core validation.
   // A failed or concurrent request never gets a second signing attempt.
   pending.delete(body.id);
   let result;
   try{result=await (execute?gateway.submit({id:body.id,digest:body.digest,signedWire:body.signedWire},identity.owner):gateway.validate(body));}
   catch(e){if(execute&&e?.code==="PRE_SEND_REJECTED")return fail(409,"PRE_SEND_REJECTED");throw e;}
   if(result?.validated!==true||result.executionAuthorized!==false||result.reviewId!==body.id)return fail(409,"REVIEW_UNAVAILABLE");
   if(execute&&(!result.receipt||result.receipt.owner!==identity.owner||result.receipt.reviewId!==body.id))return fail(409,"REVIEW_UNAVAILABLE");
   return ok(result);
  }catch{return fail(409,"REVIEW_UNAVAILABLE");}
  finally{inflight--;}
 };
}
