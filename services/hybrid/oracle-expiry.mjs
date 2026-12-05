// An absent RPC receipt alone does not authorize a new publication.
// Require finalized block-height expiry, an exact unchanged predecessor feed,
// and two absent status observations bracketing the finalized feed read.
export function expiredOracleAttempt({intent,previous,previousReceipt,statusBefore,epoch,feed,statusAfter,transaction}){
 const safe=n=>Number.isSafeInteger(n)&&n>=0;
 if(!intent||!previous||previousReceipt?.kind!=="finalized"||previousReceipt.signature!==previous.signature)return null;
 if(!safe(intent.lastValidBlockHeight)||!safe(intent.context)||!safe(previousReceipt.slot))return null;
 if(!safe(epoch?.absoluteSlot)||!safe(epoch?.blockHeight)||epoch.absoluteSlot<Math.max(intent.context,previousReceipt.slot)||epoch.blockHeight<=intent.lastValidBlockHeight)return null;
 if(!safe(feed?.context)||feed.context<epoch.absoluteSlot)return null;
 if(![statusBefore,statusAfter].every(s=>safe(s?.context?.slot)&&s.context.slot>=intent.context&&Array.isArray(s.value)&&s.value.length===1&&s.value[0]===null))return null;
 if(statusAfter.context.slot<feed.context||statusAfter.context.slot<statusBefore.context.slot||transaction!==null)return null;
 if(!/^[0-9]+$/.test(intent.sequence)||!/^[0-9]+$/.test(intent.sourceSlot)||!/^[0-9]+$/.test(previous.sequence)||!/^[0-9]+$/.test(previous.sourceSlot))return null;
 if(BigInt(intent.sequence)!==BigInt(previous.sequence)+1n||BigInt(intent.sourceSlot)<=BigInt(previous.sourceSlot)||String(feed.sequence)!==previous.sequence||String(feed.sourceSlot)!==previous.sourceSlot)return null;
 return {kind:"expired",signature:intent.signature,slot:feed.context,expiryHeight:epoch.blockHeight,expirySlot:epoch.absoluteSlot,previousSignature:previous.signature,previousSequence:previous.sequence,previousSourceSlot:previous.sourceSlot};
}
