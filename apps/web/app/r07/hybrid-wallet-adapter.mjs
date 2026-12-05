// Wallet Standard sign-only adapter for the private hybrid candidate.
const token=/^[0-9a-f]{64}$/;
const bytesToBase64=bytes=>btoa(String.fromCharCode(...bytes));
const base64ToBytes=wire=>Uint8Array.from(atob(wire),x=>x.charCodeAt(0));
const equal=(a,b)=>a instanceof Uint8Array&&b instanceof Uint8Array&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const expectedMessage=(origin,owner,nonce,expiresAt,allowExecution)=>"Dardo private Devnet review\nOrigin: "+origin+"\nWallet: "+owner+"\nNonce: "+nonce+"\nExpires: "+new Date(expiresAt).toISOString()+(allowExecution?"\nSign in for private Devnet review and optional submission. Each transaction requires a separate explicit wallet signature. This login does not authorize spending.":"\nSign in for transaction simulation only. No transaction, transfer, or spending authorization.");
export function createHybridWalletAdapter({session,assertCurrent,origin,fetcher=globalThis.fetch,now=Date.now,allowExecution=false}){
 if(!session||typeof assertCurrent!=="function"||typeof fetcher!=="function")throw Error("Wallet session required");
 const {wallet,account,owner}=session;
 const check=()=>{
  assertCurrent(session);
  if(account.address!==owner||!account.chains.includes("solana:devnet"))throw Error("Devnet wallet required");
 };
 let busy=false,expiresAt=0,epoch=0;
 async function post(action,body){
  const res=await fetcher("/api/hybrid/auth/"+action,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  if(!res.ok)throw Error("Private wallet authentication failed");
  const data=await res.json();if(data?.ok!==true)throw Error("Private wallet authentication failed");return data.result;
 }
 async function authenticate(){
  if(busy)throw Error("Wallet request in progress");check();
  const feature=wallet.features["solana:signMessage"];
  if(!account.features.includes("solana:signMessage")||typeof feature?.signMessage!=="function")throw Error("Wallet does not support message signing");
  busy=true;expiresAt=0;const generation=++epoch;
  const current=()=>{check();if(generation!==epoch)throw Error("Wallet session changed");};
  try{
   const c=await post("challenge",{owner});current();
   if(c?.owner!==owner||!token.test(c.nonce)||!Number.isSafeInteger(c.expiresAt)||c.expiresAt<=now()||c.expiresAt>now()+65_000||c.message!==expectedMessage(origin,owner,c.nonce,c.expiresAt,allowExecution))throw Error("Invalid login challenge");
   const message=new TextEncoder().encode(c.message);
   const result=await feature.signMessage({account,message});current();
   if(now()>=c.expiresAt||!Array.isArray(result)||result.length!==1||!equal(result[0]?.signedMessage,message)||!(result[0]?.signature instanceof Uint8Array)||result[0].signature.length!==64)throw Error("Invalid signed login proof");
   const verified=await post("verify",{owner,nonce:c.nonce,signature:bytesToBase64(result[0].signature)});current();
   if(verified?.owner!==owner||!Number.isSafeInteger(verified.expiresAt)||verified.expiresAt<=now()||verified.expiresAt>now()+305_000)throw Error("Invalid private session");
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
  if(!account.features.includes("solana:signTransaction")||typeof feature?.signTransaction!=="function"||!feature.supportedTransactionVersions?.includes("legacy"))throw Error("Wallet does not support legacy signing");
  busy=true;const generation=epoch;
  try{
   const output=await feature.signTransaction({account,chain:"solana:devnet",transaction});
   check();if(generation!==epoch||now()>=expiresAt)throw Error("Private session changed");
   if(!Array.isArray(output)||output.length!==1||!(output[0]?.signedTransaction instanceof Uint8Array)||output[0].signedTransaction.length===0||output[0].signedTransaction.length>1232)throw Error("Invalid signed packet");
   return bytesToBase64(output[0].signedTransaction);
  }finally{busy=false;}
 }
 async function logout(){if(busy)throw Error("Wallet request in progress");expiresAt=0;epoch++;busy=true;try{await post("logout",{});}finally{busy=false;}}
 function invalidate(){expiresAt=0;epoch++;}
 return Object.freeze({authenticate,signWire,logout,invalidate});
}
