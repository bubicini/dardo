import test from "node:test";
import assert from "node:assert/strict";
import {Keypair,Transaction,Connection} from "@solana/web3.js";
import {dardoInstructions,decodeWalletClose} from "../../packages/sdk/instructions.ts";
import {MARKET,MINT} from "../../apps/web/app/r07/live/devnet.ts";
import {planAction,refreshTradePlan,recheckPlan} from "../../apps/web/app/r07/live/transaction.ts";
import {withReviewedBudget} from "../../apps/web/app/r07/live/reviewed-wire.ts";
import {validatePacket} from "../../apps/web/app/api/terminal/packet.ts";
const SOL=1000000000n,owner=Keypair.generate(),blockhash=Keypair.generate().publicKey.toBase58();
const connection=new Connection("http://127.0.0.1:1",{fetch:async()=>{throw Error("unexpected RPC");}});
const terms={cap:4n,openBps:6n,closeBps:6n,koBps:8500n,rewardCap:10000000n};
const state={mint:MINT.toBase58(),market:MARKET.toBase58(),owner:owner.publicKey.toBase58(),slot:1n,
  oracle:{status:"Active",mark:SOL,sequence:1n},walletClose:true,
  trades:[{nonce:0n,side:"long",margin:SOL,entry:SOL,notional:10n*SOL,leverage:10,terms}]};
test("close review preserves destination, owner and minimum payout across sequence refresh",async()=>{
  const action={kind:"close",nonce:0n};
  const old=await planAction(connection,{...state,walletClose:false},action);
  assert.equal(decodeWalletClose(old.instructions.at(-1).data),null);
  const plan=await planAction(connection,state,action);
  const decoded=decodeWalletClose(plan.instructions.at(-1).data);
  assert.equal(decoded.data.intent.minPayout,994000000n);
  assert.ok(plan.rows.some(([k,v])=>k==="Payout destination"&&v==="Connected wallet"));
  const fresh=await refreshTradePlan(connection,plan,{...state,slot:2n,oracle:{...state.oracle,sequence:2n}});
  assert.equal(decodeWalletClose(fresh.instructions.at(-1).data).data.intent.sequence,2n);
  assert.equal(decodeWalletClose(fresh.instructions.at(-1).data).data.intent.minPayout,decoded.data.intent.minPayout);
  await assert.rejects(recheckPlan(connection,plan,{...state,walletClose:false}),/changed/);
  assert.throws(()=>decodeWalletClose(plan.instructions.at(-1).data.subarray(0,39)),/Invalid wallet close/);
});
test("gateway refuses candidate by default, accepts only canonical reviewed owner message in private opt-in",async t=>{
  const keys=["DARDO_PRIVATE_RPC","DARDO_WALLET_CLOSE_CANDIDATE"];
  const old=keys.map(k=>process.env[k]);
  t.after(()=>keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];}));
  const plan=await planAction(connection,state,{kind:"close",nonce:0n});
  const wire=ix=>{const tx=withReviewedBudget(new Transaction({feePayer:owner.publicKey,recentBlockhash:blockhash}).add(ix));tx.sign(owner);return tx.serialize().toString("base64");};
  const ix=plan.instructions[0];
  delete process.env.DARDO_WALLET_CLOSE_CANDIDATE;
  await assert.rejects(validatePacket(connection,wire(ix),true),/invalid_parameters/);
  process.env.DARDO_WALLET_CLOSE_CANDIDATE="1";
  delete process.env.DARDO_PRIVATE_RPC;
  await assert.rejects(validatePacket(connection,wire(ix),true),/invalid_parameters/);
  process.env.DARDO_PRIVATE_RPC="1";
  assert.equal((await validatePacket(connection,wire(ix),true,async()=>false)).opens,false);
  const other=await dardoInstructions({connection}).closeToWallet(MARKET,Keypair.generate().publicKey,0n,
    {sequence:1n,expiresAtSlot:129n,minPayout:1n});
  // Changing a canonical account must not be accepted as the fee payer's trade.
  const bad={...ix,keys:ix.keys.map((k,i)=>i===2?{...k,pubkey:other.keys[i].pubkey}:k)};
  const {TransactionInstruction}=await import("@solana/web3.js");
  await assert.rejects(validatePacket(connection,wire(new TransactionInstruction(bad)),true));
});
