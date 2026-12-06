import test from 'node:test';
import assert from 'node:assert/strict';
import {assertGovernanceTransitionMarket as check} from './v4-governance-transition.mjs';
const old='a'.repeat(64),digest='b'.repeat(64),slot=1000n;
const pilot={mint:'CLAUDIA',pilotMint:'CLAUDIA',prior:{mint:'CLAUDIA',evidenceHash:old},receipt:{digest,expiresAtSlot:'100000'},slot,policy:{entryAllowed:true,evidenceHash:digest,expiresAtSlot:100000n}};
const other={...pilot,mint:'OTHER',prior:{mint:'OTHER',evidenceHash:old},policy:{entryAllowed:false,evidenceHash:old,expiresAtSlot:999n}};
test('only the renewed pilot is eligible; expired nonpilot is fenced',()=>{assert.equal(check(pilot),true);assert.equal(check(other),false)});
test('reject altered governance digest, expiry or insufficient horizon',()=>{for(const policy of [{...pilot.policy,evidenceHash:old},{...pilot.policy,expiresAtSlot:100001n},{...pilot.policy,entryAllowed:false}])assert.throws(()=>check({...pilot,policy}));assert.throws(()=>check({...pilot,receipt:{digest,expiresAtSlot:'13000'},policy:{...pilot.policy,expiresAtSlot:13000n}}));assert.throws(()=>check({...pilot,receipt:{digest:old,expiresAtSlot:'100000'},policy:{...pilot.policy,evidenceHash:old}}))});
test('reject unreviewed or active nonpilot',()=>{for(const policy of [{...other.policy,evidenceHash:digest},{...other.policy,entryAllowed:true},{...other.policy,expiresAtSlot:1001n}])assert.throws(()=>check({...other,policy}));assert.throws(()=>check({...other,prior:pilot.prior}))});
