import test from "node:test";
import assert from "node:assert/strict";
import {keeperRetryDecision} from "../../services/hybrid/keeper-transient.mjs";
const empty={attempts:0,reserved:0,pending:null,budgetLamports:1000000};
const decide=(error,overrides={})=>keeperRetryDecision({error,before:empty,after:empty,armed:true,aborted:false,consecutive:0,total:0,...overrides});
test("known temporary keeper read failures permit bounded unchanged-journal retry",()=>{
 for(const e of [new Error("Invalid clock context"),new Error("Keeper deadline"),new Error("Inconsistent RPC context"),new Error("fetch failed"),Object.assign(new Error("RPC"),{code:-32016})])assert.equal(decide(e).retry,true);
 assert.deepEqual(decide(new Error("Invalid clock context")),{reason:"clock-context",retry:true});
});
test("keeper retry rejects unresolved or changed journal and exhausted limits",()=>{
 const e=new Error("Invalid clock context");
 for(const override of [{before:{...empty,pending:{signature:"x"}}},{after:{...empty,pending:{signature:"x"}}},{after:{...empty,attempts:1,reserved:20000}},{armed:false},{aborted:true},{consecutive:3},{total:12}])assert.equal(decide(e,override).retry,false);
});
test("unknown errors, invariant failures and exhausted approval stay blocked with sanitized reason",()=>{
 for(const e of [new Error("Keeper execution disarmed"),new Error("Persistent keeper budget exhausted"),new Error("Deployment ELF mismatch"),new Error("Candidate scan bound"),new Error("credit_budget"),new Error("sensitive URL must never be printed"),new Error("Keeper signed simulation rejected")])assert.equal(decide(e).retry,false);
 assert.equal(decide(new Error("sensitive URL must never be printed")).reason,"unclassified-error");
});
