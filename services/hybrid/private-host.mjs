// H4.2c1: wallet proof + private host composition; never auto-mounted.
import {createPublicKey,randomBytes,verify} from "node:crypto";
import {createPrivateHybridHttp,readBody} from "./private-http.mjs";
const B58="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const TOKEN=/^[0-9a-f]{64}$/;
const CHALLENGE_TTL=60_000,SESSION_TTL=300_000,MAX=64;
function publicKey(owner){
 if(typeof owner!=="string"||owner.length<32||owner.length>44)throw Error("owner");
 let n=0n;for(const c of owner){const i=B58.indexOf(c);if(i<0)throw Error("owner");n=n*58n+BigInt(i);}
 const bytes=[];while(n){bytes.unshift(Number(n&255n));n>>=8n;}
 const zeros=owner.match(/^1*/)[0].length;
 const raw=Buffer.from([...Array(zeros).fill(0),...bytes]);
 if(raw.length!==32||raw.every(x=>x===0))throw Error("owner");
 return createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),raw]),format:"der",type:"spki"});
}
const message=(origin,owner,nonce,expiresAt,allowExecution)=>"Dardo private Devnet review\nOrigin: "+origin+"\nWallet: "+owner+"\nNonce: "+nonce+"\nExpires: "+new Date(expiresAt).toISOString()+(allowExecution?"\nSign in for private Devnet review and optional submission. Each transaction requires a separate explicit wallet signature. This login does not authorize spending.":"\nSign in for transaction simulation only. No transaction, transfer, or spending authorization.");
function exact(body,keys){return Object.keys(body).length===keys.length&&keys.every(k=>Object.hasOwn(body,k));}
function cookie(request,name){
 const matches=(request.headers.get("cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(name+"="));
 const v=matches.length===1?matches[0].slice(name.length+1):"";
 return TOKEN.test(v)?v:null;
}
export function createHybridPrivateHost({origin,allowedOwners,gateway,now=Date.now,allowExecution=false,sessionTtl=SESSION_TTL}){
 if(![SESSION_TTL,1800000,3600000].includes(sessionTtl))throw Error("Invalid session TTL");
 const url=new URL(origin),secure=url.protocol==="https:";
 if(url.origin!==origin||(!secure&&!(url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname))))throw Error("Private origin required");
 if(!Array.isArray(allowedOwners)||allowedOwners.length===0||allowedOwners.length>MAX)throw Error("Explicit wallet allowlist required");
 const allowed=new Map(allowedOwners.map(owner=>[owner,publicKey(owner)]));
 const prefix=secure?"__Host-dardo-hybrid-":"dardo-hybrid-local-";
 const challengeName=prefix+"challenge",sessionName=prefix+"session";
 const challenges=new Map(),sessions=new Map();let inflight=0;
 const token=()=>randomBytes(32).toString("hex");
 const clean=()=>{for(const map of [challenges,sessions])for(const [id,x] of map)if(x.expiresAt<=now())map.delete(id);};
 const setCookie=(name,value,maxAge)=>name+"="+value+"; Path=/; HttpOnly; SameSite=Strict; Max-Age="+maxAge+(secure?"; Secure":"");
 function reply(status,body,cookies=[]){
  const headers=new Headers({"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"});
  for(const c of cookies)headers.append("set-cookie",c);
  return new Response(JSON.stringify(body),{status,headers});
 }
 const fail=(status,code)=>reply(status,{ok:false,code});
 const authenticate=async request=>{
  clean();const id=cookie(request,sessionName),s=sessions.get(id);
  return s&&allowed.has(s.owner)?{id,owner:s.owner}:null;
 };
 const review=createPrivateHybridHttp({gateway,authenticate,origin,now});
 return async function handle(request){
  const requestUrl=new URL(request.url),path=requestUrl.pathname;
  if(requestUrl.origin!==origin||request.headers.get("origin")!==origin)return fail(403,"ORIGIN_REJECTED");
  if(path.startsWith("/api/hybrid/review/"))return review(request);
  if(!["/api/hybrid/auth/challenge","/api/hybrid/auth/verify","/api/hybrid/auth/logout","/api/hybrid/auth/resume"].includes(path))return fail(404,"NOT_FOUND");
  if(request.method!=="POST")return fail(405,"METHOD_NOT_ALLOWED");
  if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return fail(415,"JSON_REQUIRED");
  if(inflight>=8)return fail(429,"BUSY");inflight++;
  try{
   let body;try{body=await readBody(request);}catch{return fail(400,"INVALID_BODY");}
   clean();const previous=cookie(request,sessionName),browser=cookie(request,challengeName);
   if(path.endsWith("/resume")){
    if(!exact(body,["owner"])||!allowed.has(body.owner))return fail(403,"WALLET_NOT_ALLOWED");
    const s=sessions.get(previous);
    if(!s||s.owner!==body.owner)return fail(401,"PROOF_REQUIRED");
    // Resume the original proof without extending its expiry or granting signing rights.
    return reply(200,{ok:true,result:{owner:s.owner,expiresAt:s.expiresAt}});
   }
   if(path.endsWith("/logout")){
    if(!exact(body,[])&&!exact(body,["owner"]))return fail(400,"INVALID_BODY");
    if(Object.hasOwn(body,"owner")&&sessions.get(previous)?.owner!==body.owner)return reply(200,{ok:true});
    sessions.delete(previous);challenges.delete(browser);
    return reply(200,{ok:true},[setCookie(sessionName,"",0),setCookie(challengeName,"",0)]);
   }
   if(path.endsWith("/challenge")){
    if(!exact(body,["owner"])||!allowed.has(body.owner))return fail(403,"WALLET_NOT_ALLOWED");
    challenges.delete(browser);
    if(challenges.size>=MAX)return fail(429,"BUSY");
    const nonce=token(),expiresAt=now()+CHALLENGE_TTL;
    const text=message(origin,body.owner,nonce,expiresAt,allowExecution);
    challenges.set(nonce,{owner:body.owner,expiresAt,text});
    return reply(200,{ok:true,result:{owner:body.owner,nonce,expiresAt,message:text}},[setCookie(challengeName,nonce,60)]);
   }
   if(!exact(body,["owner","nonce","signature"])||typeof body.nonce!=="string"||!TOKEN.test(body.nonce)||browser!==body.nonce)return fail(401,"PROOF_REQUIRED");
   const c=challenges.get(browser);if(!c)return fail(401,"PROOF_REQUIRED");
   challenges.delete(browser);
   if(body.owner!==c.owner||!allowed.has(c.owner)||typeof body.signature!=="string"||body.signature.length!==88)return fail(401,"PROOF_REQUIRED");
   const sig=Buffer.from(body.signature,"base64");
   if(sig.length!==64||sig.toString("base64")!==body.signature||!verify(null,Buffer.from(c.text,"utf8"),allowed.get(c.owner),sig))return fail(401,"PROOF_REQUIRED");
   sessions.delete(previous);
   if(sessions.size>=MAX)return fail(429,"BUSY");
   const id=token(),expiresAt=now()+sessionTtl;
   sessions.set(id,{owner:c.owner,expiresAt});
   return reply(200,{ok:true,result:{owner:c.owner,expiresAt}},[setCookie(sessionName,id,sessionTtl/1000),setCookie(challengeName,"",0)]);
  }catch{return fail(409,"AUTH_UNAVAILABLE");}
  finally{inflight--;}
 };
}
