import test from "node:test";
import assert from "node:assert/strict";
import {Keypair} from "@solana/web3.js";
import {parseHybridManifest} from "../../services/hybrid/manifest.mjs";
import {HYBRID_ELF_SHA} from "../../services/hybrid/review-gateway.mjs";
const key=()=>Keypair.generate().publicKey.toBase58();
const source=()=>({pool:key(),program:key(),publisher:key(),createdAt:"1796000000"});
const manifest=()=>({version:1,network:"devnet",deployment:{slot:123,authority:key(),elfLength:1000000,capacity:1100000,elfSha:HYBRID_ELF_SHA},allowedOwners:[key()],markets:[{mint:key(),mode:"live",pilot:false,primary:source()}]});
test("private manifest parses exact candidate pins without default registry",()=>{
 const raw=manifest(),m=parseHybridManifest(raw);
 assert.equal(m.deployment.elfSha,HYBRID_ELF_SHA);
 assert.equal(m.markets[0].mint.toBase58(),raw.markets[0].mint);
 assert.equal(m.markets[0].primary.createdAt,1796000000n);
 assert.equal(Object.isFrozen(m.markets[0].primary),true);
 assert.equal(Object.isFrozen(m.allowedOwners),true);
 raw.markets[0].primary.createdAt="1";assert.equal(m.markets[0].primary.createdAt,1796000000n);
});
test("manifest fails closed on unreviewed deployment, network or wallet list",()=>{
 const changes=[r=>r.network="mainnet",r=>r.deployment.elfSha="0".repeat(64),r=>r.deployment.capacity=2000001,r=>r.deployment.slot=0,r=>r.deployment.capacity=1,r=>r.allowedOwners=[],r=>r.allowedOwners.push(r.allowedOwners[0]),r=>r.allowedOwners=["11111111111111111111111111111111"],r=>r.executionAuthorized=true,r=>r.markets=[]];
 for(const mutate of changes){const raw=manifest();mutate(raw);assert.throws(()=>parseHybridManifest(raw));}
});
test("registry rejects duplicate markets, unsupported pilot and invalid secondary source",()=>{
 const duplicate=manifest();duplicate.markets.push(duplicate.markets[0]);assert.throws(()=>parseHybridManifest(duplicate),/Duplicate/);
 const pilot=manifest();pilot.markets[0].pilot=true;assert.throws(()=>parseHybridManifest(pilot),/Invalid pilot/);
 const dual=manifest(),m=dual.markets[0];m.mode="dual";m.secondary={...source(),evidenceHash:"a".repeat(64)};
 assert.equal(parseHybridManifest(dual).markets[0].secondary.evidenceHash,"a".repeat(64));
 m.secondary.pool=m.primary.pool;assert.throws(()=>parseHybridManifest(dual),/Non-distinct/);
 m.secondary.pool=key();m.secondary.evidenceHash="0".repeat(64);assert.throws(()=>parseHybridManifest(dual),/Invalid secondary evidence/);
});
