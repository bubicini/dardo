import {createHmac} from "node:crypto";
import {NextResponse} from "next/server";
export const runtime="nodejs";
const reply=(status:number,ok=false)=>NextResponse.json({ok},{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){
 const origin=request.headers.get("origin");
 const host=request.headers.get("host");
 try{if(!origin||!host||new URL(origin).host!==host||!["https:","http:"].includes(new URL(origin).protocol))return reply(403);}catch{return reply(403);}
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return reply(415);
 if(Number(request.headers.get("content-length")??0)>2048)return reply(413);
 let body:unknown;
 try{
  if(!request.body)return reply(400);
  const reader=request.body.getReader();const decoder=new TextDecoder();let size=0,raw="";
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();return reply(413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();body=JSON.parse(raw);
 }catch{return reply(400);}
 if(!body||typeof body!=="object"||Array.isArray(body))return reply(400);
 const {email,source,consent}=body as Record<string,unknown>;
 if(typeof email!=="string"||email.length>254||!["landing","account"].includes(String(source))||consent!==true)return reply(400);
 const normalized=email.trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))return reply(400);
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SECRET_KEY?.trim();
 if(!url||!key||!/^sb_secret_[A-Za-z0-9_-]+$/.test(key))return NextResponse.json({ok:false,...(process.env.NODE_ENV==="development"?{code:"local_waitlist_not_configured"}:{})},{status:503,headers:{"Cache-Control":"no-store"}});
 let endpoint:URL;
 try{endpoint=new URL("/rest/v1/rpc/join_dardo_waitlist",url);if(endpoint.protocol!=="https:"||!endpoint.hostname.endsWith(".supabase.co")||endpoint.username||endpoint.password)return reply(503);}catch{return reply(503);}
 const address=request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()||request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
 const bucket=createHmac("sha256",key).update(new Date().toISOString().slice(0,10)+"|"+address).digest("hex");
 try{
  const result=await fetch(endpoint,{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify({p_email:normalized,p_source:source,p_bucket:bucket}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!result.ok){console.warn("Dardo waitlist upstream status",result.status);return reply(503);}
  const accepted=await result.json();return accepted===true?reply(200,true):accepted===false?reply(429):reply(503);
 }catch{return reply(503);}
}
