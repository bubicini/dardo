import test from "node:test";
import assert from "node:assert/strict";
import {candidateScope,parseMultivenueOracleApproval,approvedObservation} from "../../services/hybrid/multivenue-oracle-policy.mjs";
import {writeMultivenueHealth} from "../../services/hybrid/multivenue-health-writer.mjs";
import {createMultivenueReadiness} from "../../services/hybrid/multivenue-readiness.mjs";
import {mkdtempSync,rmSync,chmodSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const scope=candidateScope[0],hash="a".repeat(64),id="b".repeat(64),evidenceHash="c".repeat(64);
const row={mint:scope.mint,pool:scope.pool,program:scope.program,payloadSha:scope.payloadSha,maxDepthLamports:"1000000000",evidenceHash};
const manifest={markets:[{mint:scope.mint,mode:"live",singleSource:true,primary:{pool:scope.pool,program:scope.program}}]};
const raw={mode:"devnet-test-sol-only",manifestSha:hash,ownerApprovalId:id,expiresAt:2000,maxWrites:10,budgetLamports:100000,acknowledgesUnverifiedEconomics:true,markets:[row]};
test("source signing requires exact Devnet risk approval and explicit depth ceiling",()=>{
 assert.equal(parseMultivenueOracleApproval(raw,manifest,hash,id,1000).markets[0].evidenceHash,evidenceHash);
 for(const patch of [{mode:"mainnet"},{acknowledgesUnverifiedEconomics:false},{ownerApprovalId:hash},{markets:[{...row,payloadSha:hash}]}])assert.throws(()=>parseMultivenueOracleApproval({...raw,...patch},manifest,hash,id,1000));
});
test("publisher preserves source timestamp and slot, clamps depth, and rejects substituted revisions",()=>{
 const sample={...scope,sourceRevision:{program:scope.program,payloadSha:scope.payloadSha},sourceSlot:100,timestamp:1000,mark:200n,candidateDepth:2000000000n,executionAuthorized:false,sourceIntegrityProven:false,economicPolicyApproved:false};
 const state={feed:{latest:{sequence:3n,timestamp:995n,markLo:190n,markHi:0n},sourceSlot:99n},now:1001n,createdAt:1n,pool:scope.pool,program:scope.program};
 const obs=approvedObservation(sample,state,row,1001);assert.equal(obs.sequence,4n);assert.equal(obs.sourceSlot,100n);assert.equal(obs.timestamp,1000n);assert.equal(obs.depth,1000000000n);
 assert.equal(approvedObservation({...sample,timestamp:999},state,row,1001),null);
 assert.throws(()=>approvedObservation({...sample,sourceRevision:{payloadSha:hash}},state,row,1001));
 assert.throws(()=>approvedObservation(sample,state,row,1016));
});
test("actual atomic health files require both roles and policy identity",()=>{
 const root=mkdtempSync(join(tmpdir(),"dardo-health-"));chmodSync(root,0o700);
 const common={root,manifestSha:hash,approvalId:id,deploymentSha:"d".repeat(64),expiresAt:300000,markets:[{mint:scope.mint,evidenceHash,ready:true}],now:1000};
 try{const ready=createMultivenueReadiness({...common,now:()=>1000});writeMultivenueHealth({...common,role:"oracle"});assert.equal(ready(scope.mint,evidenceHash),false);writeMultivenueHealth({...common,role:"keeper"});assert.equal(ready(scope.mint,evidenceHash),true);assert.equal(ready(scope.mint,hash),false);writeMultivenueHealth({...common,role:"keeper",markets:[]});assert.equal(ready(scope.mint,evidenceHash),false);}finally{rmSync(root,{recursive:true,force:true});}
});
