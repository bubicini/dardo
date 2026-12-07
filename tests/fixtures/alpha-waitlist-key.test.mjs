import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
// Evaluate the actual route with an injected response/fetch boundary, no network
// or real credentials. Strip only the route's known TypeScript annotations.
const source=readFileSync(new URL('../../apps/web/app/api/waitlist/route.ts',import.meta.url),'utf8')
 .replace(/^import .*\n/gm,'').replace('export const runtime="nodejs";','')
 .replace('(status:number,ok=false)','(status,ok=false)')
 .replace('export async function POST(request:Request)','async function POST(request)')
 .replace('let body:unknown;','let body;').replace('body as Record<string,unknown>','body')
 .replace('let endpoint:URL;','let endpoint;');
function handler(env,fetchMock){
 return new Function('createHmac','NextResponse','process','fetch',source+'\nreturn POST;')(createHmac,{json:(body,options)=>Response.json(body,options)},{env},fetchMock);
}
function request(){return new Request('https://dardo.example/api/waitlist',{method:'POST',headers:{origin:'https://dardo.example',host:'dardo.example','content-type':'application/json'},body:JSON.stringify({email:' Test@example.invalid ',source:'landing',consent:true})});}
const url='https://example.supabase.co',key='sb_secret_FAKE_TEST_ONLY';
test('modern opaque secret authenticates with apikey only and refuses redirects',async()=>{
 let calls=0;
 const post=handler({SUPABASE_URL:url,SUPABASE_SECRET_KEY:key},async(endpoint,options)=>{
  calls++;assert.equal(String(endpoint),url+'/rest/v1/rpc/join_dardo_waitlist');assert.equal(options.headers.apikey,key);assert.equal(options.headers.Authorization,undefined);assert.equal(options.redirect,'error');assert.equal(JSON.parse(options.body).p_email,'test@example.invalid');return Response.json(true);
 });
 const result=await post(request());assert.equal(result.status,200);assert.equal((await result.json()).ok,true);assert.equal(calls,1);
});
test('missing, publishable or legacy keys fail closed without upstream calls',async()=>{
 for(const invalid of [undefined,'sb_publishable_FAKE','eyJ.fake.jwt']){
  const post=handler({SUPABASE_URL:url,SUPABASE_SECRET_KEY:invalid,SUPABASE_SERVICE_ROLE_KEY:'eyJ.fake.jwt'},async()=>{assert.fail('unexpected upstream call');});
  assert.equal((await post(request())).status,503);
 }
});
test('upstream denial cannot produce false success',async()=>{
 const post=handler({SUPABASE_URL:url,SUPABASE_SECRET_KEY:key},async()=>Response.json(false));
 assert.equal((await post(request())).status,429);
});
