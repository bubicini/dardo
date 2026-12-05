// H5.3f2: exclusive local provisioning of reviewed TROLL keeper manifest.
// No RPC, no signer load, no packet send. Owner execution remains disabled.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,mkdirSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {createHash,randomBytes} from "node:crypto";
import {createInterface} from "node:readline/promises";
import {PublicKey} from "@solana/web3.js";
import {APPROVED,CANDIDATE} from "../deploy/manifest.mjs";
import {AMM} from "../live/pumpswap.mjs";
import {HYBRID_ELF_SHA} from "./review-gateway.mjs";
import {candidateCoder} from "./snapshot.mjs";
import {parseHybridManifest} from "./manifest.mjs";
import {createHybridKeeperExecution} from "./keeper-execution.mjs";
const root=join(homedir(),".dardo-custody"),dir=join(root,"hybrid-keeper-runtime-v1");
const hash=x=>createHash("sha256").update(x).digest("hex");
const budgetLamports=1000000;
function syncDir(path){const fd=openSync(path,"r");try{fsyncSync(fd);}finally{closeSync(fd);}}
function persist(path,bytes){const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}}
async function main(){
 assert.equal(process.argv.length,2);assert.ok(process.stdin.isTTY,"Interactive approval required");
 const st=lstatSync(root);assert.ok(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&511)===448,"Private custody required");
 assert.ok(!existsSync(dir),"Existing keeper runtime; no recreation");
 const idl=readFileSync(".dardo-data/hybrid-h31-nonfixture/adaptive_perps.json");candidateCoder(idl);
 const rl=createInterface({input:process.stdin,output:process.stdout});
 let owners;
 try{
  const answer=await rl.question("Enter one or two PUBLIC Devnet trading wallet addresses (space-separated; never a seed or private key): ");
  owners=answer.trim().split(/\s+/);
  assert.ok(owners.length>=1&&owners.length<=2&&new Set(owners).size===owners.length&&owners.every(x=>/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x)&&new PublicKey(x).toBase58()===x&&!new PublicKey(x).equals(PublicKey.default)&&!Object.values(APPROVED).includes(x)),"Invalid or privileged trading wallet");
  console.log(JSON.stringify({network:"devnet",mint:CANDIDATE.mint,allowedOwners:owners,keeper:APPROVED.keeper,maximumKeeperFees:budgetLamports,leaseMinutes:60,executionAuthorized:false,activationAuthorized:false}));
  assert.equal(await rl.question("Provision private keeper lease and journal only; no activation or owner trades. Type PREPARE_DEVNET_KEEPER_1000000: "),"PREPARE_DEVNET_KEEPER_1000000");
 }finally{rl.close();}
 const raw={version:1,network:"devnet",deployment:{slot:529699715,authority:APPROVED.upgrade,elfLength:1133984,capacity:1133984,elfSha:HYBRID_ELF_SHA},allowedOwners:owners,markets:[{mint:CANDIDATE.mint,mode:"live",pilot:true,primary:{pool:CANDIDATE.pool,program:AMM.toBase58(),publisher:APPROVED.oracle,createdAt:"1745173826"}}]};
 const manifest=parseHybridManifest(raw),manifestBytes=Buffer.from(JSON.stringify(raw,null,2)+"\n");
 const approval={id:randomBytes(32).toString("hex"),expiresAt:Date.now()+60*60000,budgetLamports,mode:"devnet-keeper-execution"};
 const approvalBytes=Buffer.from(JSON.stringify({...approval,manifestSha:hash(manifestBytes)},null,2)+"\n");
 // Exclusive directory is the single custody anchor. If provisioning is
 // interrupted, preserve it and review rather than generating a new journal.
 mkdirSync(dir,{mode:0o700});syncDir(root);
 persist(join(dir,"manifest.json"),manifestBytes);persist(join(dir,"approval.json"),approvalBytes);syncDir(dir);
 const deny=()=>{throw Error("Provisioning cannot sign, read RPC or send");};
 const execution=createHybridKeeperExecution({manifest,idlBytes:idl,actor:new PublicKey(APPROVED.keeper),signWire:deny,connectionFor:deny,sendExact:deny,assertArmed:()=>true,approval,journalPath:join(dir,"keeper.sqlite"),createJournal:true});
 try{const state=execution.status();assert.ok(state.attempts===0&&state.reserved===0&&state.pending===null);}finally{execution.close();}
 syncDir(dir);
 console.log(JSON.stringify({kind:"HYBRID_H53F2_PRIVATE_KEEPER_PROVISIONED",manifestSha:hash(manifestBytes),approvalId:approval.id,expiresAt:approval.expiresAt,budgetLamports,allowedOwners:owners,hybridActivated:false,workerRunning:false,executionAuthorized:false}));
}
main().catch(()=>{console.log(JSON.stringify({kind:"H53F2_KEEPER_PROVISION_BLOCKED",next:"REVIEW_EXISTING_CUSTODY_ONLY",executionAuthorized:false}));process.exitCode=1;});
