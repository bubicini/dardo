// Evidence for renewing the existing experimental CLAUDIA policy, not economic calibration.
import {createHash} from 'node:crypto';
import {CLAUDIA_PILOT_MINT} from './v4-single-market-scope.mjs';
const req=(x,m)=>{if(!x)throw Error(m)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
export const CLAUDIA_REVIEWED_LIMITS=Object.freeze({maxPositionNotional:5000000000n,maxPositionReserve:400000000n,maxTotalReserved:400000000n,maxGrossOi:10000000000n,maxSkew:10000000000n,maxLeverage:100,minDepth:1000000000n,minAge:2592000n,maxVolatilityBps:25,utilizationBps:4000});
export const CLAUDIA_STRESS_POSITION=5000000000n,CLAUDIA_STRESS_GROSS=10000000000n;
const json=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?String(v):v);
export function claudiaRenewalEvidence({snapshot:s,registry,approved,deploymentSha}){
 req(String(registry?.mint)===CLAUDIA_PILOT_MINT&&registry.singleSource===true&&approved?.mint===CLAUDIA_PILOT_MINT&&String(registry.primary?.pool)===approved.pool&&String(registry.primary?.program)===approved.program&&hex(approved.evidenceHash)&&hex(approved.payloadSha)&&hex(deploymentSha),'Exact CLAUDIA renewal scope required');
 req(s?.active===true&&s.bookCap===100&&s.capital===51000000000n&&[s.reserved,s.locked,s.longOi,s.shortOi,s.paired,s.bucketReserved].every(x=>x===0n)&&[s.orders,s.positions,s.pairs].every(x=>Array.isArray(x)&&!x.length),'Flat funded CLAUDIA required');
 const old=s.riskV2;
 req(old?.evidenceHash===approved.evidenceHash&&typeof old.expiresAtSlot==='bigint'&&old.expiresAtSlot>0n&&old.approvedStressPositionNotional===CLAUDIA_STRESS_POSITION&&old.approvedStressGrossOi===CLAUDIA_STRESS_GROSS&&Object.entries(CLAUDIA_REVIEWED_LIMITS).every(([k,v])=>s.limits?.[k]===v),'Reviewed risk terms changed');
 const o=s.oracle,h=s.feedHistory;
 req(s.sourceCap===100&&o?.status==='Active'&&o.sequence>0n&&o.spotFast<=25n&&o.fastSlow<=40n&&o.depth>=CLAUDIA_STRESS_POSITION&&o.age>=CLAUDIA_REVIEWED_LIMITS.minAge&&o.volatility<=300n,'Live feed not eligible for unchanged 100x terms');
 req(h&&Number.isInteger(h.samples)&&h.samples>=31&&BigInt(h.oldestAgeSeconds)>=300n&&BigInt(h.latestAgeSeconds)>=0n&&BigInt(h.latestAgeSeconds)<=7n&&BigInt(h.maxGapSeconds)>=5n&&BigInt(h.maxGapSeconds)<=10n,'Continuous fresh feed required');
 req(typeof s.slot==='bigint'&&s.slot>0n&&Number.isSafeInteger(s.context)&&BigInt(s.context)>=s.slot,'Invalid policy evidence context');
 const expiry=s.slot+100000n;
 req(expiry>old.expiresAtSlot,'New expiry must advance');
 const evidence={kind:'DARDO_CLAUDIA_DEVNET_POLICY_RENEWAL_V1',mint:CLAUDIA_PILOT_MINT,pool:approved.pool,program:approved.program,payloadSha:approved.payloadSha,deploymentSha,previousDigest:old.evidenceHash,previousExpiry:old.expiresAtSlot,newExpiry:expiry,context:s.context,slot:s.slot,oracle:{sequence:o.sequence,mark:o.mark,depth:o.depth,age:o.age,spotFast:o.spotFast,fastSlow:o.fastSlow,volatility:o.volatility,history:h},limits:CLAUDIA_REVIEWED_LIMITS,stressPositionNotional:CLAUDIA_STRESS_POSITION,stressGrossOi:CLAUDIA_STRESS_GROSS,economicPolicyApproved:false,devnetOnly:true};
 const digest=createHash('sha256').update(json(evidence)).digest('hex');req(digest!==old.evidenceHash,'Renewal digest must change');
 return {evidence,digest,previousDigest:old.evidenceHash,previousExpiry:old.expiresAtSlot,expiresAtSlot:expiry,limits:CLAUDIA_REVIEWED_LIMITS,stressPositionNotional:CLAUDIA_STRESS_POSITION,stressGrossOi:CLAUDIA_STRESS_GROSS,executionAuthorized:false};
}
