// Finalized Devnet evidence for the first actual fresh-wallet round trip.
// Public receipts only. No signing, custody access or transaction submission.
import assert from "node:assert/strict";
import {PublicKey} from "@solana/web3.js";
import {helius,requireCluster} from "./runtime.mjs";
import {marketIdentity,DEFAULT_MINT} from "../../packages/sdk/market.ts";
import {DARDO_PROGRAM_ID,marketAccounts,traderAccounts,decodeReservedOpen,decodeWalletClose} from "../../packages/sdk/instructions.ts";
import {tradeFact} from "../../apps/web/app/r07/live/history-receipt.ts";
const signatures=[
 "3qTMVtFfmqsDYTJE9ck6MutC7TrFFKtiUfbALbi2wdJhZWtM4pNUvNEoUeVNyMmFRrTWqE4Wc8FEk1UNRmp3LF3i",
 "4jNyjPzuL1Ms2PTB8hiHimvTxseVxCA8ReAPRkTz6myPkVbLmH4ikXRJEV9UbXroM3g4z6WCbAQETL6mSErMKw18"
];
const emit=(kind,data={})=>console.log(JSON.stringify({kind,...data},(_,v)=>typeof v==="bigint"?String(v):v));
function exact(v){assert(Number.isSafeInteger(v)&&v>=0,"invalid-lamports");return BigInt(v);}
function balance(tx,key){
 const keys=tx.transaction.message.staticAccountKeys,i=keys.findIndex(x=>x.equals(key));
 assert(i>=0,"receipt-account-missing");
 const before=exact(tx.meta.preBalances[i]),after=exact(tx.meta.postBalances[i]);return {before,after,delta:after-before};
}
try{
 const rpc=helius("devnet");await requireCluster(rpc);const c=rpc.connection;
 const [open,close]=await Promise.all(signatures.map(signature=>c.getTransaction(signature,{commitment:"finalized",maxSupportedTransactionVersion:0})));
 for(const [i,tx] of [open,close].entries()){
   assert(tx?.meta?.err===null&&tx.transaction.signatures[0]===signatures[i],"finalized-success-receipt-required");
   assert(tx.transaction.message.version==="legacy"&&tx.transaction.message.header.numRequiredSignatures===1,"one-owner-signature-required");
 }
 assert(open.slot<close.slot,"receipt-order");
 const mint=new PublicKey(DEFAULT_MINT),{market}=marketIdentity(mint);
 const owner=open.transaction.message.staticAccountKeys[0];assert(owner.equals(close.transaction.message.staticAccountKeys[0]),"owner-mismatch");
 const [opened,closed]=await Promise.all([tradeFact(c,open,String(owner),mint),tradeFact(c,close,String(owner),mint)]);
 assert(opened?.kind==="open"&&closed?.kind==="close"&&opened.nonce===closed.nonce,"canonical-trade-proof-required");
 assert(opened.nonce==="0"&&opened.side==="long"&&opened.margin==="10000000"&&opened.leverage===2,"unexpected-open");
 const dardo=tx=>tx.transaction.message.compiledInstructions.filter(ix=>tx.transaction.message.staticAccountKeys[ix.programIdIndex].equals(DARDO_PROGRAM_ID));
 assert(dardo(open).length===3&&decodeReservedOpen(dardo(open).at(-1).data),"atomic-init-deposit-open-required");
 assert(dardo(close).length===1&&decodeWalletClose(dardo(close)[0].data),"direct-wallet-close-required");
 const {marginVault,feeVault,lpVault}=marketAccounts(market,"live");
 const {userMargin,position}=traderAccounts(market,owner,BigInt(opened.nonce));
 const user=balance(open,userMargin),posOpen=balance(open,position),posClose=balance(close,position);
 assert(user.before===0n&&user.after>0n&&posOpen.before===0n&&posOpen.after>0n&&posClose.before===posOpen.after&&posClose.after===0n,"fresh-margin-and-position-rent");
 const m=BigInt(opened.margin),openFee=BigInt(opened.openFee),closeFee=BigInt(closed.closeFee),pnl=BigInt(closed.pnl);
 assert(balance(open,marginVault).delta===m&&balance(close,marginVault).delta===-m,"margin-vault-reconciliation");
 assert(balance(open,feeVault).delta===openFee&&balance(close,feeVault).delta===closeFee&&balance(open,lpVault).delta===0n&&balance(close,lpVault).delta===-pnl,"fee-and-lp-reconciliation");
 const networkOpen=exact(open.meta.fee),networkClose=exact(close.meta.fee),walletOpen=balance(open,owner),walletClose=balance(close,owner);
 const payout=m+pnl-closeFee;
 assert(payout>=BigInt(closed.minPayout),"minimum-payout");
 assert(walletOpen.delta===-(m+openFee+networkOpen+user.delta+posOpen.delta),"wallet-open-debit");
 assert(walletClose.delta===payout+posClose.before-networkClose,"wallet-close-credit");
 const realized=pnl-openFee-closeFee,net=realized-networkOpen-networkClose;
 assert(walletOpen.delta+walletClose.delta===net-user.delta,"wallet-roundtrip-reconciliation");
 emit("WALLET_FIRST_ROUNDTRIP_VERIFIED",{signatures,slots:[open.slot,close.slot],market:String(market),owner:String(owner),marginLamports:m,notionalLamports:m*2n,openFee,closeFee,pricePnl:pnl,realizedPnl:realized,networkOpen,networkClose,netTradingCost:net,retainedMarginAccountRent:user.delta,returnedPositionRent:posClose.before,payoutLamports:payout,openWalletDelta:walletOpen.delta,closeWalletDelta:walletClose.delta,combinedWalletDelta:walletOpen.delta+walletClose.delta,atomicOpen:true,directWalletClose:true,oneSignatureEach:true});
}catch(e){emit("WALLET_FIRST_ROUNDTRIP_BLOCKED",{reason:e instanceof assert.AssertionError?String(e.message).split("\n")[0]:"rpc-or-receipt-decode-failed"});process.exitCode=1;}
