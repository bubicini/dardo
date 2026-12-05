import test from "node:test";
import assert from "node:assert/strict";
import {classifyOracleError,oracleRetryDecision} from "../../services/hybrid/oracle-transient.mjs";
test("recover known temporary reads and context errors, never expose provider message",()=>{
 for(const e of [Error("missing-source-time"),Error("mainnet-rpc-transport"),Error("rpc-circuit-open"),Error("rate_budget"),Object.assign(Error("secret"),{code:-32016}),Error("failed to get info: Minimum context slot has not been reached"),Error("fetch failed"),Error("mainnet-rpc-http-503")])assert.equal(classifyOracleError(e).retryable,true);
 assert.deepEqual(classifyOracleError(Error("fetch failed https://private.example/?api-key=SECRET")),{reason:"rpc-transport-timeout",retryable:true});
});
test("fail closed on unknown, invalid source, quota, auth and assertion failures",()=>{
 for(const e of [Error("unapproved-program-revision"),Error("wrong-source-program"),Error("credit_budget"),Error("mainnet-rpc-http-403"),Error("invalid-vault"),Error("unknown"),Object.assign(Error("fetch failed"),{name:"AssertionError"})])assert.equal(classifyOracleError(e).retryable,false);
});
test("no retry with unresolved intent or exhausted recovery budget",()=>{
 const base={error:Error("missing-source-time"),pendingCount:0,consecutive:0,total:0};
 assert.equal(oracleRetryDecision(base).retry,true);
 for(const patch of [{pendingCount:1},{consecutive:8},{total:40}])assert.equal(oracleRetryDecision({...base,...patch}).retry,false);
});
