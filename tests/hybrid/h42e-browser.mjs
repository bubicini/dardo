// Isolated browser smoke only. The actual default-disabled Next route is
// tested over HTTP. The enabled-looking R07 path exists ONLY in a temporary
// archive; Playwright intercepts requests, uses real Ed25519 login and a
// mock review gateway. No actual deployment pin, simulation or send.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {resolve} from "node:path";
import {createPrivateKey,sign,createHash} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {chromium,expect} from "@playwright/test";
import {Keypair,Transaction,ComputeBudgetProgram} from "@solana/web3.js";
import {createHybridPrivateHost} from "../../services/hybrid/private-host.mjs";

const tmp=process.argv[2];
assert.ok(tmp&&/^\/tmp\/dardo-h42e\.[A-Za-z0-9]+$/.test(tmp),"Isolated archive required");
const TROLL="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";
const TCG="DLGRpmkMGr7J4KD1xR5x2XjaGeQH64PLFQkyxNNSpump";
const GENESIS="EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const key=Keypair.generate(),owner=key.publicKey.toBase58(),maker=Keypair.generate().publicKey.toBase58();
const privateKey=createPrivateKey({key:Buffer.concat([Buffer.from("302e020100300506032b657004220420","hex"),Buffer.from(key.secretKey.subarray(0,32))]),format:"der",type:"pkcs8"});
const port=await new Promise((res,rej)=>{
 const s=createServer();s.once("error",rej);s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(e=>e?rej(e):res(p));});
});
const origin="http://127.0.0.1:"+port;
const next=resolve(tmp,"apps/web/node_modules/next/dist/bin/next");
const child=spawn(process.execPath,[next,"dev","--hostname","127.0.0.1","--port",String(port)],{
 cwd:resolve(tmp,"apps/web"),detached:true,stdio:["ignore","pipe","pipe"],
 env:{PATH:process.env.PATH??"/usr/bin:/bin",HOME:process.env.HOME??"/tmp",NODE_ENV:"development",NEXT_TELEMETRY_DISABLED:"1",CI:"1"}
});
let logs="",childError;
const stopChild=signal=>{if(child.pid){try{process.kill(-child.pid,signal);}catch{}}};
for(const signal of ["SIGINT","SIGTERM"])process.once(signal,()=>{stopChild("SIGTERM");process.exit(signal==="SIGINT"?130:143);});
child.on("error",error=>{childError=error;});
for(const stream of [child.stdout,child.stderr])stream.on("data",d=>{logs=(logs+d.toString()).slice(-24000);});
let browser;
const reviews=new Map();let serial=0,prepares=0,validates=0,logins=0,signs=0,sendAttempts=0,shortReview=false;
const posAddress=Keypair.generate().publicKey.toBase58(),pairAddress=Keypair.generate().publicKey.toBase58(),orderAddress=Keypair.generate().publicKey.toBase58();
let inventoryReads=0;
const gateway={
 async inventory(body){
  assert.equal(body.owner,owner);assert.equal(body.mint,TROLL);inventoryReads++;
  const base={side:"long",margin:"100000000",leverage:1,notional:"100000000",profitCap:"10000000"};
  return {owner,mint:TROLL,context:1,slot:"1",oracleStatus:"Active",active:true,complete:false,executionAuthorized:false,market:{mark:"1000000000000000",volatility:"1",riskCap:100,maxReserve:"20000000",maxNotional:"2000000000",openInterest:"200000000"},rows:[
   {...base,kind:"position",address:posAddress,entry:"1000000000000000"},
   {...base,kind:"pair",address:pairAddress,entry:"1000000000000000"},
   {...base,kind:"order",address:orderAddress,escrow:"100060000",limitPrice:"1000000000000000",expiresAtSlot:"65"}]};
 },
 async prepare(body){
  if(body.action){
   assert.equal(body.owner,owner);assert.equal(body.mint,TROLL);
   const id=(++serial).toString(16).padStart(48,"0");
   const tx=new Transaction({feePayer:key.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58()}).add(ComputeBudgetProgram.setComputeUnitLimit({units:400000}));
   const unsignedWire=tx.serialize({requireAllSignatures:false,verifySignatures:false}).toString("base64");
   const digest=createHash("sha256").update(unsignedWire).digest("hex"),expiresAt=Date.now()+20000;
   const common={owner,mint:TROLL,market:Keypair.generate().publicKey.toBase58(),mode:"live",action:body.action,address:body.address??orderAddress,notional:"100000000",networkFeeBudget:"20000",maxWalletDebit:"20000",executionAuthorized:false};
   const terms={nonce:"1",makerSide:"long",makerMargin:"100000000",makerLeverage:1,takerMargin:"100000000",takerLeverage:1,makerCap:"10000000",takerCap:"10000000",limitPrice:"1000000000000000",expiresAtSlot:"65",atomicCloseConsent:true};
   let review;
   if(body.action==="close-position"){
    assert.equal(body.address,posAddress);assert.equal(body.minPayout,"90000000");
    review={...common,coClose:false,nonce:"1",side:"long",margin:"100000000",leverage:1,entry:terms.limitPrice,mark:terms.limitPrice,profitCap:"10000000",pnl:"0",closeFee:"60000",payout:"99940000",reason:"VOLUNTARY",minPayout:body.minPayout,sequence:"1",expiresAtSlot:"65"};
   }else if(body.action==="close-pair"){
    assert.equal(body.address,pairAddress);assert.equal(body.acceptCoClose,true);
    review={...common,coClose:true,maker:owner,taker:maker,terms,entry:terms.limitPrice,mark:terms.limitPrice,makerPnl:"0",takerPnl:"0",makerFee:"60000",takerFee:"60000",makerPayout:"99940000",takerPayout:"99940000",payout:"99940000",minPayout:body.minPayout,sequence:"1",expiresAtSlot:"65"};
   }else if(body.action==="cancel-order"){
    assert.equal(body.address,orderAddress);
    review={...common,coClose:false,maker:owner,terms,escrow:"100060000",fee:"60000",rent:"1000000",minimumReviewedRefund:"101060000"};
   }else{
    assert.equal(body.action,"place-order");assert.equal(body.acceptCoClose,true);assert.equal(body.makerCap,"10000000");
    review={...common,coClose:true,terms,openingFee:"60000",escrow:"100060000",rent:"1000000",traderRent:"0",maxWalletDebit:"101080000"};
   }
   prepares++;reviews.set(id,{digest,expiresAt,message:tx.serializeMessage()});
   return {id,digest,expiresAt,review,quoteMark:terms.limitPrice,networkFee:"5000",unsignedWire,executionAuthorized:false};
  }
  assert.equal(body.owner,owner);assert.equal(body.mint,TROLL);assert.equal(body.side,"long");
  assert.equal(body.margin,"100000000");assert.equal(body.leverage,1);assert.equal(body.limitPrice,"1005000000000000");
  assert.equal(body.allowPair,true);assert.equal(body.allowVault,true);
  const id=(++serial).toString(16).padStart(48,"0");
  const tx=new Transaction({feePayer:key.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58()}).add(ComputeBudgetProgram.setComputeUnitLimit({units:400000}));
  const unsignedWire=tx.serialize({requireAllSignatures:false,verifySignatures:false}).toString("base64");
  const digest=createHash("sha256").update(unsignedWire).digest("hex");
  const expiresAt=Date.now()+(shortReview?1500:20000);
  const leg=(kind,i)=>({kind,address:Keypair.generate().publicKey.toBase58(),side:"long",leverage:1,margin:"50000000",notional:"50000000",profitCap:"10000000",openingFee:"30000",coClose:kind==="pair",nonce:String(i),...(kind==="pair"?{order:Keypair.generate().publicKey.toBase58(),maker,makerMargin:"50000000",makerLeverage:1,makerCap:"10000000",makerLimitPrice:"1000000000000000",makerExpiry:"999"}:{})});
  const review={owner,mint:TROLL,market:Keypair.generate().publicKey.toBase58(),mode:"live",side:"long",margin:body.margin,leverage:1,limitPrice:body.limitPrice,sequence:"1",expiresAtSlot:"100",legs:[leg("pair",0),leg("vault",1)],matchedNotional:"50000000",vaultNotional:"50000000",profitCap:"20000000",openingFees:"60000",rent:"1000000",networkFeeBudget:"20000",maxWalletDebit:"101080000"};
  prepares++;reviews.set(id,{digest,expiresAt,message:tx.serializeMessage()});
  return {id,digest,expiresAt,review,quoteMark:"1000000000000000",networkFee:"5000",unsignedWire,executionAuthorized:false};
 },
 async validate(body){
  const r=reviews.get(body.id);reviews.delete(body.id);assert.ok(r&&r.expiresAt>Date.now());assert.equal(body.digest,r.digest);
  const tx=Transaction.from(Buffer.from(body.signedWire,"base64"));
  assert.ok(tx.feePayer.equals(key.publicKey));assert.ok(tx.serializeMessage().equals(r.message));assert.ok(tx.verifySignatures());
  validates++;return {validated:true,reviewId:body.id,context:1,unitsConsumed:123456,executionAuthorized:false};
 }
};
const host=createHybridPrivateHost({origin,allowedOwners:[owner],gateway});
let executionMode=false,executionSubmits=0,executionReceipt=null,executionFinalized=false;
const execGateway={...gateway,
 async prepareExecution(body){assert.equal(executionReceipt===null||executionFinalized,true);return {...await gateway.prepare(body),submissionRequested:true};},
 async submit(body){const r=await gateway.validate(body);executionSubmits++;
  const tx=Transaction.from(Buffer.from(body.signedWire,"base64"));
  const {utils}=await import("@coral-xyz/anchor");
  executionReceipt={owner,mint:TROLL,reviewId:body.id,signature:utils.bytes.bs58.encode(tx.signature),state:"PENDING_UNKNOWN"};
  return {...r,receipt:executionReceipt};
 },
 async receipt(who,id){assert.equal(who,owner);if(id===null)return executionFinalized?null:executionReceipt;assert.equal(id,executionReceipt?.reviewId);return executionFinalized?{...executionReceipt,state:"FINALIZED_OK",slot:2}:executionReceipt;}
};
const executionHost=createHybridPrivateHost({origin,allowedOwners:[owner],gateway:execGateway,allowExecution:true});
const fail=msg=>{throw Error(msg)};
async function ready(){
 const deadline=Date.now()+120000;
 while(Date.now()<deadline){
  if(childError)throw childError;if(child.exitCode!==null)fail("Isolated Next exited");
  try{const r=await fetch(origin+"/",{signal:AbortSignal.timeout(Math.max(1,Math.min(30000,deadline-Date.now())))});if(r.ok){await r.body?.cancel();return;}await r.body?.cancel();}catch{}
  await delay(500);
 }
 fail("Isolated Next readiness failed");
}
try{
 await ready();
 // Real Next route, no intercepted requests. All hybrid actions must be
 // denied with an empty environment and without any credentials.
 for(const action of ["auth/challenge","auth/verify","auth/logout","review/prepare","review/validate","review/inventory","review/prepare-execution","review/submit","review/receipt"]){
  const r=await fetch(origin+"/api/hybrid/"+action,{method:"POST",headers:{origin,"sec-fetch-site":"same-origin","content-type":"application/json"},body:"{}",signal:AbortSignal.timeout(60000)});
  assert.equal(r.status,403,action);assert.equal((await r.json()).code,"PRIVATE_HYBRID_UNAVAILABLE");
 }
 console.log("H42E_DEFAULT_DENY_HTTP_PASS");
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:"block"});
 const page=await context.newPage(),errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.exposeFunction("__fixtureSignMessage",bytes=>{logins++;return Array.from(sign(null,Buffer.from(bytes),privateKey));});
 await page.exposeFunction("__fixtureSignTransaction",bytes=>{signs++;const tx=Transaction.from(Buffer.from(bytes));tx.sign(key);return Array.from(tx.serialize());});
 await page.exposeFunction("__fixtureSend",()=>{sendAttempts++;throw Error("No send allowed");});
 await page.addInitScript(({owner,publicKey})=>{
  const account={address:owner,publicKey:new Uint8Array(publicKey),chains:["solana:devnet"],features:["solana:signMessage","solana:signTransaction"]};
  const wallet={version:"1.0.0",name:"Phantom",icon:"data:image/svg+xml;base64,PHN2Zy8+",chains:["solana:devnet"],accounts:[account],features:{
   "standard:connect":{version:"1.0.0",connect:async()=>({accounts:[account]})},
   "standard:disconnect":{version:"1.0.0",disconnect:async()=>{}},
   "standard:events":{version:"1.0.0",on:()=>()=>{}},
   "solana:signMessage":{version:"1.0.0",signMessage:async({message})=>[{signedMessage:message,signature:new Uint8Array(await window.__fixtureSignMessage(Array.from(message)))}]},
   "solana:signTransaction":{version:"1.0.0",supportedTransactionVersions:["legacy"],signTransaction:async({transaction,chain})=>{
    if(chain!=="solana:devnet")throw Error("Wrong chain");return [{signedTransaction:new Uint8Array(await window.__fixtureSignTransaction(Array.from(transaction)))}];
   }},
   "solana:signAndSendTransaction":{version:"1.0.0",signAndSendTransaction:()=>window.__fixtureSend()}
  }};
  const register=api=>api.register(wallet);
  window.addEventListener("wallet-standard:app-ready",event=>register(event.detail));
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet",{detail:register}));
 },{owner,publicKey:Array.from(key.publicKey.toBytes())});
 let fixtureEnabled=false;
 await context.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin)return route.abort();
  if(url.pathname.startsWith("/api/hybrid/")&&fixtureEnabled){
   const h=await req.allHeaders();
   assert.equal(h.origin,origin);
   const cookies=await context.cookies(origin);
   const r=await (executionMode?executionHost:host)(new Request(req.url(),{method:req.method(),headers:{origin:h.origin,"content-type":h["content-type"],cookie:cookies.map(c=>c.name+"="+c.value).join("; ")},body:req.postData()}));
   for(const line of r.headers.getSetCookie()){
    const [name,value]=line.split(";")[0].split("=");
    if(value)await context.addCookies([{name,value,url:origin,httpOnly:true,sameSite:"Strict",secure:false}]);
    else await context.clearCookies({name});
   }
   return route.fulfill({status:r.status,contentType:"application/json",body:await r.text()});
  }
  if(url.pathname.startsWith("/api/")){
   const respond=(obj,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(obj)});
   if(url.pathname==="/api/terminal"&&req.method()==="POST"){
    const p=req.postDataJSON();
    if(p.method==="sendTransaction"){sendAttempts++;return respond({error:"forbidden"},403);}
    if(p.method==="getGenesisHash")return respond({jsonrpc:"2.0",id:p.id,result:GENESIS});
    return respond({error:"fixture unavailable"},403);
   }
   if(url.pathname==="/api/terminal"&&url.searchParams.has("markets"))return respond({mints:[TROLL,TCG]});
   if(url.pathname==="/api/market-data"&&url.searchParams.has("q"))return respond({markets:[],state:"stale"});
   if(url.pathname==="/api/market-data"&&url.searchParams.has("status"))return respond({open:false});
   if(url.pathname==="/api/market-data"&&url.searchParams.has("stream"))return route.fulfill({status:204,body:""});
   if(url.pathname==="/api/market-data")return respond({mint:url.searchParams.get("mint"),timeframe:url.searchParams.get("interval"),state:"empty",candles:[],spot:null,coverage:null,metrics:null});
   if(url.pathname==="/api/commercial-caps")return respond({markets:[]});
   return respond({error:"fixture unavailable"},403);
  }
  return route.continue();
 });
 // Actual default page remains legacy. No private fixture is mounted there.
 await page.goto(origin+"/#trade",{timeout:120000});
 await expect(page.locator("#trade.show #submit")).toBeVisible({timeout:30000});
 await expect(page.locator(".hybrid-ticket")).toHaveCount(0);
 console.log("H42E_LEGACY_DEFAULT_UI_PASS");
 fixtureEnabled=true;
 await page.goto(origin+"/hybrid-browser-fixture#trade",{timeout:120000});
 const ticket=page.getByRole("complementary",{name:"Private hybrid review"});
 await expect(ticket).toBeVisible({timeout:30000});
 await expect(page.locator("#submit")).toHaveCount(0);
 await expect(ticket.getByLabel("Hybrid margin in SOL")).toBeVisible();
 await expect(ticket.getByRole("slider")).toBeEnabled();
 await expect(ticket.locator(".hybrid-detents")).toHaveCount(0);
 await expect(ticket.getByRole("button",{name:"Connect wallet"})).toHaveCount(1);
 await ticket.getByRole("button",{name:"Connect wallet"}).click();
 await page.getByRole("button",{name:"Phantom",exact:true}).click();
 await expect(ticket.getByLabel("Hybrid margin in SOL")).toBeVisible({timeout:15000});
 await expect(ticket.getByRole("button",{name:"Verify wallet"})).toHaveCount(0);
 await expect(ticket.getByRole("slider")).toBeEnabled({timeout:15000});
 await expect(ticket.getByRole("button",{name:"100×"})).toHaveCount(0);
 await ticket.getByLabel("Hybrid margin in SOL").fill("0.1");
 await expect(ticket.getByRole("button",{name:"Review Long"})).toBeEnabled({timeout:15000});
 await ticket.getByRole("button",{name:"Review Long"}).click();
 const signButton=ticket.getByRole("button",{name:"Sign & simulate"});
 await expect(signButton).toBeDisabled();
 await expect(ticket.getByText("Master Vault · independent",{exact:false})).toBeVisible();
 await expect(ticket.getByText("Maximum wallet debit",{exact:true})).toBeVisible();
 await ticket.getByLabel("I accept these exact reviewed terms.").check();
 await expect(signButton).toBeDisabled();
 await ticket.getByLabel(/Either matched trader may close both legs/).check();
 await expect(signButton).toBeEnabled();
 await signButton.click();
 await expect(ticket.getByText(/Signed simulation passed.*No transaction submitted/)).toBeVisible({timeout:10000});
 assert.deepEqual({logins,signs,prepares,validates,sendAttempts},{logins:1,signs:1,prepares:1,validates:1,sendAttempts:0});
 // Changing a term invalidates the reviewed quote before another signature.
 await expect(ticket.getByRole("button",{name:"Review Long"})).toBeEnabled({timeout:15000});
 await ticket.getByRole("button",{name:"Review Long"}).click();
 await expect(signButton).toBeVisible();
 await ticket.getByRole("button",{name:"×",exact:true}).click();
 await ticket.getByLabel("Hybrid margin in SOL").fill("0.2");
 await expect(signButton).toHaveCount(0);
 await ticket.getByLabel("Hybrid margin in SOL").fill("0.1");
 shortReview=true;
 await expect(ticket.getByRole("button",{name:"Review Long"})).toBeEnabled({timeout:15000});
 await ticket.getByRole("button",{name:"Review Long"}).click();
 await expect(ticket.getByText("Expired",{exact:true})).toBeVisible({timeout:8000});
 await expect(signButton).toBeDisabled();
 assert.equal(signs,1);assert.equal(validates,1);
 // H4.3b: authenticated owner inventory and all four lifecycle actions.
 await ticket.getByRole("button",{name:"×",exact:true}).click();
 const inventory=page.locator("#hybrid-positions-host");
 await inventory.getByRole("button",{name:"Refresh",exact:true}).click();
 await expect(inventory.getByRole("button",{name:"Close",exact:true})).toBeVisible();
 assert.ok(inventoryReads>=2);
 await inventory.getByRole("button",{name:"Close",exact:true}).click();
 await ticket.getByLabel("Minimum payout · SOL").fill("0.09");
 await ticket.getByRole("button",{name:"Review selected action"}).click();
 let life=ticket.getByLabel("Exact lifecycle review");
 await expect(life.getByText("Review independent close",{exact:true})).toBeVisible();
 await life.getByLabel("I accept these exact reviewed terms.").check();
 await life.getByRole("button",{name:"Sign & simulate"}).click();
 await expect(ticket.getByText(/Signed simulation passed/)).toBeVisible();
 await inventory.getByRole("button",{name:"Close pair",exact:true}).click();
 await ticket.getByLabel("Minimum payout · SOL").fill("0.09");
 await expect(ticket.getByRole("button",{name:"Review selected action"})).toBeDisabled();
 await ticket.getByLabel("I understand this closes both legs.").check();
 await ticket.getByRole("button",{name:"Review selected action"}).click();
 await expect(life.getByText("Review atomic pair close",{exact:true})).toBeVisible();
 await life.getByLabel("I accept these exact reviewed terms.").check();
 await expect(life.getByRole("button",{name:"Sign & simulate"})).toBeDisabled();
 await life.getByLabel("I explicitly accept atomic co-close of both legs.").check();
 await life.getByRole("button",{name:"Sign & simulate"}).click();
 await expect(ticket.getByText(/Signed simulation passed/)).toBeVisible();
 await inventory.getByRole("button",{name:"Orders",exact:true}).click();
 await inventory.getByRole("button",{name:"Cancel",exact:true}).click();
 await ticket.getByRole("button",{name:"Review selected action"}).click();
 await expect(life.getByText("Reviewed refund incl. rent",{exact:true})).toBeVisible();
 await life.getByLabel("I accept these exact reviewed terms.").check();
 await life.getByRole("button",{name:"Sign & simulate"}).click();
 await expect(ticket.getByText(/Signed simulation passed/)).toBeVisible();
 await inventory.getByRole("button",{name:"New order",exact:true}).click();
 await ticket.getByLabel("Profit cap per leg · SOL").fill("0.01");
 await ticket.getByLabel("Accept atomic co-close.").check();
 await ticket.getByRole("button",{name:"Review maker order",exact:true}).click();
 await expect(life.getByText("Review maker order",{exact:true})).toBeVisible();
 await life.getByLabel("I accept these exact reviewed terms.").check();
 await life.getByLabel("I explicitly accept atomic co-close of both legs.").check();
 await life.getByRole("button",{name:"Sign & simulate"}).click();
 await expect(ticket.getByText(/Signed simulation passed/)).toBeVisible();
 assert.deepEqual({signs,validates,sendAttempts},{signs:5,validates:5,sendAttempts:0});
 assert.ok(inventoryReads>=2);
 console.log("H43B_R07_LIFECYCLE_BROWSER_FIXTURE_PASS");
 // Market switch removes the hybrid UI and restores legacy ticket.
 await page.locator("#marketTrigger").click();
 await page.getByRole("button",{name:"Select TCG",exact:true}).click();
 await expect(ticket).toHaveCount(0);
 await expect(page.locator("#trade.show #submit")).toBeVisible();
 assert.equal(sendAttempts,0);
 assert.deepEqual(errors,[]);
 console.log("H42E_PRIVATE_R07_FIXTURE_FLOW_PASS");
 // H5.2c: isolated execution UI; mock gateway only, no external sender.
 executionMode=true;shortReview=false;
 await page.goto(origin+"/hybrid-execution-fixture#trade",{timeout:120000});
 const execTicket=page.getByRole("complementary",{name:"Private hybrid review"});
 await expect(execTicket).toBeVisible({timeout:30000});
 const connect=execTicket.getByRole("button",{name:"Connect wallet"});
 if(await connect.isVisible()){await connect.click();await page.getByRole("button",{name:"Phantom",exact:true}).click();}
 await expect(execTicket.getByLabel("Hybrid margin in SOL")).toBeVisible({timeout:15000});
 await expect(execTicket.getByRole("slider")).toBeEnabled({timeout:15000});
 await execTicket.getByLabel("Hybrid margin in SOL").fill("0.1");
 await expect(execTicket.getByRole("button",{name:"Review Long"})).toBeEnabled({timeout:15000});
 await execTicket.getByRole("button",{name:"Review Long"}).click();
 const submit=execTicket.getByRole("button",{name:"Sign & submit"});
 await expect(submit).toBeDisabled();
 await execTicket.getByLabel("I accept these exact reviewed terms.").check();
 await execTicket.getByLabel(/Either matched trader may close both legs/).check();
 await expect(submit).toBeDisabled();
 await execTicket.getByLabel("Submit this signed transaction on Devnet.").check();
 await expect(submit).toBeEnabled();
 await submit.click();
 await expect(execTicket.getByText("PENDING UNKNOWN",{exact:true})).toBeVisible({timeout:15000});
 await expect(execTicket.getByRole("button",{name:/Market unavailable|Review Long/})).toBeDisabled();
 assert.equal(executionSubmits,1);assert.equal(sendAttempts,0);
 await execTicket.getByRole("button",{name:"Check receipt"}).click();
 await expect(execTicket.getByText("PENDING UNKNOWN",{exact:true})).toBeVisible();
 executionFinalized=true;
 await execTicket.getByRole("button",{name:"Check receipt"}).click();
 await expect(execTicket.getByText("FINALIZED OK",{exact:true})).toBeVisible({timeout:10000});
 await expect(execTicket.getByRole("button",{name:"Review Long"})).toBeEnabled();
 assert.equal(executionSubmits,1);assert.equal(sendAttempts,0);assert.deepEqual(errors,[]);
 console.log("H52C_R07_EXECUTION_BROWSER_FIXTURE_PASS");
} catch(error){console.error(logs);throw error;}
finally{
 try{await browser?.close();}finally{
  stopChild("SIGTERM");
  if(child.exitCode===null)await Promise.race([new Promise(r=>child.once("exit",r)),delay(2000)]);
  stopChild("SIGKILL");
 }
}
