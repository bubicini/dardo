// Exact unsigned governance renewal; no key loading, send, or trading permission.
import {BN,Program} from '@coral-xyz/anchor';
import {PublicKey,SystemProgram,Transaction,VersionedTransaction,PACKET_DATA_SIZE} from '@solana/web3.js';
import {APPROVED} from '../deploy/manifest.mjs';
import {marketAddresses} from '../deploy/multivenue-provision.mjs';
import {HYBRID_PROGRAM_ID} from '../../packages/sdk/hybrid.ts';
import {candidateMultivenueCoder} from './snapshot.mjs';
import {claudiaRenewalEvidence} from './v4-claudia-renewal-terms.mjs';
import {CLAUDIA_PILOT_MINT} from './v4-single-market-scope.mjs';
import {sha256} from './multivenue-oracle-policy.mjs';
const req=(x,m)=>{if(!x)throw Error(m)},bn=n=>new BN(String(n));
export async function buildClaudiaPolicyRenewal({idlBytes,snapshot,registry,approved,deploymentSha,blockhash}){
 candidateMultivenueCoder(idlBytes);
 const offer=claudiaRenewalEvidence({snapshot,registry,approved,deploymentSha});
 const program=new Program(JSON.parse(idlBytes.toString()),{}),a=marketAddresses(CLAUDIA_PILOT_MINT),admin=new PublicKey(APPROVED.admin),riskAuthority=new PublicKey(APPROVED.risk);
 req(snapshot.market instanceof PublicKey&&snapshot.market.equals(a.market),'CLAUDIA market identity mismatch');
 const limits=Object.fromEntries(Object.entries(offer.limits).map(([k,v])=>[k,typeof v==='bigint'?bn(v):v]));
 const ix=await program.methods.authorizeHybridSingleSource(Array.from(Buffer.from(offer.previousDigest,'hex')),bn(offer.previousExpiry),Array.from(Buffer.from(offer.digest,'hex')),limits,bn(offer.stressPositionNotional),bn(offer.stressGrossOi),bn(offer.expiresAtSlot)).accountsStrict({config:a.config,master:a.master,admin,riskAuthority,systemProgram:SystemProgram.programId,bucket:a.bucket,policy:a.policy,market:a.market,book:a.book,source:a.source,feed:a.feed}).instruction();
 req(ix.programId.equals(HYBRID_PROGRAM_ID)&&ix.keys.filter(k=>k.isSigner).length===2&&ix.keys.some(k=>k.isSigner&&k.pubkey.equals(admin))&&ix.keys.some(k=>k.isSigner&&k.pubkey.equals(riskAuthority)),'Governance signer or program mismatch');
 const tx=new Transaction({feePayer:admin,recentBlockhash:blockhash}).add(ix),msg=tx.compileMessage(),packet=new VersionedTransaction(msg).serialize();
 req(msg.header.numRequiredSignatures===2&&msg.accountKeys[0].equals(admin)&&msg.accountKeys[1].equals(riskAuthority)&&packet.length<=PACKET_DATA_SIZE,'Governance packet mismatch');
 return {offer,tx,policy:String(a.policy),messageSha:sha256(tx.serializeMessage()),packetBytes:packet.length,signers:[String(admin),String(riskAuthority)],executionAuthorized:false};
}
