import test from "node:test";
import assert from "node:assert/strict";
import {matchesReviewedWalletMessage as matches} from "./v4-wallet-message.mjs";
const price=Buffer.alloc(8);price.writeBigUInt64LE(100000n);
const prefix=Buffer.concat([Buffer.from([1,0,1,3]),Buffer.alloc(96,4),Buffer.alloc(32,5),Buffer.from([3,1,0,5,2,128,26,6,0,1,0,9,3])]);
const expected=Buffer.concat([prefix,price,Buffer.from([2,1,0,2,42,43])]);
const offset=prefix.length;
function change(value){const a=Buffer.from(expected);a.writeBigUInt64LE(value,offset);return a;}
test("exact match and downward-only wallet priority within reviewed budget",()=>{assert.equal(matches(expected,expected),true);for(const n of [0n,50000n,99999n])assert.equal(matches(expected,change(n),100000),true);assert.equal(matches(expected,change(100001n),100000),false);assert.equal(matches(expected,change(0n)),false)});
test("every other changed byte and added instruction rejected",()=>{for(let i=0;i<expected.length;i++){if(i>=offset&&i<offset+8)continue;const a=change(50000n);a[i]^=1;assert.equal(matches(expected,a,100000),false,"offset "+i);}assert.equal(matches(expected,Buffer.concat([expected,Buffer.from([0])]),100000),false)});
test("invalid review layout and fee ceiling reject nonexact",()=>{assert.equal(matches(expected,change(0n),50000),false);const a=Buffer.from(expected);a[offset-1]=2;const b=Buffer.from(a);b.writeBigUInt64LE(0n,offset);assert.equal(matches(a,b,100000),false)});
