// Explicit private pilot owner lease, no signer, RPC call, or chain transaction.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,existsSync,mkdirSync,openSync,writeFileSync,fsyncSync,closeSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {randomBytes,createHash} from "node:crypto";
import {createInterface} from "node:readline/promises";
import {parseHybridManifest} from "../hybrid/manifest.mjs";
import {openOwnerSubmission} from "../hybrid/owner-submission.mjs";
const root=join(homedir(),".dardo-custody"),kd=join(root,"hybrid-keeper-runtime-v1"),od=join(root,"hybrid-owner-runtime-v1"),run=join(root,"hybrid-candidate-stage-v1");
const sha=x=>createHash("sha256").update(x).digest("hex");
function privateFile(p,dir=false){const s=lstatSync(p);assert.ok((dir?s.isDirectory():s.isFile())&&(s.mode&511)===(dir?448:384)&&s.uid===process.getuid(),"Private artifact permissions");return dir?null:readFileSync(p);}
async function main(){
 for(const p of [root,kd,run])privateFile(p,true);
 assert.ok(!existsSync(od),"Existing owner runtime; review only");
 const manifestBytes=privateFile(join(kd,"manifest.json")),manifestSha=sha(manifestBytes);
 assert.equal(manifestSha,"38dcfd5d07e8cbfe48a5344e8476e60c9afa8fda90ffaeb4f7c60c081be19f1c");
 const manifest=parseHybridManifest(JSON.parse(manifestBytes));assert.deepEqual(manifest.allowedOwners,["6b9UdwXPpa8auaSkNJ9PLXirF5u1EVvMHs2e7AQpfdyi"]);
 const receipt=JSON.parse(privateFile(join(run,"pilot-funding-finalized.json"))),renew=JSON.parse(privateFile(join(kd,"pilot-renewal-finalized.json")));
 assert.ok(receipt.kind==="HYBRID_H53H_FUNDING_FINALIZED"&&receipt.amount===2200000&&renew.kind==="HYBRID_H53H_KEEPER_RENEWED"&&renew.expiresAt>Date.now()+30*60000);
 const origin=process.env.DARDO_HYBRID_ORIGIN;
 assert.ok(process.env.CODESPACES==="true"&&/^[a-z0-9-]+$/.test(process.env.CODESPACE_NAME??"")&&origin==="https://"+process.env.CODESPACE_NAME+"-3000.app.github.dev");
 assert.ok(process.stdin.isTTY);
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{assert.equal(await rl.question("Prepare private Devnet owner submission lease, maximum 12 attempts, no transaction now. Type PREPARE_DEVNET_OWNER_12: "),"PREPARE_DEVNET_OWNER_12");}finally{rl.close();}
 const approval={id:randomBytes(32).toString("hex"),expiresAt:Math.min(Date.now()+45*60000,renew.expiresAt),maxAttempts:12},journalPath=join(od,"owner.sqlite");
 mkdirSync(od,{mode:0o700});
 const x=openOwnerSubmission({path:journalPath,create:true,approval,allowedOwners:manifest.allowedOwners,deploymentPin:manifest.deployment,assertArmed:()=>true,sendExact:()=>{throw Error("Provision only");}});
 try{assert.equal(x.pending(manifest.allowedOwners[0]),null);}finally{x.close();}
 const path=join(od,"approval.json"),fd=openSync(path,"wx",0o600);
 try{writeFileSync(fd,JSON.stringify({...approval,mode:"devnet-owner-execution",origin,manifestSha,journalPath}));fsyncSync(fd);}finally{closeSync(fd);}
 const d=openSync(od,"r");try{fsyncSync(d);}finally{closeSync(d);}
 console.log(JSON.stringify({kind:"HYBRID_H53H_OWNER_PREPARED",expiresAt:approval.expiresAt,maxAttempts:12,allowedOwners:manifest.allowedOwners,executionEnabled:false}));
}
main().catch(e=>{console.log(JSON.stringify({kind:"H53H_OWNER_PREPARE_BLOCKED",reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"Private artifact mismatch; review only",executionEnabled:false}));process.exitCode=1;});
