// Wallet Standard sign-only adapter for the private hybrid candidate.
const token=/^[0-9a-f]{64}$/;
const bytesToBase64=bytes=>btoa(String.fromCharCode(...bytes));
const base64ToBytes=wire=>Uint8Array.from(atob(wire),x=>x.charCodeAt(0));
const equal=(a,b)=>a instanceof Uint8Array&&b instanceof Uint8Array&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const expectedMessage=(origin,owner,nonce,expiresAt,allowExecution)=>"Dardo private Devnet review\nOrigin: "+origin+"\nWallet: "+owner+"\nNonce: "+nonce+"\nExpires: "+new Date(expiresAt).toISOString()+(allowExecution?"\nSign in for private Devnet review and optional submission. Each transaction requires a separate explicit wallet signature. This login does not authorize spending.":"\nSign in for transaction simulation only. No transaction, transfer, or spending authorization.");
// Serialize authentication and actual wallet revocation across ticket remounts.
let authQueue=Promise.resolve();
// A wallet extension may never resolve a dismissed popup. Bound the UI wait,
// but never issue another message-sign request until the original settles.
const signingPrompts=new WeakMap();
function deadline(promise,ms,message){
 let timer;
 return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms);})]).finally(()=>clearTimeout(timer));
}
function loginSignature(wallet,feature,input){
 if(signingPrompts.has(wallet))throw Error("Close the previous wallet verification prompt, then retry.");
 const pending=Promise.resolve().then(()=>feature.signMessage(input));
 signingPrompts.set(wallet,pending);
 const release=()=>{if(signingPrompts.get(wallet)===pending)signingPrompts.delete(wallet);};
 pending.then(release,release);
 return deadline(pending,45000,"Wallet verification timed out. Close the wallet prompt and retry.");
}
function serialAuth(task){const result=authQueue.then(task);authQueue=result.catch(()=>{});return result;}
export function revokeHybridWalletSession(owner,fetcher=globalThis.fetch){
 return serialAuth(async()=>{try{await fetcher("/api/hybrid/auth/logout",{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify({owner}),signal:AbortSignal.timeout(10000)});}catch{}});
}
export function createHybridWalletAdapter({session,assertCurrent,origin,fetcher=globalThis.fetch,now=Date.now,allowExecution=false,resumeSession=false}){
 if(!session||typeof assertCurrent!=="function"||typeof fetcher!=="function")throw Error("Wallet session required");
 const {wallet,owner}=session;
 const check=()=>{
  if(invalidated)throw Error("Wallet session changed");
  assertCurrent(session);
  if(session.account.address!==owner||!session.account.chains.includes("solana:devnet"))throw Error("Devnet wallet required");
 };
 let busy=false,expiresAt=0,epoch=0,invalidated=false;
 async function post(action,body){
  const res=await fetcher("/api/hybrid/auth/"+action,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  if(!res.ok)throw Error("Private wallet authentication failed");
  const data=await res.json();if(data?.ok!==true)throw Error("Private wallet authentication failed");return data.result;
 }
 function authenticate(){return serialAuth(authenticateOnce);}
 async function authenticateOnce(){
  if(busy)throw Error("Wallet request in progress");check();
  busy=true;expiresAt=0;const generation=++epoch;
  const current=()=>{check();if(generation!==epoch)throw Error("Wallet session changed");};
  try{
   const validSession=v=>v?.owner===owner&&Number.isSafeInteger(v.expiresAt)&&v.expiresAt>now()&&v.expiresAt<=now()+(resumeSession&&allowExecution?3605000:305000);
   if(resumeSession){
    const res=await fetcher("/api/hybrid/auth/resume",{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify({owner}),signal:AbortSignal.timeout(10000)});current();
    if(res.ok){const body=await res.json();current();if(body?.ok!==true||!validSession(body.result))throw Error("Invalid private session");expiresAt=body.result.expiresAt;return body.result;}
    if(res.status!==401)throw Error("Private wallet authentication unavailable");
   }
   const feature=wallet.features["solana:signMessage"];
   if(!session.account.features.includes("solana:signMessage")||typeof feature?.signMessage!=="function")throw Error("Wallet does not support message signing");
   const c=await post("challenge",{owner});current();
   if(c?.owner!==owner||!token.test(c.nonce)||!Number.isSafeInteger(c.expiresAt)||c.expiresAt<=now()||c.expiresAt>now()+65_000||c.message!==expectedMessage(origin,owner,c.nonce,c.expiresAt,allowExecution))throw Error("Invalid login challenge");
   const message=new TextEncoder().encode(c.message);
   const result=await loginSignature(wallet,feature,{account:session.account,message});current();
   if(now()>=c.expiresAt||!Array.isArray(result)||result.length!==1||!equal(result[0]?.signedMessage,message)||!(result[0]?.signature instanceof Uint8Array)||result[0].signature.length!==64)throw Error("Invalid signed login proof");
   const verified=await post("verify",{owner,nonce:c.nonce,signature:bytesToBase64(result[0].signature)});current();
   if(!validSession(verified))throw Error("Invalid private session");
   expiresAt=verified.expiresAt;return verified;
  }finally{busy=false;}
 }
 async function signWire(wire){
  if(busy)throw Error("Wallet request in progress");check();
  if(now()>=expiresAt)throw Error("Private session expired");
  if(typeof wire!=="string"||wire.length>1644)throw Error("Invalid reviewed packet");
  const transaction=base64ToBytes(wire);
  if(!transaction.length||transaction.length>1232||bytesToBase64(transaction)!==wire)throw Error("Invalid reviewed packet");
  const feature=wallet.features["solana:signTransaction"];
  if(!session.account.features.includes("solana:signTransaction")||typeof feature?.signTransaction!=="function"||!feature.supportedTransactionVersions?.includes("legacy"))throw Error("Wallet does not support legacy signing");
  busy=true;const generation=epoch;
  try{
   if(signingPrompts.has(wallet))throw Error("Close the previous wallet prompt before retrying.");
   const pending=Promise.resolve().then(()=>feature.signTransaction({account:session.account,chain:"solana:devnet",transaction}));
   signingPrompts.set(wallet,pending);
   const release=()=>{if(signingPrompts.get(wallet)===pending)signingPrompts.delete(wallet);};
   pending.then(release,release);
   const output=await deadline(pending,20000,"Wallet signature timed out. No transaction sent.");
   check();if(generation!==epoch||now()>=expiresAt)throw Error("Private session changed");
   if(!Array.isArray(output)||output.length!==1||!(output[0]?.signedTransaction instanceof Uint8Array)||output[0].signedTransaction.length===0||output[0].signedTransaction.length>1232)throw Error("Invalid signed packet");
   return bytesToBase64(output[0].signedTransaction);
  }finally{busy=false;}
 }
 async function logout(){if(busy)throw Error("Wallet request in progress");expiresAt=0;epoch++;busy=true;try{await serialAuth(()=>post("logout",{}));}finally{busy=false;}}
 function invalidate(){expiresAt=0;epoch++;invalidated=true;}
 return Object.freeze({authenticate,signWire,logout,invalidate});
}
