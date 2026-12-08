import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {classify} from "../../scripts/reconcile-submission-devnet.mjs";
const PROGRAM="GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM",SIG="test-signature";
const keeper="C5WZ4RBfiAxQPBfFZmv7yXPPAV19FqXUjHErVwg4PSXZ";
const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(buf){let v=BigInt("0x"+buf.toString("hex")),s="";while(v){s=alphabet[Number(v%58n)]+s;v/=58n;}let i=0;while(i<buf.length&&!buf[i])i++;return "1".repeat(i)+s;}
const ix=(name,programId=PROGRAM)=>({programId,data:b58(createHash("sha256").update("global:"+name).digest().subarray(0,8)),accounts:[]});
const tx=(instructions=[],key="owner")=>({slot:100,blockTime:Date.parse("2026-12-06T12:00:00Z")/1000,transaction:{signatures:[SIG],message:{accountKeys:[{pubkey:key,signer:true},{pubkey:PROGRAM,signer:false}],instructions}},meta:{err:null,innerInstructions:[]}});
test("direct, inner, and unrelated instructions",()=>{assert.equal(classify(tx([ix("open_hybrid_position")]),SIG,100).category,"trading");const inner=tx([]);inner.meta.innerInstructions=[{instructions:[ix("update_price")]}];assert.equal(classify(inner,SIG,100).category,"oracle");assert.equal(classify(tx([ix("open_hybrid_position","unrelated-program")]),SIG,100),null);});
test("settlement alone is not evidence of keeper operation",()=>{assert.equal(classify(tx([ix("settle_hybrid_position")]),SIG,100).category,"other");assert.equal(classify(tx([ix("settle_hybrid_position")],keeper),SIG,100).category,"keeper");});
test("failed, mismatched, unbounded and out-of-window evidence rejected",()=>{const failed=tx([ix("update_price")]);failed.meta.err={InstructionError:[0,"failure"]};assert.equal(classify(failed,SIG,100),null);assert.equal(classify(tx([ix("update_price")]),"different",100),null);assert.equal(classify(tx([ix("update_price")]),SIG,99),null);const old=tx([ix("update_price")]);old.blockTime=0;assert.equal(classify(old,SIG,100),null);});
test("one primary category per signature, secondary tags retained",()=>{const result=classify(tx([ix("update_price"),ix("open_hybrid_position")]),SIG,100);assert.equal(result.category,"trading");assert.deepEqual(result.secondary,["oracle"]);});
